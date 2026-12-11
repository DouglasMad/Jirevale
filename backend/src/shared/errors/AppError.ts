/**
 * Erro de negócio com status HTTP explícito.
 * Tudo que é lançado como AppError é seguro para exibir ao cliente.
 */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = new.target.name;
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export class BadRequestError extends AppError {
  constructor(message = "Requisição inválida", details?: unknown) {
    super(400, "BAD_REQUEST", message, details);
  }
}

/** Erro de campo, no mesmo formato devolvido para erros do Zod. */
export interface ErroDeCampo {
  campo: string;
  mensagem: string;
}

/**
 * 400 com lista de campos inválidos — usado para regras que dependem do
 * contexto (ex.: país da empresa) e por isso não cabem no schema Zod.
 */
export class ValidationError extends AppError {
  constructor(erros: ErroDeCampo[], message = "Dados inválidos") {
    super(400, "VALIDATION_ERROR", message, erros);
  }
}

export class UnauthorizedError extends AppError {
  constructor(message = "Não autenticado") {
    super(401, "UNAUTHORIZED", message);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = "Acesso negado") {
    super(403, "FORBIDDEN", message);
  }
}

export class NotFoundError extends AppError {
  constructor(message = "Recurso não encontrado") {
    super(404, "NOT_FOUND", message);
  }
}

export class ConflictError extends AppError {
  constructor(message = "Conflito com um registro existente", details?: unknown) {
    super(409, "CONFLICT", message, details);
  }
}

/** Falha em um serviço externo (ex.: provider de WhatsApp indisponível ou recusando a chamada). */
export class BadGatewayError extends AppError {
  constructor(message = "Falha ao comunicar com o serviço externo", details?: unknown) {
    super(502, "BAD_GATEWAY", message, details);
  }
}
