import type { FastifyInstance } from "fastify";
import { env } from "../../config/env.js";
import { checkDatabase } from "../../lib/prisma.js";
import { checkRedis } from "../../queues/redis.connection.js";
import { obterEstadoProcesso, verificarComTimeout } from "./health.state.js";

/**
 * Rotas de saúde, sem autenticação e fora do rate limit (usadas por Docker,
 * orquestradores e balanceadores).
 *
 * - GET /health (liveness): o processo está vivo e o event loop responde. Não consulta
 *   dependências — uma queda do banco não deve reiniciar o contêiner.
 * - GET /ready (readiness): a instância pode receber tráfego — PostgreSQL e Redis
 *   respondem dentro de READINESS_TIMEOUT_MS e o processo não está encerrando.
 */
export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get("/health", { config: { rateLimit: false } }, async (_request, reply) => {
    return reply.status(200).send({
      status: "ok",
      uptimeSegundos: Math.round(process.uptime()),
      timestamp: new Date().toISOString(),
    });
  });

  app.get("/ready", { config: { rateLimit: false } }, async (_request, reply) => {
    const estado = obterEstadoProcesso();
    const [database, redis] = await Promise.all([
      verificarComTimeout(checkDatabase, env.READINESS_TIMEOUT_MS),
      verificarComTimeout(checkRedis, env.READINESS_TIMEOUT_MS),
    ]);
    const pronto = estado === "pronto" && database && redis;

    return reply.status(pronto ? 200 : 503).send({
      status: pronto ? "ready" : "not_ready",
      estado,
      services: {
        database: database ? "up" : "down",
        redis: redis ? "up" : "down",
      },
      timestamp: new Date().toISOString(),
    });
  });
}
