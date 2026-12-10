import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { PrismaClient } from "../../generated/prisma/client.js";
import type { MetodoPagamento } from "../../generated/prisma/enums.js";
import { NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import {
  montarPeriodo,
  percentual,
  periodoAnterior,
  resolverPeriodo,
  variacaoPercentual,
  type PeriodoResolvido,
} from "../../shared/utils/periodo.js";
import {
  diaDaSemana,
  diasNoMes,
  formatarDataCivil,
  hojeNoFuso,
  parseDataCivil,
  somarDias,
  type DataCivil,
} from "../../shared/utils/timezone.js";
import { METODO_NAO_INFORMADO } from "../financeiro/financeiro.service.js";
import {
  PERIODO_MAXIMO_EVOLUCAO_DIAS,
  type Agrupamento,
  type DashboardPeriodoQuery,
  type EvolucaoVendasQuery,
  type RankingsQuery,
} from "./dashboard.schema.js";

/*
 * Convenções dos indicadores (regime de competência):
 * - Vendas: status CONCLUIDA, pela data de conclusão no fuso da empresa (canceladas ficam fora,
 *   por isso os estornos também ficam fora).
 * - Atendimentos sem PDV: receitas origem AGENDAMENTO não canceladas (as substituídas por uma
 *   venda são canceladas no PDV e não duplicam), pela data de competência.
 * - Comissões: valor apurado nos itens das vendas (pago ou não). Os lançamentos de pagamento de
 *   comissão (origem COMISSAO) não entram em "despesas" para não contar duas vezes.
 * - Despesas e outras receitas: lançamentos MANUAIS não cancelados, pela data de competência.
 */

interface ContextoDashboard {
  empresaId: string;
  fusoHorario: string;
  strategy: CountryStrategy;
}

/** Valores-base do período (centavos). */
interface Metricas {
  qtdVendas: number;
  qtdAtendimentos: number;
  vendasSubtotalCentavos: number;
  receitaAtendimentosCentavos: number;
  descontosCentavos: number;
  cmvCentavos: number;
  comissoesCentavos: number;
  despesasCentavos: number;
  outrasReceitasCentavos: number;
}

/** Indicadores derivados das métricas. */
interface Indicadores {
  faturamentoBrutoCentavos: number;
  descontosCentavos: number;
  faturamentoLiquidoCentavos: number;
  cmvCentavos: number;
  lucroBrutoCentavos: number;
  comissoesCentavos: number;
  despesasCentavos: number;
  outrasReceitasCentavos: number;
  lucroLiquidoCentavos: number;
  ticketMedioCentavos: number;
  qtdVendas: number;
  qtdAtendimentos: number;
}

const INDICADORES_MONETARIOS = [
  "faturamentoBrutoCentavos",
  "descontosCentavos",
  "faturamentoLiquidoCentavos",
  "cmvCentavos",
  "lucroBrutoCentavos",
  "comissoesCentavos",
  "despesasCentavos",
  "outrasReceitasCentavos",
  "lucroLiquidoCentavos",
  "ticketMedioCentavos",
] as const satisfies ReadonlyArray<keyof Indicadores>;

const INDICADORES_CONTAGEM = ["qtdVendas", "qtdAtendimentos"] as const satisfies ReadonlyArray<keyof Indicadores>;

export interface IndicadorDTO {
  valor: number;
  anterior: number;
  /** Variação % vs. período anterior (1 casa). `null` quando o anterior é zero */
  variacaoPercentual: number | null;
  /** Presente nos indicadores monetários */
  formatado?: string;
  anteriorFormatado?: string;
}

export interface ResumoResponse {
  periodo: { dataInicio: string; dataFim: string; dias: number; fusoHorario: string };
  periodoAnterior: { dataInicio: string; dataFim: string };
  moeda: string;
  indicadores: Record<(typeof INDICADORES_MONETARIOS)[number] | (typeof INDICADORES_CONTAGEM)[number], IndicadorDTO>;
  /** Margem líquida = lucro líquido / faturamento líquido (%) */
  margemLiquidaPercentual: number;
  margemLiquidaPercentualAnterior: number;
  composicao: {
    vendasPdvCentavos: number;
    atendimentosSemPdvCentavos: number;
  };
}

export interface PontoEvolucaoDTO {
  /** Início do balde ("AAAA-MM-DD"): dia, segunda-feira da semana ou dia 1 do mês */
  chave: string;
  /** Recorte efetivo do balde dentro do período consultado */
  inicio: string;
  fim: string;
  rotulo: string;
  qtdVendas: number;
  qtdAtendimentos: number;
  faturamentoBrutoCentavos: number;
  descontosCentavos: number;
  faturamentoLiquidoCentavos: number;
  ticketMedioCentavos: number;
  cmvCentavos: number;
  comissoesCentavos: number;
  despesasCentavos: number;
  outrasReceitasCentavos: number;
  lucroLiquidoCentavos: number;
  /** Faturamento líquido acumulado desde o início do período */
  faturamentoLiquidoAcumuladoCentavos: number;
}

export interface EvolucaoVendasResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  agrupamento: Agrupamento;
  moeda: string;
  serie: PontoEvolucaoDTO[];
  totais: Indicadores & { faturamentoLiquidoFormatado: string; lucroLiquidoFormatado: string };
}

