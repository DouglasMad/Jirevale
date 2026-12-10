import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  MetodoPagamento,
  OrigemLancamento,
  PapelUsuario,
  StatusLancamento,
  StatusVenda,
  TipoItemVenda,
  TipoLancamento,
} from "../../generated/prisma/enums.js";
import { ConflictError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import { montarPeriodo, resolverPeriodo, type PeriodoResolvido } from "../../shared/utils/periodo.js";
import {
  dataCivilDeDate,
  dataCivilParaDate,
  fimDoDiaNoFuso,
  formatarDataCivil,
  hojeNoFuso,
  horarioLocalNoFuso,
  instanteNoFuso,
  parseDataCivil,
} from "../../shared/utils/timezone.js";
import type {
  ComissoesPagarInput,
  ComissoesQuery,
  FechamentoCaixaQuery,
  LancamentoCreateInput,
  LancamentoListQuery,
  LancamentoPagarInput,
  LancamentoUpdateInput,
} from "./financeiro.schema.js";

type Db = PrismaClient | Prisma.TransactionClient;

/** Categoria financeira dos pagamentos de comissão. */
export const CATEGORIA_COMISSOES = "COMISSOES";

/** Tolerância para relógios dessincronizados ao validar `dataPagamento` no futuro. */
const TOLERANCIA_FUTURO_MS = 5 * 60_000;

const OPCOES_TRANSACAO = { timeout: 15_000, maxWait: 10_000 } as const;

/** Rótulo usado no fechamento de caixa para lançamentos pagos sem método informado. */
export const METODO_NAO_INFORMADO = "NAO_INFORMADO";

const INCLUDE_LANCAMENTO = {
  venda: { select: { id: true, numero: true, status: true } },
  profissional: { select: { id: true, nome: true } },
  agendamento: { select: { id: true, inicio: true, status: true } },
} satisfies Prisma.FinanceiroLancamentoInclude;

type LancamentoCompleto = Prisma.FinanceiroLancamentoGetPayload<{ include: typeof INCLUDE_LANCAMENTO }>;

type CampoEditavel = keyof LancamentoUpdateInput;

// =============================================================================
// DTOs
// =============================================================================

export interface LancamentoDTO {
  id: string;
  tipo: TipoLancamento;
  status: StatusLancamento;
  origem: OrigemLancamento;
  descricao: string;
  categoria: string | null;
  valorCentavos: number;
  valorFormatado: string;
  metodoPagamento: MetodoPagamento | null;
  dataVencimento: string;
  dataPagamento: Date | null;
  /** PENDENTE com vencimento anterior a hoje (fuso da empresa) */
  vencido: boolean;
  venda: { id: string; numero: number; status: StatusVenda } | null;
  profissional: { id: string; nome: string } | null;
  agendamento: { id: string; inicio: Date; status: string } | null;
  observacoes: string | null;
  /** Campos que podem ser alterados via PATCH /financeiro/:id no estado atual */
  camposEditaveis: CampoEditavel[];
  createdAt: Date;
  updatedAt: Date;
}

interface TotaisStatus {
  pagoCentavos: number;
  pendenteCentavos: number;
  canceladoCentavos: number;
  quantidade: number;
}

export interface LancamentoListResponse extends Paginado<LancamentoDTO> {
  totais: {
    receitas: TotaisStatus;
    despesas: TotaisStatus;
    /** Receitas pagas − despesas pagas */
    saldoRealizadoCentavos: number;
    /** (Receitas pagas + pendentes) − (despesas pagas + pendentes) */
    saldoPrevistoCentavos: number;
    saldoRealizadoFormatado: string;
    saldoPrevistoFormatado: string;
  };
}

export type RemocaoLancamentoResponse =
  | { acao: "REMOVIDO" }
  | {
      acao: "CANCELADO";
      lancamento: LancamentoDTO;
      /** Comissão: itens que voltaram a ficar pendentes de pagamento */
      itensComissaoReabertos: number;
      /** Comissão: descontos de vendas canceladas que voltaram a ficar pendentes */
      descontosComissaoReabertos: number;
    };

export interface LinhaMetodoCaixa {
  metodo: MetodoPagamento | typeof METODO_NAO_INFORMADO;
  /** false = método fora da lista do país (lançamento antigo/importado) ou não informado */
  permitidoNoPais: boolean;
  entradasCentavos: number;
  saidasCentavos: number;
  saldoCentavos: number;
  qtdEntradas: number;
  qtdSaidas: number;
  entradasFormatado: string;
  saidasFormatado: string;
  saldoFormatado: string;
}

export interface FechamentoCaixaResponse {
  data: string;
  fusoHorario: string;
  moeda: string;
  /** true = o dia ainda não terminou no fuso da empresa */
  diaEmAndamento: boolean;
  intervalo: { inicio: Date; fim: Date };
  metodos: LinhaMetodoCaixa[];
  porOrigem: {
    entradas: Array<{ origem: OrigemLancamento; valorCentavos: number; quantidade: number }>;
    saidas: Array<{ origem: OrigemLancamento; valorCentavos: number; quantidade: number }>;
  };
  totais: {
    entradasCentavos: number;
    saidasCentavos: number;
    saldoLiquidoCentavos: number;
    qtdLancamentos: number;
    entradasFormatado: string;
    saidasFormatado: string;
    saldoLiquidoFormatado: string;
  };
  vendas: { concluidas: number; totalConcluidasCentavos: number; canceladas: number };
  pendentesNoDia: { aReceberCentavos: number; aPagarCentavos: number; qtdAReceber: number; qtdAPagar: number };
}

interface ComissaoTipoDTO {
  itens: number;
  quantidade: number;
  vendidoCentavos: number;
  comissaoCentavos: number;
}

export interface ComissaoProfissionalDTO {
  profissional: { id: string; nome: string; papel: PapelUsuario; ativo: boolean };
  servicos: ComissaoTipoDTO;
  produtos: ComissaoTipoDTO;
  /** Comissão gerada pelas vendas concluídas no período */
  comissaoApuradaCentavos: number;
  /** Parte da comissão apurada já paga */
  comissaoPagaCentavos: number;
  /** Parte da comissão apurada ainda não paga */
  comissaoPendenteCentavos: number;
  /** Comissões já pagas de vendas canceladas depois do pagamento (qualquer período), a descontar */
  descontosVendasCanceladasCentavos: number;
  /** pendente − descontos (negativo = crédito da empresa a descontar nos próximos pagamentos) */
  saldoAPagarCentavos: number;
  comissaoApuradaFormatado: string;
  comissaoPagaFormatado: string;
  comissaoPendenteFormatado: string;
  descontosVendasCanceladasFormatado: string;
  saldoAPagarFormatado: string;
  pagamentosNoPeriodo: Array<{
    lancamentoId: string;
    descricao: string;
    valorCentavos: number;
    metodoPagamento: MetodoPagamento | null;
    dataPagamento: Date | null;
  }>;
}

export interface ComissoesResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  totais: {
    apuradaCentavos: number;
    pagaCentavos: number;
    pendenteCentavos: number;
    descontosCentavos: number;
    saldoAPagarCentavos: number;
    apuradaFormatado: string;
    pagaFormatado: string;
    pendenteFormatado: string;
    saldoAPagarFormatado: string;
  };
  profissionais: ComissaoProfissionalDTO[];
}

