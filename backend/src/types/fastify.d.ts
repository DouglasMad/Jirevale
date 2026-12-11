import "fastify";
import type { PapelUsuario } from "../generated/prisma/enums.js";

/** Identidade autenticada injetada pelo middleware `authenticate`. */
export interface AuthContext {
  usuarioId: string;
  /** Nulo somente para ADMIN_GERAL */
  empresaId: string | null;
  role: PapelUsuario;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Preenchido por `authenticate`; `null` em rotas públicas */
    auth: AuthContext | null;
    /** Tenant do usuário autenticado (derivado do token + banco, nunca do body) */
    empresaId: string | null;
    /** Corpo bruto (apenas nas rotas de webhook, para validar assinaturas HMAC) */
    rawBody?: Buffer;
  }
}