export interface ItemRankingDTO {
  posicao: number;
  id: string;
  nome: string;
  quantidade: number;
  faturamentoCentavos: number;
  faturamentoFormatado: string;
  /** Participação no faturamento total da categoria (%) */
  participacaoPercentual: number;
}

export interface RankingsResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  moeda: string;
  criterio: "faturamento" | "quantidade";
  topProdutos: Array<ItemRankingDTO & { sku: string | null; custoCentavos: number; margemCentavos: number }>;
  topServicos: Array<ItemRankingDTO & { viaPdv: number; viaAgendamento: number }>;
  metodosPagamento: Array<{
    metodo: MetodoPagamento | typeof METODO_NAO_INFORMADO;
    permitidoNoPais: boolean;
    quantidade: number;
    totalCentavos: number;
    recebidoCentavos: number;
    aReceberCentavos: number;
    totalFormatado: string;
    participacaoPercentual: number;
  }>;
  clientes: {
    /** Clientes identificados com ao menos uma visita (venda concluída ou atendimento concluído) no período */
    atendidos: number;
    /** Atendidos que já tinham visita antes do período */
    recorrentes: number;
    /** Atendidos cuja primeira visita foi no período */
    novos: number;
    /** Atendidos com 2+ visitas dentro do período */
    comMaisDeUmaVisitaNoPeriodo: number;
    /** recorrentes / atendidos (%) */
    taxaRetornoPercentual: number;
    /** comMaisDeUmaVisitaNoPeriodo / atendidos (%) */
    taxaRecompraNoPeriodoPercentual: number;
  };
}

// =============================================================================
// Funções auxiliares
// =============================================================================

function n(valor: bigint | number | null | undefined): number {
  return valor === null || valor === undefined ? 0 : Number(valor);
}

function metricasVazias(): Metricas {
  return {
    qtdVendas: 0,
    qtdAtendimentos: 0,
    vendasSubtotalCentavos: 0,
    receitaAtendimentosCentavos: 0,
    descontosCentavos: 0,
    cmvCentavos: 0,
    comissoesCentavos: 0,
    despesasCentavos: 0,
    outrasReceitasCentavos: 0,
  };
}

/** Deriva os indicadores gerenciais das métricas-base. */
export function calcularIndicadores(m: Metricas): Indicadores {
  const faturamentoBrutoCentavos = m.vendasSubtotalCentavos + m.receitaAtendimentosCentavos;
  const faturamentoLiquidoCentavos = faturamentoBrutoCentavos - m.descontosCentavos;
  const lucroBrutoCentavos = faturamentoLiquidoCentavos - m.cmvCentavos;
  const lucroLiquidoCentavos = lucroBrutoCentavos + m.outrasReceitasCentavos - m.comissoesCentavos - m.despesasCentavos;
  const atendimentos = m.qtdVendas + m.qtdAtendimentos;
  return {
    faturamentoBrutoCentavos,
    descontosCentavos: m.descontosCentavos,
    faturamentoLiquidoCentavos,
    cmvCentavos: m.cmvCentavos,
    lucroBrutoCentavos,
    comissoesCentavos: m.comissoesCentavos,
    despesasCentavos: m.despesasCentavos,
    outrasReceitasCentavos: m.outrasReceitasCentavos,
    lucroLiquidoCentavos,
    ticketMedioCentavos: atendimentos > 0 ? Math.round(faturamentoLiquidoCentavos / atendimentos) : 0,
    qtdVendas: m.qtdVendas,
    qtdAtendimentos: m.qtdAtendimentos,
  };
}

/** Primeiro dia do balde que contém `data` (semana ISO começa na segunda-feira). */
function inicioDoBalde(data: DataCivil, agrupamento: Agrupamento): DataCivil {
  if (agrupamento === "dia") return data;
  if (agrupamento === "semana") return somarDias(data, -((diaDaSemana(data) + 6) % 7));
  return { ano: data.ano, mes: data.mes, dia: 1 };
}

/** Último dia do balde que começa em `inicio`. */
function fimDoBalde(inicio: DataCivil, agrupamento: Agrupamento): DataCivil {
  if (agrupamento === "dia") return inicio;
  if (agrupamento === "semana") return somarDias(inicio, 6);
  return { ano: inicio.ano, mes: inicio.mes, dia: diasNoMes(inicio.ano, inicio.mes) };
}