export interface ComissoesPagasResponse {
  lancamento: LancamentoDTO;
  profissional: { id: string; nome: string };
  periodo: { dataInicio: string | null; dataFim: string };
  itensPagos: number;
  vendas: number[];
  comissaoBrutaCentavos: number;
  descontosCentavos: number;
  vendasCanceladasDescontadas: number[];
  valorPagoCentavos: number;
  valorPagoFormatado: string;
}

interface ContextoFinanceiro {
  empresaId: string;
  fusoHorario: string;
  strategy: CountryStrategy;
}

// =============================================================================
// Funções auxiliares
// =============================================================================

/** Campos que o PATCH aceita conforme origem e status do lançamento. */
export function camposEditaveis(lancamento: { origem: OrigemLancamento; status: StatusLancamento }): CampoEditavel[] {
  if (lancamento.status === StatusLancamento.CANCELADO) {
    return [];
  }
  if (lancamento.origem === OrigemLancamento.MANUAL) {
    return lancamento.status === StatusLancamento.PENDENTE
      ? ["descricao", "categoria", "valorCentavos", "metodoPagamento", "dataVencimento", "observacoes"]
      : // Pago: valor e método já compõem o caixa; para corrigir, cancele e lance novamente
        ["descricao", "categoria", "dataVencimento", "observacoes"];
  }
  // Lançamentos automáticos (venda, agendamento, comissão, estorno): valores pertencem à operação de origem
  return lancamento.status === StatusLancamento.PENDENTE
    ? ["categoria", "dataVencimento", "observacoes"]
    : ["categoria", "observacoes"];
}

export function toLancamentoDTO(lancamento: LancamentoCompleto, ctx: ContextoFinanceiro, hojeTexto: string): LancamentoDTO {
  const dataVencimento = formatarDataCivil(dataCivilDeDate(lancamento.dataVencimento));
  return {
    id: lancamento.id,
    tipo: lancamento.tipo,
    status: lancamento.status,
    origem: lancamento.origem,
    descricao: lancamento.descricao,
    categoria: lancamento.categoria,
    valorCentavos: lancamento.valorCentavos,
    valorFormatado: ctx.strategy.formatarMoeda(lancamento.valorCentavos),
    metodoPagamento: lancamento.metodoPagamento,
    dataVencimento,
    dataPagamento: lancamento.dataPagamento,
    vencido: lancamento.status === StatusLancamento.PENDENTE && dataVencimento < hojeTexto,
    venda: lancamento.venda,
    profissional: lancamento.profissional,
    agendamento: lancamento.agendamento,
    observacoes: lancamento.observacoes,
    camposEditaveis: camposEditaveis(lancamento),
    createdAt: lancamento.createdAt,
    updatedAt: lancamento.updatedAt,
  };
}

function totaisVazios(): TotaisStatus {
  return { pagoCentavos: 0, pendenteCentavos: 0, canceladoCentavos: 0, quantidade: 0 };
}

function tipoComissaoVazio(): ComissaoTipoDTO {
  return { itens: 0, quantidade: 0, vendidoCentavos: 0, comissaoCentavos: 0 };
}

/** "AAAA-MM-DD" → "DD/MM/AAAA" (mesmo formato em pt-BR e pt-PT). */
function dataParaExibicao(texto: string): string {
  const [ano, mes, dia] = texto.split("-");
  return `${dia}/${mes}/${ano}`;
}

function anexarObservacao(atual: string | null, nova: string): string {
  return atual ? `${atual}\n${nova}` : nova;
}

// =============================================================================
// Serviço
// =============================================================================

export class FinanceiroService {
  constructor(private readonly prisma: PrismaClient) {}

