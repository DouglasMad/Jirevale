import { z } from "zod";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Prisma, PrismaClient, Servico } from "../../generated/prisma/client.js";
import { PapelUsuario, StatusAgendamento } from "../../generated/prisma/enums.js";
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from "../../shared/errors/AppError.js";
import {
  diaDaSemana,
  diferencaEmDias,
  formatarDataCivil,
  formatarMinutos,
  hojeNoFuso,
  horarioLocalNoFuso,
  instanteNoFuso,
  minutosDeHorario,
  parseDataCivil,
  somarDias,
  type DataCivil,
} from "../../shared/utils/timezone.js";

type Db = PrismaClient | Prisma.TransactionClient;

const MS_POR_MINUTO = 60_000;

/** Status que ocupam a agenda do profissional (bloqueiam o horário). */
export const STATUS_OCUPAM_AGENDA: StatusAgendamento[] = [
  StatusAgendamento.PENDENTE,
  StatusAgendamento.CONFIRMADO,
  StatusAgendamento.EM_ATENDIMENTO,
  StatusAgendamento.CONCLUIDO,
];

/** Quantos dias à frente o link público permite agendar. */
export const JANELA_PUBLICA_DIAS = 90;

/**
 * Jornada usada quando nem a empresa nem o profissional configuraram horários:
 * segunda a sábado, 09:00–18:00 (no fuso da empresa).
 */
const HORARIO_PADRAO_TEXTO: Record<string, Array<{ inicio: string; fim: string }>> = {
  "1": [{ inicio: "09:00", fim: "18:00" }],
  "2": [{ inicio: "09:00", fim: "18:00" }],
  "3": [{ inicio: "09:00", fim: "18:00" }],
  "4": [{ inicio: "09:00", fim: "18:00" }],
  "5": [{ inicio: "09:00", fim: "18:00" }],
  "6": [{ inicio: "09:00", fim: "18:00" }],
};

// =============================================================================
// Tipos
// =============================================================================

/** Intervalo em minutos desde a meia-noite local. `fim` é exclusivo. */
export interface IntervaloMinutos {
  inicio: number;
  fim: number;
}

/** Jornada semanal: chave = dia da semana (0 = domingo ... 6 = sábado). */
export type HorarioSemanal = Map<number, IntervaloMinutos[]>;

export interface ContextoAgenda {
  empresaId: string;
  fusoHorario: string;
  intervaloSlotMinutos: number;
  antecedenciaMinimaMinutos: number;
  agendamentoOnlineAtivo: boolean;
  confirmacaoAutomatica: boolean;
  horarioEmpresa: HorarioSemanal | null;
  strategy: CountryStrategy;
}

export interface ProfissionalAgenda {
  id: string;
  nome: string;
  corAgenda: string | null;
  horarioTrabalho: HorarioSemanal | null;
}

export interface SlotDTO {
  inicio: Date;
  fim: Date;
  /** Hora local de início, HH:mm (fuso da empresa) */
  horario: string;
}

export interface ServicoResumoDTO {
  id: string;
  nome: string;
  duracaoMinutos: number;
  precoCentavos: number;
  precoFormatado: string;
}

export interface ProfissionalResumoDTO {
  id: string;
  nome: string;
  corAgenda: string | null;
}

export interface AgendaProfissionalDTO {
  profissional: ProfissionalResumoDTO;
  trabalhaNoDia: boolean;
  /** Janelas de atendimento do dia, HH:mm (fuso da empresa) */
  janelas: Array<{ inicio: string; fim: string }>;
  slots: SlotDTO[];
}

export interface DisponibilidadeResponse extends AgendaProfissionalDTO {
  data: string;
  fusoHorario: string;
  servico: ServicoResumoDTO;
  total: number;
}

export interface SlotQualquerProfissionalDTO extends SlotDTO {
  profissionaisDisponiveis: ProfissionalResumoDTO[];
}

export interface DisponibilidadeDiaResponse {
  data: string;
  fusoHorario: string;
  servico: ServicoResumoDTO;
  profissionais: AgendaProfissionalDTO[];
  /** União dos horários livres: qualquer profissional disponível */
  qualquerProfissional: SlotQualquerProfissionalDTO[];
}

