/**
 * Formatação e validação regional (Brasil e Portugal).
 *
 * - Dinheiro: sempre inteiro em centavos; exibição via Intl no idioma/moeda da empresa.
 * - Datas: instantes (ISO 8601) exibidos no fuso da empresa; datas civis "AAAA-MM-DD"
 *   nunca passam por conversão de fuso.
 * - Telefones: E.164 (+55… / +351…), com máscara nacional para digitação.
 * - Documentos: CPF/CNPJ (inclusive CNPJ alfanumérico) e NIF com dígito de controle.
 * - Código postal: CEP 00000-000 (BR) e 0000-000 (PT).
 */
import type { Idioma, Moeda, Pais, TipoDocumento } from "@/types/api";
import { REGIOES, paisPorTelefone } from "@/lib/regional";

export type Resultado = { ok: true; valor: string } | { ok: false; mensagem: string };

export function somenteDigitos(valor: string): string {
  return valor.replace(/\D/g, "");
}

// =============================================================================
// Moeda
// =============================================================================

const cacheMoeda = new Map<string, Intl.NumberFormat>();

function formatadorMoeda(moeda: Moeda, idioma: Idioma): Intl.NumberFormat {
  const chave = `${moeda}|${idioma}`;
  let formatador = cacheMoeda.get(chave);
  if (!formatador) {
    formatador = new Intl.NumberFormat(idioma, { style: "currency", currency: moeda, minimumFractionDigits: 2 });
    cacheMoeda.set(chave, formatador);
  }
  return formatador;
}

/** formatCurrency(12345, "BRL", "pt-BR") → "R$ 123,45"; formatCurrency(12345, "EUR", "pt-PT") → "123,45 €". */
export function formatCurrency(centavos: number, moeda: Moeda, idioma: Idioma): string {
  return formatadorMoeda(moeda, idioma).format(centavos / 100);
}

/** Valor compacto para eixos de gráfico: "R$ 12,3 mil" / "12,3 mil €". */
export function formatCurrencyCompact(centavos: number, moeda: Moeda, idioma: Idioma): string {
  return new Intl.NumberFormat(idioma, { style: "currency", currency: moeda, notation: "compact", maximumFractionDigits: 1 }).format(
    centavos / 100,
  );
}

