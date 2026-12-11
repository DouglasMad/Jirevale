/**
 * Camada regional do frontend (espelho do CountryStrategy do backend).
 * Todas as diferenças entre Brasil e Portugal ficam aqui: telas e
 * formatadores consultam `REGIOES[pais]` em vez de espalhar if/else de país.
 */
import type { Idioma, MetodoPagamento, Moeda, Pais, TipoDocumento } from "@/types/api";

export interface ConfigRegional {
  pais: Pais;
  nome: string;
  bandeira: string;
  moeda: Moeda;
  simboloMoeda: string;
  idioma: Idioma;
  codigoDiscagem: "+55" | "+351";
  fusoPadrao: string;
  fusos: ReadonlyArray<{ valor: string; rotulo: string }>;
  tiposDocumentoEmpresa: readonly TipoDocumento[];
  tiposDocumentoPessoa: readonly TipoDocumento[];
  rotuloDocumentoEmpresa: string;
  rotuloCodigoPostal: string;
  placeholderCodigoPostal: string;
  placeholderTelefone: string;
  placeholderDocumento: string;
  rotuloRegiao: string;
  rotuloBairro: string;
  metodosPagamento: readonly MetodoPagamento[];
  /** Lei de proteção de dados aplicável ao consentimento de marketing */
  leiProtecaoDados: "LGPD" | "RGPD";
}

export const REGIOES: Readonly<Record<Pais, ConfigRegional>> = {
  BR: {
    pais: "BR",
    leiProtecaoDados: "LGPD",
    nome: "Brasil",
    bandeira: "🇧🇷",
    moeda: "BRL",
    simboloMoeda: "R$",
    idioma: "pt-BR",
    codigoDiscagem: "+55",
    fusoPadrao: "America/Sao_Paulo",
    fusos: [
      { valor: "America/Sao_Paulo", rotulo: "Brasília (SP, RJ, MG, Sul, GO, DF)" },
      { valor: "America/Bahia", rotulo: "Bahia" },
      { valor: "America/Fortaleza", rotulo: "Fortaleza (CE, MA, PI, RN, PB)" },
      { valor: "America/Recife", rotulo: "Recife (PE)" },
      { valor: "America/Maceio", rotulo: "Maceió (AL, SE)" },
      { valor: "America/Belem", rotulo: "Belém (PA leste, AP)" },
      { valor: "America/Araguaina", rotulo: "Araguaína (TO)" },
      { valor: "America/Santarem", rotulo: "Santarém (PA oeste)" },
      { valor: "America/Noronha", rotulo: "Fernando de Noronha" },
      { valor: "America/Manaus", rotulo: "Manaus (AM)" },
      { valor: "America/Cuiaba", rotulo: "Cuiabá (MT)" },
      { valor: "America/Campo_Grande", rotulo: "Campo Grande (MS)" },
      { valor: "America/Porto_Velho", rotulo: "Porto Velho (RO)" },
      { valor: "America/Boa_Vista", rotulo: "Boa Vista (RR)" },
      { valor: "America/Rio_Branco", rotulo: "Rio Branco (AC)" },
      { valor: "America/Eirunepe", rotulo: "Eirunepé (AM oeste)" },
    ],
    tiposDocumentoEmpresa: ["CNPJ", "CPF"],
    tiposDocumentoPessoa: ["CPF", "CNPJ"],
    rotuloDocumentoEmpresa: "CNPJ ou CPF",
    rotuloCodigoPostal: "CEP",
    placeholderCodigoPostal: "00000-000",
    placeholderTelefone: "(11) 98888-7777",
    placeholderDocumento: "00.000.000/0000-00",
    rotuloRegiao: "Estado (UF)",
    rotuloBairro: "Bairro",
    metodosPagamento: ["PIX", "CARTAO_CREDITO", "CARTAO_DEBITO", "DINHEIRO", "BOLETO", "TRANSFERENCIA"],
  },
  PT: {
    pais: "PT",
    leiProtecaoDados: "RGPD",
    nome: "Portugal",
    bandeira: "🇵🇹",
    moeda: "EUR",
    simboloMoeda: "€",
    idioma: "pt-PT",
    codigoDiscagem: "+351",
    fusoPadrao: "Europe/Lisbon",
    fusos: [
      { valor: "Europe/Lisbon", rotulo: "Lisboa (Continente)" },
      { valor: "Atlantic/Madeira", rotulo: "Madeira" },
      { valor: "Atlantic/Azores", rotulo: "Açores" },
    ],
    tiposDocumentoEmpresa: ["NIF"],
    tiposDocumentoPessoa: ["NIF"],
    rotuloDocumentoEmpresa: "NIF / NIPC",
    rotuloCodigoPostal: "Código postal",
    placeholderCodigoPostal: "0000-000",
    placeholderTelefone: "912 345 678",
    placeholderDocumento: "123 456 789",
    rotuloRegiao: "Distrito",
    rotuloBairro: "Freguesia",
    metodosPagamento: ["MBWAY", "MULTIBANCO", "CARTAO_CREDITO", "CARTAO_DEBITO", "DINHEIRO", "TRANSFERENCIA"],
  },
};

export const PAISES: readonly Pais[] = ["BR", "PT"];

export function regiao(pais: Pais): ConfigRegional {
  return REGIOES[pais];
}

/** País a partir do prefixo E.164 (+55 / +351). */
export function paisPorTelefone(telefone: string): Pais | null {
  if (telefone.startsWith("+351")) return "PT";
  if (telefone.startsWith("+55")) return "BR";
  return null;
}
