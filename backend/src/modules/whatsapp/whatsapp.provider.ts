import { env } from "../../config/env.js";
import type { WhatsappProvider as WhatsappProviderTipo } from "../../generated/prisma/enums.js";

/**
 * Contrato dos providers de WhatsApp (Strategy). O resto do sistema só conhece
 * esta interface: trocar Evolution API por Meta Cloud API é questão de configuração.
 */

export type EstadoConexao = "CONECTADO" | "CONECTANDO" | "DESCONECTADO" | "DESCONHECIDO";

export interface ResultadoConexao {
  estado: EstadoConexao;
  /** Dados informativos do provider (nome verificado, qualidade do número, estado bruto...) */
  detalhes: Record<string, unknown>;
}

export interface ResultadoQrCode {
  estado: EstadoConexao;
  /** Imagem do QR Code (data URI base64) — nulo quando já conectado */
  qrCodeBase64: string | null;
  /** Conteúdo bruto do QR Code */
  codigo: string | null;
  /** Código de pareamento por número (alternativa ao QR) */
  pairingCode: string | null;
  /** Token da instância criada agora (deve ser persistido cifrado) */
  novaApiKey: string | null;
}

/** Template aprovado na Meta (mensagens iniciadas pela empresa fora da janela de 24 h). */
export interface TemplateMeta {
  nome: string;
  idioma: string;
  parametros: string[];
}

export interface MensagemSaida {
  /** Destinatário em E.164 (+5511999999999) */
  para: string;
  texto: string;
  /** Usado apenas pela Meta Cloud API; a Evolution envia sempre `texto` */
  template?: TemplateMeta | null;
}

export interface ResultadoEnvio {
  providerMessageId: string;
}

export interface OpcoesQrCode {
  /** URL pública do webhook que o provider deve chamar */
  webhookUrl: string;
  /** Segredo enviado pelo provider em cada chamada do webhook */
  webhookToken: string;
}

export interface WhatsappProvider {
  readonly tipo: WhatsappProviderTipo;
  enviarMensagem(mensagem: MensagemSaida): Promise<ResultadoEnvio>;
  consultarConexao(): Promise<ResultadoConexao>;
  gerarQrCode(opcoes: OpcoesQrCode): Promise<ResultadoQrCode>;
}

/**
 * Falha ao falar com o provider.
 * `retentavel = false` para erros definitivos (credencial inválida, número
 * inexistente, janela de 24 h da Meta) — o worker não insiste nesses casos.
 */
export class WhatsappProviderError extends Error {
  readonly retentavel: boolean;
  readonly statusHttp: number | null;
  readonly detalhes: unknown;

  constructor(mensagem: string, opcoes: { retentavel: boolean; statusHttp?: number | null; detalhes?: unknown }) {
    super(mensagem);
    this.name = "WhatsappProviderError";
    this.retentavel = opcoes.retentavel;
    this.statusHttp = opcoes.statusHttp ?? null;
    this.detalhes = opcoes.detalhes;
  }
}

/** Status HTTP que valem nova tentativa (limite de taxa e falhas do servidor). */
export function statusRetentavel(status: number): boolean {
  return status === 408 || status === 425 || status === 429 || status >= 500;
}

export interface RespostaHttp {
  status: number;
  corpo: unknown;
}

/**
 * Chamada HTTP JSON com timeout. Erros de rede/timeout viram
 * WhatsappProviderError retentável; o status HTTP é devolvido para o provider decidir.
 */
export async function requisicaoJson(
  url: string,
  opcoes: { metodo: "GET" | "POST" | "PUT" | "DELETE"; headers?: Record<string, string>; corpo?: unknown },
): Promise<RespostaHttp> {
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: opcoes.metodo,
      headers: {
        accept: "application/json",
        ...(opcoes.corpo !== undefined ? { "content-type": "application/json" } : {}),
        ...opcoes.headers,
      },
      body: opcoes.corpo !== undefined ? JSON.stringify(opcoes.corpo) : undefined,
      signal: AbortSignal.timeout(env.WHATSAPP_HTTP_TIMEOUT_MS),
    });
  } catch (erro) {
    const mensagem = erro instanceof Error && erro.name === "TimeoutError" ? "Tempo esgotado" : "Falha de rede";
    throw new WhatsappProviderError(`${mensagem} ao chamar o provider de WhatsApp`, {
      retentavel: true,
      detalhes: erro instanceof Error ? erro.message : String(erro),
    });
  }

  const texto = await resposta.text();
  let corpo: unknown = null;
  if (texto) {
    try {
      corpo = JSON.parse(texto);
    } catch {
      corpo = texto;
    }
  }
  return { status: resposta.status, corpo };
}

/** Lê um caminho aninhado de um objeto desconhecido (ex.: ["key", "id"]). */
export function lerCaminho(objeto: unknown, caminho: ReadonlyArray<string | number>): unknown {
  let atual: unknown = objeto;
  for (const chave of caminho) {
    if (atual === null || typeof atual !== "object") return undefined;
    atual = (atual as Record<string | number, unknown>)[chave];
  }
  return atual;
}

export function lerTexto(objeto: unknown, caminho: ReadonlyArray<string | number>): string | null {
  const valor = lerCaminho(objeto, caminho);
  return typeof valor === "string" && valor.length > 0 ? valor : null;
}

/** Remove o "+" do E.164 (formato esperado pelas APIs de WhatsApp). */
export function somenteDigitosTelefone(e164: string): string {
  return e164.replace(/\D/g, "");
}