/** Centavos → texto editável sem símbolo ("1234,50"). */
export function centavosParaTexto(centavos: number | null | undefined): string {
  if (centavos === null || centavos === undefined) return "";
  const negativo = centavos < 0;
  const abs = Math.abs(centavos);
  const texto = `${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
  return negativo ? `-${texto}` : texto;
}

/**
 * Texto digitado → centavos. Aceita "1.234,56", "1 234,56", "1234.56", "12".
 * Retorna null quando não é um valor válido.
 */
export function textoParaCentavos(texto: string): number | null {
  const limpo = texto.replace(/[\s  ]/g, "").replace(/[R$€]/g, "");
  if (limpo === "") return null;
  let normalizado: string;
  if (limpo.includes(",")) {
    normalizado = limpo.replace(/\./g, "").replace(",", ".");
  } else if (/^\d{1,3}(\.\d{3})+$/.test(limpo)) {
    normalizado = limpo.replace(/\./g, "");
  } else {
    normalizado = limpo;
  }
  if (!/^-?\d+(\.\d{0,2})?$/.test(normalizado)) return null;
  return Math.round(Number(normalizado) * 100);
}

/** Pontos-base → percentual ("1250" → "12,5%"). */
export function formatBp(bp: number | null | undefined, idioma: Idioma = "pt-BR"): string {
  if (bp === null || bp === undefined) return "—";
  return formatPercent(bp / 100, idioma);
}

export function formatPercent(valor: number, idioma: Idioma = "pt-BR", casas = 1): string {
  return `${new Intl.NumberFormat(idioma, { maximumFractionDigits: casas }).format(valor)}%`;
}

export function formatNumber(valor: number, idioma: Idioma = "pt-BR"): string {
  return new Intl.NumberFormat(idioma).format(valor);
}

// =============================================================================
// Datas e fuso horário
// =============================================================================

export interface PartesLocais {
  ano: number;
  mes: number;
  dia: number;
  hora: number;
  minuto: number;
  /** 0 = domingo … 6 = sábado */
  diaSemana: number;
}

const DIAS_SEMANA_EN = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const cachePartes = new Map<string, Intl.DateTimeFormat>();

/** Partes da data/hora de um instante no fuso informado. */
export function partesNoFuso(instante: Date | string | number, fuso: string): PartesLocais {
  let formatador = cachePartes.get(fuso);
  if (!formatador) {
    formatador = new Intl.DateTimeFormat("en-US", {
      timeZone: fuso,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    });
    cachePartes.set(fuso, formatador);
  }
  const partes = Object.fromEntries(formatador.formatToParts(new Date(instante)).map((p) => [p.type, p.value]));
  return {
    ano: Number(partes.year),
    mes: Number(partes.month),
    dia: Number(partes.day),
    hora: Number(partes.hour) % 24,
    minuto: Number(partes.minute),
    diaSemana: DIAS_SEMANA_EN.indexOf(String(partes.weekday)),
  };
}

function pad(n: number, tamanho = 2): string {
  return String(n).padStart(tamanho, "0");
}

export function montarDataCivil(ano: number, mes: number, dia: number): string {
  return `${pad(ano, 4)}-${pad(mes)}-${pad(dia)}`;
}

export function parseDataCivil(data: string): { ano: number; mes: number; dia: number } {
  const [ano = 1970, mes = 1, dia = 1] = data.split("-").map(Number);
  return { ano, mes, dia };
}

export function isDataCivilValida(data: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data)) return false;
  const { ano, mes, dia } = parseDataCivil(data);
  const d = new Date(Date.UTC(ano, mes - 1, dia));
  return d.getUTCFullYear() === ano && d.getUTCMonth() === mes - 1 && d.getUTCDate() === dia;
}

/** Data civil ("AAAA-MM-DD") de um instante no fuso informado. */
export function dataCivilNoFuso(instante: Date | string | number, fuso: string): string {
  const p = partesNoFuso(instante, fuso);
  return montarDataCivil(p.ano, p.mes, p.dia);
}

/** "Hoje" no fuso da empresa (não no fuso do navegador). */
export function hojeNoFuso(fuso: string): string {
  return dataCivilNoFuso(new Date(), fuso);
}

export function somarDias(data: string, dias: number): string {
  const { ano, mes, dia } = parseDataCivil(data);
  const d = new Date(Date.UTC(ano, mes - 1, dia + dias));
  return montarDataCivil(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

export function diaDaSemana(data: string): number {
  const { ano, mes, dia } = parseDataCivil(data);
  return new Date(Date.UTC(ano, mes - 1, dia)).getUTCDay();
}

export function diferencaEmDias(inicio: string, fim: string): number {
  const a = parseDataCivil(inicio);
  const b = parseDataCivil(fim);
  return Math.round((Date.UTC(b.ano, b.mes - 1, b.dia) - Date.UTC(a.ano, a.mes - 1, a.dia)) / 86_400_000);
}

export function inicioDoMes(data: string): string {
  const { ano, mes } = parseDataCivil(data);
  return montarDataCivil(ano, mes, 1);
}

/** Segunda-feira da semana da data. */
export function inicioDaSemana(data: string): string {
  const dia = diaDaSemana(data);
  return somarDias(data, dia === 0 ? -6 : 1 - dia);
}

/** Deslocamento do fuso (minutos, ex.: -180 para São Paulo) em um instante. */
export function offsetDoFusoMinutos(instanteMs: number, fuso: string): number {
  const p = partesNoFuso(instanteMs, fuso);
  const comoUtc = Date.UTC(p.ano, p.mes - 1, p.dia, p.hora, p.minuto);
  const semSegundos = Math.floor(instanteMs / 60_000) * 60_000;
  return Math.round((comoUtc - semSegundos) / 60_000);
}

function formatarOffset(minutos: number): string {
  const sinal = minutos < 0 ? "-" : "+";
  const abs = Math.abs(minutos);
  return `${sinal}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`;
}

/**
 * Data civil + hora local ("HH:mm") no fuso da empresa → ISO 8601 com offset
 * (ex.: "2026-12-15T14:30:00-03:00"), o formato que a API exige.
 */
export function instanteNoFuso(data: string, hora: string, fuso: string): string {
  const { ano, mes, dia } = parseDataCivil(data);
  const [h = 0, m = 0] = hora.split(":").map(Number);
  const alvoComoUtc = Date.UTC(ano, mes - 1, dia, h, m);
  let offset = offsetDoFusoMinutos(alvoComoUtc, fuso);
  // Segunda passada: corrige quando o palpite cai do outro lado de uma mudança de horário
  offset = offsetDoFusoMinutos(alvoComoUtc - offset * 60_000, fuso);
  return `${montarDataCivil(ano, mes, dia)}T${pad(h)}:${pad(m)}:00${formatarOffset(offset)}`;
}

/** "2026-12-15" → "15/12/2026" (ou com opções do Intl). Sem conversão de fuso. */
export function formatDataCivil(
  data: string | null | undefined,
  idioma: Idioma = "pt-BR",
  opcoes: Intl.DateTimeFormatOptions = { day: "2-digit", month: "2-digit", year: "numeric" },
): string {
  if (!data) return "—";
  const { ano, mes, dia } = parseDataCivil(data);
  return new Intl.DateTimeFormat(idioma, { ...opcoes, timeZone: "UTC" }).format(new Date(Date.UTC(ano, mes - 1, dia, 12)));
}

/** "2026-12-15" → "segunda-feira, 15 de dezembro". */
export function formatDataExtensa(data: string, idioma: Idioma = "pt-BR"): string {
  return formatDataCivil(data, idioma, { weekday: "long", day: "numeric", month: "long" });
}

/** Instante → data no fuso da empresa ("15/12/2026"). */
export function formatDate(instante: string | Date | null | undefined, fuso: string, idioma: Idioma = "pt-BR"): string {
  if (!instante) return "—";
  return new Intl.DateTimeFormat(idioma, { timeZone: fuso, day: "2-digit", month: "2-digit", year: "numeric" }).format(
    new Date(instante),
  );
}

/** Instante → data e hora no fuso da empresa ("15/12/2026, 14:30"). */
export function formatDateTime(instante: string | Date | null | undefined, fuso: string, idioma: Idioma = "pt-BR"): string {
  if (!instante) return "—";
  return new Intl.DateTimeFormat(idioma, {
    timeZone: fuso,
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(new Date(instante));
}

/** Instante → "HH:mm" no fuso da empresa. */
export function formatTime(instante: string | Date, fuso: string): string {
  const p = partesNoFuso(instante, fuso);
  return `${pad(p.hora)}:${pad(p.minuto)}`;
}

/** Nome curto do fuso para exibição ("Brasília", "Lisboa"). */
export function rotuloFuso(fuso: string): string {
  for (const pais of Object.values(REGIOES)) {
    const item = pais.fusos.find((f) => f.valor === fuso);
    if (item) return item.rotulo;
  }
  return fuso;
}

// =============================================================================
// Telefone (E.164: +55 / +351)
// =============================================================================

const DDDS_VALIDOS = new Set([
  "11", "12", "13", "14", "15", "16", "17", "18", "19",
  "21", "22", "24", "27", "28",
  "31", "32", "33", "34", "35", "37", "38",
  "41", "42", "43", "44", "45", "46", "47", "48", "49",
  "51", "53", "54", "55",
  "61", "62", "63", "64", "65", "66", "67", "68", "69",
  "71", "73", "74", "75", "77", "79",
  "81", "82", "83", "84", "85", "86", "87", "88", "89",
  "91", "92", "93", "94", "95", "96", "97", "98", "99",
]);

function validarNacionalBR(nacional: string): string | null {
  if (nacional.length !== 10 && nacional.length !== 11) return "Informe DDD + 8 ou 9 dígitos";
  const ddd = nacional.slice(0, 2);
  if (!DDDS_VALIDOS.has(ddd)) return `DDD ${ddd} inválido`;
  const numero = nacional.slice(2);
  if (numero.length === 9 && !numero.startsWith("9")) return "Celular deve começar com 9";
  if (numero.length === 8 && !/^[2-5]/.test(numero)) return "Telefone fixo inválido (celulares têm 9 dígitos)";
  return null;
}

function validarNacionalPT(nacional: string): string | null {
  if (nacional.length !== 9) return "Telefone português deve ter 9 dígitos";
  if (!/^(9[1236]\d{7}|2\d{8}|30\d{7})$/.test(nacional)) return "Número português inválido (móvel 91/92/93/96 ou fixo 2x)";
  return null;
}

/**
 * Normaliza para E.164. Com "+" (ou 00) o país vem do prefixo; sem prefixo usa
 * `paisPadrao` (o país da empresa ou o escolhido no seletor).
 */
export function normalizarTelefone(valor: string, paisPadrao: Pais): Resultado {
  const bruto = valor.trim();
  if (bruto === "") return { ok: false, mensagem: "Telefone é obrigatório" };
  if (!/^[\d\s()+\-.]+$/.test(bruto)) return { ok: false, mensagem: "Telefone contém caracteres inválidos" };

  let digitos = somenteDigitos(bruto);
  const internacional = bruto.startsWith("+") || digitos.startsWith("00");
  if (digitos.startsWith("00")) digitos = digitos.slice(2);

  let pais: Pais = paisPadrao;
  let nacional = digitos;
  if (internacional) {
    if (digitos.startsWith("351")) pais = "PT";
    else if (digitos.startsWith("55")) pais = "BR";
    else return { ok: false, mensagem: "Somente números do Brasil (+55) ou de Portugal (+351)" };
    nacional = digitos.slice(pais === "PT" ? 3 : 2);
  } else if (paisPadrao === "BR" && digitos.startsWith("55") && (digitos.length === 12 || digitos.length === 13)) {
    nacional = digitos.slice(2);
  } else if (paisPadrao === "PT" && digitos.startsWith("351") && digitos.length === 12) {
    nacional = digitos.slice(3);
  } else if (paisPadrao === "BR" && digitos.startsWith("0") && (digitos.length === 11 || digitos.length === 12)) {
    nacional = digitos.slice(1);
  }

  const erro = pais === "BR" ? validarNacionalBR(nacional) : validarNacionalPT(nacional);
  if (erro) return { ok: false, mensagem: erro };
  return { ok: true, valor: `${REGIOES[pais].codigoDiscagem}${nacional}` };
}

/** País do seletor + número digitado (com máscara nacional ou já com "+") → E.164. */
export function telefoneParaE164(pais: Pais, numero: string): Resultado {
  const texto = numero.trim();
  if (texto === "") return { ok: false, mensagem: "Telefone é obrigatório" };
  return normalizarTelefone(texto.startsWith("+") ? texto : `${REGIOES[pais].codigoDiscagem} ${texto}`, pais);
}

/** E.164 → { país, número com máscara nacional } para preencher o TelefoneInput. */
export function separarTelefone(e164: string | null | undefined, paisPadrao: Pais): { pais: Pais; numero: string } {
  if (!e164) return { pais: paisPadrao, numero: "" };
  const pais = paisPorTelefone(e164) ?? paisPadrao;
  const nacional = e164.replace(/^\+(351|55)/, "");
  return { pais, numero: mascaraTelefone(nacional, pais) };
}

export function telefoneValido(valor: string, paisPadrao: Pais): boolean {
  return normalizarTelefone(valor, paisPadrao).ok;
}

/** Máscara de digitação: BR "(11) 98888-7777" · PT "912 345 678"; com "+", formato internacional. */
export function mascaraTelefone(valor: string, pais: Pais): string {
  const trimmed = valor.trimStart();
  if (trimmed.startsWith("+")) {
    const digitos = somenteDigitos(trimmed);
    if (digitos.startsWith("351")) return `+351 ${mascaraTelefone(digitos.slice(3, 12), "PT")}`.trimEnd();
    if (digitos.startsWith("55")) return `+55 ${mascaraTelefone(digitos.slice(2, 13), "BR")}`.trimEnd();
    return `+${digitos.slice(0, 15)}`;
  }
  const d = somenteDigitos(trimmed);
  if (pais === "PT") {
    const n = d.slice(0, 9);
    return [n.slice(0, 3), n.slice(3, 6), n.slice(6, 9)].filter(Boolean).join(" ");
  }
  const n = d.slice(0, 11);
  if (n.length <= 2) return n.length ? `(${n}` : "";
  const ddd = n.slice(0, 2);
  const resto = n.slice(2);
  const corte = resto.length > 8 ? 5 : 4;
  return resto.length <= corte ? `(${ddd}) ${resto}` : `(${ddd}) ${resto.slice(0, corte)}-${resto.slice(corte)}`;
}

/** E.164 → exibição: "+55 (11) 98888-7777" · "+351 912 345 678". */
export function formatTelefone(e164: string | null | undefined): string {
  if (!e164) return "—";
  const pais = paisPorTelefone(e164);
  if (pais === "BR") {
    const nacional = e164.slice(3);
    const ddd = nacional.slice(0, 2);
    const numero = nacional.slice(2);
    const corte = numero.length === 9 ? 5 : 4;
    return `+55 (${ddd}) ${numero.slice(0, corte)}-${numero.slice(corte)}`;
  }
  if (pais === "PT") {
    const n = e164.slice(4);
    return `+351 ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 9)}`;
  }
  return e164;
}

/** Link wa.me a partir do E.164. */
export function linkWhatsapp(e164: string): string {
  return `https://wa.me/${somenteDigitos(e164)}`;
}

