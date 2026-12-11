import type { Worker } from "bullmq";
import type { FastifyBaseLogger } from "fastify";
import { env } from "../config/env.js";
import { closeRedis } from "./redis.connection.js";
import { automacoesQueue, criarWorkerAutomacoes, registrarAgendadores } from "./schedulers.js";
import { whatsappSendQueue } from "./whatsapp.queue.js";
import { criarWhatsappWorker } from "./whatsapp.worker.js";

const workers: Worker[] = [];

/**
 * Inicializa filas, workers e agendadores conforme o ambiente
 * (WORKERS_ENABLED / SCHEDULERS_ENABLED).
 */
export async function iniciarFilas(logger: FastifyBaseLogger): Promise<void> {
  if (env.SCHEDULERS_ENABLED) {
    await registrarAgendadores();
    logger.info("Agendadores de WhatsApp registrados (lembretes, aniversários, reativação, outbox)");
  }
  if (env.WORKERS_ENABLED) {
    workers.push(criarWhatsappWorker(logger) as unknown as Worker, criarWorkerAutomacoes(logger) as unknown as Worker);
    logger.info(
      { concorrencia: env.WHATSAPP_WORKER_CONCURRENCY, tentativas: env.WHATSAPP_SEND_ATTEMPTS },
      "Workers BullMQ iniciados",
    );
  }
}

/**
 * Encerramento gracioso: os workers terminam os jobs em andamento (sem pegar
 * novos), depois as filas e a conexão Redis compartilhada são fechadas.
 */
export async function encerrarFilas(): Promise<void> {
  await Promise.all(workers.map((worker) => worker.close()));
  workers.length = 0;
  await whatsappSendQueue.close();
  await automacoesQueue.close();
  await closeRedis();
}
