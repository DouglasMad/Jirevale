import type { FastifyReply, FastifyRequest } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { ForbiddenError, UnauthorizedError } from "../errors/AppError.js";
import { verifyAccessToken } from "../security/tokens.js";

function extrairBearerToken(request: FastifyRequest): string {
  const header = request.headers.authorization;
  if (!header) {
    throw new UnauthorizedError("Token de acesso ausente");
  }

  const [esquema, token, ...resto] = header.trim().split(/\s+/);
  if (esquema?.toLowerCase() !== "bearer" || !token || resto.length > 0) {
    throw new UnauthorizedError("Cabeçalho Authorization deve ser 'Bearer <token>'");
  }
  return token;
}

/**
 * Autentica a requisição e injeta o contexto multi-tenant.
 *
 * 1. Valida o access token (assinatura, expiração, emissor, tipo).
 * 2. Confere no banco que o usuário continua ativo, com o mesmo papel e
 *    vinculado à mesma empresa do token (revoga tokens após mudanças).
 * 3. Bloqueia empresas inativas.
 * 4. Injeta `request.auth` e `request.empresaId` — a ÚNICA fonte de tenant
 *    que os módulos devem usar. Nunca use `empresa_id` vindo do body/query.
 */
export async function authenticate(request: FastifyRequest, _reply: FastifyReply): Promise<void> {
  const token = extrairBearerToken(request);
  const claims = verifyAccessToken(token);

  if (claims.role !== PapelUsuario.ADMIN_GERAL && !claims.empresa_id) {
    throw new UnauthorizedError("Token sem empresa vinculada");
  }

  const usuario = await prisma.usuario.findUnique({
    where: { id: claims.usuario_id },
    select: {
      id: true,
      ativo: true,
      papel: true,
      empresaId: true,
      empresa: { select: { ativo: true } },
    },
  });

  if (!usuario || !usuario.ativo) {
    throw new UnauthorizedError("Usuário inexistente ou inativo");
  }
  if (usuario.empresaId !== claims.empresa_id || usuario.papel !== claims.role) {
    throw new UnauthorizedError("Credenciais desatualizadas, faça login novamente");
  }
  if (usuario.empresa && !usuario.empresa.ativo) {
    throw new ForbiddenError("Empresa inativa");
  }

  request.auth = {
    usuarioId: usuario.id,
    empresaId: usuario.empresaId,
    role: usuario.papel,
  };
  request.empresaId = usuario.empresaId;
}

/**
 * Retorna o `empresaId` do usuário autenticado para uso nas queries.
 * Lança 403 quando a requisição não tem tenant (ex.: ADMIN_GERAL em rota de comércio).
 */
export function getEmpresaId(request: FastifyRequest): string {
  if (!request.auth) {
    throw new UnauthorizedError();
  }
  if (!request.empresaId) {
    throw new ForbiddenError("Esta operação exige um usuário vinculado a uma empresa");
  }
  return request.empresaId;
}

/** Retorna o `usuarioId` do usuário autenticado (operador, autor de movimentações...). */
export function getUsuarioId(request: FastifyRequest): string {
  if (!request.auth) {
    throw new UnauthorizedError();
  }
  return request.auth.usuarioId;
}
