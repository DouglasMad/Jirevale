import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  MetodoPagamento,
  OrigemLancamento,
  PapelUsuario,
  StatusAgendamento,
  StatusCupom,
  StatusLancamento,
  StatusVenda,
  TipoItemVenda,
  TipoLancamento,
  TipoMovimentacaoEstoque,
  TipoRecompensa,
} from "../../generated/prisma/enums.js";
import { BadRequestError, ConflictError, NotFoundError, ValidationError, type ErroDeCampo } from "../../shared/errors/AppError.js";
import { aplicarBpArredondado, aplicarBpTruncado, ratearProporcional } from "../../shared/utils/dinheiro.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import {
  dataCivilDeDate,
  dataCivilParaDate,
  fimDoDiaNoFuso,
  formatarDataCivil,
  hojeNoFuso,
  instanteNoFuso,
  parseDataCivil,
} from "../../shared/utils/timezone.js";
import { bloquearProdutos } from "../estoque/estoque.service.js";
import { descreverRecompensa, type FidelidadeService, type ResultadoRegistroVisita } from "../fidelidade/fidelidade.service.js";
import type {
  ComissoesResumoQuery,
  ItemVendaInput,
  VendaCancelarInput,
  VendaCreateInput,
  VendaListQuery,
} from "./vendas.schema.js";

type Db = PrismaClient | Prisma.TransactionClient;

/** Categoria financeira das receitas do PDV. */
export const CATEGORIA_RECEITA_VENDAS = "VENDAS";
/** Categoria financeira dos estornos de vendas canceladas. */
export const CATEGORIA_ESTORNO_VENDAS = "ESTORNO_VENDAS";

/** Agendamentos nesses status não podem ser faturados no PDV. */
const STATUS_AGENDAMENTO_NAO_FATURAVEL: readonly StatusAgendamento[] = [StatusAgendamento.CANCELADO, StatusAgendamento.FALTOU];

/** Transações do PDV fazem muitas escritas: limite maior que o padrão de 5 s. */
const OPCOES_TRANSACAO = { timeout: 15_000, maxWait: 10_000 } as const;