  private async contexto(empresaId: string, db: Db = this.prisma): Promise<ContextoFinanceiro> {
    const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { id: true, pais: true, fusoHorario: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { empresaId: empresa.id, fusoHorario: empresa.fusoHorario, strategy: CountryFactory.get(empresa.pais) };
  }

  private hojeTexto(ctx: ContextoFinanceiro): string {
    return formatarDataCivil(hojeNoFuso(ctx.fusoHorario));
  }

  private async buscarCompleto(db: Db, empresaId: string, id: string): Promise<LancamentoCompleto> {
    const lancamento = await db.financeiroLancamento.findUnique({
      where: { empresaId_id: { empresaId, id } },
      include: INCLUDE_LANCAMENTO,
    });
    if (!lancamento) {
      throw new NotFoundError("Lançamento não encontrado");
    }
    return lancamento;
  }

  /** Valida o método de pagamento contra a lista do país da empresa (Strategy). */
  private validarMetodo(ctx: ContextoFinanceiro, metodo: MetodoPagamento | null | undefined, campo = "metodoPagamento"): void {
    if (metodo && !ctx.strategy.isMetodoPagamentoPermitido(metodo)) {
      throw new ValidationError([
        {
          campo,
          mensagem: `Método ${metodo} não é aceito em ${ctx.strategy.nomePais}. Use: ${ctx.strategy.metodosPagamento.join(", ")}`,
        },
      ]);
    }
  }

  private validarDataPagamento(dataPagamento: Date, agora: Date, campo = "dataPagamento"): void {
    if (dataPagamento.getTime() > agora.getTime() + TOLERANCIA_FUTURO_MS) {
      throw new ValidationError([{ campo, mensagem: "dataPagamento não pode estar no futuro" }]);
    }
  }

  // ---------------------------------------------------------------------------
  // CRUD de lançamentos
  // ---------------------------------------------------------------------------

  async listar(empresaId: string, filtros: LancamentoListQuery): Promise<LancamentoListResponse> {
    const ctx = await this.contexto(empresaId);
    const hojeTexto = this.hojeTexto(ctx);
    const hojeDate = dataCivilParaDate(hojeTexto);

    const condicoes: Prisma.FinanceiroLancamentoWhereInput[] = [{ empresaId }];
    if (filtros.tipo) condicoes.push({ tipo: filtros.tipo });
    if (filtros.status) condicoes.push({ status: filtros.status });
    if (filtros.origem) condicoes.push({ origem: filtros.origem });
    if (filtros.categoria) condicoes.push({ categoria: { equals: filtros.categoria, mode: "insensitive" } });
    if (filtros.metodoPagamento) condicoes.push({ metodoPagamento: filtros.metodoPagamento });
    if (filtros.profissionalId) condicoes.push({ profissionalId: filtros.profissionalId });
    if (filtros.vendaId) condicoes.push({ vendaId: filtros.vendaId });
    if (filtros.busca) condicoes.push({ descricao: { contains: filtros.busca, mode: "insensitive" } });

    if (filtros.dataInicio || filtros.dataFim) {
      if (filtros.campoData === "vencimento") {
        condicoes.push({
          dataVencimento: {
            ...(filtros.dataInicio ? { gte: dataCivilParaDate(filtros.dataInicio) } : {}),
            ...(filtros.dataFim ? { lte: dataCivilParaDate(filtros.dataFim) } : {}),
          },
        });
      } else {
        condicoes.push({
          dataPagamento: {
            ...(filtros.dataInicio ? { gte: instanteNoFuso(parseDataCivil(filtros.dataInicio), ctx.fusoHorario) } : {}),
            ...(filtros.dataFim ? { lte: fimDoDiaNoFuso(parseDataCivil(filtros.dataFim), ctx.fusoHorario) } : {}),
          },
        });
      }
    }

    if (filtros.vencidos === true) {
      condicoes.push({ status: StatusLancamento.PENDENTE, dataVencimento: { lt: hojeDate } });
    } else if (filtros.vencidos === false) {
      condicoes.push({ OR: [{ status: { not: StatusLancamento.PENDENTE } }, { dataVencimento: { gte: hojeDate } }] });
    }

    const where: Prisma.FinanceiroLancamentoWhereInput = { AND: condicoes };
    const orderBy: Prisma.FinanceiroLancamentoOrderByWithRelationInput[] =
      filtros.campoData === "pagamento"
        ? [{ dataPagamento: { sort: filtros.ordem, nulls: "last" } }, { createdAt: filtros.ordem }]
        : [{ dataVencimento: filtros.ordem }, { createdAt: filtros.ordem }];

    const total = await this.prisma.financeiroLancamento.count({ where });
    const lancamentos = await this.prisma.financeiroLancamento.findMany({
      where,
      include: INCLUDE_LANCAMENTO,
      orderBy,
      ...skipTake(filtros),
    });
    const grupos = await this.prisma.financeiroLancamento.groupBy({
      by: ["tipo", "status"],
      where,
      _sum: { valorCentavos: true },
      _count: { _all: true },
    });

    const receitas = totaisVazios();
    const despesas = totaisVazios();
    for (const grupo of grupos) {
      const alvo = grupo.tipo === TipoLancamento.RECEITA ? receitas : despesas;
      const valor = grupo._sum.valorCentavos ?? 0;
      alvo.quantidade += grupo._count._all;
      if (grupo.status === StatusLancamento.PAGO) alvo.pagoCentavos += valor;
      else if (grupo.status === StatusLancamento.PENDENTE) alvo.pendenteCentavos += valor;
      else alvo.canceladoCentavos += valor;
    }
    const saldoRealizadoCentavos = receitas.pagoCentavos - despesas.pagoCentavos;
    const saldoPrevistoCentavos =
      receitas.pagoCentavos + receitas.pendenteCentavos - (despesas.pagoCentavos + despesas.pendenteCentavos);

    return {
      ...paginar(
        lancamentos.map((lancamento) => toLancamentoDTO(lancamento, ctx, hojeTexto)),
        total,
        filtros,
      ),
      totais: {
        receitas,
        despesas,
        saldoRealizadoCentavos,
        saldoPrevistoCentavos,
        saldoRealizadoFormatado: ctx.strategy.formatarMoeda(saldoRealizadoCentavos),
        saldoPrevistoFormatado: ctx.strategy.formatarMoeda(saldoPrevistoCentavos),
      },
    };
  }

  async obter(empresaId: string, id: string): Promise<LancamentoDTO> {
    const ctx = await this.contexto(empresaId);
    const lancamento = await this.buscarCompleto(this.prisma, empresaId, id);
    return toLancamentoDTO(lancamento, ctx, this.hojeTexto(ctx));
  }

  /** Lançamento manual (origem MANUAL). Lançamentos automáticos nascem nos módulos de origem. */
  async criar(empresaId: string, input: LancamentoCreateInput): Promise<LancamentoDTO> {
    const ctx = await this.contexto(empresaId);
    const agora = new Date();
    const hojeTexto = this.hojeTexto(ctx);

    this.validarMetodo(ctx, input.metodoPagamento);
    const dataPagamento = input.pago ? (input.dataPagamento ?? agora) : null;
    if (dataPagamento) {
      this.validarDataPagamento(dataPagamento, agora);
    }

    const criado = await this.prisma.financeiroLancamento.create({
      data: {
        empresaId,
        tipo: input.tipo,
        status: input.pago ? StatusLancamento.PAGO : StatusLancamento.PENDENTE,
        origem: OrigemLancamento.MANUAL,
        descricao: input.descricao,
        categoria: input.categoria ?? null,
        valorCentavos: input.valorCentavos,
        metodoPagamento: input.metodoPagamento ?? null,
        dataVencimento: dataCivilParaDate(input.dataVencimento ?? hojeTexto),
        dataPagamento,
        observacoes: input.observacoes ?? null,
      },
      include: INCLUDE_LANCAMENTO,
    });
    return toLancamentoDTO(criado, ctx, hojeTexto);
  }

  /**
   * Edição com regras por origem/status (ver `camposEditaveis`). A gravação é
   * condicionada ao status lido, para não sobrescrever um pagamento concorrente.
   */
  async atualizar(empresaId: string, id: string, input: LancamentoUpdateInput): Promise<LancamentoDTO> {
    const ctx = await this.contexto(empresaId);
    const atual = await this.buscarCompleto(this.prisma, empresaId, id);

    if (atual.status === StatusLancamento.CANCELADO) {
      throw new ConflictError("Lançamento cancelado não pode ser alterado");
    }

    const permitidos = new Set(camposEditaveis(atual));
    const informados = (Object.keys(input) as CampoEditavel[]).filter((campo) => input[campo] !== undefined);
    const bloqueados = informados.filter((campo) => !permitidos.has(campo));
    if (bloqueados.length > 0) {
      const motivo =
        atual.origem !== OrigemLancamento.MANUAL
          ? `lançamento automático (origem ${atual.origem}) só permite alterar: ${[...permitidos].join(", ")}`
          : `lançamento já pago só permite alterar: ${[...permitidos].join(", ")}; para corrigir valor ou método, cancele e lance novamente`;
      throw new ConflictError(`Campos não editáveis: ${bloqueados.join(", ")} — ${motivo}`, { camposBloqueados: bloqueados });
    }

    this.validarMetodo(ctx, input.metodoPagamento);

    const data: Prisma.FinanceiroLancamentoUpdateManyMutationInput = {};
    if (input.descricao !== undefined) data.descricao = input.descricao;
    if (input.categoria !== undefined) data.categoria = input.categoria;
    if (input.valorCentavos !== undefined) data.valorCentavos = input.valorCentavos;
    if (input.metodoPagamento !== undefined) data.metodoPagamento = input.metodoPagamento;
    if (input.dataVencimento !== undefined) data.dataVencimento = dataCivilParaDate(input.dataVencimento);
    if (input.observacoes !== undefined) data.observacoes = input.observacoes;

    const { count } = await this.prisma.financeiroLancamento.updateMany({
      where: { empresaId, id, status: atual.status },
      data,
    });
    if (count === 0) {
      throw new ConflictError("O lançamento foi alterado por outra operação; recarregue e tente novamente");
    }

    const atualizado = await this.buscarCompleto(this.prisma, empresaId, id);
    return toLancamentoDTO(atualizado, ctx, this.hojeTexto(ctx));
  }

  /**
   * DELETE /financeiro/:id
   * - MANUAL pendente: excluído de fato;
   * - MANUAL pago, AGENDAMENTO e COMISSAO: cancelado (mantém o histórico de caixa);
   *   cancelar um pagamento de comissão devolve os itens à situação "pendente";
   * - VENDA e ESTORNO: pertencem à venda — cancele a venda em POST /vendas/:id/cancelar.
   */
  async remover(empresaId: string, id: string): Promise<RemocaoLancamentoResponse> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.contexto(empresaId, tx);
      const atual = await this.buscarCompleto(tx, empresaId, id);

      if (atual.status === StatusLancamento.CANCELADO) {
        throw new ConflictError("Lançamento já está cancelado");
      }
      if (atual.origem === OrigemLancamento.VENDA || atual.origem === OrigemLancamento.ESTORNO) {
        const referencia = atual.venda ? ` #${atual.venda.numero}` : "";
        throw new ConflictError(
          `Lançamento gerado pela venda${referencia}: para desfazê-lo, cancele a venda (POST /vendas/:id/cancelar)`,
        );
      }

      if (atual.origem === OrigemLancamento.MANUAL && atual.status === StatusLancamento.PENDENTE) {
        const { count } = await tx.financeiroLancamento.deleteMany({
          where: { empresaId, id, status: StatusLancamento.PENDENTE },
        });
        if (count === 0) {
          throw new ConflictError("O lançamento foi alterado por outra operação; recarregue e tente novamente");
        }
        return { acao: "REMOVIDO" as const };
      }

      const agora = new Date();
      const { count } = await tx.financeiroLancamento.updateMany({
        where: { empresaId, id, status: atual.status },
        data: {
          status: StatusLancamento.CANCELADO,
          observacoes: anexarObservacao(atual.observacoes, `Cancelado em ${agora.toISOString()}`),
        },
      });
      if (count === 0) {
        throw new ConflictError("O lançamento foi alterado por outra operação; recarregue e tente novamente");
      }

      let itensComissaoReabertos = 0;
      let descontosComissaoReabertos = 0;
      if (atual.origem === OrigemLancamento.COMISSAO) {
        const reabertos = await tx.vendaItem.updateMany({
          where: { empresaId, comissaoLancamentoId: id },
          data: { comissaoLancamentoId: null },
        });
        itensComissaoReabertos = reabertos.count;
        const descontos = await tx.vendaItem.updateMany({
          where: { empresaId, comissaoDescontoLancamentoId: id },
          data: { comissaoDescontoLancamentoId: null },
        });
        descontosComissaoReabertos = descontos.count;
      }

      const cancelado = await this.buscarCompleto(tx, empresaId, id);
      return {
        acao: "CANCELADO" as const,
        lancamento: toLancamentoDTO(cancelado, ctx, formatarDataCivil(hojeNoFuso(ctx.fusoHorario, agora))),
        itensComissaoReabertos,
        descontosComissaoReabertos,
      };
    }, OPCOES_TRANSACAO);
  }

  /** PATCH /financeiro/:id/pagar — baixa de um lançamento PENDENTE. */
  async pagar(empresaId: string, id: string, input: LancamentoPagarInput): Promise<LancamentoDTO> {
    const ctx = await this.contexto(empresaId);
    const agora = new Date();
    const atual = await this.buscarCompleto(this.prisma, empresaId, id);

    if (atual.status === StatusLancamento.PAGO) {
      throw new ConflictError("Lançamento já está pago");
    }
    if (atual.status === StatusLancamento.CANCELADO) {
      throw new ConflictError("Lançamento cancelado não pode ser pago");
    }

    const metodo = input.metodoPagamento ?? atual.metodoPagamento;
    if (!metodo) {
      throw new ValidationError([{ campo: "metodoPagamento", mensagem: "Informe o método de pagamento" }]);
    }
    this.validarMetodo(ctx, metodo);

    const dataPagamento = input.dataPagamento ?? agora;
    this.validarDataPagamento(dataPagamento, agora);

    const { count } = await this.prisma.financeiroLancamento.updateMany({
      where: { empresaId, id, status: StatusLancamento.PENDENTE },
      data: {
        status: StatusLancamento.PAGO,
        metodoPagamento: metodo,
        dataPagamento,
        ...(input.observacoes ? { observacoes: anexarObservacao(atual.observacoes, input.observacoes) } : {}),
      },
    });
    if (count === 0) {
      throw new ConflictError("O lançamento foi alterado por outra operação; recarregue e tente novamente");
    }

    const pago = await this.buscarCompleto(this.prisma, empresaId, id);
    return toLancamentoDTO(pago, ctx, this.hojeTexto(ctx));
  }

  // ---------------------------------------------------------------------------
  // Fechamento de caixa
  // ---------------------------------------------------------------------------

  /**
   * Regime de caixa: lançamentos PAGOS cuja `dataPagamento` cai no dia civil
   * informado (fuso da empresa), agrupados por método de pagamento. Todos os
   * métodos aceitos no país aparecem (zerados quando sem movimento).
   */
  async fechamentoCaixa(empresaId: string, query: FechamentoCaixaQuery): Promise<FechamentoCaixaResponse> {
    const ctx = await this.contexto(empresaId);
    const agora = new Date();
    const hoje = hojeNoFuso(ctx.fusoHorario, agora);
    const dia = query.data ? parseDataCivil(query.data) : hoje;
    const periodo = montarPeriodo(dia, dia, ctx.fusoHorario);
    const { strategy } = ctx;

    const grupos = await this.prisma.financeiroLancamento.groupBy({
      by: ["tipo", "metodoPagamento", "origem"],
      where: {
        empresaId,
        status: StatusLancamento.PAGO,
        dataPagamento: { gte: periodo.inicioInstante, lte: periodo.fimInstante },
      },
      _sum: { valorCentavos: true },
      _count: { _all: true },
    });

    type Acumulado = { entradas: number; saidas: number; qtdEntradas: number; qtdSaidas: number };
    const porMetodo = new Map<string, Acumulado>();
    for (const metodo of strategy.metodosPagamento) {
      porMetodo.set(metodo, { entradas: 0, saidas: 0, qtdEntradas: 0, qtdSaidas: 0 });
    }
    const entradasPorOrigem = new Map<OrigemLancamento, { valorCentavos: number; quantidade: number }>();
    const saidasPorOrigem = new Map<OrigemLancamento, { valorCentavos: number; quantidade: number }>();

    for (const grupo of grupos) {
      const chave = grupo.metodoPagamento ?? METODO_NAO_INFORMADO;
      const acumulado = porMetodo.get(chave) ?? { entradas: 0, saidas: 0, qtdEntradas: 0, qtdSaidas: 0 };
      const valor = grupo._sum.valorCentavos ?? 0;
      const quantidade = grupo._count._all;
      const origens = grupo.tipo === TipoLancamento.RECEITA ? entradasPorOrigem : saidasPorOrigem;
      if (grupo.tipo === TipoLancamento.RECEITA) {
        acumulado.entradas += valor;
        acumulado.qtdEntradas += quantidade;
      } else {
        acumulado.saidas += valor;
        acumulado.qtdSaidas += quantidade;
      }
      porMetodo.set(chave, acumulado);
      const origem = origens.get(grupo.origem) ?? { valorCentavos: 0, quantidade: 0 };
      origem.valorCentavos += valor;
      origem.quantidade += quantidade;
      origens.set(grupo.origem, origem);
    }

    const ordemPais = new Map<string, number>(strategy.metodosPagamento.map((metodo, indice) => [metodo, indice]));
    const metodos: LinhaMetodoCaixa[] = [...porMetodo.entries()]
      .map(([metodo, valores]) => {
        const saldo = valores.entradas - valores.saidas;
        return {
          metodo: metodo as MetodoPagamento | typeof METODO_NAO_INFORMADO,
          permitidoNoPais: ordemPais.has(metodo),
          entradasCentavos: valores.entradas,
          saidasCentavos: valores.saidas,
          saldoCentavos: saldo,
          qtdEntradas: valores.qtdEntradas,
          qtdSaidas: valores.qtdSaidas,
          entradasFormatado: strategy.formatarMoeda(valores.entradas),
          saidasFormatado: strategy.formatarMoeda(valores.saidas),
          saldoFormatado: strategy.formatarMoeda(saldo),
        };
      })
      .sort((a, b) => (ordemPais.get(a.metodo) ?? 1000) - (ordemPais.get(b.metodo) ?? 1000) || a.metodo.localeCompare(b.metodo));

    const entradasCentavos = metodos.reduce((acc, linha) => acc + linha.entradasCentavos, 0);
    const saidasCentavos = metodos.reduce((acc, linha) => acc + linha.saidasCentavos, 0);
    const qtdLancamentos = metodos.reduce((acc, linha) => acc + linha.qtdEntradas + linha.qtdSaidas, 0);
    const saldoLiquidoCentavos = entradasCentavos - saidasCentavos;

    const vendasConcluidas = await this.prisma.venda.aggregate({
      where: { empresaId, status: StatusVenda.CONCLUIDA, concluidaEm: { gte: periodo.inicioInstante, lte: periodo.fimInstante } },
      _sum: { totalCentavos: true },
      _count: { _all: true },
    });
    const vendasCanceladas = await this.prisma.venda.count({
      where: { empresaId, status: StatusVenda.CANCELADA, canceladaEm: { gte: periodo.inicioInstante, lte: periodo.fimInstante } },
    });
    const pendentes = await this.prisma.financeiroLancamento.groupBy({
      by: ["tipo"],
      where: { empresaId, status: StatusLancamento.PENDENTE, dataVencimento: periodo.inicioDate },
      _sum: { valorCentavos: true },
      _count: { _all: true },
    });
    const pendenteReceita = pendentes.find((grupo) => grupo.tipo === TipoLancamento.RECEITA);
    const pendenteDespesa = pendentes.find((grupo) => grupo.tipo === TipoLancamento.DESPESA);

    const paraLista = (mapa: Map<OrigemLancamento, { valorCentavos: number; quantidade: number }>) =>
      [...mapa.entries()]
        .map(([origem, valores]) => ({ origem, ...valores }))
        .sort((a, b) => b.valorCentavos - a.valorCentavos);

    return {
      data: periodo.dataInicio,
      fusoHorario: ctx.fusoHorario,
      moeda: strategy.moeda,
      diaEmAndamento: periodo.dataInicio === formatarDataCivil(hoje),
      intervalo: { inicio: periodo.inicioInstante, fim: periodo.fimInstante },
      metodos,
      porOrigem: { entradas: paraLista(entradasPorOrigem), saidas: paraLista(saidasPorOrigem) },
      totais: {
        entradasCentavos,
        saidasCentavos,
        saldoLiquidoCentavos,
        qtdLancamentos,
        entradasFormatado: strategy.formatarMoeda(entradasCentavos),
        saidasFormatado: strategy.formatarMoeda(saidasCentavos),
        saldoLiquidoFormatado: strategy.formatarMoeda(saldoLiquidoCentavos),
      },
      vendas: {
        concluidas: vendasConcluidas._count._all,
        totalConcluidasCentavos: vendasConcluidas._sum.totalCentavos ?? 0,
        canceladas: vendasCanceladas,
      },
      pendentesNoDia: {
        aReceberCentavos: pendenteReceita?._sum.valorCentavos ?? 0,
        aPagarCentavos: pendenteDespesa?._sum.valorCentavos ?? 0,
        qtdAReceber: pendenteReceita?._count._all ?? 0,
        qtdAPagar: pendenteDespesa?._count._all ?? 0,
      },
    };
  }

  // ---------------------------------------------------------------------------
  // Comissões
  // ---------------------------------------------------------------------------

  /**
   * Comissões por profissional no período (vendas CONCLUIDAS pela data de
   * conclusão), separando o que já foi pago do que está pendente.
   * PROFISSIONAL só enxerga a própria comissão.
   */
  async comissoes(
    empresaId: string,
    solicitante: { usuarioId: string; papel: PapelUsuario },
    filtros: ComissoesQuery,
  ): Promise<ComissoesResponse> {
    const ctx = await this.contexto(empresaId);
    const periodo = resolverPeriodo(ctx.fusoHorario, filtros.dataInicio, filtros.dataFim);
    const profissionalId =
      solicitante.papel === PapelUsuario.PROFISSIONAL ? solicitante.usuarioId : (filtros.profissionalId ?? undefined);
    const filtroProfissional = profissionalId ?? { not: null };
    const vendaNoPeriodo: Prisma.VendaWhereInput = {
      status: StatusVenda.CONCLUIDA,
      concluidaEm: { gte: periodo.inicioInstante, lte: periodo.fimInstante },
    };

    const apurados = await this.prisma.vendaItem.groupBy({
      by: ["profissionalId", "tipo"],
      where: { empresaId, profissionalId: filtroProfissional, venda: vendaNoPeriodo },
      _sum: { totalCentavos: true, comissaoCentavos: true, quantidade: true },
      _count: { _all: true },
    });
    const pendentes = await this.prisma.vendaItem.groupBy({
      by: ["profissionalId"],
      where: {
        empresaId,
        profissionalId: filtroProfissional,
        comissaoCentavos: { gt: 0 },
        comissaoLancamentoId: null,
        venda: vendaNoPeriodo,
      },
      _sum: { comissaoCentavos: true },
    });
    const descontos = await this.prisma.vendaItem.groupBy({
      by: ["profissionalId"],
      where: {
        empresaId,
        profissionalId: filtroProfissional,
        comissaoCentavos: { gt: 0 },
        comissaoLancamentoId: { not: null },
        comissaoDescontoLancamentoId: null,
        venda: { status: StatusVenda.CANCELADA },
      },
      _sum: { comissaoCentavos: true },
    });
    const pagamentos = await this.prisma.financeiroLancamento.findMany({
      where: {
        empresaId,
        origem: OrigemLancamento.COMISSAO,
        status: StatusLancamento.PAGO,
        profissionalId: filtroProfissional,
        dataPagamento: { gte: periodo.inicioInstante, lte: periodo.fimInstante },
      },
      select: { id: true, descricao: true, valorCentavos: true, metodoPagamento: true, dataPagamento: true, profissionalId: true },
      orderBy: { dataPagamento: "asc" },
    });

    const ids = new Set<string>();
    for (const grupo of [...apurados, ...pendentes, ...descontos]) {
      if (grupo.profissionalId) ids.add(grupo.profissionalId);
    }
    for (const pagamento of pagamentos) {
      if (pagamento.profissionalId) ids.add(pagamento.profissionalId);
    }
    const usuarios = await this.prisma.usuario.findMany({
      where: { empresaId, id: { in: [...ids] } },
      select: { id: true, nome: true, papel: true, ativo: true },
    });

    const { strategy } = ctx;
    const profissionais: ComissaoProfissionalDTO[] = usuarios.map((usuario) => {
      const servicos = tipoComissaoVazio();
      const produtos = tipoComissaoVazio();
      for (const grupo of apurados) {
        if (grupo.profissionalId !== usuario.id) continue;
        const alvo = grupo.tipo === TipoItemVenda.SERVICO ? servicos : produtos;
        alvo.itens += grupo._count._all;
        alvo.quantidade += grupo._sum.quantidade ?? 0;
        alvo.vendidoCentavos += grupo._sum.totalCentavos ?? 0;
        alvo.comissaoCentavos += grupo._sum.comissaoCentavos ?? 0;
      }
      const apurada = servicos.comissaoCentavos + produtos.comissaoCentavos;
      const pendente = pendentes.find((grupo) => grupo.profissionalId === usuario.id)?._sum.comissaoCentavos ?? 0;
      const desconto = descontos.find((grupo) => grupo.profissionalId === usuario.id)?._sum.comissaoCentavos ?? 0;
      const paga = apurada - pendente;
      const saldo = pendente - desconto;
      return {
        profissional: usuario,
        servicos,
        produtos,
        comissaoApuradaCentavos: apurada,
        comissaoPagaCentavos: paga,
        comissaoPendenteCentavos: pendente,
        descontosVendasCanceladasCentavos: desconto,
        saldoAPagarCentavos: saldo,
        comissaoApuradaFormatado: strategy.formatarMoeda(apurada),
        comissaoPagaFormatado: strategy.formatarMoeda(paga),
        comissaoPendenteFormatado: strategy.formatarMoeda(pendente),
        descontosVendasCanceladasFormatado: strategy.formatarMoeda(desconto),
        saldoAPagarFormatado: strategy.formatarMoeda(saldo),
        pagamentosNoPeriodo: pagamentos
          .filter((pagamento) => pagamento.profissionalId === usuario.id)
          .map((pagamento) => ({
            lancamentoId: pagamento.id,
            descricao: pagamento.descricao,
            valorCentavos: pagamento.valorCentavos,
            metodoPagamento: pagamento.metodoPagamento,
            dataPagamento: pagamento.dataPagamento,
          })),
      };
    });
    profissionais.sort(
      (a, b) =>
        b.saldoAPagarCentavos - a.saldoAPagarCentavos ||
        b.comissaoApuradaCentavos - a.comissaoApuradaCentavos ||
        a.profissional.nome.localeCompare(b.profissional.nome, "pt"),
    );

    const somar = (campo: keyof Pick<
      ComissaoProfissionalDTO,
      | "comissaoApuradaCentavos"
      | "comissaoPagaCentavos"
      | "comissaoPendenteCentavos"
      | "descontosVendasCanceladasCentavos"
      | "saldoAPagarCentavos"
    >): number => profissionais.reduce((acc, item) => acc + item[campo], 0);
    const apuradaCentavos = somar("comissaoApuradaCentavos");
    const pagaCentavos = somar("comissaoPagaCentavos");
    const pendenteCentavos = somar("comissaoPendenteCentavos");
    const descontosCentavos = somar("descontosVendasCanceladasCentavos");
    const saldoAPagarCentavos = somar("saldoAPagarCentavos");

    return {
      periodo: { dataInicio: periodo.dataInicio, dataFim: periodo.dataFim, fusoHorario: ctx.fusoHorario },
      totais: {
        apuradaCentavos,
        pagaCentavos,
        pendenteCentavos,
        descontosCentavos,
        saldoAPagarCentavos,
        apuradaFormatado: strategy.formatarMoeda(apuradaCentavos),
        pagaFormatado: strategy.formatarMoeda(pagaCentavos),
        pendenteFormatado: strategy.formatarMoeda(pendenteCentavos),
        saldoAPagarFormatado: strategy.formatarMoeda(saldoAPagarCentavos),
      },
      profissionais,
    };
  }

  /**
   * POST /financeiro/comissoes/pagar — em uma única transação:
   * 1. serializa pagamentos do mesmo profissional (advisory lock);
   * 2. reúne as comissões pendentes das vendas concluídas no período;
   * 3. desconta comissões já pagas de vendas canceladas depois do pagamento;
   * 4. cria a DESPESA (origem COMISSAO, PAGA) e vincula os itens a ela,
   *    impedindo que a mesma comissão seja paga duas vezes.
   */
  async pagarComissoes(empresaId: string, input: ComissoesPagarInput): Promise<ComissoesPagasResponse> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.contexto(empresaId, tx);
      const agora = new Date();
      this.validarMetodo(ctx, input.metodoPagamento);
      const dataPagamento = input.dataPagamento ?? agora;
      this.validarDataPagamento(dataPagamento, agora);

      const profissional = await tx.usuario.findUnique({
        where: { empresaId_id: { empresaId, id: input.profissionalId } },
        select: { id: true, nome: true },
      });
      if (!profissional) {
        throw new NotFoundError("Profissional não encontrado");
      }

      const hoje = hojeNoFuso(ctx.fusoHorario, agora);
      const dataFim = input.dataFim ?? formatarDataCivil(hoje);
      const dataInicio = input.dataInicio ?? null;
      if (dataInicio && dataInicio > dataFim) {
        throw new ValidationError([{ campo: "dataInicio", mensagem: "dataInicio deve ser igual ou anterior a dataFim" }]);
      }
      const periodo: Pick<PeriodoResolvido, "fimInstante"> & { inicioInstante: Date | null } = {
        inicioInstante: dataInicio ? instanteNoFuso(parseDataCivil(dataInicio), ctx.fusoHorario) : null,
        fimInstante: fimDoDiaNoFuso(parseDataCivil(dataFim), ctx.fusoHorario),
      };

      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`comissao:${empresaId}:${profissional.id}`}, 0))`;

      const pendentes = await tx.vendaItem.findMany({
        where: {
          empresaId,
          profissionalId: profissional.id,
          comissaoCentavos: { gt: 0 },
          comissaoLancamentoId: null,
          venda: {
            status: StatusVenda.CONCLUIDA,
            concluidaEm: { ...(periodo.inicioInstante ? { gte: periodo.inicioInstante } : {}), lte: periodo.fimInstante },
          },
        },
        select: { id: true, comissaoCentavos: true, venda: { select: { numero: true } } },
      });
      if (pendentes.length === 0) {
        throw new ConflictError("Não há comissões pendentes para este profissional no período");
      }
      const descontos = await tx.vendaItem.findMany({
        where: {
          empresaId,
          profissionalId: profissional.id,
          comissaoCentavos: { gt: 0 },
          comissaoLancamentoId: { not: null },
          comissaoDescontoLancamentoId: null,
          venda: { status: StatusVenda.CANCELADA },
        },
        select: { id: true, comissaoCentavos: true, venda: { select: { numero: true } } },
      });

      const comissaoBrutaCentavos = pendentes.reduce((acc, item) => acc + item.comissaoCentavos, 0);
      const descontosCentavos = descontos.reduce((acc, item) => acc + item.comissaoCentavos, 0);
      const valorPagoCentavos = comissaoBrutaCentavos - descontosCentavos;
      if (valorPagoCentavos <= 0) {
        throw new ConflictError(
          "As comissões já pagas de vendas canceladas superam as comissões pendentes; nada a pagar neste período",
          { comissaoBrutaCentavos, descontosCentavos },
        );
      }
      if (input.valorEsperadoCentavos !== undefined && input.valorEsperadoCentavos !== valorPagoCentavos) {
        throw new ConflictError("O valor das comissões mudou desde a consulta; confira e tente novamente", {
          valorEsperadoCentavos: input.valorEsperadoCentavos,
          valorApuradoCentavos: valorPagoCentavos,
        });
      }

      const vendas = [...new Set(pendentes.map((item) => item.venda.numero))].sort((a, b) => a - b);
      const vendasCanceladasDescontadas = [...new Set(descontos.map((item) => item.venda.numero))].sort((a, b) => a - b);
      const textoPeriodo = dataInicio
        ? `${dataParaExibicao(dataInicio)} a ${dataParaExibicao(dataFim)}`
        : `até ${dataParaExibicao(dataFim)}`;
      const resumo = [
        `${pendentes.length} item(ns) de ${vendas.length} venda(s): ${ctx.strategy.formatarMoeda(comissaoBrutaCentavos)}`,
        descontosCentavos > 0
          ? `Desconto de comissões de vendas canceladas (#${vendasCanceladasDescontadas.join(", #")}): ${ctx.strategy.formatarMoeda(descontosCentavos)}`
          : null,
        input.observacoes ?? null,
      ]
        .filter((linha): linha is string => linha !== null)
        .join("\n");

      const lancamento = await tx.financeiroLancamento.create({
        data: {
          empresaId,
          tipo: TipoLancamento.DESPESA,
          status: StatusLancamento.PAGO,
          origem: OrigemLancamento.COMISSAO,
          descricao: `Comissões — ${profissional.nome} (${textoPeriodo})`.slice(0, 200),
          categoria: CATEGORIA_COMISSOES,
          valorCentavos: valorPagoCentavos,
          metodoPagamento: input.metodoPagamento,
          dataVencimento: dataCivilParaDate(formatarDataCivil(horarioLocalNoFuso(dataPagamento, ctx.fusoHorario).data)),
          dataPagamento,
          profissionalId: profissional.id,
          observacoes: resumo,
        },
      });

      const pagos = await tx.vendaItem.updateMany({
        where: { empresaId, id: { in: pendentes.map((item) => item.id) }, comissaoLancamentoId: null },
        data: { comissaoLancamentoId: lancamento.id },
      });
      if (pagos.count !== pendentes.length) {
        throw new ConflictError("As comissões foram alteradas por outra operação; recarregue e tente novamente");
      }
      if (descontos.length > 0) {
        const descontados = await tx.vendaItem.updateMany({
          where: { empresaId, id: { in: descontos.map((item) => item.id) }, comissaoDescontoLancamentoId: null },
          data: { comissaoDescontoLancamentoId: lancamento.id },
        });
        if (descontados.count !== descontos.length) {
          throw new ConflictError("As comissões foram alteradas por outra operação; recarregue e tente novamente");
        }
      }

      const completo = await this.buscarCompleto(tx, empresaId, lancamento.id);
      return {
        lancamento: toLancamentoDTO(completo, ctx, formatarDataCivil(hoje)),
        profissional,
        periodo: { dataInicio, dataFim },
        itensPagos: pendentes.length,
        vendas,
        comissaoBrutaCentavos,
        descontosCentavos,
        vendasCanceladasDescontadas,
        valorPagoCentavos,
        valorPagoFormatado: ctx.strategy.formatarMoeda(valorPagoCentavos),
      };
    }, OPCOES_TRANSACAO);
  }
}
