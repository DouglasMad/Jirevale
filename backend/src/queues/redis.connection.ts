import { Redis } from "ioredis";
import { env } from "../config/env.js";

/**
 * Cria uma conexão Redis compatível com BullMQ.
 * `maxRetriesPerRequest: null` é exigido pelos Workers do BullMQ (comandos bloqueantes).
 */
export function createRedisConnection(nome = "jirevale"): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    connectionName: nome,
  });
}

/**
 * Conexão compartilhada pelas filas produtoras (Queue) e pelo health check.
 * Workers usam conexões próprias (criadas pelo BullMQ a partir desta), pois
 * fazem chamadas bloqueantes.
 */
export const redis = createRedisConnection("jirevale-api");

/** Prefixo das chaves das filas no Redis. */
export const QUEUE_PREFIX = env.QUEUE_PREFIX;

export async function checkRedis(): Promise<boolean> {
  // Com `maxRetriesPerRequest: null` os comandos ficam em fila enquanto o Redis está
  // fora do ar; sem conexão pronta, a resposta é imediata (o PING nunca voltaria).
  if (redis.status !== "ready") {
    return false;
  }
  try {
    const reply = await redis.ping();
    return reply === "PONG";
  } catch {
    return false;
  }
}

export async function closeRedis(): Promise<void> {
  if (redis.status !== "end") {
    await redis.quit();
  }
}
