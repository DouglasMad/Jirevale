import { Queue, Worker, type Job } from "bullmq";
import type { FastifyBaseLogger } from "fastify";
import { whatsappNotificacoes } from "../modules/whatsapp/whatsapp.notificacoes.js";
import { createRedisConnection, QUEUE_PREFIX, redis } from "./redis.connection.js";

export const AUTOMACOES_QUEUE = "whatsapp-automacoes";

/** Jobs recorrentes. Os padrões cron rodam em UTC; o fuso de cada empresa é tratado no processamento. */
export const AGENDADORES = {
  /** a) Lembretes: agendamentos nas próximas `lembreteHorasAntes` horas (padrão 2 h) sem lembrete */
  LEMBRETES: { id: "lembretes-agendamento", repeticao: { pattern: "*/15 * * * *" } },
  /** b) Aniversariantes: verificado a cada 15 min; cada empresa envia a partir do seu horário local */
  ANIVERSARIOS: { id: "aniversariantes-do-dia", repeticao: { pattern: "*/15 * * * *" } },
  /** c) Reativação de inativos: de hora em hora, dentro do horário comercial local */
  REATIVACAO: { id: "reativacao-clientes", repeticao: { pattern: "5 * * * *" } },
  /** Varredor do outbox: enfileira WhatsappLogs PENDENTES que ficaram sem job */
  DESPACHAR_PENDENTES: { id: "despachar-pendentes", repeticao: { every: 60_000 } },
} as const;

type NomeAutomacao = (typeof AGENDADORES)[keyof typeof AGENDADORES]["id"];

export const automacoesQueue = new Queue<Record<string, never>, unknown, NomeAutomacao>(AUTOMACOES_QUEUE, {
  connection: redis,
  prefix: QUEUE_PREFIX,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 10_000 },
    removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
    removeOnFail: { age: 7 * 24 * 60 * 60 },
  },
});

/**
 * Registra (ou atualiza) os agendadores. `upsertJobScheduler` é idempotente:
 * várias instâncias da API podem chamar sem duplicar os jobs.
 */
export async function registrarAgendadores(): Promise<void> {
  for (const agendador of Object.values(AGENDADORES)) {
    await automacoesQueue.upsertJobScheduler(agendador.id, agendador.repeticao, { name: agendador.id, data: {} });
  }
}

/** Executa uma automação pelo nome (usado pelo worker e por testes/rotinas manuais). */
export async function executarAutomacao(nome: NomeAutomacao, agora: Date = new Date()): Promise<unknown> {
  switch (nome) {
    case AGENDADORES.LEMBRETES.id:
      return whatsappNotificacoes.processarLembretes(agora);
    case AGENDADORES.ANIVERSARIOS.id:
      return whatsappNotificacoes.processarAniversarios(agora);
    case AGENDADORES.REATIVACAO.id:
      return whatsappNotificacoes.processarReativacao(agora);
    case AGENDADORES.DESPACHAR_PENDENTES.id:
      return { enfileirados: await whatsappNotificacoes.despacharPendentes(agora) };
    default:
      throw new Error(`Automação desconhecida: ${String(nome)}`);
  }
}

/** Worker das automações: concorrência 1 (cada rotina já é idempotente e processa em lote). */
export function criarWorkerAutomacoes(logger: FastifyBaseLogger): Worker<Record<string, never>, unknown, NomeAutomacao> {
  const worker = new Worker<Record<string, never>, unknown, NomeAutomacao>(
    AUTOMACOES_QUEUE,
    async (job: Job<Record<string, never>, unknown, NomeAutomacao>) => executarAutomacao(job.name),
    {
      connection: createRedisConnection("jirevale-worker-automacoes"),
      prefix: QUEUE_PREFIX,
      concurrency: 1,
    },
  );
  worker.on("completed", (job, resultado) => {
    logger.info({ automacao: job.name, resultado }, "Automação de WhatsApp executada");
  });
  worker.on("failed", (job, erro) => {
    logger.error({ automacao: job?.name, err: erro }, "Automação de WhatsApp falhou");
  });
  worker.on("error", (erro) => {
    logger.error({ err: erro }, "Erro no worker de automações");
  });
  return worker;
}