export interface OpcoesConsulta {
  /** Consulta do link público: aplica antecedência mínima, janela máxima e somente serviços online */
  publico: boolean;
  agora?: Date;
}

export interface VerificacaoHorario {
  ctx: ContextoAgenda;
  profissional: ProfissionalAgenda;
  duracaoMinutos: number;
  inicio: Date;
  /** Exige que [inicio, fim] caiba numa janela de atendimento do profissional */
  exigirJanela: boolean;
  /** Exige que o início coincida com a grade de slots (link público) */
  exigirGrade: boolean;
  /** Instante mínimo permitido para o início (agora / agora + antecedência) */
  inicioMinimo?: Date;
  /** Agendamento ignorado na checagem de conflito (reagendamento) */
  ignorarAgendamentoId?: string;
}

export type ResultadoVerificacao =
  | { ok: true; fim: Date }
  | { ok: false; motivo: "FORA_DO_EXPEDIENTE" | "FORA_DA_GRADE" | "ANTECEDENCIA" | "CONFLITO"; mensagem: string; conflitos?: Array<{ id: string; inicio: Date; fim: Date }> };

// =============================================================================
// Jornada (horário de funcionamento / trabalho)
// =============================================================================

const horarioJsonSchema = z.record(
  z.string().regex(/^[0-6]$/),
  z.array(z.object({ inicio: z.string(), fim: z.string() })),
);

/**
 * Lê o JSON de `empresas.horario_funcionamento` / `usuarios.horario_trabalho`
 * no formato { "1": [{ "inicio": "09:00", "fim": "18:00" }], ... }.
 * Retorna `null` quando ausente ou inválido (cai no próximo nível de fallback).
 */
export function parseHorarioSemanal(valor: Prisma.JsonValue | null | undefined): HorarioSemanal | null {
  if (valor === null || valor === undefined) return null;
  const resultado = horarioJsonSchema.safeParse(valor);
  if (!resultado.success) return null;

  const semanal: HorarioSemanal = new Map();
  for (const [dia, faixas] of Object.entries(resultado.data)) {
    const intervalos: IntervaloMinutos[] = [];
    for (const faixa of faixas) {
      const inicio = minutosDeHorario(faixa.inicio);
      const fim = minutosDeHorario(faixa.fim);
      if (inicio === null || fim === null || fim <= inicio) continue;
      intervalos.push({ inicio, fim });
    }
    semanal.set(Number(dia), normalizarIntervalos(intervalos));
  }
  return semanal;
}

export const HORARIO_PADRAO = parseHorarioSemanal(HORARIO_PADRAO_TEXTO) as HorarioSemanal;

/** Ordena e funde intervalos sobrepostos/contíguos. */
function normalizarIntervalos(intervalos: IntervaloMinutos[]): IntervaloMinutos[] {
  const ordenados = [...intervalos].sort((a, b) => a.inicio - b.inicio);
  const resultado: IntervaloMinutos[] = [];
  for (const atual of ordenados) {
    const ultimo = resultado[resultado.length - 1];
    if (ultimo && atual.inicio <= ultimo.fim) {
      ultimo.fim = Math.max(ultimo.fim, atual.fim);
    } else {
      resultado.push({ ...atual });
    }
  }
  return resultado;
}

/** Interseção de duas listas de intervalos (já normalizadas). */
function intersecao(a: IntervaloMinutos[], b: IntervaloMinutos[]): IntervaloMinutos[] {
  const resultado: IntervaloMinutos[] = [];
  for (const x of a) {
    for (const y of b) {
      const inicio = Math.max(x.inicio, y.inicio);
      const fim = Math.min(x.fim, y.fim);
      if (fim > inicio) resultado.push({ inicio, fim });
    }
  }
  return normalizarIntervalos(resultado);
}

/**
 * Janelas de atendimento do profissional numa data (minutos locais):
 * - empresa e profissional configurados → interseção (só atende com a loja aberta);
 * - apenas um configurado → o configurado;
 * - nenhum → jornada padrão (seg–sáb 09:00–18:00).
 */