// =============================================================================
// Documentos (CPF / CNPJ / NIF)
// =============================================================================

function todosIguais(valor: string): boolean {
  return valor.split("").every((c) => c === valor[0]);
}

export function validarCPF(valor: string): boolean {
  const cpf = somenteDigitos(valor);
  if (cpf.length !== 11 || todosIguais(cpf)) return false;
  const d = cpf.split("").map(Number);
  const dv = (qtd: number): number => {
    let soma = 0;
    for (let i = 0; i < qtd; i++) soma += (d[i] ?? 0) * (qtd + 1 - i);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return dv(9) === d[9] && dv(10) === d[10];
}

/** CNPJ numérico ou alfanumérico (12 posições alfanuméricas + 2 DVs numéricos). */
export function validarCNPJ(valor: string): boolean {
  const cnpj = valor.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj) || todosIguais(cnpj)) return false;
  const v = cnpj.split("").map((c) => c.charCodeAt(0) - 48);
  const dv = (qtd: number): number => {
    const pesos = qtd === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
    let soma = 0;
    for (let i = 0; i < qtd; i++) soma += (v[i] ?? 0) * (pesos[i] ?? 0);
    const resto = soma % 11;
    return resto < 2 ? 0 : 11 - resto;
  };
  return dv(12) === v[12] && dv(13) === v[13];
}

