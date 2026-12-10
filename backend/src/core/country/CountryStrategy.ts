import type {
  Idioma,
  MetodoPagamento,
  Moeda,
  Pais,
  TipoDocumento,
} from "../../generated/prisma/enums.js";

/**
 * Resultado de uma normalização regional.
 * - `ok: true`  → `valor` contém o dado no formato canônico de armazenamento.
 * - `ok: false` → `mensagem` explica o motivo da rejeição (pronta para o usuário).
 */
export type ResultadoNormalizacao =
  | { ok: true; valor: string }
  | { ok: false; mensagem: string };

/**
 * Contrato das regras regionais do Jirevale.
 * Toda regra que varia por país (documentos, código postal, telefone,
 * métodos de pagamento, fuso horário) DEVE passar por aqui — nunca por
 * `if (pais === ...)` espalhado em controllers e serviços.
 */
export interface CountryStrategy {
  readonly pais: Pais;
  readonly nomePais: string;
  readonly moeda: Moeda;
  readonly idioma: Idioma;
  /** Locale BCP 47 usado em formatação (pt-BR / pt-PT) */
  readonly locale: "pt-BR" | "pt-PT";
  /** Código internacional de discagem, ex.: "+55" */
  readonly codigoDiscagem: string;
  readonly fusoHorarioPadrao: string;
  readonly fusosHorariosPermitidos: readonly string[];
  /** Documentos aceitos para identificar uma empresa */
  readonly tiposDocumentoEmpresa: readonly TipoDocumento[];
  /** Documentos aceitos para identificar uma pessoa (cliente) */
  readonly tiposDocumentoPessoa: readonly TipoDocumento[];
  readonly metodosPagamento: readonly MetodoPagamento[];

  // --- Documentos ---
  /** Deduz o tipo do documento pelo formato; `null` quando não for possível */
  inferirTipoDocumento(valor: string): TipoDocumento | null;
  /** Valida (inclusive dígitos verificadores) e devolve o documento sem pontuação */
  normalizarDocumento(tipo: TipoDocumento, valor: string): ResultadoNormalizacao;
  validarDocumento(tipo: TipoDocumento, valor: string): boolean;
  /** Formata para exibição (ex.: 000.000.000-00). Valores inválidos são devolvidos como recebidos. */
  formatarDocumento(tipo: TipoDocumento, valor: string): string;

  // --- Código postal ---
  /** Valida e devolve o código postal formatado (CEP 00000-000 / CP 0000-000) */
  normalizarCodigoPostal(valor: string): ResultadoNormalizacao;
  validarCodigoPostal(valor: string): boolean;
  formatarCodigoPostal(valor: string): string;

  // --- Telefone ---
  /** Aceita formatos nacionais ou internacionais e devolve E.164 (ex.: +5511999999999) */
  normalizarTelefone(valor: string): ResultadoNormalizacao;
  validarTelefone(valor: string): boolean;
  /** Formata um E.164 para exibição amigável (ex.: +55 (11) 99999-9999) */
  formatarTelefone(valor: string): string;

  // --- Moeda ---
  /** Formata um valor em centavos na moeda e locale do país (ex.: R$ 20,00 / 20,00 €) */
  formatarMoeda(centavos: number): string;

  // --- Pagamentos e fuso ---
  isMetodoPagamentoPermitido(metodo: MetodoPagamento): boolean;
  isFusoHorarioPermitido(fusoHorario: string): boolean;
}

/**
 * Implementação base com o comportamento comum aos países.
 * As subclasses implementam apenas as regras específicas.
 */
export abstract class BaseCountryStrategy implements CountryStrategy {
  abstract readonly pais: Pais;
  abstract readonly nomePais: string;
  abstract readonly moeda: Moeda;
  abstract readonly idioma: Idioma;
  abstract readonly locale: "pt-BR" | "pt-PT";
  abstract readonly codigoDiscagem: string;
  abstract readonly fusoHorarioPadrao: string;
  abstract readonly fusosHorariosPermitidos: readonly string[];
  abstract readonly tiposDocumentoEmpresa: readonly TipoDocumento[];
  abstract readonly tiposDocumentoPessoa: readonly TipoDocumento[];
  abstract readonly metodosPagamento: readonly MetodoPagamento[];