const INCLUDE_VENDA = {
  cliente: { select: { id: true, nome: true, telefone: true } },
  operador: { select: { id: true, nome: true } },
  cupom: {
    select: {
      id: true,
      codigo: true,
      tipoRecompensa: true,
      descontoBp: true,
      descontoValorCentavos: true,
      descricaoBrinde: true,
      servico: { select: { nome: true } },
    },
  },
  itens: {
    include: { profissional: { select: { id: true, nome: true } } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
  financeiroLancamentos: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} as const satisfies Prisma.VendaInclude;

type VendaCompleta = Prisma.VendaGetPayload<{ include: typeof INCLUDE_VENDA }>;

// =============================================================================
// DTOs
// =============================================================================

export interface ItemVendaDTO {
  id: string;
  tipo: TipoItemVenda;
  produtoId: string | null;
  servicoId: string | null;
  agendamentoId: string | null;
  descricao: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  /** Desconto manual do item + parcela do cupom */
  descontoCentavos: number;
  totalCentavos: number;
  totalFormatado: string;
  comissaoBp: number;
  comissaoCentavos: number;
  profissional: { id: string; nome: string } | null;
}

export interface PagamentoDTO {
  lancamentoId: string;
  metodo: MetodoPagamento | null;
  valorCentavos: number;
  valorFormatado: string;
  status: StatusLancamento;
  dataVencimento: string;
  dataPagamento: Date | null;
}

export interface VendaDTO {
  id: string;
  numero: number;
  status: StatusVenda;
  cliente: { id: string; nome: string; telefone: string } | null;
  operador: { id: string; nome: string };
  cupom: { id: string; codigo: string; tipoRecompensa: TipoRecompensa; descricaoRecompensa: string } | null;
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  subtotalFormatado: string;
  descontoFormatado: string;
  totalFormatado: string;
  comissaoTotalCentavos: number;
  /** Único método quando não houve pagamento misto; null em pagamentos mistos */
  metodoPagamento: MetodoPagamento | null;
  pagamentos: PagamentoDTO[];
  /** Despesas de estorno geradas no cancelamento (pagamentos já recebidos) */
  estornos: PagamentoDTO[];
  itens: ItemVendaDTO[];
  observacoes: string | null;
  concluidaEm: Date | null;
  canceladaEm: Date | null;
  motivoCancelamento: string | null;
  createdAt: Date;
}

export interface VendaCriadaResponse {
  venda: VendaDTO;
  cupomAplicado: { codigo: string; tipoRecompensa: TipoRecompensa; descontoCentavos: number; descontoFormatado: string } | null;
  /** Resultado do motor de fidelidade (null quando não houve cliente ou a visita já foi contada no agendamento) */
  fidelidade: ResultadoRegistroVisita | null;
  /** Receitas automáticas de agendamentos substituídas pela receita desta venda */
  lancamentosAgendamentoSubstituidos: number;
}

export interface VendaCanceladaResponse {
  venda: VendaDTO;
  itensEstoqueEstornados: number;
  lancamentosCancelados: number;
  estornosGerados: number;
  cupomDevolvido: { codigo: string; status: StatusCupom } | null;
}

export interface ComissaoGrupoDTO {
  quantidade: number;
  itens: number;
  vendidoCentavos: number;
  comissaoCentavos: number;
}

export interface ComissoesResumoResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  totais: {
    vendidoCentavos: number;
    comissaoCentavos: number;
    vendidoFormatado: string;
    comissaoFormatado: string;
  };
  profissionais: Array<{
    profissional: { id: string; nome: string; papel: PapelUsuario; ativo: boolean };
    servicos: ComissaoGrupoDTO;
    produtos: ComissaoGrupoDTO;
    totalVendidoCentavos: number;
    totalComissaoCentavos: number;
    totalVendidoFormatado: string;
    totalComissaoFormatado: string;
  }>;
}

interface ContextoVenda {
  empresaId: string;
  fusoHorario: string;
  strategy: CountryStrategy;
}

/** Linha de item já precificada, antes de ser gravada. */
interface LinhaVenda {
  indice: number;
  entrada: ItemVendaInput;
  tipo: TipoItemVenda;
  produtoId: string | null;
  servicoId: string | null;
  agendamentoId: string | null;
  profissionalId: string | null;
  descricao: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  custoUnitarioCentavos: number;
  brutoCentavos: number;
  descontoItemCentavos: number;
  descontoCupomCentavos: number;
  /** Comissão específica do produto/serviço (null = usa a do profissional) */
  comissaoBpCatalogo: number | null;
}

function toPagamentoDTO(lancamento: VendaCompleta["financeiroLancamentos"][number], strategy: CountryStrategy): PagamentoDTO {
  return {
    lancamentoId: lancamento.id,
    metodo: lancamento.metodoPagamento,
    valorCentavos: lancamento.valorCentavos,
    valorFormatado: strategy.formatarMoeda(lancamento.valorCentavos),
    status: lancamento.status,
    dataVencimento: formatarDataCivil(dataCivilDeDate(lancamento.dataVencimento)),
    dataPagamento: lancamento.dataPagamento,
  };
}

export function toVendaDTO(venda: VendaCompleta, strategy: CountryStrategy): VendaDTO {
  return {
    id: venda.id,
    numero: venda.numero,
    status: venda.status,
    cliente: venda.cliente,
    operador: venda.operador,
    cupom: venda.cupom
      ? {
          id: venda.cupom.id,
          codigo: venda.cupom.codigo,
          tipoRecompensa: venda.cupom.tipoRecompensa,
          descricaoRecompensa: descreverRecompensa(venda.cupom, strategy),
        }
      : null,
    subtotalCentavos: venda.subtotalCentavos,
    descontoCentavos: venda.descontoCentavos,
    totalCentavos: venda.totalCentavos,
    subtotalFormatado: strategy.formatarMoeda(venda.subtotalCentavos),
    descontoFormatado: strategy.formatarMoeda(venda.descontoCentavos),
    totalFormatado: strategy.formatarMoeda(venda.totalCentavos),
    comissaoTotalCentavos: venda.itens.reduce((acc, item) => acc + item.comissaoCentavos, 0),
    metodoPagamento: venda.metodoPagamento,
    pagamentos: venda.financeiroLancamentos
      .filter((lancamento) => lancamento.tipo === TipoLancamento.RECEITA && lancamento.origem === OrigemLancamento.VENDA)
      .map((lancamento) => toPagamentoDTO(lancamento, strategy)),
    estornos: venda.financeiroLancamentos
      .filter((lancamento) => lancamento.origem === OrigemLancamento.ESTORNO)
      .map((lancamento) => toPagamentoDTO(lancamento, strategy)),
    itens: venda.itens.map((item) => ({
      id: item.id,
      tipo: item.tipo,
      produtoId: item.produtoId,
      servicoId: item.servicoId,
      agendamentoId: item.agendamentoId,
      descricao: item.descricao,
      quantidade: item.quantidade,
      precoUnitarioCentavos: item.precoUnitarioCentavos,
      descontoCentavos: item.descontoCentavos,
      totalCentavos: item.totalCentavos,
      totalFormatado: strategy.formatarMoeda(item.totalCentavos),
      comissaoBp: item.comissaoBp,
      comissaoCentavos: item.comissaoCentavos,
      profissional: item.profissional,
    })),
    observacoes: venda.observacoes,
    concluidaEm: venda.concluidaEm,
    canceladaEm: venda.canceladaEm,
    motivoCancelamento: venda.motivoCancelamento,
    createdAt: venda.createdAt,
  };
}

function grupoVazio(): ComissaoGrupoDTO {
  return { quantidade: 0, itens: 0, vendidoCentavos: 0, comissaoCentavos: 0 };
}

// =============================================================================
// Serviço
// =============================================================================

export class VendasService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly fidelidadeService: FidelidadeService,
  ) {}

  private async contexto(empresaId: string, db: Db = this.prisma): Promise<ContextoVenda> {
    const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { id: true, pais: true, fusoHorario: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { empresaId: empresa.id, fusoHorario: empresa.fusoHorario, strategy: CountryFactory.get(empresa.pais) };
  }

  private async buscarCompleta(db: Db, empresaId: string, id: string): Promise<VendaCompleta> {
    const venda = await db.venda.findUnique({ where: { empresaId_id: { empresaId, id } }, include: INCLUDE_VENDA });
    if (!venda) {
      throw new NotFoundError("Venda não encontrada");
    }
    return venda;
  }

  // ---------------------------------------------------------------------------
  // Leitura
  // ---------------------------------------------------------------------------

  async listar(empresaId: string, filtros: VendaListQuery): Promise<Paginado<VendaDTO>> {
    const ctx = await this.contexto(empresaId);

    const where: Prisma.VendaWhereInput = { empresaId };
    if (filtros.status) where.status = filtros.status;
    if (filtros.clienteId) where.clienteId = filtros.clienteId;
    if (filtros.operadorId) where.operadorId = filtros.operadorId;
    if (filtros.numero) where.numero = filtros.numero;
    if (filtros.profissionalId) where.itens = { some: { profissionalId: filtros.profissionalId } };

    const intervalo: Prisma.DateTimeFilter = {};
    if (filtros.dataInicio) intervalo.gte = instanteNoFuso(parseDataCivil(filtros.dataInicio), ctx.fusoHorario);
    if (filtros.dataFim) intervalo.lte = fimDoDiaNoFuso(parseDataCivil(filtros.dataFim), ctx.fusoHorario);
    if (intervalo.gte || intervalo.lte) where.createdAt = intervalo;

    const [total, vendas] = await this.prisma.$transaction([
      this.prisma.venda.count({ where }),
      this.prisma.venda.findMany({
        where,
        include: INCLUDE_VENDA,
        orderBy: [{ numero: filtros.ordem }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      vendas.map((venda) => toVendaDTO(venda, ctx.strategy)),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<VendaDTO> {
    const [ctx, venda] = await Promise.all([this.contexto(empresaId), this.buscarCompleta(this.prisma, empresaId, id)]);
    return toVendaDTO(venda, ctx.strategy);
  }

  // ---------------------------------------------------------------------------
  // Criação (PDV)
  // ---------------------------------------------------------------------------

  /**
   * Registra uma venda concluída. Tudo em uma única `prisma.$transaction`:
   *  a) trava os produtos (FOR UPDATE), confere saldo e dá baixa com MovimentacaoEstoque (SAIDA);
   *  b) valida o cupom (empresa, ATIVO, vigência, titular, valor mínimo), calcula o desconto e o marca como UTILIZADO;
   *  c) calcula a comissão de cada item (bp do produto/serviço ou do profissional, arredondamento half-up);
   *  d) cria a Venda, os VendaItem e uma RECEITA por pagamento;
   *  e) com cliente, contabiliza a visita no motor de fidelidade.
   * Qualquer falha desfaz tudo.
   */
  async criar(empresaId: string, operadorId: string, input: VendaCreateInput): Promise<VendaCriadaResponse> {
    const resposta = await this.prisma.$transaction(async (tx): Promise<VendaCriadaResponse> => {
      const ctx = await this.contexto(empresaId, tx);
      const agora = new Date();
      const hoje = hojeNoFuso(ctx.fusoHorario, agora);

      // --- Pagamentos: métodos permitidos no país (CountryFactory) ---
      const errosPagamento: ErroDeCampo[] = [];
      input.pagamentos.forEach((pagamento, indice) => {
        if (!ctx.strategy.isMetodoPagamentoPermitido(pagamento.metodo)) {
          errosPagamento.push({
            campo: `pagamentos.${indice}.metodo`,
            mensagem: `Método ${pagamento.metodo} não é aceito em ${ctx.strategy.nomePais}. Use: ${ctx.strategy.metodosPagamento.join(", ")}`,
          });
        }
        if (!pagamento.pendente && pagamento.dataVencimento) {
          errosPagamento.push({ campo: `pagamentos.${indice}.dataVencimento`, mensagem: "dataVencimento só se aplica a pagamentos pendentes" });
        }
      });
      if (errosPagamento.length > 0) {
        throw new ValidationError(errosPagamento);
      }

      // --- Cliente ---
      let clienteId = input.clienteId ?? null;
      if (clienteId) {
        const cliente = await tx.cliente.findUnique({
          where: { empresaId_id: { empresaId, id: clienteId } },
          select: { id: true, ativo: true },
        });
        if (!cliente) throw new NotFoundError("Cliente não encontrado");
        if (!cliente.ativo) throw new BadRequestError("Cliente inativo; reative o cadastro antes de vender");
      }

      // --- Catálogo: produtos, serviços e agendamentos referenciados ---
      const produtoIds = input.itens.flatMap((item) => (item.tipo === TipoItemVenda.PRODUTO ? [item.produtoId] : []));
      const servicoIds = input.itens.flatMap((item) => (item.tipo === TipoItemVenda.SERVICO ? [item.servicoId] : []));
      const agendamentoIds = input.itens.flatMap((item) =>
        item.tipo === TipoItemVenda.SERVICO && item.agendamentoId ? [item.agendamentoId] : [],
      );

      // Sequencial: dentro da transação há uma única conexão (consultas paralelas nela são desaconselhadas pelo driver pg)
      const produtos = await tx.produto.findMany({ where: { empresaId, id: { in: produtoIds } } });
      const servicos = await tx.servico.findMany({ where: { empresaId, id: { in: servicoIds } } });
      const agendamentos = await tx.agendamento.findMany({ where: { empresaId, id: { in: agendamentoIds } } });
      const produtoPorId = new Map(produtos.map((produto) => [produto.id, produto]));
      const servicoPorId = new Map(servicos.map((servico) => [servico.id, servico]));
      const agendamentoPorId = new Map(agendamentos.map((agendamento) => [agendamento.id, agendamento]));

      if (agendamentoIds.length > 0) {
        const jaFaturados = await tx.vendaItem.findMany({
          where: { empresaId, agendamentoId: { in: agendamentoIds }, venda: { status: { not: StatusVenda.CANCELADA } } },
          select: { agendamentoId: true, venda: { select: { numero: true } } },
        });
        if (jaFaturados.length > 0) {
          throw new ConflictError("Agendamento já faturado em outra venda", {
            agendamentos: jaFaturados.map((item) => ({ agendamentoId: item.agendamentoId, vendaNumero: item.venda.numero })),
          });
        }
      }

      // --- Monta as linhas precificadas ---
      const erros: ErroDeCampo[] = [];
      const linhas: LinhaVenda[] = [];

      input.itens.forEach((item, indice) => {
        const campo = `itens.${indice}`;
        if (item.tipo === TipoItemVenda.PRODUTO) {
          const produto = produtoPorId.get(item.produtoId);
          if (!produto) {
            erros.push({ campo: `${campo}.produtoId`, mensagem: "Produto não encontrado" });
            return;
          }
          if (!produto.ativo) {
            erros.push({ campo: `${campo}.produtoId`, mensagem: `Produto "${produto.nome}" está inativo` });
            return;
          }
          linhas.push({
            indice,
            entrada: item,
            tipo: TipoItemVenda.PRODUTO,
            produtoId: produto.id,
            servicoId: null,
            agendamentoId: null,
            profissionalId: item.profissionalId ?? null,
            descricao: produto.nome,
            quantidade: item.quantidade,
            precoUnitarioCentavos: produto.precoVendaCentavos,
            custoUnitarioCentavos: produto.precoCustoCentavos,
            brutoCentavos: produto.precoVendaCentavos * item.quantidade,
            descontoItemCentavos: item.descontoCentavos,
            descontoCupomCentavos: 0,
            comissaoBpCatalogo: produto.comissaoBp,
          });
          return;
        }

        const servico = servicoPorId.get(item.servicoId);
        if (!servico) {
          erros.push({ campo: `${campo}.servicoId`, mensagem: "Serviço não encontrado" });
          return;
        }
        let precoUnitario = servico.precoCentavos;
        let profissionalId = item.profissionalId ?? null;

        if (item.agendamentoId) {
          const agendamento = agendamentoPorId.get(item.agendamentoId);
          if (!agendamento) {
            erros.push({ campo: `${campo}.agendamentoId`, mensagem: "Agendamento não encontrado" });
            return;
          }
          if (agendamento.servicoId !== servico.id) {
            erros.push({ campo: `${campo}.agendamentoId`, mensagem: "O agendamento é de outro serviço" });
            return;
          }
          if (STATUS_AGENDAMENTO_NAO_FATURAVEL.includes(agendamento.status)) {
            erros.push({ campo: `${campo}.agendamentoId`, mensagem: `Agendamento ${agendamento.status} não pode ser faturado` });
            return;
          }
          if (clienteId && agendamento.clienteId !== clienteId) {
            erros.push({ campo: `${campo}.agendamentoId`, mensagem: "O agendamento pertence a outro cliente" });
            return;
          }
          // O preço acordado no agendamento (snapshot) prevalece sobre o preço atual do catálogo
          precoUnitario = agendamento.precoCentavos;
          profissionalId ??= agendamento.profissionalId;
          clienteId ??= agendamento.clienteId;
        } else if (!servico.ativo) {
          erros.push({ campo: `${campo}.servicoId`, mensagem: `Serviço "${servico.nome}" está inativo` });
          return;
        }

        linhas.push({
          indice,
          entrada: item,
          tipo: TipoItemVenda.SERVICO,
          produtoId: null,
          servicoId: servico.id,
          agendamentoId: item.agendamentoId ?? null,
          profissionalId,
          descricao: servico.nome,
          quantidade: item.quantidade,
          precoUnitarioCentavos: precoUnitario,
          custoUnitarioCentavos: 0,
          brutoCentavos: precoUnitario * item.quantidade,
          descontoItemCentavos: item.descontoCentavos,
          descontoCupomCentavos: 0,
          comissaoBpCatalogo: servico.comissaoBp,
        });
      });

      for (const linha of linhas) {
        if (linha.descontoItemCentavos > linha.brutoCentavos) {
          erros.push({ campo: `itens.${linha.indice}.descontoCentavos`, mensagem: "Desconto maior que o valor do item" });
        }
      }
      if (erros.length > 0) {
        throw new ValidationError(erros);
      }

      // --- Profissionais vinculados aos itens ---
      const profissionalIds = [...new Set(linhas.flatMap((linha) => (linha.profissionalId ? [linha.profissionalId] : [])))];
      const profissionais = await tx.usuario.findMany({
        where: { empresaId, id: { in: profissionalIds } },
        select: { id: true, nome: true, ativo: true, comissaoServicoBp: true, comissaoProdutoBp: true },
      });
      const profissionalPorId = new Map(profissionais.map((profissional) => [profissional.id, profissional]));
      for (const linha of linhas) {
        if (!linha.profissionalId) continue;
        const profissional = profissionalPorId.get(linha.profissionalId);
        if (!profissional) {
          erros.push({ campo: `itens.${linha.indice}.profissionalId`, mensagem: "Profissional não encontrado nesta empresa" });
        } else if (!profissional.ativo) {
          erros.push({ campo: `itens.${linha.indice}.profissionalId`, mensagem: `Profissional "${profissional.nome}" está inativo` });
        }
      }
      if (erros.length > 0) {
        throw new ValidationError(erros);
      }

      // --- (b) Cupom ---
      const liquidoDe = (linha: LinhaVenda): number => linha.brutoCentavos - linha.descontoItemCentavos;
      const baseCupom = linhas.reduce((acc, linha) => acc + liquidoDe(linha), 0);
      let cupomAplicado: VendaCriadaResponse["cupomAplicado"] = null;
      let cupomId: string | null = null;

      const linhaBrinde = linhas.find((linha) => linha.entrada.tipo === TipoItemVenda.PRODUTO && linha.entrada.brindeDoCupom);

      if (input.cupomCodigo) {
        const cupom = await tx.cupom.findUnique({
          where: { empresaId_codigo: { empresaId, codigo: input.cupomCodigo } },
          include: { servico: { select: { id: true, nome: true } } },
        });
        if (!cupom) {
          throw new NotFoundError("Cupom não encontrado");
        }
        if (cupom.status !== StatusCupom.ATIVO) {
          throw new ConflictError(`Cupom ${cupom.codigo} não pode ser usado: status ${cupom.status}`, { motivo: cupom.status });
        }
        if (cupom.validoAte && cupom.validoAte.getTime() < agora.getTime()) {
          throw new ConflictError(`Cupom ${cupom.codigo} expirou`, { motivo: "EXPIRADO", validoAte: cupom.validoAte });
        }
        if (cupom.validoDe.getTime() > agora.getTime()) {
          throw new ConflictError(`Cupom ${cupom.codigo} ainda não é válido`, { motivo: "AINDA_NAO_VALIDO", validoDe: cupom.validoDe });
        }
        if (cupom.clienteId && !clienteId) {
          throw new ConflictError("Este cupom é nominal: informe o cliente da venda", { motivo: "CLIENTE_OBRIGATORIO" });
        }
        if (cupom.clienteId && cupom.clienteId !== clienteId) {
          throw new ConflictError("Este cupom pertence a outro cliente", { motivo: "CLIENTE_DIFERENTE" });
        }
        if (cupom.valorMinimoCentavos && baseCupom < cupom.valorMinimoCentavos) {
          throw new ConflictError(`Valor mínimo para este cupom: ${ctx.strategy.formatarMoeda(cupom.valorMinimoCentavos)}`, {
            motivo: "VALOR_MINIMO",
          });
        }
        if (linhaBrinde && cupom.tipoRecompensa !== TipoRecompensa.BRINDE) {
          throw new ValidationError([
            { campo: `itens.${linhaBrinde.indice}.brindeDoCupom`, mensagem: "O cupom informado não é do tipo BRINDE" },
          ]);
        }

        switch (cupom.tipoRecompensa) {
          case TipoRecompensa.DESCONTO_PERCENTUAL:
          case TipoRecompensa.DESCONTO_VALOR: {
            const desconto =
              cupom.tipoRecompensa === TipoRecompensa.DESCONTO_PERCENTUAL
                ? aplicarBpTruncado(baseCupom, cupom.descontoBp ?? 0)
                : Math.min(cupom.descontoValorCentavos ?? 0, baseCupom);
            // Rateio proporcional: cada item fica com o valor líquido real (base da comissão)
            const parcelas = ratearProporcional(desconto, linhas.map(liquidoDe));
            linhas.forEach((linha, indice) => {
              linha.descontoCupomCentavos = parcelas[indice] ?? 0;
            });
            break;
          }
          case TipoRecompensa.SERVICO_GRATIS: {
            const linhaServico = linhas.find(
              (linha) => linha.tipo === TipoItemVenda.SERVICO && linha.servicoId === cupom.servicoId && liquidoDe(linha) > 0,
            );
            if (!linhaServico) {
              throw new ConflictError(`Este cupom dá direito a "${cupom.servico?.nome ?? "um serviço"}": inclua o serviço na venda`, {
                motivo: "SERVICO_NAO_INCLUIDO",
                servicoId: cupom.servicoId,
              });
            }
            linhaServico.descontoCupomCentavos = Math.min(linhaServico.precoUnitarioCentavos, liquidoDe(linhaServico));
            break;
          }
          case TipoRecompensa.BRINDE: {
            // Brinde de produto: 1 unidade do item marcado sai com desconto integral (o estoque baixa normalmente).
            // Sem item marcado, o brinde é entregue à parte e o cupom é apenas consumido.
            if (linhaBrinde) {
              linhaBrinde.descontoCupomCentavos = Math.min(linhaBrinde.precoUnitarioCentavos, liquidoDe(linhaBrinde));
            }
            break;
          }
        }

        const { count } = await tx.cupom.updateMany({
          where: { empresaId, id: cupom.id, status: StatusCupom.ATIVO },
          data: { status: StatusCupom.UTILIZADO, utilizadoEm: agora },
        });
        if (count === 0) {
          throw new ConflictError("O cupom acabou de ser utilizado em outra venda");
        }

        cupomId = cupom.id;
        const descontoCupom = linhas.reduce((acc, linha) => acc + linha.descontoCupomCentavos, 0);
        cupomAplicado = {
          codigo: cupom.codigo,
          tipoRecompensa: cupom.tipoRecompensa,
          descontoCentavos: descontoCupom,
          descontoFormatado: ctx.strategy.formatarMoeda(descontoCupom),
        };
      }

      // --- Totais e conferência dos pagamentos ---
      const subtotalCentavos = linhas.reduce((acc, linha) => acc + linha.brutoCentavos, 0);
      const descontoCentavos = linhas.reduce((acc, linha) => acc + linha.descontoItemCentavos + linha.descontoCupomCentavos, 0);
      const totalCentavos = subtotalCentavos - descontoCentavos;
      const totalPagamentos = input.pagamentos.reduce((acc, pagamento) => acc + pagamento.valorCentavos, 0);

      if (totalPagamentos !== totalCentavos) {
        throw new ValidationError(
          [
            {
              campo: "pagamentos",
              mensagem:
                totalCentavos === 0
                  ? "Venda com total zero não deve ter pagamentos"
                  : `A soma dos pagamentos (${ctx.strategy.formatarMoeda(totalPagamentos)}) deve ser igual ao total da venda (${ctx.strategy.formatarMoeda(totalCentavos)})`,
            },
          ],
          "Pagamentos não conferem com o total da venda",
        );
      }

      // --- (a) Estoque: trava as linhas e confere saldo ---
      const saldos = await bloquearProdutos(tx, empresaId, produtoIds);
      const necessario = new Map<string, number>();
      for (const linha of linhas) {
        if (linha.produtoId) necessario.set(linha.produtoId, (necessario.get(linha.produtoId) ?? 0) + linha.quantidade);
      }
      const insuficientes = [...necessario.entries()]
        .filter(([produtoId, quantidade]) => (saldos.get(produtoId) ?? 0) < quantidade)
        .map(([produtoId, quantidade]) => ({
          produtoId,
          nome: produtoPorId.get(produtoId)?.nome,
          estoqueAtual: saldos.get(produtoId) ?? 0,
          solicitado: quantidade,
        }));
      if (insuficientes.length > 0) {
        throw new ConflictError("Estoque insuficiente", { insuficientes });
      }

      // --- (d) Venda: numeração sequencial por empresa, serializada por advisory lock ---
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`venda-numero:${empresaId}`}, 0))`;
      const ultimo = await tx.venda.aggregate({ where: { empresaId }, _max: { numero: true } });
      const numero = (ultimo._max.numero ?? 0) + 1;

      const metodosDistintos = [...new Set(input.pagamentos.map((pagamento) => pagamento.metodo))];
      const venda = await tx.venda.create({
        data: {
          empresaId,
          numero,
          status: StatusVenda.CONCLUIDA,
          clienteId,
          operadorId,
          cupomId,
          subtotalCentavos,
          descontoCentavos,
          totalCentavos,
          metodoPagamento: metodosDistintos.length === 1 ? (metodosDistintos[0] ?? null) : null,
          observacoes: input.observacoes ?? null,
          concluidaEm: agora,
        },
      });

      // --- (c) Itens com comissão ---
      for (const linha of linhas) {
        const totalItem = linha.brutoCentavos - linha.descontoItemCentavos - linha.descontoCupomCentavos;
        const profissional = linha.profissionalId ? profissionalPorId.get(linha.profissionalId) : undefined;
        const comissaoBp = profissional
          ? (linha.comissaoBpCatalogo ??
            (linha.tipo === TipoItemVenda.PRODUTO ? profissional.comissaoProdutoBp : profissional.comissaoServicoBp))
          : 0;

        await tx.vendaItem.create({
          data: {
            empresaId,
            vendaId: venda.id,
            tipo: linha.tipo,
            produtoId: linha.produtoId,
            servicoId: linha.servicoId,
            agendamentoId: linha.agendamentoId,
            profissionalId: linha.profissionalId,
            descricao: linha.descricao.slice(0, 200),
            quantidade: linha.quantidade,
            precoUnitarioCentavos: linha.precoUnitarioCentavos,
            descontoCentavos: linha.descontoItemCentavos + linha.descontoCupomCentavos,
            totalCentavos: totalItem,
            custoUnitarioCentavos: linha.custoUnitarioCentavos,
            comissaoBp,
            comissaoCentavos: aplicarBpArredondado(totalItem, comissaoBp),
          },
        });
      }

      // --- (a) Baixa de estoque + kardex (SAIDA) ---
      const saldoCorrente = new Map(saldos);
      for (const linha of linhas) {
        if (!linha.produtoId) continue;
        const anterior = saldoCorrente.get(linha.produtoId) ?? 0;
        const posterior = anterior - linha.quantidade;
        saldoCorrente.set(linha.produtoId, posterior);
        await tx.movimentacaoEstoque.create({
          data: {
            empresaId,
            produtoId: linha.produtoId,
            tipo: TipoMovimentacaoEstoque.SAIDA,
            quantidade: linha.quantidade,
            estoqueAnterior: anterior,
            estoquePosterior: posterior,
            custoUnitarioCentavos: linha.custoUnitarioCentavos,
            motivo: `Venda #${numero}`,
            usuarioId: operadorId,
            vendaId: venda.id,
          },
        });
      }
      for (const [produtoId, quantidade] of necessario) {
        await tx.produto.update({
          where: { empresaId_id: { empresaId, id: produtoId } },
          data: { estoqueAtual: { decrement: quantidade } },
        });
      }

      // --- (d) Receitas: uma por pagamento ---
      for (const pagamento of input.pagamentos) {
        await tx.financeiroLancamento.create({
          data: {
            empresaId,
            tipo: TipoLancamento.RECEITA,
            status: pagamento.pendente ? StatusLancamento.PENDENTE : StatusLancamento.PAGO,
            origem: OrigemLancamento.VENDA,
            descricao: `Venda #${numero} — ${pagamento.metodo}`,
            categoria: CATEGORIA_RECEITA_VENDAS,
            valorCentavos: pagamento.valorCentavos,
            metodoPagamento: pagamento.metodo,
            dataVencimento: dataCivilParaDate(pagamento.dataVencimento ?? formatarDataCivil(hoje)),
            dataPagamento: pagamento.pendente ? null : agora,
            vendaId: venda.id,
          },
        });
      }

      // Agendamento faturado: a receita automática da conclusão (Etapa 4) é substituída
      // pela receita desta venda, evitando contar o mesmo atendimento duas vezes
      let lancamentosAgendamentoSubstituidos = 0;
      if (agendamentoIds.length > 0) {
        const { count } = await tx.financeiroLancamento.updateMany({
          where: {
            empresaId,
            agendamentoId: { in: agendamentoIds },
            origem: OrigemLancamento.AGENDAMENTO,
            status: { not: StatusLancamento.CANCELADO },
          },
          data: { status: StatusLancamento.CANCELADO, observacoes: `Substituído pela receita da venda #${numero}` },
        });
        lancamentosAgendamentoSubstituidos = count;
      }

      // --- (e) Fidelidade: uma visita por venda; não conta de novo se um agendamento faturado já contou ---
      let fidelidade: ResultadoRegistroVisita | null = null;
      const visitaJaContada = agendamentos.some((agendamento) => agendamento.fidelidadeContabilizada);
      if (clienteId && !visitaJaContada) {
        fidelidade = await this.fidelidadeService.registrarVisita(empresaId, clienteId, tx);
        if (agendamentoIds.length > 0) {
          // A conclusão futura desses agendamentos não deve contar a mesma visita outra vez
          await tx.agendamento.updateMany({
            where: { empresaId, id: { in: agendamentoIds } },
            data: { fidelidadeContabilizada: true },
          });
        }
      }

      const completa = await this.buscarCompleta(tx, empresaId, venda.id);
      return {
        venda: toVendaDTO(completa, ctx.strategy),
        cupomAplicado,
        fidelidade,
        lancamentosAgendamentoSubstituidos,
      };
    }, OPCOES_TRANSACAO);
    // Cupom ganho na venda: notificação WhatsApp só depois do commit
    await this.fidelidadeService.notificarAposCommit(resposta.fidelidade);
    return resposta;
  }

  // ---------------------------------------------------------------------------
  // Cancelamento
  // ---------------------------------------------------------------------------

  /**
   * Cancela uma venda concluída, em uma única transação:
   * - devolve os produtos ao estoque (MovimentacaoEstoque ENTRADA "Estorno da venda #n");
   * - receitas PENDENTES → CANCELADO; receitas PAGAS → DESPESA de ESTORNO paga (dinheiro devolvido);
   * - devolve o cupom ao cliente (ATIVO, ou EXPIRADO se a validade já passou);
   * - reabre a receita automática dos agendamentos faturados nesta venda.
   * A visita contabilizada na fidelidade não é revertida (cupons já emitidos continuam válidos).
   */
  async cancelar(empresaId: string, usuarioId: string, id: string, input: VendaCancelarInput): Promise<VendaCanceladaResponse> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.contexto(empresaId, tx);
      const venda = await this.buscarCompleta(tx, empresaId, id);
      const agora = new Date();
      const hoje = hojeNoFuso(ctx.fusoHorario, agora);

      if (venda.status !== StatusVenda.CONCLUIDA) {
        throw new ConflictError(`Venda com status ${venda.status} não pode ser cancelada`);
      }

      const observacaoCupom = venda.cupom ? `[Cupom ${venda.cupom.codigo} devolvido no cancelamento]` : null;
      const { count } = await tx.venda.updateMany({
        where: { empresaId, id, status: StatusVenda.CONCLUIDA },
        data: {
          status: StatusVenda.CANCELADA,
          canceladaEm: agora,
          motivoCancelamento: input.motivo,
          // Libera o vínculo único (empresa_id, cupom_id) para o cupom poder ser usado de novo
          cupomId: null,
          ...(observacaoCupom
            ? { observacoes: venda.observacoes ? `${venda.observacoes}\n${observacaoCupom}` : observacaoCupom }
            : {}),
        },
      });
      if (count === 0) {
        throw new ConflictError("A venda foi alterada por outra operação; recarregue e tente novamente");
      }

      // --- Estoque ---
      const itensProduto = venda.itens.filter((item) => item.tipo === TipoItemVenda.PRODUTO && item.produtoId);
      const saldos = await bloquearProdutos(
        tx,
        empresaId,
        itensProduto.map((item) => item.produtoId as string),
      );
      const saldoCorrente = new Map(saldos);
      for (const item of itensProduto) {
        const produtoId = item.produtoId as string;
        const anterior = saldoCorrente.get(produtoId) ?? 0;
        const posterior = anterior + item.quantidade;
        saldoCorrente.set(produtoId, posterior);
        await tx.movimentacaoEstoque.create({
          data: {
            empresaId,
            produtoId,
            tipo: TipoMovimentacaoEstoque.ENTRADA,
            quantidade: item.quantidade,
            estoqueAnterior: anterior,
            estoquePosterior: posterior,
            custoUnitarioCentavos: item.custoUnitarioCentavos,
            motivo: `Estorno da venda #${venda.numero}: ${input.motivo}`.slice(0, 500),
            usuarioId,
            vendaId: venda.id,
          },
        });
        await tx.produto.update({
          where: { empresaId_id: { empresaId, id: produtoId } },
          data: { estoqueAtual: { increment: item.quantidade } },
        });
      }

      // --- Financeiro ---
      let lancamentosCancelados = 0;
      let estornosGerados = 0;
      const receitas = venda.financeiroLancamentos.filter(
        (lancamento) => lancamento.tipo === TipoLancamento.RECEITA && lancamento.origem === OrigemLancamento.VENDA,
      );
      for (const receita of receitas) {
        if (receita.status === StatusLancamento.PENDENTE) {
          await tx.financeiroLancamento.update({
            where: { empresaId_id: { empresaId, id: receita.id } },
            data: { status: StatusLancamento.CANCELADO, observacoes: `Venda #${venda.numero} cancelada: ${input.motivo}` },
          });
          lancamentosCancelados++;
        } else if (receita.status === StatusLancamento.PAGO) {
          await tx.financeiroLancamento.create({
            data: {
              empresaId,
              tipo: TipoLancamento.DESPESA,
              status: StatusLancamento.PAGO,
              origem: OrigemLancamento.ESTORNO,
              descricao: `Estorno da venda #${venda.numero} — ${receita.metodoPagamento ?? "pagamento"}`,
              categoria: CATEGORIA_ESTORNO_VENDAS,
              valorCentavos: receita.valorCentavos,
              metodoPagamento: receita.metodoPagamento,
              dataVencimento: dataCivilParaDate(formatarDataCivil(hoje)),
              dataPagamento: agora,
              vendaId: venda.id,
              observacoes: input.motivo,
            },
          });
          estornosGerados++;
        }
      }

      // --- Cupom devolvido ---
      let cupomDevolvido: VendaCanceladaResponse["cupomDevolvido"] = null;
      if (venda.cupomId && venda.cupom) {
        const cupom = await tx.cupom.findUniqueOrThrow({ where: { empresaId_id: { empresaId, id: venda.cupomId } } });
        const status = cupom.validoAte && cupom.validoAte.getTime() < agora.getTime() ? StatusCupom.EXPIRADO : StatusCupom.ATIVO;
        await tx.cupom.update({
          where: { empresaId_id: { empresaId, id: cupom.id } },
          data: { status, utilizadoEm: null },
        });
        cupomDevolvido = { codigo: cupom.codigo, status };
      }

      // --- Receita automática dos agendamentos faturados volta a valer ---
      const agendamentoIds = venda.itens.flatMap((item) => (item.agendamentoId ? [item.agendamentoId] : []));
      if (agendamentoIds.length > 0) {
        await tx.financeiroLancamento.updateMany({
          where: {
            empresaId,
            agendamentoId: { in: agendamentoIds },
            origem: OrigemLancamento.AGENDAMENTO,
            status: StatusLancamento.CANCELADO,
          },
          data: {
            status: StatusLancamento.PENDENTE,
            dataPagamento: null,
            observacoes: `Reaberto: venda #${venda.numero} cancelada`,
          },
        });
      }

      const completa = await this.buscarCompleta(tx, empresaId, id);
      return {
        venda: toVendaDTO(completa, ctx.strategy),
        itensEstoqueEstornados: itensProduto.length,
        lancamentosCancelados,
        estornosGerados,
        cupomDevolvido,
      };
    }, OPCOES_TRANSACAO);
  }

  // ---------------------------------------------------------------------------
  // Comissões
  // ---------------------------------------------------------------------------

  /**
   * Comissões por profissional no período (vendas CONCLUIDAS, pela data de
   * conclusão no fuso da empresa). PROFISSIONAL só enxerga a própria comissão.
   */
  async resumoComissoes(
    empresaId: string,
    solicitante: { usuarioId: string; papel: PapelUsuario },
    filtros: ComissoesResumoQuery,
  ): Promise<ComissoesResumoResponse> {
    const ctx = await this.contexto(empresaId);
    const hoje = hojeNoFuso(ctx.fusoHorario);
    const dataInicio = filtros.dataInicio ?? formatarDataCivil({ ...hoje, dia: 1 });
    const dataFim = filtros.dataFim ?? formatarDataCivil(hoje);
    if (dataFim < dataInicio) {
      throw new ValidationError([{ campo: "dataInicio", mensagem: "dataInicio deve ser igual ou anterior a dataFim" }]);
    }

    const profissionalId =
      solicitante.papel === PapelUsuario.PROFISSIONAL ? solicitante.usuarioId : (filtros.profissionalId ?? undefined);

    const grupos = await this.prisma.vendaItem.groupBy({
      by: ["profissionalId", "tipo"],
      where: {
        empresaId,
        profissionalId: profissionalId ?? { not: null },
        venda: {
          status: StatusVenda.CONCLUIDA,
          concluidaEm: {
            gte: instanteNoFuso(parseDataCivil(dataInicio), ctx.fusoHorario),
            lte: fimDoDiaNoFuso(parseDataCivil(dataFim), ctx.fusoHorario),
          },
        },
      },
      _sum: { totalCentavos: true, comissaoCentavos: true, quantidade: true },
      _count: { _all: true },
    });

    const ids = [...new Set(grupos.flatMap((grupo) => (grupo.profissionalId ? [grupo.profissionalId] : [])))];
    const usuarios = await this.prisma.usuario.findMany({
      where: { empresaId, id: { in: ids } },
      select: { id: true, nome: true, papel: true, ativo: true },
    });
    const usuarioPorId = new Map(usuarios.map((usuario) => [usuario.id, usuario]));

    const porProfissional = new Map<string, { servicos: ComissaoGrupoDTO; produtos: ComissaoGrupoDTO }>();
    for (const grupo of grupos) {
      if (!grupo.profissionalId) continue;
      const acumulado = porProfissional.get(grupo.profissionalId) ?? { servicos: grupoVazio(), produtos: grupoVazio() };
      const alvo = grupo.tipo === TipoItemVenda.SERVICO ? acumulado.servicos : acumulado.produtos;
      alvo.quantidade += grupo._sum.quantidade ?? 0;
      alvo.itens += grupo._count._all;
      alvo.vendidoCentavos += grupo._sum.totalCentavos ?? 0;
      alvo.comissaoCentavos += grupo._sum.comissaoCentavos ?? 0;
      porProfissional.set(grupo.profissionalId, acumulado);
    }

    const profissionais = [...porProfissional.entries()]
      .flatMap(([id, dados]) => {
        const usuario = usuarioPorId.get(id);
        if (!usuario) return [];
        const totalVendidoCentavos = dados.servicos.vendidoCentavos + dados.produtos.vendidoCentavos;
        const totalComissaoCentavos = dados.servicos.comissaoCentavos + dados.produtos.comissaoCentavos;
        return [
          {
            profissional: usuario,
            servicos: dados.servicos,
            produtos: dados.produtos,
            totalVendidoCentavos,
            totalComissaoCentavos,
            totalVendidoFormatado: ctx.strategy.formatarMoeda(totalVendidoCentavos),
            totalComissaoFormatado: ctx.strategy.formatarMoeda(totalComissaoCentavos),
          },
        ];
      })
      .sort((a, b) => b.totalComissaoCentavos - a.totalComissaoCentavos || a.profissional.nome.localeCompare(b.profissional.nome, "pt"));

    const vendidoCentavos = profissionais.reduce((acc, item) => acc + item.totalVendidoCentavos, 0);
    const comissaoCentavos = profissionais.reduce((acc, item) => acc + item.totalComissaoCentavos, 0);

    return {
      periodo: { dataInicio, dataFim, fusoHorario: ctx.fusoHorario },
      totais: {
        vendidoCentavos,
        comissaoCentavos,
        vendidoFormatado: ctx.strategy.formatarMoeda(vendidoCentavos),
        comissaoFormatado: ctx.strategy.formatarMoeda(comissaoCentavos),
      },
      profissionais,
    };
  }
}