const PREFIXOS_NIF_1 = new Set(["1", "2", "3", "5", "6", "8"]);
const PREFIXOS_NIF_2 = new Set(["45", "70", "71", "72", "74", "75", "77", "79", "90", "91", "98", "99"]);

/** NIF português: 9 dígitos, prefixo válido e dígito de controle módulo 11. */
export function validarNIF(valor: string): boolean {
  const nif = valor.toUpperCase().replace(/^PT/, "").replace(/\D/g, "");
  if (!/^\d{9}$/.test(nif)) return false;
  if (!PREFIXOS_NIF_1.has(nif.slice(0, 1)) && !PREFIXOS_NIF_2.has(nif.slice(0, 2))) return false;
  const d = nif.split("").map(Number);
  let soma = 0;
  for (let i = 0; i < 8; i++) soma += (d[i] ?? 0) * (9 - i);
  const resto = soma % 11;
  return (resto < 2 ? 0 : 11 - resto) === d[8];
}

export function limparDocumento(tipo: TipoDocumento, valor: string): string {
  if (tipo === "CNPJ") return valor.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (tipo === "NIF") return valor.toUpperCase().replace(/^PT/, "").replace(/\D/g, "");
  return somenteDigitos(valor);
}

/** Tipo de documento a partir do conteúdo (BR: 11 → CPF, 14 → CNPJ; PT: NIF). */
export function inferirTipoDocumento(pais: Pais, valor: string): TipoDocumento | null {
  if (pais === "PT") return limparDocumento("NIF", valor).length > 0 ? "NIF" : null;
  const limpo = valor.toUpperCase().replace(/[^0-9A-Z]/g, "");
  if (/^\d{11}$/.test(limpo)) return "CPF";
  if (limpo.length === 14 || /[A-Z]/.test(limpo) || limpo.length > 11) return "CNPJ";
  return null;
}