  /** Quantidades de dígitos aceitas para o número nacional (sem código do país) */
  protected abstract readonly tamanhosNumeroNacional: readonly number[];

  abstract inferirTipoDocumento(valor: string): TipoDocumento | null;
  abstract normalizarDocumento(tipo: TipoDocumento, valor: string): ResultadoNormalizacao;
  abstract formatarDocumento(tipo: TipoDocumento, valor: string): string;
  abstract normalizarCodigoPostal(valor: string): ResultadoNormalizacao;
  abstract formatarTelefone(valor: string): string;

  /** Remove prefixo de tronco nacional (ex.: "0" no Brasil). */
  protected abstract removerPrefixoNacional(digitos: string): string;

  /** Valida o número nacional (sem código do país). Retorna mensagem de erro ou `null` se válido. */
  protected abstract validarNumeroNacional(nacional: string): string | null;

  validarDocumento(tipo: TipoDocumento, valor: string): boolean {
    return this.normalizarDocumento(tipo, valor).ok;
  }

  validarCodigoPostal(valor: string): boolean {
    return this.normalizarCodigoPostal(valor).ok;
  }

  formatarCodigoPostal(valor: string): string {
    const resultado = this.normalizarCodigoPostal(valor);
    return resultado.ok ? resultado.valor : valor;
  }

  normalizarTelefone(valor: string): ResultadoNormalizacao {
    const bruto = valor.trim();
    if (bruto.length === 0) {
      return { ok: false, mensagem: "Telefone é obrigatório" };
    }
    if (!/^[\d\s()+\-.]+$/.test(bruto)) {
      return { ok: false, mensagem: "Telefone contém caracteres inválidos" };
    }

    const codigoPais = this.codigoDiscagem.slice(1);
    const digitos = bruto.replace(/\D/g, "");
    const internacionalExplicito = bruto.startsWith("+") || digitos.startsWith("00");

    let nacional: string;

    if (internacionalExplicito) {
      const semPrefixo = bruto.startsWith("+") ? digitos : digitos.slice(2);
      if (!semPrefixo.startsWith(codigoPais)) {
        return {
          ok: false,
          mensagem: `Telefone deve ser de ${this.nomePais} (${this.codigoDiscagem})`,
        };
      }
      nacional = semPrefixo.slice(codigoPais.length);
    } else if (
      digitos.startsWith(codigoPais) &&
      this.tamanhosNumeroNacional.includes(digitos.length - codigoPais.length)
    ) {
      nacional = digitos.slice(codigoPais.length);
    } else {
      nacional = this.removerPrefixoNacional(digitos);
    }

    const erro = this.validarNumeroNacional(nacional);
    if (erro) {
      return { ok: false, mensagem: erro };
    }

    return { ok: true, valor: `${this.codigoDiscagem}${nacional}` };
  }

  validarTelefone(valor: string): boolean {
    return this.normalizarTelefone(valor).ok;
  }

  formatarMoeda(centavos: number): string {
    return new Intl.NumberFormat(this.locale, { style: "currency", currency: this.moeda }).format(centavos / 100);
  }

  isMetodoPagamentoPermitido(metodo: MetodoPagamento): boolean {
    return this.metodosPagamento.includes(metodo);
  }

  isFusoHorarioPermitido(fusoHorario: string): boolean {
    return this.fusosHorariosPermitidos.includes(fusoHorario);
  }

  /** Mantém apenas dígitos. */
  protected somenteDigitos(valor: string): string {
    return valor.replace(/\D/g, "");
  }

  /** Verdadeiro quando todos os caracteres são iguais (ex.: 11111111111). */
  protected todosCaracteresIguais(valor: string): boolean {
    return valor.length > 0 && valor.split("").every((caractere) => caractere === valor[0]);
  }
}
