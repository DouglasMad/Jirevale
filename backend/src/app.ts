import Fastify, { type FastifyInstance } from "fastify";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import sensible from "@fastify/sensible";
import { env, isProduction } from "./config/env.js";
import { healthRoutes } from "./modules/health/health.routes.js";
import { errorHandler } from "./shared/errors/errorHandler.js";

/**
 * Cria a instância Fastify com plugins de infraestrutura, tratamento global
 * de erros e rotas de saúde (/health e /ready). As rotas de módulos são registradas em server.ts.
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
  // Métodos explícitos: desde o @fastify/cors v10 o padrão é só GET/HEAD/POST,
  // o que faria o navegador bloquear PATCH (status, edições) e DELETE (remoções).
  await app.register(cors, {
    origin: env.CORS_ORIGINS,
    credentials: true,
    methods: ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  });
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  app.setErrorHandler(errorHandler);

  app.setNotFoundHandler((request, reply) => {
    reply.status(404).send({
      statusCode: 404,
      error: "NOT_FOUND",
      message: `Rota ${request.method} ${request.url} não encontrada`,
    });
  });

  await app.register(healthRoutes);

  return app;
}