export function validarDocumento(tipo: TipoDocumento, valor: string): string | null {
  switch (tipo) {
    case "CPF":
      return validarCPF(valor) ? null : "CPF inválido";
    case "CNPJ":
      return validarCNPJ(valor) ? null : "CNPJ inválido";
    case "NIF":
      return validarNIF(valor) ? null : "NIF inválido (dígito de controle não confere)";
  }
}

export function mascaraCPF(valor: string): string {
  const d = somenteDigitos(valor).slice(0, 11);
  return d
    .replace(/^(\d{3})(\d)/, "$1.$2")
    .replace(/^(\d{3})\.(\d{3})(\d)/, "$1.$2.$3")
    .replace(/\.(\d{3})(\d{1,2})$/, ".$1-$2");
}

export function mascaraCNPJ(valor: string): string {
  const c = valor.toUpperCase().replace(/[^0-9A-Z]/g, "").slice(0, 14);
  let saida = c.slice(0, 2);
  if (c.length > 2) saida += `.${c.slice(2, 5)}`;
  if (c.length > 5) saida += `.${c.slice(5, 8)}`;
  if (c.length > 8) saida += `/${c.slice(8, 12)}`;
  if (c.length > 12) saida += `-${c.slice(12, 14)}`;
  return saida;
}

