import {
  Idioma,
  MetodoPagamento,
  Moeda,
  Pais,
  TipoDocumento,
} from "../../generated/prisma/enums.js";
import { BaseCountryStrategy, type ResultadoNormalizacao } from "./CountryStrategy.js";

/** DDDs válidos no Brasil (Anatel). */
const DDDS_VALIDOS: ReadonlySet<string> = new Set([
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

/** Fusos horários IANA do território brasileiro. */
const FUSOS_BRASIL = [
  "America/Sao_Paulo",
  "America/Noronha",
  "America/Bahia",
  "America/Fortaleza",
  "America/Recife",
  "America/Maceio",
  "America/Belem",
  "America/Araguaina",
  "America/Santarem",
  "America/Manaus",
  "America/Cuiaba",
  "America/Campo_Grande",
  "America/Porto_Velho",
  "America/Boa_Vista",
  "America/Rio_Branco",
  "America/Eirunepe",
] as const;

export class BrazilStrategy extends BaseCountryStrategy {
  readonly pais = Pais.BR;
  readonly nomePais = "Brasil";
  readonly moeda = Moeda.BRL;
  readonly idioma = Idioma.pt_BR;
  readonly locale = "pt-BR" as const;
  readonly codigoDiscagem = "+55";
  readonly fusoHorarioPadrao = "America/Sao_Paulo";
  readonly fusosHorariosPermitidos: readonly string[] = FUSOS_BRASIL;
  readonly tiposDocumentoEmpresa: readonly TipoDocumento[] = [TipoDocumento.CNPJ, TipoDocumento.CPF];
  readonly tiposDocumentoPessoa: readonly TipoDocumento[] = [TipoDocumento.CPF, TipoDocumento.CNPJ];
  readonly metodosPagamento: readonly MetodoPagamento[] = [
    MetodoPagamento.PIX,
    MetodoPagamento.BOLETO,
    MetodoPagamento.CARTAO_CREDITO,
    MetodoPagamento.CARTAO_DEBITO,
    MetodoPagamento.DINHEIRO,
    MetodoPagamento.TRANSFERENCIA,
  ];

  /** DDD (2) + número de 8 (fixo) ou 9 (celular) dígitos */
  protected readonly tamanhosNumeroNacional: readonly number[] = [10, 11];

  // ---------------------------------------------------------------------------
  // Documentos
  // ---------------------------------------------------------------------------

  inferirTipoDocumento(valor: string): TipoDocumento | null {
    const limpo = this.limparCnpj(valor);
    if (/^\d{11}$/.test(limpo)) return TipoDocumento.CPF;
    if (/^[0-9A-Z]{12}\d{2}$/.test(limpo)) return TipoDocumento.CNPJ;
    return null;
  }

  normalizarDocumento(tipo: TipoDocumento, valor: string): ResultadoNormalizacao {
    switch (tipo) {
      case TipoDocumento.CPF:
        return this.normalizarCpf(valor);
      case TipoDocumento.CNPJ:
        return this.normalizarCnpj(valor);
      default:
        return { ok: false, mensagem: `Documento do tipo ${tipo} não é aceito no Brasil (use CPF ou CNPJ)` };
    }
  }

  formatarDocumento(tipo: TipoDocumento, valor: string): string {
    const resultado = this.normalizarDocumento(tipo, valor);
    if (!resultado.ok) return valor;
    const v = resultado.valor;

    if (tipo === TipoDocumento.CPF) {
      return `${v.slice(0, 3)}.${v.slice(3, 6)}.${v.slice(6, 9)}-${v.slice(9, 11)}`;
    }
    return `${v.slice(0, 2)}.${v.slice(2, 5)}.${v.slice(5, 8)}/${v.slice(8, 12)}-${v.slice(12, 14)}`;
  }

  /**
   * CPF: 11 dígitos; os dois últimos são verificadores (módulo 11).
   * 1º DV: pesos 10..2 sobre os 9 primeiros dígitos.
   * 2º DV: pesos 11..2 sobre os 10 primeiros dígitos.
   * DV = resto < 2 ? 0 : 11 - resto.
   */
  private normalizarCpf(valor: string): ResultadoNormalizacao {
    const cpf = this.somenteDigitos(valor);

    if (cpf.length !== 11) {
      return { ok: false, mensagem: "CPF deve conter 11 dígitos" };
    }
    if (this.todosCaracteresIguais(cpf)) {
      return { ok: false, mensagem: "CPF inválido" };
    }

    const digitos = cpf.split("").map(Number);
    const calcularDv = (quantidade: number): number => {
      let soma = 0;
      for (let i = 0; i < quantidade; i++) {
        soma += (digitos[i] ?? 0) * (quantidade + 1 - i);
      }
      const resto = soma % 11;
      return resto < 2 ? 0 : 11 - resto;
    };

    if (calcularDv(9) !== digitos[9] || calcularDv(10) !== digitos[10]) {
      return { ok: false, mensagem: "CPF inválido (dígitos verificadores não conferem)" };
    }

    return { ok: true, valor: cpf };
  }

  /**
   * CNPJ: 14 posições; as 12 primeiras podem ser alfanuméricas (CNPJ alfanumérico,
   * IN RFB nº 2.229/2024, vigente a partir de julho/2026) e as 2 últimas são DVs numéricos.
   * Valor de cada caractere = código ASCII − 48 (dígitos 0–9 mantêm o valor; A=17, B=18, ...).
   * 1º DV: pesos 5,4,3,2,9,8,7,6,5,4,3,2 sobre as 12 primeiras posições.
   * 2º DV: pesos 6,5,4,3,2,9,8,7,6,5,4,3,2 sobre as 13 primeiras posições.
   * DV = resto < 2 ? 0 : 11 - resto.
   */
  private normalizarCnpj(valor: string): ResultadoNormalizacao {
    const cnpj = this.limparCnpj(valor);

    if (cnpj.length !== 14) {
      return { ok: false, mensagem: "CNPJ deve conter 14 caracteres" };
    }
    if (!/^[0-9A-Z]{12}\d{2}$/.test(cnpj)) {
      return { ok: false, mensagem: "CNPJ em formato inválido" };
    }
    if (this.todosCaracteresIguais(cnpj)) {
      return { ok: false, mensagem: "CNPJ inválido" };
    }

    const valores = cnpj.split("").map((caractere) => caractere.charCodeAt(0) - 48);
    const calcularDv = (quantidade: number): number => {
      const pesos = quantidade === 12
        ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
        : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2];
      let soma = 0;
      for (let i = 0; i < quantidade; i++) {
        soma += (valores[i] ?? 0) * (pesos[i] ?? 0);
      }
      const resto = soma % 11;
      return resto < 2 ? 0 : 11 - resto;
    };

    if (calcularDv(12) !== valores[12] || calcularDv(13) !== valores[13]) {
      return { ok: false, mensagem: "CNPJ inválido (dígitos verificadores não conferem)" };
    }

    return { ok: true, valor: cnpj };
  }

  /** Remove pontuação e espaços e converte para maiúsculas (suporte a CNPJ alfanumérico). */
  private limparCnpj(valor: string): string {
    return valor.toUpperCase().replace(/[^0-9A-Z]/g, "");
  }

  // ---------------------------------------------------------------------------
  // CEP
  // ---------------------------------------------------------------------------

  normalizarCodigoPostal(valor: string): ResultadoNormalizacao {
    const entrada = valor.trim();
    if (!/^\d{5}-?\d{3}$|^\d{2}\.?\d{3}-?\d{3}$/.test(entrada)) {
      return { ok: false, mensagem: "CEP deve estar no formato 00000-000" };
    }

    const cep = this.somenteDigitos(entrada);
    if (cep === "00000000") {
      return { ok: false, mensagem: "CEP inválido" };
    }

    return { ok: true, valor: `${cep.slice(0, 5)}-${cep.slice(5)}` };
  }

  // ---------------------------------------------------------------------------
  // Telefone
  // ---------------------------------------------------------------------------

  protected removerPrefixoNacional(digitos: string): string {
    // Discagem nacional com prefixo de tronco: 0 + DDD + número (ex.: 011 99999-9999)
    if (digitos.startsWith("0") && (digitos.length === 11 || digitos.length === 12)) {
      return digitos.slice(1);
    }
    return digitos;
  }

  protected validarNumeroNacional(nacional: string): string | null {
    if (!/^\d+$/.test(nacional) || !this.tamanhosNumeroNacional.includes(nacional.length)) {
      return "Telefone brasileiro deve conter DDD + 8 ou 9 dígitos";
    }

    const ddd = nacional.slice(0, 2);
    if (!DDDS_VALIDOS.has(ddd)) {
      return `DDD ${ddd} inválido`;
    }

    const numero = nacional.slice(2);
    if (numero.length === 9 && !numero.startsWith("9")) {
      return "Celular brasileiro deve começar com 9";
    }
    if (numero.length === 8 && !/^[2-5]/.test(numero)) {
      return "Telefone fixo inválido (celulares devem ter 9 dígitos)";
    }

    return null;
  }

  formatarTelefone(valor: string): string {
    const resultado = this.normalizarTelefone(valor);
    if (!resultado.ok) return valor;

    const nacional = resultado.valor.slice(this.codigoDiscagem.length);
    const ddd = nacional.slice(0, 2);
    const numero = nacional.slice(2);
    const corte = numero.length === 9 ? 5 : 4;
    return `${this.codigoDiscagem} (${ddd}) ${numero.slice(0, corte)}-${numero.slice(corte)}`;
  }
}
