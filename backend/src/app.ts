import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import { env, isProduction } from "./config/env.js";
import { checkDatabase } from "./lib/prisma.js";
import { checkRedis } from "./queues/redis.connection.js";
import { errorHandler } from "./shared/errors/errorHandler.js";

/**
 * Cria a instância Fastify com plugins de infraestrutura, tratamento global
 * de erros e health check. As rotas de módulos são registradas em server.ts.
 */
export async function buildApp(): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: env.LOG_LEVEL,
      ...(isProduction
        ? {}
        : { transport: { target: "pino-pretty", options: { translateTime: "SYS:HH:MM:ss", ignore: "pid,hostname" } } }),
      redact: ["req.headers.authorization", "req.headers.cookie"],
    },
    trustProxy: true,
    bodyLimit: 1_048_576,
  });

  // Contexto de autenticação/tenant preenchido pelo middleware `authenticate`
  app.decorateRequest("auth", null);
  app.decorateRequest("empresaId", null);

  await app.register(sensible);
  await app.register(helmet);
  await app.register(cors, { origin: env.CORS_ORIGINS, credentials: true });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  app.setErrorHandler(errorHandler);

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      statusCode: 404,
      error: "NOT_FOUND",
      message: `Rota ${request.method} ${request.url} não encontrada`,
    });
  });

  app.get("/health", async (_request, reply) => {
    const [database, redis] = await Promise.all([checkDatabase(), checkRedis()]);
    const healthy = database && redis;

    return reply.status(healthy ? 200 : 503).send({
      status: healthy ? "ok" : "degraded",
      services: {
        database: database ? "up" : "down",
        redis: redis ? "up" : "down",
      },
      timestamp: new Date().toISOString(),
    });
  });

  return app;
}
