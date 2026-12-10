import type { FastifyReply, FastifyRequest } from "fastify";
import type { PapelUsuario } from "../../generated/prisma/enums.js";
import { ForbiddenError, UnauthorizedError } from "../errors/AppError.js";

/**
 * RBAC: permite a rota apenas para os papéis informados.
 * Deve ser usado DEPOIS de `authenticate`:
 *
 *   app.get("/rota", { preHandler: [authenticate, authorizeRoles("DONO", "GERENTE")] }, handler)
 */
export function authorizeRoles(...papeisPermitidos: PapelUsuario[]) {
  if (papeisPermitidos.length === 0) {
    throw new Error("authorizeRoles exige ao menos um papel");
  }
  const permitidos = new Set<PapelUsuario>(papeisPermitidos);

  return async function autorizar(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
    if (!request.auth) {
      throw new UnauthorizedError();
    }
    if (!permitidos.has(request.auth.role)) {
      throw new ForbiddenError("Seu perfil não tem permissão para esta operação");
    }
  };
}