function proximoBalde(inicio: DataCivil, agrupamento: Agrupamento): DataCivil {
  if (agrupamento === "dia") return somarDias(inicio, 1);
  if (agrupamento === "semana") return somarDias(inicio, 7);
  return inicio.mes === 12 ? { ano: inicio.ano + 1, mes: 1, dia: 1 } : { ano: inicio.ano, mes: inicio.mes + 1, dia: 1 };
}

function ddmm(data: DataCivil): string {
  return `${String(data.dia).padStart(2, "0")}/${String(data.mes).padStart(2, "0")}`;
}

function rotuloDoBalde(inicio: DataCivil, fim: DataCivil, agrupamento: Agrupamento, locale: string): string {
  if (agrupamento === "dia") return ddmm(inicio);
  if (agrupamento === "semana") return `${ddmm(inicio)} – ${ddmm(fim)}`;
  return new Intl.DateTimeFormat(locale, { month: "short", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(inicio.ano, inicio.mes - 1, 1)),
  );
}

function menorData(a: string, b: string): string {
  return a < b ? a : b;
}

function maiorData(a: string, b: string): string {
  return a > b ? a : b;
}

// =============================================================================
// Serviço
// =============================================================================

export class DashboardService {
  constructor(private readonly prisma: PrismaClient) {}