export function mascaraNIF(valor: string): string {
  const d = limparDocumento("NIF", valor).slice(0, 9);
  return [d.slice(0, 3), d.slice(3, 6), d.slice(6, 9)].filter(Boolean).join(" ");
}

/** Máscara de digitação do documento; no Brasil alterna CPF/CNPJ pelo tamanho. */
export function mascaraDocumento(pais: Pais, valor: string, tipo?: TipoDocumento | null): string {
  if (pais === "PT" || tipo === "NIF") return mascaraNIF(valor);
  if (tipo === "CPF") return mascaraCPF(valor);
  if (tipo === "CNPJ") return mascaraCNPJ(valor);
  const limpo = valor.toUpperCase().replace(/[^0-9A-Z]/g, "");
  return limpo.length <= 11 && !/[A-Z]/.test(limpo) ? mascaraCPF(limpo) : mascaraCNPJ(limpo);
}

export function formatDocumento(tipo: TipoDocumento | null, valor: string | null): string {
  if (!tipo || !valor) return "—";
  if (tipo === "CPF") return mascaraCPF(valor);
  if (tipo === "CNPJ") return mascaraCNPJ(valor);
  return mascaraNIF(valor);
}

// =============================================================================
// Código postal (CEP 00000-000 / CP 0000-000)
// =============================================================================

export function mascaraCodigoPostal(pais: Pais, valor: string): string {
  const d = somenteDigitos(valor);
  if (pais === "PT") {
    const n = d.slice(0, 7);
    return n.length > 4 ? `${n.slice(0, 4)}-${n.slice(4)}` : n;
  }
  const n = d.slice(0, 8);
  return n.length > 5 ? `${n.slice(0, 5)}-${n.slice(5)}` : n;
}

export function validarCodigoPostal(pais: Pais, valor: string): string | null {
  const ok = pais === "PT" ? /^\d{4}-?\d{3}$/.test(valor.trim()) : /^\d{5}-?\d{3}$/.test(valor.trim());
  return ok ? null : `${REGIOES[pais].rotuloCodigoPostal} inválido (formato ${REGIOES[pais].placeholderCodigoPostal})`;
}

// =============================================================================
// Diversos
// =============================================================================

export function iniciais(nome: string): string {
  const partes = nome.trim().split(/\s+/).filter(Boolean);
  const primeira = partes[0]?.[0] ?? "";
  const ultima = partes.length > 1 ? (partes[partes.length - 1]?.[0] ?? "") : "";
  return `${primeira}${ultima}`.toUpperCase();
}

export function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? nome;
}

export function duracaoTexto(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (h === 0) return `${m} min`;
  return m === 0 ? `${h} h` : `${h} h ${m} min`;
}
