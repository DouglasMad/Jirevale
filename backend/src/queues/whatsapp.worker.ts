import { UnrecoverableError, Worker, type Job } from "bullmq";
import type { FastifyBaseLogger } from "fastify";
import { env } from "../config/env.js";
import { prisma } from "../lib/prisma.js";
import { StatusMensagemWhatsapp } from "../generated/prisma/enums.js";
import { WhatsappProviderError, type TemplateMeta } from "../modules/whatsapp/whatsapp.provider.js";
import { criarProvider } from "../modules/whatsapp/whatsapp.provider-factory.js";
import { createRedisConnection, QUEUE_PREFIX } from "./redis.connection.js";
import { WHATSAPP_SEND_QUEUE, type WhatsappSendJobData } from "./whatsapp.queue.js";

export interface ResultadoJobEnvio {
  status: "ENVIADO" | "IGNORADO" | "FALHOU";
  motivo?: string;
  providerMessageId?: string;
}

function lerTemplateMeta(valor: unknown): TemplateMeta | null {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return null;
  const { nome, idioma, parametros } = valor as Record<string, unknown>;
  if (typeof nome !== "string" || typeof idioma !== "string") return null;
  return {
    nome,
    idioma,
    parametros: Array.isArray(parametros) ? parametros.map((parametro) => String(parametro)) : [],
  };
}

function limitarErro(mensagem: string): string {
  return mensagem.length > 2000 ? `${mensagem.slice(0, 1997)}...` : mensagem;
}

/**
 * Processa um envio: lê o WhatsappLog, envia pelo provider da empresa e grava
 * o resultado (status, ID do provider, tentativas, erro).
 * - Idempotente: logs que não estão PENDENTES são ignorados.
 * - Erros temporários (rede, 429, 5xx) relançam → BullMQ tenta de novo com backoff exponencial.
 * - Erros definitivos (credencial, número inválido) → FALHOU sem novas tentativas.
 */
export async function processarEnvioWhatsapp(job: Job<WhatsappSendJobData>): Promise<ResultadoJobEnvio> {
  const tentativa = job.attemptsMade + 1;
  const maximo = job.opts.attempts ?? 1;
  const log = await prisma.whatsappLog.findUnique({ where: { id: job.data.logId } });
  if (!log || log.empresaId !== job.data.empresaId) {
    return { status: "IGNORADO", motivo: "LOG_INEXISTENTE" };
  }
  if (log.status !== StatusMensagemWhatsapp.PENDENTE) {
    return { status: "IGNORADO", motivo: `JA_PROCESSADO:${log.status}` };
  }

  const config = await prisma.whatsappConfig.findUnique({ where: { empresaId: log.empresaId } });
  if (!config || !config.ativo) {
    await prisma.whatsappLog.updateMany({
      where: { id: log.id, status: StatusMensagemWhatsapp.PENDENTE },
      data: { status: StatusMensagemWhatsapp.FALHOU, tentativas: tentativa, erro: "WhatsApp desativado para a empresa" },
    });
    return { status: "FALHOU", motivo: "WHATSAPP_DESATIVADO" };
  }

  try {
    const provider = criarProvider(config);
    const resultado = await provider.enviarMensagem({
      para: log.telefoneDestino,
      texto: log.mensagem,
      template: lerTemplateMeta(log.metaTemplate),
    });
    await prisma.whatsappLog.updateMany({
      where: { id: log.id, status: StatusMensagemWhatsapp.PENDENTE },
      data: {
        status: StatusMensagemWhatsapp.ENVIADO,
        provider: config.provider,
        providerMessageId: resultado.providerMessageId,
        enviadoEm: new Date(),
        tentativas: tentativa,
        erro: null,
      },
    });
    return { status: "ENVIADO", providerMessageId: resultado.providerMessageId };
  } catch (erro) {
    const mensagem = erro instanceof Error ? erro.message : String(erro);
    const retentavel = erro instanceof WhatsappProviderError ? erro.retentavel : true;
    const definitivo = !retentavel || tentativa >= maximo;
    await prisma.whatsappLog.updateMany({
      where: { id: log.id, status: StatusMensagemWhatsapp.PENDENTE },
      data: {
        status: definitivo ? StatusMensagemWhatsapp.FALHOU : StatusMensagemWhatsapp.PENDENTE,
        provider: config.provider,
        tentativas: tentativa,
        erro: limitarErro(definitivo ? mensagem : `Tentativa ${tentativa}/${maximo}: ${mensagem}`),
      },
    });
    if (!retentavel) {
      throw new UnrecoverableError(mensagem);
    }
    throw erro;
  }
}

/** Cria o worker da fila whatsappSendQueue (conexão Redis própria). */
export function criarWhatsappWorker(logger: FastifyBaseLogger): Worker<WhatsappSendJobData, ResultadoJobEnvio> {
  const worker = new Worker<WhatsappSendJobData, ResultadoJobEnvio>(WHATSAPP_SEND_QUEUE, processarEnvioWhatsapp, {
    connection: createRedisConnection("jirevale-worker-whatsapp"),
    prefix: QUEUE_PREFIX,
    concurrency: env.WHATSAPP_WORKER_CONCURRENCY,
    limiter: { max: env.WHATSAPP_RATE_LIMIT_PER_SECOND, duration: 1000 },
  });

  worker.on("completed", (job, resultado) => {
    logger.debug({ jobId: job.id, resultado }, "WhatsApp: job concluído");
  });
  worker.on("failed", (job, erro) => {
    const tentativas = job?.attemptsMade ?? 0;
    const maximo = job?.opts.attempts ?? 1;
    logger.warn(
      { jobId: job?.id, tentativas, maximo, erro: erro.message },
      tentativas >= maximo || erro instanceof UnrecoverableError ? "WhatsApp: envio falhou definitivamente" : "WhatsApp: envio falhou, nova tentativa agendada",
    );
  });
  worker.on("error", (erro) => {
    logger.error({ err: erro }, "WhatsApp: erro no worker");
  });
  return worker;
}
