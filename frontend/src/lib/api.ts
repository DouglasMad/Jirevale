/**
 * Cliente HTTP do Jirevale.
 *
 * - Interceptors de requisição e de erro (padrão axios, sobre fetch).
 * - JWT: injeta `Authorization: Bearer <accessToken>`; em 401 renova a sessão com
 *   o refreshToken (uma única renovação simultânea, as demais aguardam) e repete
 *   a requisição uma vez. Se a renovação falhar, a sessão é encerrada.
 * - Erros da API ({ statusCode, error, message, details }) viram `ApiError`, com
 *   os erros de campo do Zod acessíveis em `fieldErrors`.
 */
import type { AuthResponse, ErroDeCampo, Tokens } from "@/types/api";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3333").replace(/\/+$/, "");

const CHAVE_TOKENS = "jirevale.tokens";

// =============================================================================
// Erro padronizado
// =============================================================================

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.details = details;
  }

  /** Erros de validação por campo ("empresa.documento" → mensagem). */
  get fieldErrors(): Record<string, string> {
    if (!Array.isArray(this.details)) return {};
    const erros: Record<string, string> = {};
    for (const item of this.details as Partial<ErroDeCampo>[]) {
      if (item && typeof item.campo === "string" && typeof item.mensagem === "string" && !(item.campo in erros)) {
        erros[item.campo] = item.mensagem;
      }
    }
    return erros;
  }

  /** Mensagem amigável incluindo o primeiro erro de campo, quando houver. */
  get descricao(): string {
    const primeiro = Object.values(this.fieldErrors)[0];
    return primeiro && this.code === "VALIDATION_ERROR" ? `${this.message}: ${primeiro}` : this.message;
  }
}

const MENSAGENS_STATUS: Record<number, string> = {
  0: "Não foi possível conectar ao servidor. Verifique sua conexão.",
  400: "Dados inválidos.",
  401: "Sessão expirada. Faça login novamente.",
  403: "Você não tem permissão para esta ação.",
  404: "Registro não encontrado.",
  409: "Conflito com o estado atual dos dados.",
  429: "Muitas requisições. Aguarde um instante e tente novamente.",
  500: "Erro interno no servidor. Tente novamente em instantes.",
  502: "O serviço externo não respondeu. Tente novamente.",
};

export function mensagemDeErro(erro: unknown): string {
  if (erro instanceof ApiError) return erro.descricao;
  if (erro instanceof Error) return erro.message;
  return "Erro inesperado.";
}

// =============================================================================
// Armazenamento de tokens
// =============================================================================

export const tokenStorage = {
  get(): Pick<Tokens, "accessToken" | "refreshToken"> | null {
    if (typeof window === "undefined") return null;
    try {
      const bruto = window.localStorage.getItem(CHAVE_TOKENS);
      if (!bruto) return null;
      const dados = JSON.parse(bruto) as Partial<Tokens>;
      return typeof dados.accessToken === "string" && typeof dados.refreshToken === "string"
        ? { accessToken: dados.accessToken, refreshToken: dados.refreshToken }
        : null;
    } catch {
      return null;
    }
  },
  set(tokens: Pick<Tokens, "accessToken" | "refreshToken">): void {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(CHAVE_TOKENS, JSON.stringify({ accessToken: tokens.accessToken, refreshToken: tokens.refreshToken }));
  },
  clear(): void {
    if (typeof window === "undefined") return;
    window.localStorage.removeItem(CHAVE_TOKENS);
  },
};

// =============================================================================
// Interceptors
// =============================================================================

export type Query = Record<string, string | number | boolean | null | undefined>;

export interface RequestConfig {
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
  path: string;
  query?: Query;
  body?: unknown;
  headers: Record<string, string>;
  /** false = rota pública (não envia token nem tenta refresh) */
  auth: boolean;
  signal?: AbortSignal;
  /** Uso interno: já houve uma nova tentativa após o refresh */
  _retry?: boolean;
}

export type RequestInterceptor = (config: RequestConfig) => RequestConfig | Promise<RequestConfig>;
/** Pode resolver o erro (retornando um valor) ou relançá-lo. */
export type ErrorInterceptor = (erro: ApiError, config: RequestConfig) => Promise<unknown>;

const requestInterceptors: RequestInterceptor[] = [];
const errorInterceptors: ErrorInterceptor[] = [];

export const interceptors = {
  request: {
    use(fn: RequestInterceptor): () => void {
      requestInterceptors.push(fn);
      return () => requestInterceptors.splice(requestInterceptors.indexOf(fn), 1);
    },
  },
  error: {
    use(fn: ErrorInterceptor): () => void {
      errorInterceptors.push(fn);
      return () => errorInterceptors.splice(errorInterceptors.indexOf(fn), 1);
    },
  },
};

// Eventos de sessão (o AuthContext escuta)
type OuvinteSessao = { onRenovada?: (dados: AuthResponse) => void; onEncerrada?: (motivo: string) => void };
const ouvintes = new Set<OuvinteSessao>();

export function ouvirSessao(ouvinte: OuvinteSessao): () => void {
  ouvintes.add(ouvinte);
  return () => ouvintes.delete(ouvinte);
}

// =============================================================================
// Núcleo
// =============================================================================

function montarUrl(path: string, query?: Query): string {
  const url = new URL(`${API_URL}${path.startsWith("/") ? path : `/${path}`}`);
  if (query) {
    for (const [chave, valor] of Object.entries(query)) {
      if (valor !== undefined && valor !== null && valor !== "") url.searchParams.set(chave, String(valor));
    }
  }
  return url.toString();
}

