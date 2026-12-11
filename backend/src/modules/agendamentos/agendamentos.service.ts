import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { FinanceiroLancamento, Prisma, PrismaClient } from "../../generated/prisma/client.js";
import {
  MetodoPagamento,
  OrigemAgendamento,
  OrigemLancamento,
  StatusAgendamento,
  StatusLancamento,
  TipoLancamento,
} from "../../generated/prisma/enums.js";
import { BadRequestError, ConflictError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import {
  dataCivilDeDate,
  dataCivilParaDate,
  fimDoDiaNoFuso,
  formatarDataCivil,
  formatarMinutos,
  hojeNoFuso,
  horarioLocalNoFuso,
  instanteNoFuso,
  parseDataCivil,
} from "../../shared/utils/timezone.js";
import type { FidelidadeService, ResultadoRegistroVisita } from "../fidelidade/fidelidade.service.js";
import type {
  AgendamentoCreateInput,
  AgendamentoListQuery,
  AgendamentoReagendarInput,
  AgendamentoStatusInput,
} from "./agendamentos.schema.js";
import type { DisponibilidadeService } from "./disponibilidade.service.js";

type Db = PrismaClient | Prisma.TransactionClient;

/** Categoria financeira usada nas receitas geradas por agendamentos concluídos. */
export const CATEGORIA_RECEITA_SERVICOS = "SERVICOS";

/** Máquina de estados do agendamento. CONCLUIDO, CANCELADO e FALTOU são finais. */
export const TRANSICOES_STATUS: Record<StatusAgendamento, readonly StatusAgendamento[]> = {
  [StatusAgendamento.PENDENTE]: [
    StatusAgendamento.CONFIRMADO,
    StatusAgendamento.EM_ATENDIMENTO,
    StatusAgendamento.CONCLUIDO,
    StatusAgendamento.CANCELADO,
    StatusAgendamento.FALTOU,
  ],
  [StatusAgendamento.CONFIRMADO]: [
    StatusAgendamento.EM_ATENDIMENTO,
    StatusAgendamento.CONCLUIDO,
    StatusAgendamento.CANCELADO,
    StatusAgendamento.FALTOU,
  ],
  [StatusAgendamento.EM_ATENDIMENTO]: [StatusAgendamento.CONCLUIDO, StatusAgendamento.CANCELADO],
  [StatusAgendamento.CONCLUIDO]: [],
  [StatusAgendamento.CANCELADO]: [],
  [StatusAgendamento.FALTOU]: [],
};

/** Só agendamentos ainda não iniciados podem ser reagendados. */
const STATUS_REAGENDAVEIS: readonly StatusAgendamento[] = [StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO];

const INCLUDE_AGENDAMENTO = {
  cliente: { select: { id: true, nome: true, telefone: true } },
  profissional: { select: { id: true, nome: true, corAgenda: true } },
  servico: { select: { id: true, nome: true } },
} as const satisfies Prisma.AgendamentoInclude;

type AgendamentoCompleto = Prisma.AgendamentoGetPayload<{ include: typeof INCLUDE_AGENDAMENTO }>;

// =============================================================================
// DTOs
// =============================================================================

export interface AgendamentoDTO {
  id: string;
  inicio: Date;
  fim: Date;
  /** Data e horas locais (fuso da empresa) */
  dataLocal: string;
  horaInicio: string;
  horaFim: string;
  status: StatusAgendamento;
  origem: OrigemAgendamento;
  precoCentavos: number;
  precoFormatado: string;
  duracaoMinutos: number;
  observacoes: string | null;
  cliente: { id: string; nome: string; telefone: string; telefoneFormatado: string };
  profissional: { id: string; nome: string; corAgenda: string | null };
  servico: { id: string; nome: string };
  confirmadoEm: Date | null;
  iniciadoEm: Date | null;
  concluidoEm: Date | null;
  canceladoEm: Date | null;
  motivoCancelamento: string | null;
  fidelidadeContabilizada: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface LancamentoResumoDTO {
  id: string;
  tipo: TipoLancamento;
  status: StatusLancamento;
  origem: OrigemLancamento;
  descricao: string;
  categoria: string | null;
  valorCentavos: number;
  valorFormatado: string;
  metodoPagamento: MetodoPagamento | null;
  /** AAAA-MM-DD */
  dataVencimento: string;
  dataPagamento: Date | null;
}

export interface AlteracaoStatusResponse {
  agendamento: AgendamentoDTO;
  statusAnterior: StatusAgendamento;
  /** Preenchido quando a conclusão contabilizou a visita no motor de fidelidade */
  fidelidade: ResultadoRegistroVisita | null;
  /** Receita vinculada ao agendamento (criada agora ou já existente) */
  lancamento: LancamentoResumoDTO | null;
  lancamentoCriado: boolean;
}

interface ContextoRegional {
  fusoHorario: string;
  strategy: CountryStrategy;
}

export function toAgendamentoDTO(agendamento: AgendamentoCompleto, ctx: ContextoRegional): AgendamentoDTO {
  const localInicio = horarioLocalNoFuso(agendamento.inicio, ctx.fusoHorario);
  const localFim = horarioLocalNoFuso(agendamento.fim, ctx.fusoHorario);
  const paisTelefone = CountryFactory.detectarPaisPorTelefone(agendamento.cliente.telefone) ?? ctx.strategy.pais;

  return {
    id: agendamento.id,
    inicio: agendamento.inicio,
    fim: agendamento.fim,
    dataLocal: formatarDataCivil(localInicio.data),
    horaInicio: formatarMinutos(localInicio.hora * 60 + localInicio.minuto),
    horaFim: formatarMinutos(localFim.hora * 60 + localFim.minuto),
    status: agendamento.status,
    origem: agendamento.origem,
    precoCentavos: agendamento.precoCentavos,
    precoFormatado: ctx.strategy.formatarMoeda(agendamento.precoCentavos),
    duracaoMinutos: agendamento.duracaoMinutos,
    observacoes: agendamento.observacoes,
    cliente: {
      id: agendamento.cliente.id,
      nome: agendamento.cliente.nome,
      telefone: agendamento.cliente.telefone,
      telefoneFormatado: CountryFactory.get(paisTelefone).formatarTelefone(agendamento.cliente.telefone),
    },
    profissional: agendamento.profissional,
    servico: agendamento.servico,
    confirmadoEm: agendamento.confirmadoEm,
    iniciadoEm: agendamento.iniciadoEm,
    concluidoEm: agendamento.concluidoEm,
    canceladoEm: agendamento.canceladoEm,
    motivoCancelamento: agendamento.motivoCancelamento,
    fidelidadeContabilizada: agendamento.fidelidadeContabilizada,
    createdAt: agendamento.createdAt,
    updatedAt: agendamento.updatedAt,
  };
}

export function toLancamentoResumoDTO(lancamento: FinanceiroLancamento, strategy: CountryStrategy): LancamentoResumoDTO {
  return {
    id: lancamento.id,
    tipo: lancamento.tipo,
    status: lancamento.status,
    origem: lancamento.origem,
    descricao: lancamento.descricao,
    categoria: lancamento.categoria,
    valorCentavos: lancamento.valorCentavos,
    valorFormatado: strategy.formatarMoeda(lancamento.valorCentavos),
    metodoPagamento: lancamento.metodoPagamento,
    dataVencimento: formatarDataCivil(dataCivilDeDate(lancamento.dataVencimento)),
    dataPagamento: lancamento.dataPagamento,
  };
}

// =============================================================================
// Serviço
// =============================================================================

export class AgendamentosService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly disponibilidadeService: DisponibilidadeService,
    private readonly fidelidadeService: FidelidadeService,
  ) {}

  private async contextoRegional(empresaId: string, db: Db = this.prisma): Promise<ContextoRegional> {
    const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { pais: true, fusoHorario: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { fusoHorario: empresa.fusoHorario, strategy: CountryFactory.get(empresa.pais) };
  }

  private async buscarCompleto(db: Db, empresaId: string, id: string): Promise<AgendamentoCompleto> {
    const agendamento = await db.agendamento.findUnique({
      where: { empresaId_id: { empresaId, id } },
      include: INCLUDE_AGENDAMENTO,
    });
    if (!agendamento) {
      throw new NotFoundError("Agendamento não encontrado");
    }
    return agendamento;
  }

  // ---------------------------------------------------------------------------
  // Leitura
  // ---------------------------------------------------------------------------

  async listar(empresaId: string, filtros: AgendamentoListQuery): Promise<Paginado<AgendamentoDTO>> {
    const ctx = await this.contextoRegional(empresaId);

    const where: Prisma.AgendamentoWhereInput = { empresaId };
    if (filtros.profissionalId) where.profissionalId = filtros.profissionalId;
    if (filtros.clienteId) where.clienteId = filtros.clienteId;
    if (filtros.servicoId) where.servicoId = filtros.servicoId;
    if (filtros.status) where.status = { in: filtros.status };

    // Datas civis interpretadas no fuso da empresa
    const intervalo: Prisma.DateTimeFilter = {};
    if (filtros.dataInicio) intervalo.gte = instanteNoFuso(parseDataCivil(filtros.dataInicio), ctx.fusoHorario);
    if (filtros.dataFim) intervalo.lte = fimDoDiaNoFuso(parseDataCivil(filtros.dataFim), ctx.fusoHorario);
    if (intervalo.gte || intervalo.lte) where.inicio = intervalo;

    const [total, agendamentos] = await this.prisma.$transaction([
      this.prisma.agendamento.count({ where }),
      this.prisma.agendamento.findMany({
        where,
        include: INCLUDE_AGENDAMENTO,
        orderBy: [{ inicio: filtros.ordem }, { id: "asc" }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      agendamentos.map((agendamento) => toAgendamentoDTO(agendamento, ctx)),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<AgendamentoDTO> {
    const [ctx, agendamento] = await Promise.all([
      this.contextoRegional(empresaId),
      this.buscarCompleto(this.prisma, empresaId, id),
    ]);
    return toAgendamentoDTO(agendamento, ctx);
  }

  // ---------------------------------------------------------------------------
  // Escrita
  // ---------------------------------------------------------------------------

  /**
   * Cria um agendamento pelo painel. Dentro da transação: bloqueia a agenda do
   * profissional (advisory lock), reconfere o horário e grava com snapshot de
   * preço e duração do serviço.
   */
  async criar(empresaId: string, input: AgendamentoCreateInput): Promise<AgendamentoDTO> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.disponibilidadeService.carregarContexto(empresaId, tx);

      const cliente = await tx.cliente.findUnique({
        where: { empresaId_id: { empresaId, id: input.clienteId } },
        select: { id: true, ativo: true },
      });
      if (!cliente) {
        throw new NotFoundError("Cliente não encontrado");
      }
      if (!cliente.ativo) {
        throw new BadRequestError("Cliente inativo; reative o cadastro antes de agendar");
      }

      const servico = await this.disponibilidadeService.buscarServico(empresaId, input.servicoId, { publico: false }, tx);
      const profissional = await this.disponibilidadeService.buscarProfissional(empresaId, input.profissionalId, tx);

      await this.disponibilidadeService.bloquearAgenda(tx, empresaId, profissional.id);
      const fim = await this.disponibilidadeService.garantirHorarioLivre(tx, {
        ctx,
        profissional,
        duracaoMinutos: servico.duracaoMinutos,
        inicio: input.inicio,
        exigirJanela: !input.encaixe,
        exigirGrade: false,
        ...(input.encaixe ? {} : { inicioMinimo: new Date() }),
      });

      const agora = new Date();
      const criado = await tx.agendamento.create({
        data: {
          empresaId,
          clienteId: cliente.id,
          profissionalId: profissional.id,
          servicoId: servico.id,
          inicio: input.inicio,
          fim,
          status: input.status,
          origem: OrigemAgendamento.PAINEL,
          precoCentavos: servico.precoCentavos,
          duracaoMinutos: servico.duracaoMinutos,
          observacoes: input.observacoes ?? null,
          confirmadoEm: input.status === StatusAgendamento.CONFIRMADO ? agora : null,
        },
        include: INCLUDE_AGENDAMENTO,
      });

      return toAgendamentoDTO(criado, { fusoHorario: ctx.fusoHorario, strategy: ctx.strategy });
    });
  }

  /**
   * Move o agendamento para outro horário (e opcionalmente outro profissional).
   * A duração é a do snapshot gravado no agendamento.
   */
  async reagendar(empresaId: string, id: string, input: AgendamentoReagendarInput): Promise<AgendamentoDTO> {
    return this.prisma.$transaction(async (tx) => {
      const ctx = await this.disponibilidadeService.carregarContexto(empresaId, tx);
      const atual = await this.buscarCompleto(tx, empresaId, id);

      if (!STATUS_REAGENDAVEIS.includes(atual.status)) {
        throw new ConflictError(`Agendamento com status ${atual.status} não pode ser reagendado`);
      }

      const profissionalId = input.profissionalId ?? atual.profissionalId;
      const profissional = await this.disponibilidadeService.buscarProfissional(empresaId, profissionalId, tx);

      await this.disponibilidadeService.bloquearAgenda(tx, empresaId, profissional.id);
      const fim = await this.disponibilidadeService.garantirHorarioLivre(tx, {
        ctx,
        profissional,
        duracaoMinutos: atual.duracaoMinutos,
        inicio: input.inicio,
        exigirJanela: !input.encaixe,
        exigirGrade: false,
        ignorarAgendamentoId: atual.id,
        ...(input.encaixe ? {} : { inicioMinimo: new Date() }),
      });

      // Atualização condicionada ao status lido: evita sobrescrever uma mudança concorrente
      const { count } = await tx.agendamento.updateMany({
        where: { empresaId, id, status: atual.status },
        data: {
          inicio: input.inicio,
          fim,
          profissionalId: profissional.id,
          // Novo horário → o lembrete precisa ser reenviado
          lembreteEnviadoEm: null,
          ...(input.observacoes !== undefined ? { observacoes: input.observacoes } : {}),
        },
      });
      if (count === 0) {
        throw new ConflictError("O agendamento foi alterado por outra operação; recarregue e tente novamente");
      }

      const atualizado = await this.buscarCompleto(tx, empresaId, id);
      return toAgendamentoDTO(atualizado, { fusoHorario: ctx.fusoHorario, strategy: ctx.strategy });
    });
  }

  /**
   * Altera o status seguindo a máquina de estados. Ao CONCLUIR, na MESMA transação:
   *  a) marca o agendamento como CONCLUIDO;
   *  b) contabiliza a visita no motor de fidelidade (pode gerar cupom);
   *  c) cria a receita (FinanceiroLancamento) se ainda não houver uma vinculada.
   */
  async alterarStatus(empresaId: string, id: string, input: AgendamentoStatusInput): Promise<AlteracaoStatusResponse> {
    const resposta = await this.prisma.$transaction(async (tx): Promise<AlteracaoStatusResponse> => {
      const ctx = await this.contextoRegional(empresaId, tx);
      const atual = await this.buscarCompleto(tx, empresaId, id);

      if (atual.status === input.status) {
        throw new ConflictError(`O agendamento já está com status ${input.status}`);
      }
      const permitidos = TRANSICOES_STATUS[atual.status];
      if (!permitidos.includes(input.status)) {
        throw new ConflictError(
          permitidos.length === 0
            ? `Agendamento com status ${atual.status} é final e não pode mudar de status`
            : `Transição inválida: ${atual.status} → ${input.status}. Permitidas: ${permitidos.join(", ")}`,
          { statusAtual: atual.status, permitidos },
        );
      }

      if (input.metodoPagamento && !ctx.strategy.isMetodoPagamentoPermitido(input.metodoPagamento)) {
        throw new ValidationError([
          {
            campo: "metodoPagamento",
            mensagem: `Método ${input.metodoPagamento} não é aceito em ${ctx.strategy.nomePais}. Use: ${ctx.strategy.metodosPagamento.join(", ")}`,
          },
        ]);
      }

      const agora = new Date();
      const data: Prisma.AgendamentoUpdateManyMutationInput = { status: input.status };
      switch (input.status) {
        case StatusAgendamento.CONFIRMADO:
          data.confirmadoEm = agora;
          break;
        case StatusAgendamento.EM_ATENDIMENTO:
          data.iniciadoEm = agora;
          if (!atual.confirmadoEm) data.confirmadoEm = agora;
          break;
        case StatusAgendamento.CONCLUIDO:
          data.concluidoEm = agora;
          if (!atual.iniciadoEm) data.iniciadoEm = atual.inicio < agora ? atual.inicio : agora;
          if (!atual.confirmadoEm) data.confirmadoEm = agora;
          break;
        case StatusAgendamento.CANCELADO:
          data.canceladoEm = agora;
          data.motivoCancelamento = input.motivoCancelamento ?? null;
          break;
        case StatusAgendamento.FALTOU:
        case StatusAgendamento.PENDENTE:
          break;
      }

      // (a) Atualização condicionada ao status lido (concorrência otimista)
      const { count } = await tx.agendamento.updateMany({
        where: { empresaId, id, status: atual.status },
        data,
      });
      if (count === 0) {
        throw new ConflictError("O agendamento foi alterado por outra operação; recarregue e tente novamente");
      }

      let fidelidade: ResultadoRegistroVisita | null = null;
      let lancamento: FinanceiroLancamento | null = null;
      let lancamentoCriado = false;

      if (input.status === StatusAgendamento.CONCLUIDO) {
        // (b) Motor de fidelidade — idempotente via fidelidade_contabilizada
        if (!atual.fidelidadeContabilizada) {
          fidelidade = await this.fidelidadeService.registrarVisita(empresaId, atual.clienteId, tx, {
            agendamentoOrigemId: atual.id,
          });
          await tx.agendamento.update({
            where: { empresaId_id: { empresaId, id } },
            data: { fidelidadeContabilizada: true },
          });
        }

        // (c) Receita vinculada ao agendamento (no máximo uma — unique empresa_id + agendamento_id)
        lancamento = await tx.financeiroLancamento.findFirst({ where: { empresaId, agendamentoId: atual.id } });
        if (!lancamento && atual.precoCentavos > 0) {
          const hoje = hojeNoFuso(ctx.fusoHorario, agora);
          lancamento = await tx.financeiroLancamento.create({
            data: {
              empresaId,
              tipo: TipoLancamento.RECEITA,
              status: input.pago ? StatusLancamento.PAGO : StatusLancamento.PENDENTE,
              origem: OrigemLancamento.AGENDAMENTO,
              descricao: `${atual.servico.nome} — ${atual.cliente.nome}`.slice(0, 200),
              categoria: CATEGORIA_RECEITA_SERVICOS,
              valorCentavos: atual.precoCentavos,
              metodoPagamento: input.metodoPagamento ?? null,
              dataVencimento: dataCivilParaDate(formatarDataCivil(hoje)),
              dataPagamento: input.pago ? agora : null,
              agendamentoId: atual.id,
              observacoes: `Receita automática do agendamento concluído (profissional: ${atual.profissional.nome})`,
            },
          });
          lancamentoCriado = true;
        }
      }

      const atualizado = await this.buscarCompleto(tx, empresaId, id);
      return {
        agendamento: toAgendamentoDTO(atualizado, ctx),
        statusAnterior: atual.status,
        fidelidade,
        lancamento: lancamento ? toLancamentoResumoDTO(lancamento, ctx.strategy) : null,
        lancamentoCriado,
      };
    });
    // Cupom ganho na conclusão: notificação WhatsApp só depois do commit
    await this.fidelidadeService.notificarAposCommit(resposta.fidelidade);
    return resposta;
  }
}
