import { Queue } from "bullmq";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { QUEUE_PREFIX, redis } from "./redis.connection.js";

export const WHATSAPP_SEND_QUEUE = "whatsapp-send";
export const JOB_ENVIAR_MENSAGEM = "enviar-mensagem";

/**
 * Dados do job: só a referência ao WhatsappLog. A mensagem, o destinatário e
 * o provider são lidos do banco no momento do envio (fonte da verdade).
 */
export interface WhatsappSendJobData {
  logId: string;
  empresaId: string;
}

/** Fila de envio de mensagens WhatsApp, com retentativas e backoff exponencial. */
export const whatsappSendQueue = new Queue<WhatsappSendJobData>(WHATSAPP_SEND_QUEUE, {
  connection: redis,
  prefix: QUEUE_PREFIX,
  defaultJobOptions: {
    attempts: env.WHATSAPP_SEND_ATTEMPTS,
    backoff: { type: "exponential", delay: env.WHATSAPP_SEND_BACKOFF_MS },
    removeOnComplete: { age: 7 * 24 * 60 * 60, count: 10_000 },
    removeOnFail: { age: 30 * 24 * 60 * 60 },
  },
});

/**
 * Enfileira o envio de WhatsappLogs PENDENTES já gravados no banco (padrão outbox).
 * O jobId é o próprio id do log: enfileirar duas vezes o mesmo log não duplica o envio.
 * Retorna quantos logs foram enfileirados.
 */
export async function enfileirarEnvios(logs: ReadonlyArray<{ id: string; empresaId: string }>): Promise<number> {
  if (logs.length === 0) return 0;
  await whatsappSendQueue.addBulk(
    logs.map((log) => ({
      name: JOB_ENVIAR_MENSAGEM,
      data: { logId: log.id, empresaId: log.empresaId },
      opts: { jobId: log.id },
    })),
  );
  // O jobId de cada log é o próprio id; gravá-lo marca o log como "já enfileirado" (o varredor ignora)
  await prisma.$executeRaw`
    UPDATE whatsapp_logs SET job_id = id::text, updated_at = now()
    WHERE id = ANY(${logs.map((log) => log.id)}::uuid[]) AND job_id IS NULL
  `;
  return logs.length;
}