  private async contexto(empresaId: string): Promise<ContextoDashboard> {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id: empresaId },
      select: { id: true, pais: true, fusoHorario: true },
    });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { empresaId: empresa.id, fusoHorario: empresa.fusoHorario, strategy: CountryFactory.get(empresa.pais) };
  }

  /** Métricas-base de um período (três consultas agregadas no banco). */
  private async metricas(empresaId: string, periodo: PeriodoResolvido): Promise<Metricas> {
    const vendas = await this.prisma.$queryRaw<Array<{ qtd: number; subtotal: bigint; desconto: bigint }>>`
      SELECT COUNT(*)::int AS qtd,
             COALESCE(SUM(subtotal_centavos), 0)::bigint AS subtotal,
             COALESCE(SUM(desconto_centavos), 0)::bigint AS desconto
      FROM vendas
      WHERE empresa_id = ${empresaId}::uuid
        AND status = 'CONCLUIDA'
        AND concluida_em >= ${periodo.inicioInstante}
        AND concluida_em <= ${periodo.fimInstante}
    `;
    const itens = await this.prisma.$queryRaw<Array<{ cmv: bigint; comissoes: bigint }>>`
      SELECT COALESCE(SUM(CASE WHEN i.tipo = 'PRODUTO' THEN i.custo_unitario_centavos::bigint * i.quantidade ELSE 0 END), 0)::bigint AS cmv,
             COALESCE(SUM(i.comissao_centavos), 0)::bigint AS comissoes
      FROM venda_itens i
      JOIN vendas v ON v.empresa_id = i.empresa_id AND v.id = i.venda_id
      WHERE i.empresa_id = ${empresaId}::uuid
        AND v.status = 'CONCLUIDA'
        AND v.concluida_em >= ${periodo.inicioInstante}
        AND v.concluida_em <= ${periodo.fimInstante}
    `;
    const lancamentos = await this.prisma.$queryRaw<
      Array<{ receita_atendimentos: bigint; qtd_atendimentos: number; outras_receitas: bigint; despesas: bigint }>
    >`
      SELECT COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'RECEITA' AND origem = 'AGENDAMENTO'), 0)::bigint AS receita_atendimentos,
             (COUNT(*) FILTER (WHERE tipo = 'RECEITA' AND origem = 'AGENDAMENTO'))::int AS qtd_atendimentos,
             COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'RECEITA' AND origem = 'MANUAL'), 0)::bigint AS outras_receitas,
             COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'DESPESA' AND origem = 'MANUAL'), 0)::bigint AS despesas
      FROM financeiro_lancamentos
      WHERE empresa_id = ${empresaId}::uuid
        AND status <> 'CANCELADO'
        AND data_vencimento >= ${periodo.dataInicio}::date
        AND data_vencimento <= ${periodo.dataFim}::date
    `;

    const v = vendas[0];
    const i = itens[0];
    const l = lancamentos[0];
    return {
      qtdVendas: n(v?.qtd),
      qtdAtendimentos: n(l?.qtd_atendimentos),
      vendasSubtotalCentavos: n(v?.subtotal),
      receitaAtendimentosCentavos: n(l?.receita_atendimentos),
      descontosCentavos: n(v?.desconto),
      cmvCentavos: n(i?.cmv),
      comissoesCentavos: n(i?.comissoes),
      despesasCentavos: n(l?.despesas),
      outrasReceitasCentavos: n(l?.outras_receitas),
    };
  }

  // ---------------------------------------------------------------------------
  // GET /dashboard/resumo
  // ---------------------------------------------------------------------------

  async resumo(empresaId: string, query: DashboardPeriodoQuery): Promise<ResumoResponse> {
    const ctx = await this.contexto(empresaId);
    const periodo = resolverPeriodo(ctx.fusoHorario, query.dataInicio, query.dataFim);
    const anteriorPeriodo = periodoAnterior(periodo);

    const metricasAtuais = await this.metricas(empresaId, periodo);
    const metricasAnteriores = await this.metricas(empresaId, anteriorPeriodo);
    const atual = calcularIndicadores(metricasAtuais);
    const anterior = calcularIndicadores(metricasAnteriores);

    const indicadores = {} as ResumoResponse["indicadores"];
    for (const chave of INDICADORES_MONETARIOS) {
      indicadores[chave] = {
        valor: atual[chave],
        anterior: anterior[chave],
        variacaoPercentual: variacaoPercentual(atual[chave], anterior[chave]),
        formatado: ctx.strategy.formatarMoeda(atual[chave]),
        anteriorFormatado: ctx.strategy.formatarMoeda(anterior[chave]),
      };
    }
    for (const chave of INDICADORES_CONTAGEM) {
      indicadores[chave] = {
        valor: atual[chave],
        anterior: anterior[chave],
        variacaoPercentual: variacaoPercentual(atual[chave], anterior[chave]),
      };
    }

    return {
      periodo: { dataInicio: periodo.dataInicio, dataFim: periodo.dataFim, dias: periodo.dias, fusoHorario: ctx.fusoHorario },
      periodoAnterior: { dataInicio: anteriorPeriodo.dataInicio, dataFim: anteriorPeriodo.dataFim },
      moeda: ctx.strategy.moeda,
      indicadores,
      margemLiquidaPercentual: percentual(atual.lucroLiquidoCentavos, atual.faturamentoLiquidoCentavos),
      margemLiquidaPercentualAnterior: percentual(anterior.lucroLiquidoCentavos, anterior.faturamentoLiquidoCentavos),
      composicao: {
        vendasPdvCentavos: metricasAtuais.vendasSubtotalCentavos - metricasAtuais.descontosCentavos,
        atendimentosSemPdvCentavos: metricasAtuais.receitaAtendimentosCentavos,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // GET /dashboard/evolucao-vendas
  // ---------------------------------------------------------------------------

  async evolucaoVendas(empresaId: string, query: EvolucaoVendasQuery): Promise<EvolucaoVendasResponse> {
    const ctx = await this.contexto(empresaId);
    const { agrupamento } = query;
    const hoje = hojeNoFuso(ctx.fusoHorario);
    const fim = query.dataFim ? parseDataCivil(query.dataFim) : hoje;
    let inicio: DataCivil;
    if (query.dataInicio) {
      inicio = parseDataCivil(query.dataInicio);
    } else if (agrupamento === "dia") {
      inicio = somarDias(fim, -29);
    } else if (agrupamento === "semana") {
      inicio = inicioDoBalde(somarDias(fim, -7 * 11), "semana");
    } else {
      const mesesAtras = fim.mes - 11;
      inicio = mesesAtras >= 1 ? { ano: fim.ano, mes: mesesAtras, dia: 1 } : { ano: fim.ano - 1, mes: mesesAtras + 12, dia: 1 };
    }
    if (formatarDataCivil(inicio) > formatarDataCivil(fim)) {
      throw new ValidationError([{ campo: "dataInicio", mensagem: "dataInicio deve ser igual ou anterior a dataFim" }]);
    }
    const periodo = montarPeriodo(inicio, fim, ctx.fusoHorario);
    if (periodo.dias > PERIODO_MAXIMO_EVOLUCAO_DIAS[agrupamento]) {
      throw new ValidationError([
        {
          campo: "dataFim",
          mensagem: `Com agrupamento por ${agrupamento}, o período máximo é de ${PERIODO_MAXIMO_EVOLUCAO_DIAS[agrupamento]} dias`,
        },
      ]);
    }

    const unidade = agrupamento === "dia" ? "day" : agrupamento === "semana" ? "week" : "month";
    const fuso = ctx.fusoHorario;

    const vendas = await this.prisma.$queryRaw<Array<{ chave: string; qtd: number; subtotal: bigint; desconto: bigint }>>`
      SELECT to_char(date_trunc(${unidade}::text, concluida_em AT TIME ZONE ${fuso}::text), 'YYYY-MM-DD') AS chave,
             COUNT(*)::int AS qtd,
             COALESCE(SUM(subtotal_centavos), 0)::bigint AS subtotal,
             COALESCE(SUM(desconto_centavos), 0)::bigint AS desconto
      FROM vendas
      WHERE empresa_id = ${empresaId}::uuid
        AND status = 'CONCLUIDA'
        AND concluida_em >= ${periodo.inicioInstante}
        AND concluida_em <= ${periodo.fimInstante}
      GROUP BY 1
    `;
    const itens = await this.prisma.$queryRaw<Array<{ chave: string; cmv: bigint; comissoes: bigint }>>`
      SELECT to_char(date_trunc(${unidade}::text, v.concluida_em AT TIME ZONE ${fuso}::text), 'YYYY-MM-DD') AS chave,
             COALESCE(SUM(CASE WHEN i.tipo = 'PRODUTO' THEN i.custo_unitario_centavos::bigint * i.quantidade ELSE 0 END), 0)::bigint AS cmv,
             COALESCE(SUM(i.comissao_centavos), 0)::bigint AS comissoes
      FROM venda_itens i
      JOIN vendas v ON v.empresa_id = i.empresa_id AND v.id = i.venda_id
      WHERE i.empresa_id = ${empresaId}::uuid
        AND v.status = 'CONCLUIDA'
        AND v.concluida_em >= ${periodo.inicioInstante}
        AND v.concluida_em <= ${periodo.fimInstante}
      GROUP BY 1
    `;
    const lancamentos = await this.prisma.$queryRaw<
      Array<{ chave: string; receita_atendimentos: bigint; qtd_atendimentos: number; outras_receitas: bigint; despesas: bigint }>
    >`
      SELECT to_char(date_trunc(${unidade}::text, data_vencimento::timestamp), 'YYYY-MM-DD') AS chave,
             COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'RECEITA' AND origem = 'AGENDAMENTO'), 0)::bigint AS receita_atendimentos,
             (COUNT(*) FILTER (WHERE tipo = 'RECEITA' AND origem = 'AGENDAMENTO'))::int AS qtd_atendimentos,
             COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'RECEITA' AND origem = 'MANUAL'), 0)::bigint AS outras_receitas,
             COALESCE(SUM(valor_centavos) FILTER (WHERE tipo = 'DESPESA' AND origem = 'MANUAL'), 0)::bigint AS despesas
      FROM financeiro_lancamentos
      WHERE empresa_id = ${empresaId}::uuid
        AND status <> 'CANCELADO'
        AND data_vencimento >= ${periodo.dataInicio}::date
        AND data_vencimento <= ${periodo.dataFim}::date
      GROUP BY 1
    `;

    // Monta todos os baldes do período (zerados quando sem movimento) — pronto para gráficos
    const baldes = new Map<string, Metricas>();
    const ordem: Array<{ chave: string; inicio: DataCivil; fim: DataCivil }> = [];
    for (let balde = inicioDoBalde(inicio, agrupamento); formatarDataCivil(balde) <= periodo.dataFim; balde = proximoBalde(balde, agrupamento)) {
      const chave = formatarDataCivil(balde);
      baldes.set(chave, metricasVazias());
      ordem.push({ chave, inicio: balde, fim: fimDoBalde(balde, agrupamento) });
    }

    for (const linha of vendas) {
      const alvo = baldes.get(linha.chave);
      if (!alvo) continue;
      alvo.qtdVendas += n(linha.qtd);
      alvo.vendasSubtotalCentavos += n(linha.subtotal);
      alvo.descontosCentavos += n(linha.desconto);
    }
    for (const linha of itens) {
      const alvo = baldes.get(linha.chave);
      if (!alvo) continue;
      alvo.cmvCentavos += n(linha.cmv);
      alvo.comissoesCentavos += n(linha.comissoes);
    }
    for (const linha of lancamentos) {
      const alvo = baldes.get(linha.chave);
      if (!alvo) continue;
      alvo.receitaAtendimentosCentavos += n(linha.receita_atendimentos);
      alvo.qtdAtendimentos += n(linha.qtd_atendimentos);
      alvo.outrasReceitasCentavos += n(linha.outras_receitas);
      alvo.despesasCentavos += n(linha.despesas);
    }

    const total = metricasVazias();
    let acumulado = 0;
    const serie: PontoEvolucaoDTO[] = ordem.map(({ chave, inicio: inicioBalde, fim: fimBalde }) => {
      const metricas = baldes.get(chave) ?? metricasVazias();
      for (const campo of Object.keys(total) as Array<keyof Metricas>) {
        total[campo] += metricas[campo];
      }
      const indicadores = calcularIndicadores(metricas);
      acumulado += indicadores.faturamentoLiquidoCentavos;
      return {
        chave,
        inicio: maiorData(formatarDataCivil(inicioBalde), periodo.dataInicio),
        fim: menorData(formatarDataCivil(fimBalde), periodo.dataFim),
        rotulo: rotuloDoBalde(inicioBalde, fimBalde, agrupamento, ctx.strategy.locale),
        qtdVendas: indicadores.qtdVendas,
        qtdAtendimentos: indicadores.qtdAtendimentos,
        faturamentoBrutoCentavos: indicadores.faturamentoBrutoCentavos,
        descontosCentavos: indicadores.descontosCentavos,
        faturamentoLiquidoCentavos: indicadores.faturamentoLiquidoCentavos,
        ticketMedioCentavos: indicadores.ticketMedioCentavos,
        cmvCentavos: indicadores.cmvCentavos,
        comissoesCentavos: indicadores.comissoesCentavos,
        despesasCentavos: indicadores.despesasCentavos,
        outrasReceitasCentavos: indicadores.outrasReceitasCentavos,
        lucroLiquidoCentavos: indicadores.lucroLiquidoCentavos,
        faturamentoLiquidoAcumuladoCentavos: acumulado,
      };
    });

    const totais = calcularIndicadores(total);
    return {
      periodo: { dataInicio: periodo.dataInicio, dataFim: periodo.dataFim, fusoHorario: ctx.fusoHorario },
      agrupamento,
      moeda: ctx.strategy.moeda,
      serie,
      totais: {
        ...totais,
        faturamentoLiquidoFormatado: ctx.strategy.formatarMoeda(totais.faturamentoLiquidoCentavos),
        lucroLiquidoFormatado: ctx.strategy.formatarMoeda(totais.lucroLiquidoCentavos),
      },
    };
  }

  // ---------------------------------------------------------------------------
  // GET /dashboard/rankings
  // ---------------------------------------------------------------------------

  async rankings(empresaId: string, query: RankingsQuery): Promise<RankingsResponse> {
    const ctx = await this.contexto(empresaId);
    const periodo = resolverPeriodo(ctx.fusoHorario, query.dataInicio, query.dataFim);
    const { strategy } = ctx;
    const ordenar = <T extends { quantidade: number; faturamentoCentavos: number; nome: string }>(a: T, b: T): number =>
      query.criterio === "quantidade"
        ? b.quantidade - a.quantidade || b.faturamentoCentavos - a.faturamentoCentavos || a.nome.localeCompare(b.nome, "pt")
        : b.faturamentoCentavos - a.faturamentoCentavos || b.quantidade - a.quantidade || a.nome.localeCompare(b.nome, "pt");

    // --- Top produtos (itens de vendas concluídas) ---
    const produtosAgrupados = await this.prisma.$queryRaw<
      Array<{ id: string; descricao: string; qtd: bigint; faturamento: bigint; custo: bigint }>
    >`
      SELECT i.produto_id::text AS id,
             MAX(i.descricao) AS descricao,
             SUM(i.quantidade)::bigint AS qtd,
             SUM(i.total_centavos)::bigint AS faturamento,
             SUM(i.custo_unitario_centavos::bigint * i.quantidade)::bigint AS custo
      FROM venda_itens i
      JOIN vendas v ON v.empresa_id = i.empresa_id AND v.id = i.venda_id
      WHERE i.empresa_id = ${empresaId}::uuid
        AND i.tipo = 'PRODUTO'
        AND i.produto_id IS NOT NULL
        AND v.status = 'CONCLUIDA'
        AND v.concluida_em >= ${periodo.inicioInstante}
        AND v.concluida_em <= ${periodo.fimInstante}
      GROUP BY i.produto_id
    `;
    const produtosCatalogo = await this.prisma.produto.findMany({
      where: { empresaId, id: { in: produtosAgrupados.map((linha) => linha.id) } },
      select: { id: true, nome: true, sku: true },
    });
    const produtoPorId = new Map(produtosCatalogo.map((produto) => [produto.id, produto]));
    const faturamentoProdutos = produtosAgrupados.reduce((acc, linha) => acc + n(linha.faturamento), 0);
    const topProdutos = produtosAgrupados
      .map((linha) => {
        const produto = produtoPorId.get(linha.id);
        const faturamentoCentavos = n(linha.faturamento);
        const custoCentavos = n(linha.custo);
        return {
          id: linha.id,
          nome: produto?.nome ?? linha.descricao,
          sku: produto?.sku ?? null,
          quantidade: n(linha.qtd),
          faturamentoCentavos,
          custoCentavos,
          margemCentavos: faturamentoCentavos - custoCentavos,
        };
      })
      .sort(ordenar)
      .slice(0, query.limite)
      .map((item, indice) => ({
        posicao: indice + 1,
        ...item,
        faturamentoFormatado: strategy.formatarMoeda(item.faturamentoCentavos),
        participacaoPercentual: percentual(item.faturamentoCentavos, faturamentoProdutos),
      }));

    // --- Top serviços (itens do PDV + atendimentos concluídos sem PDV) ---
    const servicosPdv = await this.prisma.$queryRaw<Array<{ id: string; descricao: string; qtd: bigint; faturamento: bigint }>>`
      SELECT i.servico_id::text AS id,
             MAX(i.descricao) AS descricao,
             SUM(i.quantidade)::bigint AS qtd,
             SUM(i.total_centavos)::bigint AS faturamento
      FROM venda_itens i
      JOIN vendas v ON v.empresa_id = i.empresa_id AND v.id = i.venda_id
      WHERE i.empresa_id = ${empresaId}::uuid
        AND i.tipo = 'SERVICO'
        AND i.servico_id IS NOT NULL
        AND v.status = 'CONCLUIDA'
        AND v.concluida_em >= ${periodo.inicioInstante}
        AND v.concluida_em <= ${periodo.fimInstante}
      GROUP BY i.servico_id
    `;
    const servicosAgendamento = await this.prisma.$queryRaw<Array<{ id: string; qtd: bigint; faturamento: bigint }>>`
      SELECT a.servico_id::text AS id,
             COUNT(*)::bigint AS qtd,
             SUM(f.valor_centavos)::bigint AS faturamento
      FROM financeiro_lancamentos f
      JOIN agendamentos a ON a.empresa_id = f.empresa_id AND a.id = f.agendamento_id
      WHERE f.empresa_id = ${empresaId}::uuid
        AND f.tipo = 'RECEITA'
        AND f.origem = 'AGENDAMENTO'
        AND f.status <> 'CANCELADO'
        AND f.data_vencimento >= ${periodo.dataInicio}::date
        AND f.data_vencimento <= ${periodo.dataFim}::date
      GROUP BY a.servico_id
    `;
    const servicosAcumulados = new Map<string, { quantidade: number; faturamentoCentavos: number; viaPdv: number; viaAgendamento: number; descricao: string }>();
    for (const linha of servicosPdv) {
      servicosAcumulados.set(linha.id, {
        quantidade: n(linha.qtd),
        faturamentoCentavos: n(linha.faturamento),
        viaPdv: n(linha.qtd),
        viaAgendamento: 0,
        descricao: linha.descricao,
      });
    }
    for (const linha of servicosAgendamento) {
      const atual = servicosAcumulados.get(linha.id) ?? { quantidade: 0, faturamentoCentavos: 0, viaPdv: 0, viaAgendamento: 0, descricao: "" };
      atual.quantidade += n(linha.qtd);
      atual.faturamentoCentavos += n(linha.faturamento);
      atual.viaAgendamento += n(linha.qtd);
      servicosAcumulados.set(linha.id, atual);
    }
    const servicosCatalogo = await this.prisma.servico.findMany({
      where: { empresaId, id: { in: [...servicosAcumulados.keys()] } },
      select: { id: true, nome: true },
    });
    const servicoPorId = new Map(servicosCatalogo.map((servico) => [servico.id, servico]));
    const faturamentoServicos = [...servicosAcumulados.values()].reduce((acc, item) => acc + item.faturamentoCentavos, 0);
    const topServicos = [...servicosAcumulados.entries()]
      .map(([id, item]) => ({
        id,
        nome: servicoPorId.get(id)?.nome ?? (item.descricao || "Serviço"),
        quantidade: item.quantidade,
        faturamentoCentavos: item.faturamentoCentavos,
        viaPdv: item.viaPdv,
        viaAgendamento: item.viaAgendamento,
      }))
      .sort(ordenar)
      .slice(0, query.limite)
      .map((item, indice) => ({
        posicao: indice + 1,
        ...item,
        faturamentoFormatado: strategy.formatarMoeda(item.faturamentoCentavos),
        participacaoPercentual: percentual(item.faturamentoCentavos, faturamentoServicos),
      }));

    // --- Totais por método de pagamento (receitas das vendas e atendimentos do período) ---
    const metodosAgrupados = await this.prisma.$queryRaw<Array<{ metodo: string | null; status: string; qtd: number; valor: bigint }>>`
      SELECT f.metodo_pagamento::text AS metodo,
             f.status::text AS status,
             COUNT(*)::int AS qtd,
             SUM(f.valor_centavos)::bigint AS valor
      FROM financeiro_lancamentos f
      LEFT JOIN vendas v ON v.empresa_id = f.empresa_id AND v.id = f.venda_id
      WHERE f.empresa_id = ${empresaId}::uuid
        AND f.tipo = 'RECEITA'
        AND f.status <> 'CANCELADO'
        AND (
          (f.origem = 'VENDA' AND v.status = 'CONCLUIDA'
            AND v.concluida_em >= ${periodo.inicioInstante} AND v.concluida_em <= ${periodo.fimInstante})
          OR
          (f.origem = 'AGENDAMENTO'
            AND f.data_vencimento >= ${periodo.dataInicio}::date AND f.data_vencimento <= ${periodo.dataFim}::date)
        )
      GROUP BY 1, 2
    `;
    const porMetodo = new Map<string, { quantidade: number; recebido: number; aReceber: number }>();
    for (const metodo of strategy.metodosPagamento) {
      porMetodo.set(metodo, { quantidade: 0, recebido: 0, aReceber: 0 });
    }
    for (const linha of metodosAgrupados) {
      const chave = linha.metodo ?? METODO_NAO_INFORMADO;
      const atual = porMetodo.get(chave) ?? { quantidade: 0, recebido: 0, aReceber: 0 };
      atual.quantidade += n(linha.qtd);
      if (linha.status === "PAGO") atual.recebido += n(linha.valor);
      else atual.aReceber += n(linha.valor);
      porMetodo.set(chave, atual);
    }
    const totalMetodos = [...porMetodo.values()].reduce((acc, item) => acc + item.recebido + item.aReceber, 0);
    const permitidos = new Set<string>(strategy.metodosPagamento);
    const metodosPagamento = [...porMetodo.entries()]
      .map(([metodo, item]) => {
        const totalCentavos = item.recebido + item.aReceber;
        return {
          metodo: metodo as MetodoPagamento | typeof METODO_NAO_INFORMADO,
          permitidoNoPais: permitidos.has(metodo),
          quantidade: item.quantidade,
          totalCentavos,
          recebidoCentavos: item.recebido,
          aReceberCentavos: item.aReceber,
          totalFormatado: strategy.formatarMoeda(totalCentavos),
          participacaoPercentual: percentual(totalCentavos, totalMetodos),
        };
      })
      .sort((a, b) => b.totalCentavos - a.totalCentavos || a.metodo.localeCompare(b.metodo));

    // --- Taxa de retorno de clientes ---
    // Visita = venda concluída com cliente OU agendamento concluído que não foi faturado em venda concluída
    const retorno = await this.prisma.$queryRaw<Array<{ atendidos: number; recorrentes: number; multiplas: number }>>`
      WITH visitas AS (
        SELECT v.cliente_id, v.concluida_em AS em
        FROM vendas v
        WHERE v.empresa_id = ${empresaId}::uuid
          AND v.status = 'CONCLUIDA'
          AND v.cliente_id IS NOT NULL
          AND v.concluida_em IS NOT NULL
        UNION ALL
        SELECT a.cliente_id, a.concluido_em AS em
        FROM agendamentos a
        WHERE a.empresa_id = ${empresaId}::uuid
          AND a.status = 'CONCLUIDO'
          AND a.concluido_em IS NOT NULL
          AND NOT EXISTS (
            SELECT 1
            FROM venda_itens i
            JOIN vendas vv ON vv.empresa_id = i.empresa_id AND vv.id = i.venda_id
            WHERE i.empresa_id = a.empresa_id
              AND i.agendamento_id = a.id
              AND vv.status = 'CONCLUIDA'
          )
      ),
      no_periodo AS (
        SELECT cliente_id, COUNT(*) AS visitas
        FROM visitas
        WHERE em >= ${periodo.inicioInstante} AND em <= ${periodo.fimInstante}
        GROUP BY cliente_id
      )
      SELECT COUNT(*)::int AS atendidos,
             (COUNT(*) FILTER (
               WHERE EXISTS (SELECT 1 FROM visitas x WHERE x.cliente_id = p.cliente_id AND x.em < ${periodo.inicioInstante})
             ))::int AS recorrentes,
             (COUNT(*) FILTER (WHERE p.visitas >= 2))::int AS multiplas
      FROM no_periodo p
    `;
    const atendidos = n(retorno[0]?.atendidos);
    const recorrentes = n(retorno[0]?.recorrentes);
    const multiplas = n(retorno[0]?.multiplas);

    return {
      periodo: { dataInicio: periodo.dataInicio, dataFim: periodo.dataFim, fusoHorario: ctx.fusoHorario },
      moeda: strategy.moeda,
      criterio: query.criterio,
      topProdutos,
      topServicos,
      metodosPagamento,
      clientes: {
        atendidos,
        recorrentes,
        novos: atendidos - recorrentes,
        comMaisDeUmaVisitaNoPeriodo: multiplas,
        taxaRetornoPercentual: percentual(recorrentes, atendidos),
        taxaRecompraNoPeriodoPercentual: percentual(multiplas, atendidos),
      },
    };
  }
}