async function lerCorpo(resposta: Response): Promise<unknown> {
  if (resposta.status === 204) return null;
  const texto = await resposta.text();
  if (!texto) return null;
  const tipo = resposta.headers.get("content-type") ?? "";
  if (tipo.includes("application/json")) {
    try {
      return JSON.parse(texto);
    } catch {
      return texto;
    }
  }
  return texto;
}

async function executar(config: RequestConfig): Promise<unknown> {
  let resposta: Response;
  try {
    resposta = await fetch(montarUrl(config.path, config.query), {
      method: config.method,
      headers: config.headers,
      body: config.body === undefined ? undefined : JSON.stringify(config.body),
      signal: config.signal,
    });
  } catch (erro) {
    if (erro instanceof DOMException && erro.name === "AbortError") throw erro;
    throw new ApiError(0, "NETWORK_ERROR", MENSAGENS_STATUS[0] ?? "Falha de rede");
  }

  const corpo = await lerCorpo(resposta);
  if (resposta.ok) return corpo;

  const dados = (corpo && typeof corpo === "object" ? corpo : {}) as { error?: string; message?: string; details?: unknown };
  const mensagem =
    typeof dados.message === "string" && dados.message.length > 0
      ? dados.message
      : (MENSAGENS_STATUS[resposta.status] ?? `Erro HTTP ${resposta.status}`);
  throw new ApiError(resposta.status, dados.error ?? `HTTP_${resposta.status}`, mensagem, dados.details);
}

async function request<T>(config: RequestConfig): Promise<T> {
  let atual = config;
  for (const interceptor of requestInterceptors) {
    atual = await interceptor(atual);
  }
  try {
    return (await executar(atual)) as T;
  } catch (erro) {
    if (!(erro instanceof ApiError)) throw erro;
    let ultimo: unknown = erro;
    for (const interceptor of errorInterceptors) {
      try {
        return (await interceptor(ultimo as ApiError, atual)) as T;
      } catch (proximo) {
        ultimo = proximo;
        if (!(proximo instanceof ApiError)) throw proximo;
      }
    }
    throw ultimo;
  }
}

// =============================================================================
// Interceptors padrão: Authorization e refresh em 401
// =============================================================================

interceptors.request.use((config) => {
  const headers: Record<string, string> = { Accept: "application/json", ...config.headers };
  if (config.body !== undefined) headers["Content-Type"] = "application/json";
  if (config.auth) {
    const tokens = tokenStorage.get();
    if (tokens) headers.Authorization = `Bearer ${tokens.accessToken}`;
  }
  return { ...config, headers };
});

let renovacaoEmAndamento: Promise<AuthResponse> | null = null;

/** Renova a sessão (uma única chamada simultânea). */
export function renovarSessao(): Promise<AuthResponse> {
  if (!renovacaoEmAndamento) {
    const tokens = tokenStorage.get();
    renovacaoEmAndamento = (async () => {
      if (!tokens) throw new ApiError(401, "UNAUTHORIZED", MENSAGENS_STATUS[401] ?? "Sessão expirada");
      const resposta = (await executar({
        method: "POST",
        path: "/auth/refresh",
        body: { refreshToken: tokens.refreshToken },
        headers: { Accept: "application/json", "Content-Type": "application/json" },
        auth: false,
      })) as AuthResponse;
      tokenStorage.set(resposta.tokens);
      ouvintes.forEach((o) => o.onRenovada?.(resposta));
      return resposta;
    })().finally(() => {
      renovacaoEmAndamento = null;
    });
  }
  return renovacaoEmAndamento;
}

export function encerrarSessao(motivo: string): void {
  tokenStorage.clear();
  ouvintes.forEach((o) => o.onEncerrada?.(motivo));
}

interceptors.error.use(async (erro, config) => {
  const podeRenovar = erro.status === 401 && config.auth && !config._retry && tokenStorage.get() !== null;
  if (!podeRenovar) throw erro;
  try {
    await renovarSessao();
  } catch (falha) {
    encerrarSessao(falha instanceof ApiError ? falha.message : (MENSAGENS_STATUS[401] ?? "Sessão expirada"));
    throw erro;
  }
  return request({ ...config, headers: { ...config.headers, Authorization: "" }, _retry: true });
});

// =============================================================================
// API pública
// =============================================================================

interface Opcoes {
  query?: Query;
  auth?: boolean;
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

function chamar<T>(method: RequestConfig["method"], path: string, body: unknown, opcoes: Opcoes = {}): Promise<T> {
  return request<T>({
    method,
    path,
    body,
    query: opcoes.query,
    headers: opcoes.headers ?? {},
    auth: opcoes.auth ?? true,
    signal: opcoes.signal,
  });
}

export const api = {
  get: <T>(path: string, opcoes?: Opcoes) => chamar<T>("GET", path, undefined, opcoes),
  post: <T>(path: string, body?: unknown, opcoes?: Opcoes) => chamar<T>("POST", path, body ?? {}, opcoes),
  put: <T>(path: string, body?: unknown, opcoes?: Opcoes) => chamar<T>("PUT", path, body ?? {}, opcoes),
  patch: <T>(path: string, body?: unknown, opcoes?: Opcoes) => chamar<T>("PATCH", path, body ?? {}, opcoes),
  delete: <T>(path: string, opcoes?: Opcoes) => chamar<T>("DELETE", path, undefined, opcoes),
};
