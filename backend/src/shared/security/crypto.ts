import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";

/**
 * Cifragem de credenciais sensíveis (tokens do WhatsApp) com AES-256-GCM.
 * Formato armazenado: "v1:<iv base64>:<authTag base64>:<cifrado base64>".
 * A chave vem de CREDENTIALS_ENCRYPTION_KEY (base64 de 32 bytes).
 */

const VERSAO = "v1";
const ALGORITMO = "aes-256-gcm";
const TAMANHO_IV = 12;

function chave(): Buffer {
  return Buffer.from(env.CREDENTIALS_ENCRYPTION_KEY, "base64");
}

export function cifrar(texto: string): string {
  const iv = randomBytes(TAMANHO_IV);
  const cipher = createCipheriv(ALGORITMO, chave(), iv);
  const cifrado = Buffer.concat([cipher.update(texto, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSAO, iv.toString("base64"), tag.toString("base64"), cifrado.toString("base64")].join(":");
}

export function decifrar(valor: string): string {
  const partes = valor.split(":");
  if (partes.length !== 4 || partes[0] !== VERSAO) {
    throw new Error("Credencial cifrada em formato inválido");
  }
  const [, ivB64, tagB64, dadosB64] = partes as [string, string, string, string];
  const decipher = createDecipheriv(ALGORITMO, chave(), Buffer.from(ivB64, "base64"));
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  return Buffer.concat([decipher.update(Buffer.from(dadosB64, "base64")), decipher.final()]).toString("utf8");
}

/** Decifra quando houver valor; `null` caso contrário. */
export function decifrarOpcional(valor: string | null | undefined): string | null {
  return valor ? decifrar(valor) : null;
}

/** Comparação de segredos em tempo constante (evita timing attacks). */
export function segredosIguais(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "utf8");
  const bufferB = Buffer.from(b, "utf8");
  if (bufferA.length !== bufferB.length) {
    return false;
  }
  return timingSafeEqual(bufferA, bufferB);
}

/** HMAC-SHA256 em hexadecimal (assinatura de webhooks). */
export function hmacSha256Hex(segredo: string, conteudo: Buffer | string): string {
  return createHmac("sha256", segredo).update(conteudo).digest("hex");
}

/** Segredo aleatório URL-safe. */
export function gerarSegredo(bytes = 32): string {
  return randomBytes(bytes).toString("base64url");
}
