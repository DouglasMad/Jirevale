/**
 * Utilitários de data civil e fuso horário.
 * O banco guarda instantes em UTC; tudo que depende do "dia" (aniversários,
 * expiração de cupons, agenda) é calculado no fuso horário da empresa.
 */

/** Data sem hora (dia do calendário). `mes` vai de 1 a 12. */
export interface DataCivil {
  ano: number;
  mes: number;
  dia: number;
}

const MS_POR_DIA = 86_400_000;

function partesNoFuso(instante: Date, fuso: string): Record<string, number> {
  const partes = new Intl.DateTimeFormat("en-US", {
    timeZone: fuso,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).formatToParts(instante);

  const resultado: Record<string, number> = {};
  for (const parte of partes) {
    if (parte.type !== "literal") {
      resultado[parte.type] = Number(parte.value);
    }
  }
  return resultado;
}

/** Diferença (ms) entre o horário de parede no fuso e o UTC, para um instante. */
function offsetDoFusoMs(instante: Date, fuso: string): number {
  const p = partesNoFuso(instante, fuso);
  const comoUtc = Date.UTC(p.year ?? 0, (p.month ?? 1) - 1, p.day ?? 1, p.hour ?? 0, p.minute ?? 0, p.second ?? 0);
  const instanteSemMs = Math.floor(instante.getTime() / 1000) * 1000;
  return comoUtc - instanteSemMs;
}

/** Data civil "de hoje" no fuso informado. */
export function hojeNoFuso(fuso: string, agora: Date = new Date()): DataCivil {
  const p = partesNoFuso(agora, fuso);
  return { ano: p.year ?? 1970, mes: p.month ?? 1, dia: p.day ?? 1 };
}

/** Converte um horário de parede (data + hora local) no fuso para o instante UTC. */
export function instanteNoFuso(
  data: DataCivil,
  fuso: string,
  hora = 0,
  minuto = 0,
  segundo = 0,
  milissegundo = 0,
): Date {
  const palpite = Date.UTC(data.ano, data.mes - 1, data.dia, hora, minuto, segundo, milissegundo);
  const offset = offsetDoFusoMs(new Date(palpite), fuso);
  let resultado = palpite - offset;
  // Ajuste para transições de horário de verão
  const offsetCorrigido = offsetDoFusoMs(new Date(resultado), fuso);
  if (offsetCorrigido !== offset) {
    resultado = palpite - offsetCorrigido;
  }
  return new Date(resultado);
}

/** Último milissegundo do dia civil no fuso (23:59:59.999 local). */
export function fimDoDiaNoFuso(data: DataCivil, fuso: string): Date {
  return instanteNoFuso(data, fuso, 23, 59, 59, 999);
}

export function somarDias(data: DataCivil, dias: number): DataCivil {
  const d = new Date(Date.UTC(data.ano, data.mes - 1, data.dia + dias));
  return { ano: d.getUTCFullYear(), mes: d.getUTCMonth() + 1, dia: d.getUTCDate() };
}

export function diasNoMes(ano: number, mes: number): number {
  return new Date(Date.UTC(ano, mes, 0)).getUTCDate();
}

export function isAnoBissexto(ano: number): boolean {
  return (ano % 4 === 0 && ano % 100 !== 0) || ano % 400 === 0;
}

/** Diferença em dias entre duas datas civis (b − a). */
export function diferencaEmDias(a: DataCivil, b: DataCivil): number {
  return Math.round(
    (Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / MS_POR_DIA,
  );
}

/** "AAAA-MM-DD" */
export function formatarDataCivil(data: DataCivil): string {
  const mm = String(data.mes).padStart(2, "0");
  const dd = String(data.dia).padStart(2, "0");
  return `${String(data.ano).padStart(4, "0")}-${mm}-${dd}`;
}

/** Lê um campo `@db.Date` do Prisma (meia-noite UTC) como data civil. */
export function dataCivilDeDate(data: Date): DataCivil {
  return { ano: data.getUTCFullYear(), mes: data.getUTCMonth() + 1, dia: data.getUTCDate() };
}

/** Converte "AAAA-MM-DD" para o `Date` aceito por colunas `@db.Date` (meia-noite UTC). */
export function dataCivilParaDate(texto: string): Date {
  const [ano, mes, dia] = texto.split("-").map(Number);
  return new Date(Date.UTC(ano ?? 1970, (mes ?? 1) - 1, dia ?? 1));
}

/** Valida "AAAA-MM-DD" como data real do calendário. */
export function isDataCivilValida(texto: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(texto)) return false;
  const data = dataCivilParaDate(texto);
  return formatarDataCivil(dataCivilDeDate(data)) === texto;
}

/** Data civil e hora local (fuso informado) de um instante UTC. */
export interface HorarioLocal {
  data: DataCivil;
  hora: number;
  minuto: number;
}

export function horarioLocalNoFuso(instante: Date, fuso: string): HorarioLocal {
  const p = partesNoFuso(instante, fuso);
  return {
    data: { ano: p.year ?? 1970, mes: p.month ?? 1, dia: p.day ?? 1 },
    hora: p.hour ?? 0,
    minuto: p.minute ?? 0,
  };
}

/** "HH:mm" a partir de minutos desde a meia-noite. */
export function formatarMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/** Minutos desde a meia-noite a partir de "HH:mm" (aceita "24:00"). Retorna `null` se inválido. */
export function minutosDeHorario(texto: string): number | null {
  const match = /^([01]\d|2[0-4]):([0-5]\d)$/.exec(texto);
  if (!match) return null;
  const total = Number(match[1]) * 60 + Number(match[2]);
  return total <= 1440 ? total : null;
}

/** Dia da semana de uma data civil (0 = domingo ... 6 = sábado). */
export function diaDaSemana(data: DataCivil): number {
  return new Date(Date.UTC(data.ano, data.mes - 1, data.dia)).getUTCDay();
}

/** Converte "AAAA-MM-DD" (já validado) para DataCivil. */
export function parseDataCivil(texto: string): DataCivil {
  return dataCivilDeDate(dataCivilParaDate(texto));
}
