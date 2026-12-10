const UNIDADES_EM_MS = {
  s: 1_000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
} as const;

export const DURACAO_REGEX = /^(\d+)([smhd])$/;

/**
 * Converte uma duração no formato "<número><unidade>" para milissegundos.
 * Unidades: s (segundos), m (minutos), h (horas), d (dias). Ex.: "15m", "30d".
 */
export function parseDurationToMs(valor: string): number {
  const match = DURACAO_REGEX.exec(valor.trim());
  if (!match) {
    throw new Error(`Duração inválida: "${valor}". Use o formato 15m, 1h, 30d...`);
  }
  const quantidade = Number(match[1]);
  const unidade = match[2] as keyof typeof UNIDADES_EM_MS;
  return quantidade * UNIDADES_EM_MS[unidade];
}
