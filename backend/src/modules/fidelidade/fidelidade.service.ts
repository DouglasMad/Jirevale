import { randomInt } from "node:crypto";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Cliente, Cupom, Prisma, PrismaClient, RegraFidelidade } from "../../generated/prisma/client.js";
import { OrigemCupom, StatusCupom, TipoRecompensa } from "../../generated/prisma/enums.js";
import { ConflictError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import { fimDoDiaNoFuso, hojeNoFuso, somarDias } from "../../shared/utils/timezone.js";
import {
  validarRegraCompleta,
  type CupomListQuery,
  type CupomValidarInput,
  type RegraFidelidadeDados,
  type RegraUpdateInput,
} from "./fidelidade.schema.js";

type Db = PrismaClient | Prisma.TransactionClient;

const ALFABETO_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // sem 0/O e 1/I para evitar confusão
const MAX_TENTATIVAS_CODIGO = 10;

// =============================================================================
// DTOs
// =============================================================================

export interface RegraFidelidadeDTO {
  id: string;
  nome: string;
  ativo: boolean;
  visitasNecessarias: number;
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  servicoId: string | null;
  servico: { id: string; nome: string } | null;
  descricaoBrinde: string | null;
  validadeCupomDias: number;
  descricaoRecompensa: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface CupomDTO {
  id: string;
  codigo: string;
  origem: OrigemCupom;
  status: StatusCupom;
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  servico: { id: string; nome: string } | null;
  descricaoBrinde: string | null;
  valorMinimoCentavos: number | null;
  descricaoRecompensa: string;
  cliente: { id: string; nome: string } | null;
  regraFidelidadeId: string | null;
  agendamentoOrigemId: string | null;
  validoDe: Date;
  validoAte: Date | null;
  utilizadoEm: Date | null;
  createdAt: Date;
}

export interface ProgressoFidelidade {
  regraAtiva: { id: string; nome: string; descricaoRecompensa: string } | null;
  visitasCicloAtual: number;
  visitasNecessarias: number | null;
  visitasRestantes: number | null;
  /** 0 a 100 */
  percentual: number | null;
  totalVisitasAcumuladas: number;
  ultimaVisitaEm: Date | null;
}

export interface ResultadoRegistroVisita {
  cupomGerado: CupomDTO | null;
  progressoAtual: ProgressoFidelidade;
  /** WhatsappLog (PENDENTE) da notificação de cupom ganho, gravado na mesma transação */
  notificacaoWhatsappLogId: string | null;
}

/**
 * Notificação de cupom ganho (implementada pelo módulo de WhatsApp).
 * Padrão outbox: `prepararCupomGanho` grava o WhatsappLog DENTRO da transação da
 * visita; `enfileirar` só é chamado depois do commit (se falhar, o varredor de
 * pendentes do agendador enfileira o log em seguida).
 */
export interface NotificadorCupomGanho {
  prepararCupomGanho(db: Prisma.TransactionClient, empresaId: string, cupomId: string): Promise<string | null>;
  enfileirar(logIds: string[]): Promise<void>;
}

export type MotivoCupomInvalido =
  | "NAO_ENCONTRADO"
  | "UTILIZADO"
  | "CANCELADO"
  | "EXPIRADO"
  | "AINDA_NAO_VALIDO"
  | "CLIENTE_OBRIGATORIO"
  | "CLIENTE_DIFERENTE"
  | "VALOR_MINIMO"
  | "SERVICO_NAO_INCLUIDO";

export interface ResultadoValidacaoCupom {
  valido: boolean;
  motivo: MotivoCupomInvalido | null;
  mensagem: string;
  cupom: CupomDTO | null;
  /** Desconto que o cupom aplicaria sobre `valorCompraCentavos` (quando informado) */
  descontoCalculadoCentavos: number | null;
}

type CupomComRelacoes = Cupom & {
  servico: { id: string; nome: string; precoCentavos?: number } | null;
  cliente: { id: string; nome: string } | null;
};

type RegraComServico = RegraFidelidade & { servico: { id: string; nome: string } | null };

interface DadosRecompensa {
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  descricaoBrinde: string | null;
  servico: { nome: string } | null;
}

// =============================================================================
// Funções puras (exportadas para reuso em outros módulos)
// =============================================================================

/** Descrição legível da recompensa, formatada na moeda/locale do país. */
export function descreverRecompensa(dados: DadosRecompensa, strategy: CountryStrategy): string {
  switch (dados.tipoRecompensa) {
    case TipoRecompensa.DESCONTO_PERCENTUAL: {
      const percentual = new Intl.NumberFormat(strategy.locale, { maximumFractionDigits: 2 }).format(
        (dados.descontoBp ?? 0) / 100,
      );
      return `${percentual}% de desconto`;
    }
    case TipoRecompensa.DESCONTO_VALOR:
      return `${strategy.formatarMoeda(dados.descontoValorCentavos ?? 0)} de desconto`;
    case TipoRecompensa.SERVICO_GRATIS:
      return `Serviço grátis: ${dados.servico?.nome ?? "serviço"}`;
    case TipoRecompensa.BRINDE:
      return `Brinde: ${dados.descricaoBrinde ?? "brinde"}`;
  }
}

export function calcularProgresso(
  cliente: Pick<Cliente, "visitasCicloAtual" | "totalVisitasAcumuladas" | "ultimaVisitaEm">,
  regra: RegraComServico | null,
  strategy: CountryStrategy,
): ProgressoFidelidade {
  if (!regra) {
    return {
      regraAtiva: null,
      visitasCicloAtual: cliente.visitasCicloAtual,
      visitasNecessarias: null,
      visitasRestantes: null,
      percentual: null,
      totalVisitasAcumuladas: cliente.totalVisitasAcumuladas,
      ultimaVisitaEm: cliente.ultimaVisitaEm,
    };
  }

  const ciclo = Math.min(cliente.visitasCicloAtual, regra.visitasNecessarias);
  return {
    regraAtiva: {
      id: regra.id,
      nome: regra.nome,
      descricaoRecompensa: descreverRecompensa(regra, strategy),
    },
    visitasCicloAtual: cliente.visitasCicloAtual,
    visitasNecessarias: regra.visitasNecessarias,
    visitasRestantes: Math.max(0, regra.visitasNecessarias - cliente.visitasCicloAtual),
    percentual: Math.round((ciclo / regra.visitasNecessarias) * 100),
    totalVisitasAcumuladas: cliente.totalVisitasAcumuladas,
    ultimaVisitaEm: cliente.ultimaVisitaEm,
  };
}

export function toCupomDTO(cupom: CupomComRelacoes, strategy: CountryStrategy): CupomDTO {
  return {
    id: cupom.id,
    codigo: cupom.codigo,
    origem: cupom.origem,
    status: cupom.status,
    tipoRecompensa: cupom.tipoRecompensa,
    descontoBp: cupom.descontoBp,
    descontoValorCentavos: cupom.descontoValorCentavos,
    servico: cupom.servico ? { id: cupom.servico.id, nome: cupom.servico.nome } : null,
    descricaoBrinde: cupom.descricaoBrinde,
    valorMinimoCentavos: cupom.valorMinimoCentavos,
    descricaoRecompensa: descreverRecompensa(cupom, strategy),
    cliente: cupom.cliente,
    regraFidelidadeId: cupom.regraFidelidadeId,
    agendamentoOrigemId: cupom.agendamentoOrigemId,
    validoDe: cupom.validoDe,
    validoAte: cupom.validoAte,
    utilizadoEm: cupom.utilizadoEm,
    createdAt: cupom.createdAt,
  };
}

function toRegraDTO(regra: RegraComServico, strategy: CountryStrategy): RegraFidelidadeDTO {
  return {
    id: regra.id,
    nome: regra.nome,
    ativo: regra.ativo,
    visitasNecessarias: regra.visitasNecessarias,
    tipoRecompensa: regra.tipoRecompensa,
    descontoBp: regra.descontoBp,
    descontoValorCentavos: regra.descontoValorCentavos,
    servicoId: regra.servicoId,
    servico: regra.servico,
    descricaoBrinde: regra.descricaoBrinde,
    validadeCupomDias: regra.validadeCupomDias,
    descricaoRecompensa: descreverRecompensa(regra, strategy),
    createdAt: regra.createdAt,
    updatedAt: regra.updatedAt,
  };
}

/** Código legível e não ambíguo, ex.: JRV-K7QM-4XPA */
export function gerarCodigoCupom(): string {
  const bloco = (): string =>
    Array.from({ length: 4 }, () => ALFABETO_CODIGO[randomInt(ALFABETO_CODIGO.length)]).join("");
  return `JRV-${bloco()}-${bloco()}`;
}

const INCLUDE_CUPOM = {
  servico: { select: { id: true, nome: true, precoCentavos: true } },
  cliente: { select: { id: true, nome: true } },
} as const;

const INCLUDE_REGRA = {
  servico: { select: { id: true, nome: true } },
} as const;

// =============================================================================
// Serviço
// =============================================================================

export class FidelidadeService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notificador: NotificadorCupomGanho | null = null,
  ) {}

  /**
   * Dispara (enfileira) a notificação de cupom ganho depois do commit da
   * transação que registrou a visita. Nunca falha a operação de negócio: se a
   * fila estiver indisponível, o log PENDENTE é enfileirado pelo varredor.
   */
  async notificarAposCommit(resultado: ResultadoRegistroVisita | null | undefined): Promise<void> {
    const logId = resultado?.notificacaoWhatsappLogId;
    if (!logId || !this.notificador) return;
    try {
      await this.notificador.enfileirar([logId]);
    } catch {
      // Sem ação: o agendador "despachar-pendentes" reenfileira logs PENDENTES sem job
    }
  }

  private async contextoEmpresa(empresaId: string, db: Db = this.prisma) {
    const empresa = await db.empresa.findUnique({
      where: { id: empresaId },
      select: { id: true, pais: true, fusoHorario: true },
    });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { ...empresa, strategy: CountryFactory.get(empresa.pais) };
  }

  // ---------------------------------------------------------------------------
  // Regras de fidelidade
  // ---------------------------------------------------------------------------

  /** Regra ativa da empresa (no máximo uma). */
  async buscarRegraAtiva(empresaId: string, db: Db = this.prisma): Promise<RegraComServico | null> {
    return db.regraFidelidade.findFirst({
      where: { empresaId, ativo: true },
      orderBy: { updatedAt: "desc" },
      include: INCLUDE_REGRA,
    });
  }

  async listarRegras(empresaId: string, filtroAtivo: "true" | "false" | "todos"): Promise<RegraFidelidadeDTO[]> {
    const { strategy } = await this.contextoEmpresa(empresaId);
    const regras = await this.prisma.regraFidelidade.findMany({
      where: {
        empresaId,
        ...(filtroAtivo === "todos" ? {} : { ativo: filtroAtivo === "true" }),
      },
      orderBy: [{ ativo: "desc" }, { createdAt: "desc" }],
      include: INCLUDE_REGRA,
    });
    return regras.map((regra) => toRegraDTO(regra, strategy));
  }

  async obterRegra(empresaId: string, id: string): Promise<RegraFidelidadeDTO> {
    const { strategy } = await this.contextoEmpresa(empresaId);
    const regra = await this.prisma.regraFidelidade.findUnique({
      where: { empresaId_id: { empresaId, id } },
      include: INCLUDE_REGRA,
    });
    if (!regra) {
      throw new NotFoundError("Regra de fidelidade não encontrada");
    }
    return toRegraDTO(regra, strategy);
  }

  private async assertServicoDaEmpresa(db: Db, empresaId: string, servicoId: string | null): Promise<void> {
    if (!servicoId) return;
    const servico = await db.servico.findUnique({
      where: { empresaId_id: { empresaId, id: servicoId } },
      select: { ativo: true },
    });
    if (!servico) {
      throw new ValidationError([{ campo: "servicoId", mensagem: "Serviço não encontrado nesta empresa" }]);
    }
    if (!servico.ativo) {
      throw new ValidationError([{ campo: "servicoId", mensagem: "Serviço está inativo" }]);
    }
  }

  /**
   * Cria a regra. Se ela entrar ativa, as demais regras da empresa são
   * desativadas na mesma transação (apenas UMA regra ativa por empresa).
   */
  async criarRegra(empresaId: string, dados: RegraFidelidadeDados): Promise<RegraFidelidadeDTO> {
    const { strategy } = await this.contextoEmpresa(empresaId);

    const regra = await this.prisma.$transaction(async (tx) => {
      await this.assertServicoDaEmpresa(tx, empresaId, dados.servicoId);

      if (dados.ativo) {
        await tx.regraFidelidade.updateMany({
          where: { empresaId, ativo: true },
          data: { ativo: false },
        });
      }

      return tx.regraFidelidade.create({
        data: { empresaId, ...dados },
        include: INCLUDE_REGRA,
      });
    });

    return toRegraDTO(regra, strategy);
  }

  async atualizarRegra(empresaId: string, id: string, alteracoes: RegraUpdateInput): Promise<RegraFidelidadeDTO> {
    const { strategy } = await this.contextoEmpresa(empresaId);

    const regra = await this.prisma.$transaction(async (tx) => {
      const atual = await tx.regraFidelidade.findUnique({
        where: { empresaId_id: { empresaId, id } },
      });
      if (!atual) {
        throw new NotFoundError("Regra de fidelidade não encontrada");
      }

      const dados = validarRegraCompleta({
        nome: alteracoes.nome ?? atual.nome,
        ativo: alteracoes.ativo ?? atual.ativo,
        visitasNecessarias: alteracoes.visitasNecessarias ?? atual.visitasNecessarias,
        tipoRecompensa: alteracoes.tipoRecompensa ?? atual.tipoRecompensa,
        descontoBp: alteracoes.descontoBp !== undefined ? alteracoes.descontoBp : atual.descontoBp,
        descontoValorCentavos:
          alteracoes.descontoValorCentavos !== undefined ? alteracoes.descontoValorCentavos : atual.descontoValorCentavos,
        servicoId: alteracoes.servicoId !== undefined ? alteracoes.servicoId : atual.servicoId,
        descricaoBrinde: alteracoes.descricaoBrinde !== undefined ? alteracoes.descricaoBrinde : atual.descricaoBrinde,
        validadeCupomDias: alteracoes.validadeCupomDias ?? atual.validadeCupomDias,
      });

      await this.assertServicoDaEmpresa(tx, empresaId, dados.servicoId);

      if (dados.ativo && !atual.ativo) {
        await tx.regraFidelidade.updateMany({
          where: { empresaId, ativo: true, NOT: { id } },
          data: { ativo: false },
        });
      }

      return tx.regraFidelidade.update({
        where: { empresaId_id: { empresaId, id } },
        data: dados,
        include: INCLUDE_REGRA,
      });
    });

    return toRegraDTO(regra, strategy);
  }

  /**
   * Remove a regra. Regras que já geraram cupons são apenas desativadas
   * (preserva o histórico); regras sem cupons são excluídas.
   */
  async removerRegra(empresaId: string, id: string): Promise<{ removida: boolean; desativada: boolean }> {
    return this.prisma.$transaction(async (tx) => {
      const regra = await tx.regraFidelidade.findUnique({
        where: { empresaId_id: { empresaId, id } },
        select: { id: true, _count: { select: { cupons: true } } },
      });
      if (!regra) {
        throw new NotFoundError("Regra de fidelidade não encontrada");
      }

      if (regra._count.cupons > 0) {
        await tx.regraFidelidade.update({
          where: { empresaId_id: { empresaId, id } },
          data: { ativo: false },
        });
        return { removida: false, desativada: true };
      }

      await tx.regraFidelidade.delete({ where: { empresaId_id: { empresaId, id } } });
      return { removida: true, desativada: false };
    });
  }

  // ---------------------------------------------------------------------------
  // Motor de fidelidade
  // ---------------------------------------------------------------------------

  /**
   * Registra uma visita do cliente no motor de fidelidade.
   *
   * 1. Incrementa `total_visitas_acumuladas` e `visitas_ciclo_atual` (UPDATE atômico,
   *    que também trava a linha do cliente contra visitas concorrentes).
   * 2. Busca a regra ativa da empresa.
   * 3. Se `visitas_ciclo_atual >= visitas_necessarias`: gera um Cupom com código
   *    único legível, expiração no fim do dia (fuso da empresa) após `validade_cupom_dias`,
   *    e zera `visitas_ciclo_atual`.
   *
   * Recebe `tx` para participar de uma transação maior (ex.: conclusão de agendamento);
   * sem `tx`, abre a própria transação.
   */
  async registrarVisita(
    empresaId: string,
    clienteId: string,
    tx?: Prisma.TransactionClient,
    opcoes: { agendamentoOrigemId?: string } = {},
  ): Promise<ResultadoRegistroVisita> {
    const executar = async (db: Prisma.TransactionClient): Promise<ResultadoRegistroVisita> => {
      const { strategy, fusoHorario } = await this.contextoEmpresa(empresaId, db);
      const agora = new Date();

      const existe = await db.cliente.findUnique({
        where: { empresaId_id: { empresaId, id: clienteId } },
        select: { id: true },
      });
      if (!existe) {
        throw new NotFoundError("Cliente não encontrado");
      }

      let cliente = await db.cliente.update({
        where: { empresaId_id: { empresaId, id: clienteId } },
        data: {
          totalVisitasAcumuladas: { increment: 1 },
          visitasCicloAtual: { increment: 1 },
          ultimaVisitaEm: agora,
        },
      });

      const regra = await this.buscarRegraAtiva(empresaId, db);
      let cupomGerado: CupomDTO | null = null;
      let notificacaoWhatsappLogId: string | null = null;

      if (regra && cliente.visitasCicloAtual >= regra.visitasNecessarias) {
        const codigo = await this.gerarCodigoUnico(db, empresaId);
        const validoAte = fimDoDiaNoFuso(somarDias(hojeNoFuso(fusoHorario, agora), regra.validadeCupomDias), fusoHorario);

        const cupom = await db.cupom.create({
          data: {
            empresaId,
            codigo,
            origem: OrigemCupom.FIDELIDADE,
            status: StatusCupom.ATIVO,
            clienteId,
            regraFidelidadeId: regra.id,
            agendamentoOrigemId: opcoes.agendamentoOrigemId ?? null,
            tipoRecompensa: regra.tipoRecompensa,
            descontoBp: regra.descontoBp,
            descontoValorCentavos: regra.descontoValorCentavos,
            servicoId: regra.servicoId,
            descricaoBrinde: regra.descricaoBrinde,
            validoDe: agora,
            validoAte,
          },
          include: INCLUDE_CUPOM,
        });

        cliente = await db.cliente.update({
          where: { empresaId_id: { empresaId, id: clienteId } },
          data: { visitasCicloAtual: 0 },
        });

        cupomGerado = toCupomDTO(cupom, strategy);
        if (this.notificador) {
          notificacaoWhatsappLogId = await this.notificador.prepararCupomGanho(db, empresaId, cupom.id);
        }
      }

      return {
        cupomGerado,
        progressoAtual: calcularProgresso(cliente, regra, strategy),
        notificacaoWhatsappLogId,
      };
    };

    if (tx) {
      // Dentro da transação do chamador: ele chama notificarAposCommit depois do commit
      return executar(tx);
    }
    const resultado = await this.prisma.$transaction(executar);
    await this.notificarAposCommit(resultado);
    return resultado;
  }

  private async gerarCodigoUnico(db: Db, empresaId: string): Promise<string> {
    for (let tentativa = 0; tentativa < MAX_TENTATIVAS_CODIGO; tentativa++) {
      const codigo = gerarCodigoCupom();
      const existente = await db.cupom.findUnique({
        where: { empresaId_codigo: { empresaId, codigo } },
        select: { id: true },
      });
      if (!existente) return codigo;
    }
    throw new ConflictError("Não foi possível gerar um código de cupom único; tente novamente");
  }

  // ---------------------------------------------------------------------------
  // Cupons
  // ---------------------------------------------------------------------------

  /** Marca como EXPIRADO os cupons ATIVO com validade vencida (expiração preguiçosa). */
  async expirarCuponsVencidos(empresaId: string, db: Db = this.prisma): Promise<number> {
    const { count } = await db.cupom.updateMany({
      where: { empresaId, status: StatusCupom.ATIVO, validoAte: { lt: new Date() } },
      data: { status: StatusCupom.EXPIRADO },
    });
    return count;
  }

  async listarCupons(empresaId: string, filtros: CupomListQuery): Promise<Paginado<CupomDTO>> {
    const { strategy } = await this.contextoEmpresa(empresaId);
    await this.expirarCuponsVencidos(empresaId);

    const where: Prisma.CupomWhereInput = {
      empresaId,
      ...(filtros.status ? { status: filtros.status } : {}),
      ...(filtros.clienteId ? { clienteId: filtros.clienteId } : {}),
      ...(filtros.origem ? { origem: filtros.origem } : {}),
      ...(filtros.codigo ? { codigo: { contains: filtros.codigo.toUpperCase() } } : {}),
    };

    const [total, cupons] = await this.prisma.$transaction([
      this.prisma.cupom.count({ where }),
      this.prisma.cupom.findMany({
        where,
        orderBy: { createdAt: "desc" },
        include: INCLUDE_CUPOM,
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      cupons.map((cupom) => toCupomDTO(cupom, strategy)),
      total,
      filtros,
    );
  }

  /**
   * Checa se o cupom pode ser usado no PDV: existência, status, período de
   * validade, vínculo com o cliente, valor mínimo e serviço exigido.
   * Não altera o cupom (o consumo acontece na finalização da venda).
   */
  async validarCupom(empresaId: string, input: CupomValidarInput): Promise<ResultadoValidacaoCupom> {
    const { strategy } = await this.contextoEmpresa(empresaId);
    const agora = new Date();

    const cupom = await this.prisma.cupom.findUnique({
      where: { empresaId_codigo: { empresaId, codigo: input.codigo } },
      include: INCLUDE_CUPOM,
    });

    const invalido = (
      motivo: MotivoCupomInvalido,
      mensagem: string,
      registro: CupomComRelacoes | null = cupom,
    ): ResultadoValidacaoCupom => ({
      valido: false,
      motivo,
      mensagem,
      cupom: registro ? toCupomDTO(registro, strategy) : null,
      descontoCalculadoCentavos: null,
    });

    if (!cupom) {
      return invalido("NAO_ENCONTRADO", "Cupom não encontrado");
    }

    if (cupom.status === StatusCupom.UTILIZADO) {
      return invalido("UTILIZADO", "Cupom já foi utilizado");
    }
    if (cupom.status === StatusCupom.CANCELADO) {
      return invalido("CANCELADO", "Cupom cancelado");
    }
    if (cupom.status === StatusCupom.EXPIRADO || (cupom.validoAte && cupom.validoAte < agora)) {
      if (cupom.status === StatusCupom.ATIVO) {
        const expirado = await this.prisma.cupom.update({
          where: { empresaId_id: { empresaId, id: cupom.id } },
          data: { status: StatusCupom.EXPIRADO },
          include: INCLUDE_CUPOM,
        });
        return invalido("EXPIRADO", "Cupom expirado", expirado);
      }
      return invalido("EXPIRADO", "Cupom expirado");
    }
    if (cupom.validoDe > agora) {
      return invalido("AINDA_NAO_VALIDO", "Cupom ainda não está válido");
    }

    if (cupom.clienteId) {
      if (!input.clienteId) {
        return invalido("CLIENTE_OBRIGATORIO", "Cupom nominal: informe o cliente titular da venda");
      }
      if (input.clienteId !== cupom.clienteId) {
        return invalido("CLIENTE_DIFERENTE", "Cupom pertence a outro cliente");
      }
    }

    if (
      cupom.valorMinimoCentavos !== null &&
      input.valorCompraCentavos !== undefined &&
      input.valorCompraCentavos < cupom.valorMinimoCentavos
    ) {
      return invalido(
        "VALOR_MINIMO",
        `Valor mínimo da compra para este cupom: ${strategy.formatarMoeda(cupom.valorMinimoCentavos)}`,
      );
    }

    if (
      cupom.tipoRecompensa === TipoRecompensa.SERVICO_GRATIS &&
      cupom.servicoId &&
      input.servicoIds !== undefined &&
      !input.servicoIds.includes(cupom.servicoId)
    ) {
      return invalido(
        "SERVICO_NAO_INCLUIDO",
        `Cupom válido apenas para o serviço: ${cupom.servico?.nome ?? "serviço vinculado"}`,
      );
    }

    return {
      valido: true,
      motivo: null,
      mensagem: "Cupom válido",
      cupom: toCupomDTO(cupom, strategy),
      descontoCalculadoCentavos:
        input.valorCompraCentavos !== undefined ? this.calcularDesconto(cupom, input.valorCompraCentavos) : null,
    };
  }

  /** Desconto em centavos, nunca maior que o valor da compra. */
  private calcularDesconto(cupom: CupomComRelacoes, valorCompraCentavos: number): number {
    let desconto = 0;
    switch (cupom.tipoRecompensa) {
      case TipoRecompensa.DESCONTO_PERCENTUAL:
        desconto = Math.floor((valorCompraCentavos * (cupom.descontoBp ?? 0)) / 10_000);
        break;
      case TipoRecompensa.DESCONTO_VALOR:
        desconto = cupom.descontoValorCentavos ?? 0;
        break;
      case TipoRecompensa.SERVICO_GRATIS:
        desconto = cupom.servico?.precoCentavos ?? 0;
        break;
      case TipoRecompensa.BRINDE:
        desconto = 0;
        break;
    }
    return Math.max(0, Math.min(desconto, valorCompraCentavos));
  }
}