export function janelasDoDia(ctx: ContextoAgenda, profissional: ProfissionalAgenda, data: DataCivil): IntervaloMinutos[] {
  const dia = diaDaSemana(data);
  const daEmpresa = ctx.horarioEmpresa ? (ctx.horarioEmpresa.get(dia) ?? []) : null;
  const doProfissional = profissional.horarioTrabalho ? (profissional.horarioTrabalho.get(dia) ?? []) : null;

  if (daEmpresa && doProfissional) return intersecao(daEmpresa, doProfissional);
  if (doProfissional) return doProfissional;
  if (daEmpresa) return daEmpresa;
  return HORARIO_PADRAO.get(dia) ?? [];
}

function sobrepoe(aInicio: Date, aFim: Date, bInicio: Date, bFim: Date): boolean {
  return aInicio.getTime() < bFim.getTime() && aFim.getTime() > bInicio.getTime();
}

function somarMinutos(instante: Date, minutos: number): Date {
  return new Date(instante.getTime() + minutos * MS_POR_MINUTO);
}

// =============================================================================
// Serviço
// =============================================================================

export class DisponibilidadeService {
  constructor(private readonly prisma: PrismaClient) {}

  // ---------------------------------------------------------------------------
  // Carregamento de contexto
  // ---------------------------------------------------------------------------

  async carregarContexto(empresaId: string, db: Db = this.prisma): Promise<ContextoAgenda> {
    const empresa = await db.empresa.findUnique({
      where: { id: empresaId },
      select: {
        id: true,
        pais: true,
        fusoHorario: true,
        intervaloSlotMinutos: true,
        antecedenciaMinimaMinutos: true,
        agendamentoOnlineAtivo: true,
        confirmacaoAutomatica: true,
        horarioFuncionamento: true,
      },
    });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return {
      empresaId: empresa.id,
      fusoHorario: empresa.fusoHorario,
      intervaloSlotMinutos: Math.max(5, empresa.intervaloSlotMinutos),
      antecedenciaMinimaMinutos: Math.max(0, empresa.antecedenciaMinimaMinutos),
      agendamentoOnlineAtivo: empresa.agendamentoOnlineAtivo,
      confirmacaoAutomatica: empresa.confirmacaoAutomatica,
      horarioEmpresa: parseHorarioSemanal(empresa.horarioFuncionamento),
      strategy: CountryFactory.get(empresa.pais),
    };
  }

  /** Profissional = usuário ativo da empresa com `atende_clientes = true`. */
  async buscarProfissional(empresaId: string, profissionalId: string, db: Db = this.prisma): Promise<ProfissionalAgenda> {
    const usuario = await db.usuario.findUnique({
      where: { empresaId_id: { empresaId, id: profissionalId } },
      select: { id: true, nome: true, corAgenda: true, horarioTrabalho: true, ativo: true, atendeClientes: true, papel: true },
    });
    if (!usuario || usuario.papel === PapelUsuario.ADMIN_GERAL) {
      throw new NotFoundError("Profissional não encontrado");
    }
    if (!usuario.ativo || !usuario.atendeClientes) {
      throw new BadRequestError("Este usuário não está ativo como profissional na agenda");
    }
    return {
      id: usuario.id,
      nome: usuario.nome,
      corAgenda: usuario.corAgenda,
      horarioTrabalho: parseHorarioSemanal(usuario.horarioTrabalho),
    };
  }

  async listarProfissionais(empresaId: string, db: Db = this.prisma): Promise<ProfissionalAgenda[]> {
    const usuarios = await db.usuario.findMany({
      where: { empresaId, ativo: true, atendeClientes: true, papel: { not: PapelUsuario.ADMIN_GERAL } },
      select: { id: true, nome: true, corAgenda: true, horarioTrabalho: true },
      orderBy: [{ nome: "asc" }, { id: "asc" }],
    });
    return usuarios.map((usuario) => ({
      id: usuario.id,
      nome: usuario.nome,
      corAgenda: usuario.corAgenda,
      horarioTrabalho: parseHorarioSemanal(usuario.horarioTrabalho),
    }));
  }

  /** Serviço ativo da empresa (no link público, também precisa estar disponível online). */
  async buscarServico(empresaId: string, servicoId: string, opcoes: { publico: boolean }, db: Db = this.prisma): Promise<Servico> {
    const servico = await db.servico.findUnique({ where: { empresaId_id: { empresaId, id: servicoId } } });
    if (!servico || (opcoes.publico && (!servico.ativo || !servico.disponivelOnline))) {
      throw new NotFoundError("Serviço não encontrado");
    }
    if (!servico.ativo) {
      throw new BadRequestError("Serviço inativo não pode ser agendado");
    }
    return servico;
  }

