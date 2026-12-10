import {
  Idioma,
  MetodoPagamento,
  Moeda,
  Pais,
  TipoDocumento,
} from "../../generated/prisma/enums.js";
import { BaseCountryStrategy, type ResultadoNormalizacao } from "./CountryStrategy.js";

/**
 * Prefixos válidos de NIF/NIPC (Autoridade Tributária):
 * 1, 2, 3 — pessoa singular
 * 45     — pessoa singular não residente
 * 5      — pessoa coletiva
 * 6      — administração pública
 * 70, 71, 72, 74, 75, 77, 79 — heranças indivisas, não residentes coletivos, fundos, etc.
 * 8      — empresário em nome individual (extinto, ainda existente)
 * 90, 91 — condomínios e sociedades irregulares
 * 98, 99 — não residentes sem estabelecimento estável / sociedades civis
 */
const PREFIXOS_NIF_UM_DIGITO: ReadonlySet<string> = new Set(["1", "2", "3", "5", "6", "8"]);
const PREFIXOS_NIF_DOIS_DIGITOS: ReadonlySet<string> = new Set([
  "45", "70", "71", "72", "74", "75", "77", "79", "90", "91", "98", "99",
]);

export class PortugalStrategy extends BaseCountryStrategy {
  readonly pais = Pais.PT;
  readonly nomePais = "Portugal";
  readonly moeda = Moeda.EUR;
  readonly idioma = Idioma.pt_PT;
  readonly locale = "pt-PT" as const;
  readonly codigoDiscagem = "+351";
  readonly fusoHorarioPadrao = "Europe/Lisbon";
  readonly fusosHorariosPermitidos: readonly string[] = [
    "Europe/Lisbon",
    "Atlantic/Madeira",
    "Atlantic/Azores",
  ];
  readonly tiposDocumentoEmpresa: readonly TipoDocumento[] = [TipoDocumento.NIF];
  readonly tiposDocumentoPessoa: readonly TipoDocumento[] = [TipoDocumento.NIF];
  readonly metodosPagamento: readonly MetodoPagamento[] = [
    MetodoPagamento.MBWAY,
    MetodoPagamento.MULTIBANCO,
    MetodoPagamento.CARTAO_CREDITO,
    MetodoPagamento.CARTAO_DEBITO,
    MetodoPagamento.DINHEIRO,
    MetodoPagamento.TRANSFERENCIA,
  ];

  /** Números portugueses têm sempre 9 dígitos */
  protected readonly tamanhosNumeroNacional: readonly number[] = [9];

  // ---------------------------------------------------------------------------
  // NIF
  // ---------------------------------------------------------------------------

  inferirTipoDocumento(valor: string): TipoDocumento | null {
    return /^\d{9}$/.test(this.limparNif(valor)) ? TipoDocumento.NIF : null;
  }

  normalizarDocumento(tipo: TipoDocumento, valor: string): ResultadoNormalizacao {
    if (tipo !== TipoDocumento.NIF) {
      return { ok: false, mensagem: `Documento do tipo ${tipo} não é aceito em Portugal (use NIF)` };
    }
    return this.normalizarNif(valor);
  }

  formatarDocumento(tipo: TipoDocumento, valor: string): string {
    const resultado = this.normalizarDocumento(tipo, valor);
    if (!resultado.ok) return valor;
    const v = resultado.valor;
    return `${v.slice(0, 3)} ${v.slice(3, 6)} ${v.slice(6, 9)}`;
  }

  /**
   * NIF: 9 dígitos; o último é verificador (módulo 11).
   * Soma = Σ dígito[i] × (9 − i), para i = 0..7.
   * Resto = soma % 11 → DV = resto < 2 ? 0 : 11 − resto.
   */
  private normalizarNif(valor: string): ResultadoNormalizacao {
    const nif = this.limparNif(valor);

    if (!/^\d{9}$/.test(nif)) {
      return { ok: false, mensagem: "NIF deve conter 9 dígitos" };
    }
    if (
      !PREFIXOS_NIF_UM_DIGITO.has(nif.slice(0, 1)) &&
      !PREFIXOS_NIF_DOIS_DIGITOS.has(nif.slice(0, 2))
    ) {
      return { ok: false, mensagem: "NIF com prefixo inválido" };
    }

    const digitos = nif.split("").map(Number);
    let soma = 0;
    for (let i = 0; i < 8; i++) {
      soma += (digitos[i] ?? 0) * (9 - i);
    }
    const resto = soma % 11;
    const dv = resto < 2 ? 0 : 11 - resto;

    if (dv !== digitos[8]) {
      return { ok: false, mensagem: "NIF inválido (dígito de controle não confere)" };
    }

    return { ok: true, valor: nif };
  }

  /** Remove espaços/pontuação e o prefixo "PT" usado no NIF intracomunitário (VIES). */
  private limparNif(valor: string): string {
    return valor.toUpperCase().replace(/^PT/, "").replace(/\D/g, "");
  }

  // ---------------------------------------------------------------------------
  // Código Postal
  // ---------------------------------------------------------------------------

  normalizarCodigoPostal(valor: string): ResultadoNormalizacao {
    const entrada = valor.trim();
    if (!/^\d{4}-?\d{3}$/.test(entrada)) {
      return { ok: false, mensagem: "Código Postal deve estar no formato 0000-000" };
    }

    const cp = this.somenteDigitos(entrada);
    if (cp.startsWith("0")) {
      return { ok: false, mensagem: "Código Postal inválido (deve começar entre 1 e 9)" };
    }

    return { ok: true, valor: `${cp.slice(0, 4)}-${cp.slice(4)}` };
  }

  // ---------------------------------------------------------------------------
  // Telefone
  // ---------------------------------------------------------------------------

  protected removerPrefixoNacional(digitos: string): string {
    // Portugal não usa prefixo de tronco nacional
    return digitos;
  }

  protected validarNumeroNacional(nacional: string): string | null {
    if (!/^\d{9}$/.test(nacional)) {
      return "Telefone português deve conter 9 dígitos";
    }
    // 91, 92, 93, 96 — móveis | 2 — fixos geográficos | 30 — números nómadas (VoIP)
    if (!/^(9[1236]\d{7}|2\d{8}|30\d{7})$/.test(nacional)) {
      return "Telefone português inválido (móveis começam com 91, 92, 93 ou 96; fixos com 2)";
    }
    return null;
  }

  formatarTelefone(valor: string): string {
    const resultado = this.normalizarTelefone(valor);
    if (!resultado.ok) return valor;

    const n = resultado.valor.slice(this.codigoDiscagem.length);
    return `${this.codigoDiscagem} ${n.slice(0, 3)} ${n.slice(3, 6)} ${n.slice(6, 9)}`;
  }
}
