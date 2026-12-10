import { Queue, type DefaultJobOptions } from "bullmq";
import { env } from "../config/env.js";
import { redis } from "./redis.js";

/** Nomes das filas do Jirevale. */
export const QUEUE_NAMES = {
  /** Envio de mensagens WhatsApp (lembretes, aniversário, cupom, reativação, pesquisa) */
  WHATSAPP: "whatsapp",
  /** Fluxos pós-atendimento (fidelidade, pesquisa de satisfação) */
  POS_ATENDIMENTO: "pos-atendimento",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

const defaultJobOptions: DefaultJobOptions = {
  attempts: 5,
  backoff: { type: "exponential", delay: 30_000 },
  removeOnComplete: { age: 7 * 24 * 60 * 60, count: 10_000 },
  removeOnFail: { age: 30 * 24 * 60 * 60 },
};

function createQueue(name: QueueName): Queue {
  return new Queue(name, {
    connection: redis,
    prefix: env.QUEUE_PREFIX,
    defaultJobOptions,
  });
}

export const queues = {
  whatsapp: createQueue(QUEUE_NAMES.WHATSAPP),
  posAtendimento: createQueue(QUEUE_NAMES.POS_ATENDIMENTO),
} as const;

export async function closeQueues(): Promise<void> {
  await Promise.all(Object.values(queues).map((queue) => queue.close()));
}