  // ---------------------------------------------------------------------------
  // Concorrência
  // ---------------------------------------------------------------------------

  /**
   * Serializa as escritas na agenda de um profissional até o fim da transação
   * (pg_advisory_xact_lock). Toda criação/reagendamento chama isto ANTES de
   * reconferir conflitos, impedindo agendamento duplo simultâneo.
   */
  async bloquearAgenda(tx: Prisma.TransactionClient, empresaId: string, profissionalId: string): Promise<void> {
    const chave = `agenda:${empresaId}:${profissionalId}`;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${chave}, 0))`;
  }

  // ---------------------------------------------------------------------------
  // Cálculo de slots
  // ---------------------------------------------------------------------------

  /** Agendamentos que ocupam a agenda dos profissionais no intervalo [de, ate). */
  private async ocupacoes(
    db: Db,
    empresaId: string,
    profissionalIds: string[],
    de: Date,
    ate: Date,
    ignorarAgendamentoId?: string,
  ): Promise<Map<string, Array<{ id: string; inicio: Date; fim: Date }>>> {
    const mapa = new Map<string, Array<{ id: string; inicio: Date; fim: Date }>>();
    if (profissionalIds.length === 0) return mapa;

    const agendamentos = await db.agendamento.findMany({
      where: {
        empresaId,
        profissionalId: { in: profissionalIds },
        status: { in: STATUS_OCUPAM_AGENDA },
        inicio: { lt: ate },
        fim: { gt: de },
        ...(ignorarAgendamentoId ? { id: { not: ignorarAgendamentoId } } : {}),
      },
      select: { id: true, profissionalId: true, inicio: true, fim: true },
      orderBy: { inicio: "asc" },
    });

    for (const agendamento of agendamentos) {
      const lista = mapa.get(agendamento.profissionalId) ?? [];
      lista.push({ id: agendamento.id, inicio: agendamento.inicio, fim: agendamento.fim });
      mapa.set(agendamento.profissionalId, lista);
    }
    return mapa;
  }

  /** Limites UTC do dia civil no fuso: [00:00 local, 00:00 local do dia seguinte). */
  private limitesDoDia(ctx: ContextoAgenda, data: DataCivil): { de: Date; ate: Date } {
    return {
      de: instanteNoFuso(data, ctx.fusoHorario),
      ate: instanteNoFuso(somarDias(data, 1), ctx.fusoHorario, 0, 0),
    };
  }

  private gerarSlots(
    ctx: ContextoAgenda,
    janelas: IntervaloMinutos[],
    data: DataCivil,
    duracaoMinutos: number,
    ocupados: Array<{ inicio: Date; fim: Date }>,
    inicioMinimo: Date,
  ): SlotDTO[] {
    const slots: SlotDTO[] = [];
    for (const janela of janelas) {
      for (let minuto = janela.inicio; minuto + duracaoMinutos <= janela.fim; minuto += ctx.intervaloSlotMinutos) {
        const inicio = instanteNoFuso(data, ctx.fusoHorario, Math.floor(minuto / 60), minuto % 60);
        const fim = somarMinutos(inicio, duracaoMinutos);
        if (inicio.getTime() < inicioMinimo.getTime()) continue;
        if (ocupados.some((ocupado) => sobrepoe(inicio, fim, ocupado.inicio, ocupado.fim))) continue;
        slots.push({ inicio, fim, horario: formatarMinutos(minuto) });
      }
    }
    return slots;
  }

  private inicioMinimo(ctx: ContextoAgenda, opcoes: OpcoesConsulta): Date {
    const agora = opcoes.agora ?? new Date();
    return opcoes.publico ? somarMinutos(agora, ctx.antecedenciaMinimaMinutos) : agora;
  }

  /** No link público, só datas entre hoje e hoje + JANELA_PUBLICA_DIAS. */
  validarDataPublica(ctx: ContextoAgenda, data: DataCivil, agora: Date): void {
    const hoje = hojeNoFuso(ctx.fusoHorario, agora);
    const dias = diferencaEmDias(hoje, data);
    if (dias < 0) {
      throw new BadRequestError("Não é possível agendar em datas passadas");
    }
    if (dias > JANELA_PUBLICA_DIAS) {
      throw new BadRequestError(`Agendamentos online podem ser feitos com até ${JANELA_PUBLICA_DIAS} dias de antecedência`);
    }
  }

  garantirOnlineAtivo(ctx: ContextoAgenda): void {
    if (!ctx.agendamentoOnlineAtivo) {
      throw new ForbiddenError("O agendamento online está desativado para esta empresa");
    }
  }

  servicoResumo(servico: Servico, strategy: CountryStrategy): ServicoResumoDTO {
    return {
      id: servico.id,
      nome: servico.nome,
      duracaoMinutos: servico.duracaoMinutos,
      precoCentavos: servico.precoCentavos,
      precoFormatado: strategy.formatarMoeda(servico.precoCentavos),
    };
  }

  private agendaDoProfissional(
    ctx: ContextoAgenda,
    profissional: ProfissionalAgenda,
    data: DataCivil,
    duracaoMinutos: number,
    ocupados: Array<{ inicio: Date; fim: Date }>,
    inicioMinimo: Date,
  ): AgendaProfissionalDTO {
    const janelas = janelasDoDia(ctx, profissional, data);
    return {
      profissional: { id: profissional.id, nome: profissional.nome, corAgenda: profissional.corAgenda },
      trabalhaNoDia: janelas.length > 0,
      janelas: janelas.map((janela) => ({ inicio: formatarMinutos(janela.inicio), fim: formatarMinutos(janela.fim) })),
      slots: this.gerarSlots(ctx, janelas, data, duracaoMinutos, ocupados, inicioMinimo),
    };
  }

  /** Horários livres de UM profissional para um serviço numa data. */
  async disponibilidade(
    empresaId: string,
    consulta: { profissionalId: string; servicoId: string; data: string },
    opcoes: OpcoesConsulta,
  ): Promise<DisponibilidadeResponse> {
    const agora = opcoes.agora ?? new Date();
    const ctx = await this.carregarContexto(empresaId);
    const data = parseDataCivil(consulta.data);
    if (opcoes.publico) {
      this.garantirOnlineAtivo(ctx);
      this.validarDataPublica(ctx, data, agora);
    }

    const [servico, profissional] = await Promise.all([
      this.buscarServico(empresaId, consulta.servicoId, { publico: opcoes.publico }),
      this.buscarProfissional(empresaId, consulta.profissionalId),
    ]);

    const { de, ate } = this.limitesDoDia(ctx, data);
    const ocupacoes = await this.ocupacoes(this.prisma, empresaId, [profissional.id], de, ate);
    const agenda = this.agendaDoProfissional(
      ctx,
      profissional,
      data,
      servico.duracaoMinutos,
      ocupacoes.get(profissional.id) ?? [],
      this.inicioMinimo(ctx, { ...opcoes, agora }),
    );

    return {
      data: formatarDataCivil(data),
      fusoHorario: ctx.fusoHorario,
      servico: this.servicoResumo(servico, ctx.strategy),
      ...agenda,
      total: agenda.slots.length,
    };
  }

  /** Horários livres de todos os profissionais (ou de um) + visão "qualquer profissional". */
  async disponibilidadeDia(
    empresaId: string,
    consulta: { servicoId: string; data: string; profissionalId?: string | undefined },
    opcoes: OpcoesConsulta,
  ): Promise<DisponibilidadeDiaResponse> {
    const agora = opcoes.agora ?? new Date();
    const ctx = await this.carregarContexto(empresaId);
    const data = parseDataCivil(consulta.data);
    if (opcoes.publico) {
      this.garantirOnlineAtivo(ctx);
      this.validarDataPublica(ctx, data, agora);
    }

    const servico = await this.buscarServico(empresaId, consulta.servicoId, { publico: opcoes.publico });
    const profissionais = consulta.profissionalId
      ? [await this.buscarProfissional(empresaId, consulta.profissionalId)]
      : await this.listarProfissionais(empresaId);

    const { de, ate } = this.limitesDoDia(ctx, data);
    const ocupacoes = await this.ocupacoes(
      this.prisma,
      empresaId,
      profissionais.map((profissional) => profissional.id),
      de,
      ate,
    );
    const inicioMinimo = this.inicioMinimo(ctx, { ...opcoes, agora });

    const agendas = profissionais.map((profissional) =>
      this.agendaDoProfissional(ctx, profissional, data, servico.duracaoMinutos, ocupacoes.get(profissional.id) ?? [], inicioMinimo),
    );

    // União por instante de início
    const porInicio = new Map<number, SlotQualquerProfissionalDTO>();
    for (const agenda of agendas) {
      for (const slot of agenda.slots) {
        const chave = slot.inicio.getTime();
        const existente = porInicio.get(chave);
        if (existente) {
          existente.profissionaisDisponiveis.push(agenda.profissional);
        } else {
          porInicio.set(chave, { ...slot, profissionaisDisponiveis: [agenda.profissional] });
        }
      }
    }

    return {
      data: formatarDataCivil(data),
      fusoHorario: ctx.fusoHorario,
      servico: this.servicoResumo(servico, ctx.strategy),
      profissionais: agendas,
      qualquerProfissional: [...porInicio.values()].sort((a, b) => a.inicio.getTime() - b.inicio.getTime()),
    };
  }

  // ---------------------------------------------------------------------------
  // Verificação de um horário específico (usada nas escritas, dentro da transação)
  // ---------------------------------------------------------------------------

  async verificarHorario(db: Db, params: VerificacaoHorario): Promise<ResultadoVerificacao> {
    const { ctx, profissional, duracaoMinutos, inicio } = params;
    const fim = somarMinutos(inicio, duracaoMinutos);

    if (params.inicioMinimo && inicio.getTime() < params.inicioMinimo.getTime()) {
      return {
        ok: false,
        motivo: "ANTECEDENCIA",
        mensagem:
          ctx.antecedenciaMinimaMinutos > 0 && params.exigirGrade
            ? `O horário precisa respeitar a antecedência mínima de ${ctx.antecedenciaMinimaMinutos} minutos`
            : "Não é possível agendar em um horário que já passou",
      };
    }

    if (params.exigirJanela) {
      const local = horarioLocalNoFuso(inicio, ctx.fusoHorario);
      const minutoInicio = local.hora * 60 + local.minuto;
      const minutoFim = minutoInicio + duracaoMinutos;
      const janelas = janelasDoDia(ctx, profissional, local.data);
      const janela = janelas.find((j) => minutoInicio >= j.inicio && minutoFim <= j.fim);

      if (!janela || inicio.getUTCSeconds() !== 0 || inicio.getUTCMilliseconds() !== 0) {
        return {
          ok: false,
          motivo: "FORA_DO_EXPEDIENTE",
          mensagem: "Horário fora do expediente do profissional",
        };
      }
      if (params.exigirGrade && (minutoInicio - janela.inicio) % ctx.intervaloSlotMinutos !== 0) {
        return {
          ok: false,
          motivo: "FORA_DA_GRADE",
          mensagem: `O horário deve seguir a grade de ${ctx.intervaloSlotMinutos} minutos a partir de ${formatarMinutos(janela.inicio)}`,
        };
      }
    }

    const ocupacoes = await this.ocupacoes(db, ctx.empresaId, [profissional.id], inicio, fim, params.ignorarAgendamentoId);
    const conflitos = ocupacoes.get(profissional.id) ?? [];
    if (conflitos.length > 0) {
      return {
        ok: false,
        motivo: "CONFLITO",
        mensagem: "Horário indisponível: o profissional já possui agendamento neste período",
        conflitos,
      };
    }

    return { ok: true, fim };
  }

  /** Igual a `verificarHorario`, mas lança 409/400 em caso de indisponibilidade. */
  async garantirHorarioLivre(db: Db, params: VerificacaoHorario): Promise<Date> {
    const resultado = await this.verificarHorario(db, params);
    if (resultado.ok) return resultado.fim;

    if (resultado.motivo === "CONFLITO") {
      throw new ConflictError(resultado.mensagem, {
        motivo: resultado.motivo,
        conflitos: resultado.conflitos?.map((conflito) => ({ id: conflito.id, inicio: conflito.inicio, fim: conflito.fim })),
      });
    }
    throw new ConflictError(resultado.mensagem, { motivo: resultado.motivo });
  }
}
