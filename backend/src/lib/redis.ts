import { Redis } from "ioredis";
import { env } from "../config/env.js";

/**
 * Cria uma conexão Redis compatível com BullMQ.
 * `maxRetriesPerRequest: null` é exigido pelos Workers do BullMQ.
 */
export function createRedisConnection(): Redis {
  return new Redis(env.REDIS_URL, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
  });
}

/** Conexão compartilhada pela API (filas produtoras e health check). */
export const redis = createRedisConnection();

export async function checkRedis(): Promise<boolean> {
  try {
    const reply = await redis.ping();
    return reply === "PONG";
  } catch {
    return false;
  }
}
