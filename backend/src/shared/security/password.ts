import { randomBytes, scrypt, timingSafeEqual, type ScryptOptions } from "node:crypto";

/**
 * Hash de senhas com scrypt (nativo do Node, sem dependência nativa externa).
 * Formato armazenado: scrypt$<N>$<r>$<p>$<salt base64>$<hash base64>
 */
const ALGORITMO = "scrypt";
const N = 2 ** 15;
const R = 8;
const P = 1;
const TAMANHO_CHAVE = 64;
const TAMANHO_SALT = 16;

function derivarChave(senha: string, salt: Buffer, opcoes: ScryptOptions, tamanho: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(senha.normalize("NFKC"), salt, tamanho, opcoes, (erro, chave) => {
      if (erro) reject(erro);
      else resolve(chave);
    });
  });
}

function opcoesScrypt(n: number, r: number, p: number): ScryptOptions {
  // maxmem precisa comportar 128 * N * r bytes (+ margem)
  return { N: n, r, p, maxmem: 256 * n * r };
}

export async function hashPassword(senha: string): Promise<string> {
  const salt = randomBytes(TAMANHO_SALT);
  const chave = await derivarChave(senha, salt, opcoesScrypt(N, R, P), TAMANHO_CHAVE);
  return [ALGORITMO, N, R, P, salt.toString("base64"), chave.toString("base64")].join("$");
}

export async function verifyPassword(senha: string, armazenado: string): Promise<boolean> {
  const partes = armazenado.split("$");
  if (partes.length !== 6 || partes[0] !== ALGORITMO) return false;

  const [, nTexto, rTexto, pTexto, saltTexto, hashTexto] = partes;
  const n = Number(nTexto);
  const r = Number(rTexto);
  const p = Number(pTexto);
  if (!Number.isInteger(n) || !Number.isInteger(r) || !Number.isInteger(p) || !saltTexto || !hashTexto) {
    return false;
  }

  const salt = Buffer.from(saltTexto, "base64");
  const esperado = Buffer.from(hashTexto, "base64");
  const calculado = await derivarChave(senha, salt, opcoesScrypt(n, r, p), esperado.length);

  return calculado.length === esperado.length && timingSafeEqual(calculado, esperado);
}

/**
 * Hash descartável usado quando o e-mail não existe no login,
 * para que a resposta leve o mesmo tempo (evita enumeração de usuários).
 */
let hashFicticio: Promise<string> | null = null;
export function getDummyPasswordHash(): Promise<string> {
  hashFicticio ??= hashPassword(randomBytes(32).toString("hex"));
  return hashFicticio;
}
