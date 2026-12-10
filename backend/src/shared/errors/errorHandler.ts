import type { FastifyError, FastifyReply, FastifyRequest } from "fastify";
import { ZodError } from "zod";
import { isProduction } from "../../config/env.js";
import { Prisma } from "../../generated/prisma/client.js";
import { AppError } from "./AppError.js";

/** Formato padrão de erro devolvido pela API. */
export interface ErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

function send(reply: FastifyReply, body: ErrorResponse): FastifyReply {
  return reply.status(body.statusCode).send(body);
}

/**
 * Tratamento global de erros.
 * - AppError        → status e mensagem do próprio erro
 * - ZodError        → 400 com a lista de campos inválidos
 * - Prisma P2002    → 409 (violação de unicidade)
 * - Prisma P2025    → 404 (registro não encontrado)
 * - Prisma P2003    → 409 (violação de chave estrangeira)
 * - Erros 4xx do Fastify (JSON inválido, rate limit, payload grande...) → repassados
 * - Qualquer outro  → 500 sem expor stack trace em produção
 */
export function errorHandler(
  error: FastifyError | Error,
  request: FastifyRequest,
  reply: FastifyReply,
): FastifyReply {
  if (error instanceof AppError) {
    return send(reply, {
      statusCode: error.statusCode,
      error: error.code,
      message: error.message,
      ...(error.details !== undefined ? { details: error.details } : {}),
    });
  }

  if (error instanceof ZodError) {
    return send(reply, {
      statusCode: 400,
      error: "VALIDATION_ERROR",
      message: "Dados inválidos",
      details: error.issues.map((issue) => ({
        campo: issue.path.map(String).join("."),
        mensagem: issue.message,
      })),
    });
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    switch (error.code) {
      case "P2002":
        return send(reply, {
          statusCode: 409,
          error: "CONFLICT",
          message: "Já existe um registro com estes dados",
        });
      case "P2025":
        return send(reply, {
          statusCode: 404,
          error: "NOT_FOUND",
          message: "Registro não encontrado",
        });
      case "P2003":
        return send(reply, {
          statusCode: 409,
          error: "CONFLICT",
          message: "Operação viola uma referência entre registros",
        });
      default:
        break;
    }
  }

  const statusCode = "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;

  if (statusCode >= 400 && statusCode < 500) {
    return send(reply, {
      statusCode,
      error:
        statusCode === 429
          ? "TOO_MANY_REQUESTS"
          : (("code" in error && typeof error.code === "string" ? error.code : undefined) ?? "BAD_REQUEST"),
      message: statusCode === 429 ? "Muitas requisições; tente novamente em instantes" : error.message,
    });
  }

  request.log.error({ err: error }, "Erro interno não tratado");
  return send(reply, {
    statusCode: 500,
    error: "INTERNAL_SERVER_ERROR",
    message: isProduction ? "Erro interno do servidor" : error.message,
  });
}
