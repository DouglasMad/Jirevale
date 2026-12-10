import { createHash, randomUUID } from "node:crypto";
import { createSigner, createVerifier, TokenError } from "fast-jwt";
import { env } from "../../config/env.js";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { UnauthorizedError } from "../errors/AppError.js";
import { parseDurationToMs } from "../utils/duration.js";

const ISSUER = "jirevale-api";
const AUDIENCE = "jirevale";
const ALGORITMO = "HS256";

type TipoToken = "access" | "refresh";

/** Dados de identidade carregados nos dois tokens. */
export interface TokenPayload {
  usuario_id: string;
  /** Nulo apenas para ADMIN_GERAL */
  empresa_id: string | null;
  role: PapelUsuario;
}

export interface TokenClaims extends TokenPayload {
  sub: string;
  typ: TipoToken;
  jti: string;
  iat: number;
  exp: number;
}

export interface TokensEmitidos {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  /** Validade do access token, em segundos */
  expiresIn: number;
  /** Validade do refresh token, em segundos */
  refreshExpiresIn: number;
}

const accessTtlMs = parseDurationToMs(env.JWT_ACCESS_EXPIRES_IN);
const refreshTtlMs = parseDurationToMs(env.JWT_REFRESH_EXPIRES_IN);

const assinarAccess = createSigner({
  key: env.JWT_ACCESS_SECRET,
  algorithm: ALGORITMO,
  expiresIn: accessTtlMs,
  iss: ISSUER,
  aud: AUDIENCE,
});

const assinarRefresh = createSigner({
  key: env.JWT_REFRESH_SECRET,
  algorithm: ALGORITMO,
  expiresIn: refreshTtlMs,
  iss: ISSUER,
  aud: AUDIENCE,
});

const verificarAccess = createVerifier({
  key: env.JWT_ACCESS_SECRET,
  algorithms: [ALGORITMO],
  allowedIss: ISSUER,
  allowedAud: AUDIENCE,
});

const verificarRefresh = createVerifier({
  key: env.JWT_REFRESH_SECRET,
  algorithms: [ALGORITMO],
  allowedIss: ISSUER,
  allowedAud: AUDIENCE,
});

function montarClaims(payload: TokenPayload, typ: TipoToken): Record<string, unknown> {
  return {
    sub: payload.usuario_id,
    usuario_id: payload.usuario_id,
    empresa_id: payload.empresa_id,
    role: payload.role,
    typ,
    jti: randomUUID(),
  };
}

const PAPEIS_VALIDOS = new Set<string>(Object.values(PapelUsuario));

function validarClaims(decodificado: unknown, typEsperado: TipoToken): TokenClaims {
  if (typeof decodificado !== "object" || decodificado === null) {
    throw new UnauthorizedError("Token inválido");
  }
  const claims = decodificado as Partial<TokenClaims>;

  if (
    claims.typ !== typEsperado ||
    typeof claims.usuario_id !== "string" ||
    claims.sub !== claims.usuario_id ||
    !(typeof claims.empresa_id === "string" || claims.empresa_id === null) ||
    typeof claims.role !== "string" ||
    !PAPEIS_VALIDOS.has(claims.role)
  ) {
    throw new UnauthorizedError("Token inválido");
  }

  return claims as TokenClaims;
}

function verificar(token: string, typ: TipoToken): TokenClaims {
  try {
    const decodificado: unknown = typ === "access" ? verificarAccess(token) : verificarRefresh(token);
    return validarClaims(decodificado, typ);
  } catch (erro) {
    if (erro instanceof UnauthorizedError) throw erro;
    if (erro instanceof TokenError && erro.code === TokenError.codes.expired) {
      throw new UnauthorizedError(typ === "access" ? "Token de acesso expirado" : "Sessão expirada, faça login novamente");
    }
    throw new UnauthorizedError("Token inválido");
  }
}

export function emitirTokens(payload: TokenPayload): TokensEmitidos {
  return {
    accessToken: assinarAccess(montarClaims(payload, "access")),
    refreshToken: assinarRefresh(montarClaims(payload, "refresh")),
    tokenType: "Bearer",
    expiresIn: Math.floor(accessTtlMs / 1000),
    refreshExpiresIn: Math.floor(refreshTtlMs / 1000),
  };
}

export function verifyAccessToken(token: string): TokenClaims {
  return verificar(token, "access");
}

export function verifyRefreshToken(token: string): TokenClaims {
  return verificar(token, "refresh");
}

/** SHA-256 do refresh token — apenas o hash é persistido no banco. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}
