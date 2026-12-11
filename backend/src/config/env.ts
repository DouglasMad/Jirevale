import { z } from "zod";
import { DURACAO_REGEX } from "../shared/utils/duration.js";

const booleanoEnv = (padrao: "true" | "false") =>
  z
    .enum(["true", "false"], "Use true ou false")
    .default(padrao)
    .transform((valor) => valor === "true");

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  HOST: z.string().min(1).default("0.0.0.0"),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** Tempo máximo de cada verificação do GET /ready (PostgreSQL e Redis), em ms */
  READINESS_TIMEOUT_MS: z.coerce.number().int().min(100).max(30_000).default(2_000),
  /** Prazo do encerramento gracioso (SIGTERM/SIGINT); estourado, o processo é finalizado à força */
  SHUTDOWN_TIMEOUT_MS: z.coerce.number().int().min(1_000).max(300_000).default(25_000),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:3000")
    .transform((value) =>
      value
        .split(",")
        .map((origin) => origin.trim())
        .filter((origin) => origin.length > 0),
    ),
  APP_PUBLIC_URL: z.url().default("http://localhost:3000"),
  /** URL pública desta API (os providers de WhatsApp chamam os webhooks nela) */
  API_PUBLIC_URL: z.url().default("http://localhost:3333"),

  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatória"),

  REDIS_URL: z.string().min(1, "REDIS_URL é obrigatória"),
  QUEUE_PREFIX: z.string().min(1).default("jirevale"),
  /** Liga os workers BullMQ neste processo (desligue em instâncias só-API) */
  WORKERS_ENABLED: booleanoEnv("true"),
  /** Registra os agendadores (cron jobs) — idempotente, pode ficar ligado em várias instâncias */
  SCHEDULERS_ENABLED: booleanoEnv("true"),
  WHATSAPP_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(50).default(5),
  /** Limite de envios por segundo do worker (evita bloqueio do número pelo WhatsApp) */
  WHATSAPP_RATE_LIMIT_PER_SECOND: z.coerce.number().int().min(1).max(100).default(10),
  WHATSAPP_SEND_ATTEMPTS: z.coerce.number().int().min(1).max(20).default(5),
  /** Atraso base do backoff exponencial entre tentativas (ms) */
  WHATSAPP_SEND_BACKOFF_MS: z.coerce.number().int().min(100).max(3_600_000).default(30_000),
  /** Timeout das chamadas HTTP aos providers (ms) */
  WHATSAPP_HTTP_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120_000).default(15_000),

  JWT_ACCESS_SECRET: z.string().min(32, "JWT_ACCESS_SECRET deve ter no mínimo 32 caracteres"),
  JWT_ACCESS_EXPIRES_IN: z.string().regex(DURACAO_REGEX, "Use o formato 15m, 1h, 30d...").default("15m"),
  JWT_REFRESH_SECRET: z.string().min(32, "JWT_REFRESH_SECRET deve ter no mínimo 32 caracteres"),
  JWT_REFRESH_EXPIRES_IN: z.string().regex(DURACAO_REGEX, "Use o formato 15m, 1h, 30d...").default("30d"),

  CREDENTIALS_ENCRYPTION_KEY: z
    .string()
    .refine((value) => Buffer.from(value, "base64").length === 32, {
      message: "CREDENTIALS_ENCRYPTION_KEY deve ser base64 de exatamente 32 bytes",
    }),

  EVOLUTION_API_BASE_URL: z.string().optional().default(""),
  EVOLUTION_API_GLOBAL_KEY: z.string().optional().default(""),

  META_GRAPH_API_BASE_URL: z.url().default("https://graph.facebook.com"),
  META_GRAPH_API_VERSION: z.string().min(1).default("v21.0"),
  META_APP_SECRET: z.string().optional().default(""),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional().default(""),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((issue) => `  - ${issue.path.join(".") || "(raiz)"}: ${issue.message}`)
      .join("\n");
    throw new Error(`Variáveis de ambiente inválidas:\n${issues}`);
  }

  if (parsed.data.JWT_ACCESS_SECRET === parsed.data.JWT_REFRESH_SECRET) {
    throw new Error("JWT_ACCESS_SECRET e JWT_REFRESH_SECRET devem ser diferentes");
  }

  return parsed.data;
}

export const env: Env = loadEnv();
export const isProduction = env.NODE_ENV === "production";
