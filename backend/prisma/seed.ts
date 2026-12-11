/**
 * Seed idempotente multi-país do Jirevale (BR + PT).
 *
 * - Seguro para executar quantas vezes quiser: todo registro é gravado com `upsert`,
 *   usando chaves naturais (documento da empresa, e-mail, telefone, nome do serviço,
 *   SKU, código do cupom) ou IDs determinísticos (UUID derivado de uma chave estável).
 * - As datas são relativas a "hoje" no fuso de cada empresa: a cada execução o histórico
 *   é recalculado e os mesmos registros são atualizados (a quantidade de registros não muda).
 * - Os dados são coerentes com as regras do PDV, do estoque e do dashboard:
 *   vendas → itens (com comissão congelada) → saídas de estoque → receitas por pagamento.
 *
 * Execução: `npm run seed` (ou `npx prisma db seed`).
 */
import "dotenv/config";
import { createHash } from "node:crypto";
import { PrismaPg } from "@prisma/adapter-pg";
import { Prisma, PrismaClient } from "../src/generated/prisma/client.js";
import {
  Idioma,
  MetodoPagamento,
  Moeda,
  OrigemAgendamento,
  OrigemCupom,
  OrigemLancamento,
  Pais,
  PapelUsuario,
  StatusAgendamento,
  StatusCupom,
  StatusLancamento,
  StatusVenda,
  TipoDocumento,
  TipoItemVenda,
  TipoLancamento,
  TipoMovimentacaoEstoque,
  TipoRecompensa,
} from "../src/generated/prisma/enums.js";
import { CountryFactory } from "../src/core/country/CountryFactory.js";
import type { CountryStrategy } from "../src/core/country/CountryStrategy.js";
import { hashPassword } from "../src/shared/security/password.js";
import { aplicarBpArredondado, ratearProporcional } from "../src/shared/utils/dinheiro.js";
import { escolherSlugDisponivel } from "../src/shared/utils/slug.js";
import {
  type DataCivil,
  dataCivilParaDate,
  diaDaSemana,
  diasNoMes,
  fimDoDiaNoFuso,
  formatarDataCivil,
  hojeNoFuso,
  instanteNoFuso,
  somarDias,
} from "../src/shared/utils/timezone.js";

// =============================================================================
// Constantes (mesmos valores usados pelos módulos de vendas/agendamentos)
// =============================================================================

const CATEGORIA_RECEITA_VENDAS = "VENDAS";
const CATEGORIA_RECEITA_SERVICOS = "SERVICOS";
/** Dias de histórico de vendas (≈ 6 meses completos + margem) — fixo para manter a idempotência */
const DIAS_HISTORICO = 186;
/** Dias passados com atendimentos concluídos direto na agenda (sem PDV) */
const DIAS_ATENDIMENTOS_AGENDA = 20;
/** Dias futuros com agendamentos confirmados/pendentes */
const DIAS_AGENDA_FUTURA = 6;
/** Meses (incluindo o atual) com despesas e receitas manuais */
const MESES_FINANCEIRO = 6;
/** Clientes inativos só têm visitas com pelo menos esta antiguidade (dias) */
const DIAS_MINIMOS_INATIVO = 60;
const ALFABETO_CODIGO = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

// =============================================================================
// Utilitários determinísticos
// =============================================================================

/** UUID estável derivado de uma chave (mesma chave → mesmo UUID em toda execução). */
function idDeterministico(chave: string): string {
  const hash = createHash("sha256").update(`jirevale-seed:${chave}`).digest();
  hash[6] = ((hash[6] ?? 0) & 0x0f) | 0x50;
  hash[8] = ((hash[8] ?? 0) & 0x3f) | 0x80;
  const hex = hash.subarray(0, 16).toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

/** Código de cupom no formato JRV-XXXX-XXXX, estável para a mesma chave. */
function codigoCupomDeterministico(chave: string): string {
  const hash = createHash("sha256").update(`jirevale-seed-cupom:${chave}`).digest();
  const caracteres = Array.from(hash.subarray(0, 8), (byte) => ALFABETO_CODIGO[byte % ALFABETO_CODIGO.length]);
  return `JRV-${caracteres.slice(0, 4).join("")}-${caracteres.slice(4, 8).join("")}`;
}

/** Gerador pseudoaleatório (mulberry32) com semente fixa: a mesma sequência em toda execução. */
function criarAleatorio(semente: string): () => number {
  let estado = createHash("sha256").update(semente).digest().readUInt32LE(0);
  return () => {
    estado = (estado + 0x6d2b79f5) >>> 0;
    let t = estado;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function escolher<T>(aleatorio: () => number, lista: readonly T[]): T {
  const item = lista[Math.floor(aleatorio() * lista.length)];
  if (item === undefined) {
    throw new Error("Lista vazia ao sortear item do seed");
  }
  return item;
}

function escolherPonderado<T>(aleatorio: () => number, lista: ReadonlyArray<{ valor: T; peso: number }>): T {
  const total = lista.reduce((acc, item) => acc + item.peso, 0);
  let alvo = aleatorio() * total;
  for (const item of lista) {
    alvo -= item.peso;
    if (alvo < 0) return item.valor;
  }
  const ultimo = lista[lista.length - 1];
  if (!ultimo) {
    throw new Error("Lista ponderada vazia");
  }
  return ultimo.valor;
}

/** Dígito verificador EAN-13 (GTIN) para gerar códigos de barras válidos. */
function ean13(base12: string): string {
  if (!/^\d{12}$/.test(base12)) {
    throw new Error(`Base EAN-13 inválida: ${base12}`);
  }
  const soma = base12.split("").reduce((acc, digito, indice) => acc + Number(digito) * (indice % 2 === 0 ? 1 : 3), 0);
  return `${base12}${(10 - (soma % 10)) % 10}`;
}

function dataCivilDoInstante(instante: Date, fuso: string): DataCivil {
  return hojeNoFuso(fuso, instante);
}

function dateDaDataCivil(data: DataCivil): Date {
  return dataCivilParaDate(formatarDataCivil(data));
}

/** Dia útil mais próximo: domingos (dia 0) são movidos para sábado (passado) ou segunda (futuro). */
function ajustarDomingo(data: DataCivil, direcao: -1 | 1): DataCivil {
  return diaDaSemana(data) === 0 ? somarDias(data, direcao) : data;
}

/** Mesmo dia/mês de `referencia` num ano bissexto fixo (válido inclusive para 29/02). */
function nascimentoNoDia(referencia: DataCivil, ano: number): Date {
  return dateDaDataCivil({ ano, mes: referencia.mes, dia: referencia.dia });
}

function exigirNormalizado(rotulo: string, resultado: { ok: true; valor: string } | { ok: false; mensagem: string }): string {
  if (!resultado.ok) {
    throw new Error(`Dado inválido no seed (${rotulo}): ${resultado.mensagem}`);
  }
  return resultado.valor;
}

// =============================================================================
// Definição das empresas de demonstração
// =============================================================================

type Horario = Record<string, Array<{ inicio: string; fim: string }>>;

interface UsuarioSeed {
  chave: string;
  nome: string;
  email: string;
  papel: PapelUsuario;
  telefone: string;
  atendeClientes: boolean;
  comissaoServicoBp: number;
  comissaoProdutoBp: number;
  corAgenda: string;
}

interface ServicoSeed {
  nome: string;
  descricao: string;
  categoria: string;
  duracaoMinutos: number;
  precoCentavos: number;
  comissaoBp: number | null;
  /** Serviço curto o suficiente para a agenda futura (sem sobreposição) */
  rapido: boolean;
}

interface ProdutoSeed {
  nome: string;
  descricao: string;
  categoria: string;
  sku: string;
  ean12: string;
  precoVendaCentavos: number;
  precoCustoCentavos: number;
  comissaoBp: number | null;
  estoqueMinimo: number;
  /** Saldo final desejado após todo o histórico (abaixo do mínimo = alerta de estoque baixo) */
  saldoFinal: number;
}

type PerfilCliente = "ANIVERSARIO_HOJE" | "ANIVERSARIO_SEMANA" | "ANIVERSARIO_MES" | "ATIVO" | "NOVO" | "INATIVO";

interface ClienteSeed {
  nome: string;
  telefone: string;
  email: string | null;
  perfil: PerfilCliente;
  /** Ano de nascimento (o dia/mês dos aniversariantes é derivado de "hoje") */
  anoNascimento: number;
  /** Dia/mês fixos para quem não é aniversariante de referência */
  nascimentoFixo: { mes: number; dia: number } | null;
  documento: { tipo: TipoDocumento; valor: string } | null;
  observacoes: string | null;
  fichaTecnica: Prisma.InputJsonValue | null;
  aceitaMarketing: boolean;
  ultimaNotaNps: number | null;
}

interface LancamentoMensalSeed {
  chave: string;
  tipo: TipoLancamento;
  descricao: string;
  categoria: string;
  dia: number;
  valorBaseCentavos: number;
  /** Variação mensal determinística (± centavos) */
  variacaoCentavos: number;
  metodo: MetodoPagamento;
}

interface EmpresaSeed {
  chave: "BR" | "PT";
  pais: Pais;
  moeda: Moeda;
  idioma: Idioma;
  fusoHorario: string;
  razaoSocial: string;
  nomeFantasia: string;
  slug: string;
  tipoDocumento: TipoDocumento;
  documento: string;
  email: string;
  telefone: string;
  codigoPostal: string;
  logradouro: string;
  numero: string;
  complemento: string | null;
  bairro: string;
  cidade: string;
  regiao: string;
  horario: Horario;
  usuarios: { dono: UsuarioSeed; profissional: UsuarioSeed };
  servicos: ServicoSeed[];
  produtos: ProdutoSeed[];
  clientes: ClienteSeed[];
  metodosPagamento: ReadonlyArray<{ valor: MetodoPagamento; peso: number }>;
  regraFidelidade: {
    nome: string;
    visitasNecessarias: number;
    tipoRecompensa: TipoRecompensa;
    descontoBp: number | null;
    descontoValorCentavos: number | null;
    servicoGratisNome: string | null;
    descricaoBrinde: string | null;
    validadeCupomDias: number;
  };
  cupomCampanha: {
    codigo: string;
    descontoBp: number;
    valorMinimoCentavos: number;
    validadeDias: number;
  };
  cupomUtilizado: {
    codigo: string;
    descontoValorCentavos: number;
    valorMinimoCentavos: number;
  };
  lancamentosMensais: LancamentoMensalSeed[];
}

const HORARIO_COMERCIAL: Horario = {
  "1": [{ inicio: "09:00", fim: "19:00" }],
  "2": [{ inicio: "09:00", fim: "19:00" }],
  "3": [{ inicio: "09:00", fim: "19:00" }],
  "4": [{ inicio: "09:00", fim: "19:00" }],
  "5": [{ inicio: "09:00", fim: "19:00" }],
  "6": [{ inicio: "09:00", fim: "17:00" }],
};

const EMPRESA_BR: EmpresaSeed = {
  chave: "BR",
  pais: Pais.BR,
  moeda: Moeda.BRL,
  idioma: Idioma.pt_BR,
  fusoHorario: "America/Sao_Paulo",
  razaoSocial: "Studio Bela Vista Beleza e Estética Ltda.",
  nomeFantasia: "Studio Bela Vista",
  slug: "studio-bela-vista",
  tipoDocumento: TipoDocumento.CNPJ,
  documento: "11.222.333/0001-81",
  email: "contato@studio-bela-vista.example",
  telefone: "(11) 3333-4444",
  codigoPostal: "01310-100",
  logradouro: "Avenida Paulista",
  numero: "1578",
  complemento: "Loja 12",
  bairro: "Bela Vista",
  cidade: "São Paulo",
  regiao: "SP",
  horario: HORARIO_COMERCIAL,
  usuarios: {
    dono: {
      chave: "dono",
      nome: "Ricardo Almeida",
      email: "dono@studio-bela-vista.example",
      papel: PapelUsuario.DONO,
      telefone: "(11) 98888-1000",
      atendeClientes: true,
      comissaoServicoBp: 0,
      comissaoProdutoBp: 0,
      corAgenda: "#2563EB",
    },
    profissional: {
      chave: "profissional",
      nome: "Ana Souza",
      email: "ana.souza@studio-bela-vista.example",
      papel: PapelUsuario.PROFISSIONAL,
      telefone: "(11) 97777-2000",
      atendeClientes: true,
      comissaoServicoBp: 4000,
      comissaoProdutoBp: 1000,
      corAgenda: "#DB2777",
    },
  },
  servicos: [
    { nome: "Corte Feminino", descricao: "Corte com lavagem e finalização", categoria: "Cabelo", duracaoMinutos: 45, precoCentavos: 9000, comissaoBp: null, rapido: true },
    { nome: "Corte Masculino", descricao: "Corte na máquina e tesoura", categoria: "Cabelo", duracaoMinutos: 30, precoCentavos: 5500, comissaoBp: null, rapido: true },
    { nome: "Escova Modeladora", descricao: "Escova com finalização", categoria: "Cabelo", duracaoMinutos: 45, precoCentavos: 7000, comissaoBp: null, rapido: true },
    { nome: "Coloração", descricao: "Coloração completa com produtos inclusos", categoria: "Química", duracaoMinutos: 120, precoCentavos: 22000, comissaoBp: 3500, rapido: false },
    { nome: "Hidratação Profunda", descricao: "Tratamento de hidratação com máscara", categoria: "Tratamento", duracaoMinutos: 60, precoCentavos: 12000, comissaoBp: null, rapido: false },
    { nome: "Manicure", descricao: "Cutilagem e esmaltação", categoria: "Unhas", duracaoMinutos: 45, precoCentavos: 4000, comissaoBp: 5000, rapido: true },
    { nome: "Barba", descricao: "Barba com toalha quente", categoria: "Barbearia", duracaoMinutos: 30, precoCentavos: 4500, comissaoBp: null, rapido: true },
  ],
  produtos: [
    { nome: "Shampoo Hidratante 300ml", descricao: "Shampoo para cabelos secos", categoria: "Cabelo", sku: "BR-SHP-300", ean12: "789100000001", precoVendaCentavos: 4590, precoCustoCentavos: 2100, comissaoBp: null, estoqueMinimo: 6, saldoFinal: 24 },
    { nome: "Condicionador Hidratante 300ml", descricao: "Condicionador para cabelos secos", categoria: "Cabelo", sku: "BR-CND-300", ean12: "789100000002", precoVendaCentavos: 4290, precoCustoCentavos: 1900, comissaoBp: null, estoqueMinimo: 6, saldoFinal: 18 },
    { nome: "Máscara de Reconstrução 250g", descricao: "Máscara de tratamento intensivo", categoria: "Tratamento", sku: "BR-MSC-250", ean12: "789100000003", precoVendaCentavos: 7990, precoCustoCentavos: 3800, comissaoBp: 1500, estoqueMinimo: 4, saldoFinal: 11 },
    { nome: "Óleo Reparador de Pontas 60ml", descricao: "Óleo finalizador antifrizz", categoria: "Finalização", sku: "BR-OLE-060", ean12: "789100000004", precoVendaCentavos: 5990, precoCustoCentavos: 2600, comissaoBp: null, estoqueMinimo: 5, saldoFinal: 2 },
    { nome: "Pomada Modeladora 80g", descricao: "Pomada efeito matte", categoria: "Barbearia", sku: "BR-POM-080", ean12: "789100000005", precoVendaCentavos: 3990, precoCustoCentavos: 1600, comissaoBp: null, estoqueMinimo: 5, saldoFinal: 15 },
    { nome: "Esmalte Cremoso", descricao: "Esmalte de longa duração", categoria: "Unhas", sku: "BR-ESM-001", ean12: "789100000006", precoVendaCentavos: 1290, precoCustoCentavos: 450, comissaoBp: null, estoqueMinimo: 10, saldoFinal: 36 },
  ],
  clientes: [
    { nome: "Mariana Costa", telefone: "(11) 99101-0001", email: "mariana.costa@cliente.example", perfil: "ANIVERSARIO_HOJE", anoNascimento: 1992, nascimentoFixo: null, documento: { tipo: TipoDocumento.CPF, valor: "529.982.247-25" }, observacoes: "Prefere atendimento pela manhã", fichaTecnica: { alergias: ["amônia"], coloracao: "7.1 + OX 20 vol", tipoCabelo: "liso" }, aceitaMarketing: true, ultimaNotaNps: 10 },
    { nome: "Beatriz Lima", telefone: "(11) 99101-0002", email: "beatriz.lima@cliente.example", perfil: "ANIVERSARIO_SEMANA", anoNascimento: 1988, nascimentoFixo: null, documento: null, observacoes: null, fichaTecnica: { tipoCabelo: "cacheado", produtosPreferidos: ["Máscara de Reconstrução"] }, aceitaMarketing: true, ultimaNotaNps: 9 },
    { nome: "Juliana Martins", telefone: "(11) 99101-0003", email: null, perfil: "ANIVERSARIO_MES", anoNascimento: 1995, nascimentoFixo: null, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Carlos Pereira", telefone: "(11) 99101-0004", email: "carlos.pereira@cliente.example", perfil: "ATIVO", anoNascimento: 1985, nascimentoFixo: { mes: 3, dia: 14 }, documento: null, observacoes: "Corte degradê nº 2", fichaTecnica: null, aceitaMarketing: false, ultimaNotaNps: 8 },
    { nome: "Fernanda Rocha", telefone: "(11) 99101-0005", email: "fernanda.rocha@cliente.example", perfil: "ATIVO", anoNascimento: 1990, nascimentoFixo: { mes: 7, dia: 2 }, documento: null, observacoes: null, fichaTecnica: { coloracao: "5.0 cobertura de brancos" }, aceitaMarketing: true, ultimaNotaNps: 10 },
    { nome: "Lucas Oliveira", telefone: "(11) 99101-0006", email: null, perfil: "ATIVO", anoNascimento: 1998, nascimentoFixo: { mes: 9, dia: 21 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Patrícia Gomes", telefone: "(11) 99101-0007", email: "patricia.gomes@cliente.example", perfil: "ATIVO", anoNascimento: 1979, nascimentoFixo: { mes: 11, dia: 30 }, documento: null, observacoes: "Sensível a produtos com fragrância forte", fichaTecnica: { alergias: ["fragrâncias fortes"] }, aceitaMarketing: true, ultimaNotaNps: 7 },
    { nome: "Rafael Nunes", telefone: "(11) 99101-0008", email: null, perfil: "ATIVO", anoNascimento: 1993, nascimentoFixo: { mes: 1, dia: 9 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: false, ultimaNotaNps: null },
    { nome: "Gabriela Teixeira", telefone: "(11) 99101-0009", email: "gabriela.teixeira@cliente.example", perfil: "NOVO", anoNascimento: 2000, nascimentoFixo: { mes: 5, dia: 17 }, documento: null, observacoes: "Cliente nova, veio por indicação", fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Roberto Carvalho", telefone: "(11) 99101-0010", email: "roberto.carvalho@cliente.example", perfil: "INATIVO", anoNascimento: 1975, nascimentoFixo: { mes: 4, dia: 25 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: 6 },
    { nome: "Camila Ribeiro", telefone: "(11) 99101-0011", email: null, perfil: "INATIVO", anoNascimento: 1987, nascimentoFixo: { mes: 8, dia: 11 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Thiago Mendes", telefone: "(11) 99101-0012", email: "thiago.mendes@cliente.example", perfil: "INATIVO", anoNascimento: 1991, nascimentoFixo: { mes: 10, dia: 5 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: false, ultimaNotaNps: null },
  ],
  metodosPagamento: [
    { valor: MetodoPagamento.PIX, peso: 45 },
    { valor: MetodoPagamento.CARTAO_CREDITO, peso: 25 },
    { valor: MetodoPagamento.CARTAO_DEBITO, peso: 18 },
    { valor: MetodoPagamento.DINHEIRO, peso: 12 },
  ],
  regraFidelidade: {
    nome: "A cada 10 visitas, uma escova grátis",
    visitasNecessarias: 10,
    tipoRecompensa: TipoRecompensa.SERVICO_GRATIS,
    descontoBp: null,
    descontoValorCentavos: null,
    servicoGratisNome: "Escova Modeladora",
    descricaoBrinde: null,
    validadeCupomDias: 30,
  },
  cupomCampanha: { codigo: "BEMVINDO10", descontoBp: 1000, valorMinimoCentavos: 5000, validadeDias: 60 },
  cupomUtilizado: { codigo: "VOLTA15", descontoValorCentavos: 1500, valorMinimoCentavos: 6000 },
  lancamentosMensais: [
    { chave: "aluguel", tipo: TipoLancamento.DESPESA, descricao: "Aluguel do salão", categoria: "ALUGUEL", dia: 5, valorBaseCentavos: 250000, variacaoCentavos: 0, metodo: MetodoPagamento.BOLETO },
    { chave: "energia", tipo: TipoLancamento.DESPESA, descricao: "Conta de energia elétrica", categoria: "UTILIDADES", dia: 10, valorBaseCentavos: 42000, variacaoCentavos: 6000, metodo: MetodoPagamento.BOLETO },
    { chave: "agua", tipo: TipoLancamento.DESPESA, descricao: "Conta de água", categoria: "UTILIDADES", dia: 12, valorBaseCentavos: 14000, variacaoCentavos: 2500, metodo: MetodoPagamento.BOLETO },
    { chave: "internet", tipo: TipoLancamento.DESPESA, descricao: "Internet e telefone", categoria: "UTILIDADES", dia: 15, valorBaseCentavos: 14990, variacaoCentavos: 0, metodo: MetodoPagamento.PIX },
    { chave: "fornecedor", tipo: TipoLancamento.DESPESA, descricao: "Reposição de insumos (fornecedor)", categoria: "INSUMOS", dia: 20, valorBaseCentavos: 60000, variacaoCentavos: 15000, metodo: MetodoPagamento.TRANSFERENCIA },
    { chave: "marketing", tipo: TipoLancamento.DESPESA, descricao: "Anúncios em redes sociais", categoria: "MARKETING", dia: 25, valorBaseCentavos: 20000, variacaoCentavos: 5000, metodo: MetodoPagamento.CARTAO_CREDITO },
    { chave: "parceria", tipo: TipoLancamento.RECEITA, descricao: "Aluguel de bancada para manicure parceira", categoria: "OUTRAS_RECEITAS", dia: 8, valorBaseCentavos: 80000, variacaoCentavos: 0, metodo: MetodoPagamento.PIX },
  ],
};

const EMPRESA_PT: EmpresaSeed = {
  chave: "PT",
  pais: Pais.PT,
  moeda: Moeda.EUR,
  idioma: Idioma.pt_PT,
  fusoHorario: "Europe/Lisbon",
  razaoSocial: "Atelier Lisboa Cabeleireiros, Lda.",
  nomeFantasia: "Atelier Lisboa",
  slug: "atelier-lisboa",
  tipoDocumento: TipoDocumento.NIF,
  documento: "501 964 843",
  email: "geral@atelier-lisboa.example",
  telefone: "213 456 789",
  codigoPostal: "1250-096",
  logradouro: "Avenida da Liberdade",
  numero: "110",
  complemento: "R/C Esq.",
  bairro: "Santo António",
  cidade: "Lisboa",
  regiao: "Lisboa",
  horario: HORARIO_COMERCIAL,
  usuarios: {
    dono: {
      chave: "dono",
      nome: "Miguel Santos",
      email: "dono@atelier-lisboa.example",
      papel: PapelUsuario.DONO,
      telefone: "912 345 100",
      atendeClientes: true,
      comissaoServicoBp: 0,
      comissaoProdutoBp: 0,
      corAgenda: "#0F766E",
    },
    profissional: {
      chave: "profissional",
      nome: "Joana Ferreira",
      email: "joana.ferreira@atelier-lisboa.example",
      papel: PapelUsuario.PROFISSIONAL,
      telefone: "913 456 200",
      atendeClientes: true,
      comissaoServicoBp: 3500,
      comissaoProdutoBp: 800,
      corAgenda: "#9333EA",
    },
  },
  servicos: [
    { nome: "Corte Senhora", descricao: "Corte com lavagem e secagem", categoria: "Cabelo", duracaoMinutos: 45, precoCentavos: 2500, comissaoBp: null, rapido: true },
    { nome: "Corte Homem", descricao: "Corte clássico", categoria: "Cabelo", duracaoMinutos: 30, precoCentavos: 1500, comissaoBp: null, rapido: true },
    { nome: "Brushing", descricao: "Brushing com finalização", categoria: "Cabelo", duracaoMinutos: 40, precoCentavos: 2000, comissaoBp: null, rapido: true },
    { nome: "Coloração Raiz", descricao: "Coloração de raiz com produto incluído", categoria: "Química", duracaoMinutos: 90, precoCentavos: 5500, comissaoBp: 3000, rapido: false },
    { nome: "Tratamento de Queratina", descricao: "Tratamento alisante", categoria: "Tratamento", duracaoMinutos: 120, precoCentavos: 9000, comissaoBp: null, rapido: false },
    { nome: "Manicure", descricao: "Manicure com verniz", categoria: "Unhas", duracaoMinutos: 40, precoCentavos: 1800, comissaoBp: 4500, rapido: true },
    { nome: "Pedicure", descricao: "Pedicure completa", categoria: "Unhas", duracaoMinutos: 45, precoCentavos: 2200, comissaoBp: 4500, rapido: true },
  ],
  produtos: [
    { nome: "Champô Nutritivo 300ml", descricao: "Champô para cabelos secos", categoria: "Cabelo", sku: "PT-CHP-300", ean12: "560100000001", precoVendaCentavos: 1490, precoCustoCentavos: 650, comissaoBp: null, estoqueMinimo: 6, saldoFinal: 20 },
    { nome: "Amaciador Nutritivo 300ml", descricao: "Amaciador para cabelos secos", categoria: "Cabelo", sku: "PT-AMC-300", ean12: "560100000002", precoVendaCentavos: 1350, precoCustoCentavos: 590, comissaoBp: null, estoqueMinimo: 6, saldoFinal: 16 },
    { nome: "Máscara Reparadora 250ml", descricao: "Máscara de tratamento intensivo", categoria: "Tratamento", sku: "PT-MSC-250", ean12: "560100000003", precoVendaCentavos: 2200, precoCustoCentavos: 980, comissaoBp: 1200, estoqueMinimo: 4, saldoFinal: 9 },
    { nome: "Óleo de Argão 50ml", descricao: "Óleo finalizador", categoria: "Finalização", sku: "PT-OLE-050", ean12: "560100000004", precoVendaCentavos: 1890, precoCustoCentavos: 820, comissaoBp: null, estoqueMinimo: 5, saldoFinal: 1 },
    { nome: "Cera Modeladora 75ml", descricao: "Cera de fixação média", categoria: "Barbearia", sku: "PT-CER-075", ean12: "560100000005", precoVendaCentavos: 1150, precoCustoCentavos: 480, comissaoBp: null, estoqueMinimo: 5, saldoFinal: 14 },
  ],
  clientes: [
    { nome: "Inês Rodrigues", telefone: "912 000 001", email: "ines.rodrigues@cliente.example", perfil: "ANIVERSARIO_HOJE", anoNascimento: 1992, nascimentoFixo: null, documento: { tipo: TipoDocumento.NIF, valor: "123456789" }, observacoes: "Prefere marcações ao sábado", fichaTecnica: { coloracao: "6.3 dourado", tipoCabelo: "ondulado" }, aceitaMarketing: true, ultimaNotaNps: 10 },
    { nome: "Sofia Almeida", telefone: "913 000 002", email: "sofia.almeida@cliente.example", perfil: "ANIVERSARIO_SEMANA", anoNascimento: 1989, nascimentoFixo: null, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: 9 },
    { nome: "Beatriz Sousa", telefone: "916 000 003", email: null, perfil: "ANIVERSARIO_MES", anoNascimento: 1996, nascimentoFixo: null, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "João Pereira", telefone: "912 000 004", email: "joao.pereira@cliente.example", perfil: "ATIVO", anoNascimento: 1984, nascimentoFixo: { mes: 2, dia: 18 }, documento: null, observacoes: "Corte à tesoura", fichaTecnica: null, aceitaMarketing: false, ultimaNotaNps: 8 },
    { nome: "Catarina Oliveira", telefone: "913 000 005", email: "catarina.oliveira@cliente.example", perfil: "ATIVO", anoNascimento: 1991, nascimentoFixo: { mes: 6, dia: 27 }, documento: null, observacoes: null, fichaTecnica: { alergias: ["PPD"] }, aceitaMarketing: true, ultimaNotaNps: 10 },
    { nome: "Tiago Costa", telefone: "926 000 006", email: null, perfil: "ATIVO", anoNascimento: 1997, nascimentoFixo: { mes: 8, dia: 3 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Mariana Martins", telefone: "912 000 007", email: "mariana.martins@cliente.example", perfil: "ATIVO", anoNascimento: 1980, nascimentoFixo: { mes: 10, dia: 12 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: 7 },
    { nome: "Rui Fernandes", telefone: "936 000 008", email: null, perfil: "ATIVO", anoNascimento: 1994, nascimentoFixo: { mes: 12, dia: 28 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: false, ultimaNotaNps: null },
    { nome: "Leonor Gomes", telefone: "913 000 009", email: "leonor.gomes@cliente.example", perfil: "NOVO", anoNascimento: 2001, nascimentoFixo: { mes: 4, dia: 6 }, documento: null, observacoes: "Primeira visita marcada", fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
    { nome: "Pedro Ribeiro", telefone: "916 000 010", email: "pedro.ribeiro@cliente.example", perfil: "INATIVO", anoNascimento: 1976, nascimentoFixo: { mes: 3, dia: 30 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: 6 },
    { nome: "Ana Carvalho", telefone: "912 000 011", email: null, perfil: "INATIVO", anoNascimento: 1986, nascimentoFixo: { mes: 9, dia: 15 }, documento: null, observacoes: null, fichaTecnica: null, aceitaMarketing: true, ultimaNotaNps: null },
  ],
  metodosPagamento: [
    { valor: MetodoPagamento.MBWAY, peso: 40 },
    { valor: MetodoPagamento.MULTIBANCO, peso: 25 },
    { valor: MetodoPagamento.CARTAO_CREDITO, peso: 20 },
    { valor: MetodoPagamento.DINHEIRO, peso: 15 },
  ],
  regraFidelidade: {
    nome: "A cada 8 visitas, 15% de desconto",
    visitasNecessarias: 8,
    tipoRecompensa: TipoRecompensa.DESCONTO_PERCENTUAL,
    descontoBp: 1500,
    descontoValorCentavos: null,
    servicoGratisNome: null,
    descricaoBrinde: null,
    validadeCupomDias: 45,
  },
  cupomCampanha: { codigo: "BEMVINDO10", descontoBp: 1000, valorMinimoCentavos: 2000, validadeDias: 60 },
  cupomUtilizado: { codigo: "REGRESSO5", descontoValorCentavos: 500, valorMinimoCentavos: 2500 },
  lancamentosMensais: [
    { chave: "renda", tipo: TipoLancamento.DESPESA, descricao: "Renda do espaço", categoria: "RENDA", dia: 1, valorBaseCentavos: 120000, variacaoCentavos: 0, metodo: MetodoPagamento.TRANSFERENCIA },
    { chave: "eletricidade", tipo: TipoLancamento.DESPESA, descricao: "Eletricidade", categoria: "UTILIDADES", dia: 9, valorBaseCentavos: 14500, variacaoCentavos: 2500, metodo: MetodoPagamento.MULTIBANCO },
    { chave: "agua", tipo: TipoLancamento.DESPESA, descricao: "Água", categoria: "UTILIDADES", dia: 12, valorBaseCentavos: 4200, variacaoCentavos: 800, metodo: MetodoPagamento.MULTIBANCO },
    { chave: "telecom", tipo: TipoLancamento.DESPESA, descricao: "Internet e telemóvel", categoria: "UTILIDADES", dia: 15, valorBaseCentavos: 5499, variacaoCentavos: 0, metodo: MetodoPagamento.MULTIBANCO },
    { chave: "fornecedor", tipo: TipoLancamento.DESPESA, descricao: "Reposição de produtos (fornecedor)", categoria: "INSUMOS", dia: 18, valorBaseCentavos: 38000, variacaoCentavos: 9000, metodo: MetodoPagamento.TRANSFERENCIA },
    { chave: "contabilidade", tipo: TipoLancamento.DESPESA, descricao: "Contabilista certificado", categoria: "SERVICOS_TERCEIROS", dia: 22, valorBaseCentavos: 15000, variacaoCentavos: 0, metodo: MetodoPagamento.TRANSFERENCIA },
    { chave: "workshop", tipo: TipoLancamento.RECEITA, descricao: "Workshop de penteados", categoria: "OUTRAS_RECEITAS", dia: 26, valorBaseCentavos: 25000, variacaoCentavos: 5000, metodo: MetodoPagamento.MBWAY },
  ],
};

// =============================================================================
// Planejamento do histórico (em memória, determinístico)
// =============================================================================

interface ItemPlanejado {
  tipo: TipoItemVenda;
  produtoIndice: number | null;
  servicoIndice: number | null;
  profissional: "dono" | "profissional" | null;
  descricao: string;
  quantidade: number;
  precoUnitarioCentavos: number;
  custoUnitarioCentavos: number;
  comissaoBpCatalogo: number | null;
  descontoCentavos: number;
}

interface VendaPlanejada {
  numero: number;
  concluidaEm: Date;
  clienteIndice: number | null;
  operador: "dono" | "profissional";
  itens: ItemPlanejado[];
  pagamentos: Array<{ metodo: MetodoPagamento; valorCentavos: number }>;
  cupomUtilizado: boolean;
}

interface AgendamentoPlanejado {
  chave: string;
  clienteIndice: number;
  servicoIndice: number;
  profissional: "dono" | "profissional";
  inicio: Date;
  status: StatusAgendamento;
  origem: OrigemAgendamento;
  metodo: MetodoPagamento | null;
}

interface Visita {
  instante: Date;
  agendamentoChave: string | null;
}

interface Plano {
  vendas: VendaPlanejada[];
  agendamentos: AgendamentoPlanejado[];
  visitasPorCliente: Map<number, Visita[]>;
  vendidosPorProduto: Map<number, number>;
}

function totalBrutoItem(item: ItemPlanejado): number {
  return item.precoUnitarioCentavos * item.quantidade;
}

function totalLiquidoItem(item: ItemPlanejado): number {
  return totalBrutoItem(item) - item.descontoCentavos;
}

function planejarHistorico(cfg: EmpresaSeed, hoje: DataCivil): Plano {
  const aleatorio = criarAleatorio(`historico:${cfg.chave}`);
  const fuso = cfg.fusoHorario;
  const vendas: VendaPlanejada[] = [];
  const agendamentos: AgendamentoPlanejado[] = [];
  const visitasPorCliente = new Map<number, Visita[]>();
  const vendidosPorProduto = new Map<number, number>();

  const indicesAtivos = cfg.clientes.flatMap((cliente, indice) =>
    cliente.perfil !== "INATIVO" && cliente.perfil !== "NOVO" ? [indice] : [],
  );
  const indicesInativos = cfg.clientes.flatMap((cliente, indice) => (cliente.perfil === "INATIVO" ? [indice] : []));

  const registrarVisita = (clienteIndice: number, visita: Visita): void => {
    const lista = visitasPorCliente.get(clienteIndice) ?? [];
    lista.push(visita);
    visitasPorCliente.set(clienteIndice, lista);
  };

  // --- Vendas do PDV: do dia mais antigo para o mais recente (numeração crescente) ---
  let numero = 0;
  for (let diasAtras = DIAS_HISTORICO; diasAtras >= 1; diasAtras--) {
    const dia = ajustarDomingo(somarDias(hoje, -diasAtras), -1);
    // Crescimento gradual: os meses mais recentes vendem um pouco mais (evolução de vendas)
    const bonusRecente = diasAtras <= 60 && aleatorio() < 0.45 ? 1 : 0;
    const quantidadeVendas = 1 + Math.floor(aleatorio() * 3) + bonusRecente;

    for (let v = 0; v < quantidadeVendas; v++) {
      numero++;
      const hora = 9 + Math.floor(aleatorio() * 8);
      const minuto = Math.floor(aleatorio() * 4) * 15;
      const concluidaEm = instanteNoFuso(dia, fuso, hora, minuto);

      let clienteIndice: number | null = null;
      if (aleatorio() < 0.85) {
        const elegiveis = diasAtras >= DIAS_MINIMOS_INATIVO ? [...indicesAtivos, ...indicesInativos] : indicesAtivos;
        clienteIndice = escolher(aleatorio, elegiveis);
      }

      const itens: ItemPlanejado[] = [];
      const somenteProduto = aleatorio() < 0.12;
      let profissional: "dono" | "profissional" | null = null;

      if (!somenteProduto) {
        const servicoIndice = Math.floor(aleatorio() * cfg.servicos.length);
        const servico = cfg.servicos[servicoIndice];
        if (!servico) throw new Error("Serviço inexistente no plano");
        profissional = aleatorio() < 0.7 ? "profissional" : "dono";
        itens.push({
          tipo: TipoItemVenda.SERVICO,
          produtoIndice: null,
          servicoIndice,
          profissional,
          descricao: servico.nome,
          quantidade: 1,
          precoUnitarioCentavos: servico.precoCentavos,
          custoUnitarioCentavos: 0,
          comissaoBpCatalogo: servico.comissaoBp,
          descontoCentavos: 0,
        });
      }

      if (somenteProduto || aleatorio() < 0.4) {
        const produtoIndice = Math.floor(aleatorio() * cfg.produtos.length);
        const produto = cfg.produtos[produtoIndice];
        if (!produto) throw new Error("Produto inexistente no plano");
        const quantidade = aleatorio() < 0.8 ? 1 : 2;
        itens.push({
          tipo: TipoItemVenda.PRODUTO,
          produtoIndice,
          servicoIndice: null,
          profissional,
          descricao: produto.nome,
          quantidade,
          precoUnitarioCentavos: produto.precoVendaCentavos,
          custoUnitarioCentavos: produto.precoCustoCentavos,
          comissaoBpCatalogo: produto.comissaoBp,
          descontoCentavos: 0,
        });
        vendidosPorProduto.set(produtoIndice, (vendidosPorProduto.get(produtoIndice) ?? 0) + quantidade);
      }

      const total = itens.reduce((acc, item) => acc + totalLiquidoItem(item), 0);
      const metodo = escolherPonderado(aleatorio, cfg.metodosPagamento);
      // A cada 15 vendas, uma é paga com dois métodos (pagamento misto)
      let pagamentos: VendaPlanejada["pagamentos"] = [{ metodo, valorCentavos: total }];
      if (numero % 15 === 7 && total >= 2) {
        const outros = cfg.metodosPagamento.filter((item) => item.valor !== metodo);
        const segundo = escolherPonderado(aleatorio, outros);
        const primeiraParte = Math.floor(total / 2);
        pagamentos = [
          { metodo, valorCentavos: primeiraParte },
          { metodo: segundo, valorCentavos: total - primeiraParte },
        ];
      }

      vendas.push({
        numero,
        concluidaEm,
        clienteIndice,
        operador: "dono",
        itens,
        pagamentos,
        cupomUtilizado: false,
      });
      if (clienteIndice !== null) {
        registrarVisita(clienteIndice, { instante: concluidaEm, agendamentoChave: null });
      }
    }
  }

  // --- Cupom de campanha utilizado numa venda de 15 a 30 dias atrás ---
  const limiteRecente = instanteNoFuso(somarDias(hoje, -15), fuso, 0, 0);
  const limiteAntigo = instanteNoFuso(somarDias(hoje, -30), fuso, 0, 0);
  const vendaComCupom = vendas.find(
    (venda) =>
      venda.clienteIndice !== null &&
      venda.concluidaEm >= limiteAntigo &&
      venda.concluidaEm < limiteRecente &&
      venda.itens.reduce((acc, item) => acc + totalBrutoItem(item), 0) >= cfg.cupomUtilizado.valorMinimoCentavos,
  );
  if (!vendaComCupom) {
    throw new Error(`Nenhuma venda elegível para o cupom utilizado (${cfg.chave})`);
  }
  const parcelas = ratearProporcional(
    cfg.cupomUtilizado.descontoValorCentavos,
    vendaComCupom.itens.map(totalLiquidoItem),
  );
  vendaComCupom.itens.forEach((item, indice) => {
    item.descontoCentavos += parcelas[indice] ?? 0;
  });
  vendaComCupom.cupomUtilizado = true;
  const totalComCupom = vendaComCupom.itens.reduce((acc, item) => acc + totalLiquidoItem(item), 0);
  const metodoCupom = vendaComCupom.pagamentos[0]?.metodo ?? escolherPonderado(aleatorio, cfg.metodosPagamento);
  vendaComCupom.pagamentos = [{ metodo: metodoCupom, valorCentavos: totalComCupom }];

  // --- Atendimentos concluídos direto na agenda (receita origem AGENDAMENTO) ---
  for (let diasAtras = 2; diasAtras <= DIAS_ATENDIMENTOS_AGENDA; diasAtras += 2) {
    const dia = ajustarDomingo(somarDias(hoje, -diasAtras), -1);
    const clienteIndice = escolher(aleatorio, indicesAtivos);
    const servicoIndice = Math.floor(aleatorio() * cfg.servicos.length);
    const inicio = instanteNoFuso(dia, fuso, 9 + ((diasAtras / 2) % 8), 0);
    const chave = `agenda:concluido:${diasAtras}`;
    agendamentos.push({
      chave,
      clienteIndice,
      servicoIndice,
      profissional: "profissional",
      inicio,
      status: StatusAgendamento.CONCLUIDO,
      origem: diasAtras % 4 === 0 ? OrigemAgendamento.LINK_PUBLICO : OrigemAgendamento.PAINEL,
      metodo: escolherPonderado(aleatorio, cfg.metodosPagamento),
    });
  }
  // Um não comparecimento e um cancelamento recentes
  agendamentos.push({
    chave: "agenda:faltou",
    clienteIndice: escolher(aleatorio, indicesAtivos),
    servicoIndice: 0,
    profissional: "dono",
    inicio: instanteNoFuso(ajustarDomingo(somarDias(hoje, -5), -1), fuso, 16, 0),
    status: StatusAgendamento.FALTOU,
    origem: OrigemAgendamento.PAINEL,
    metodo: null,
  });
  agendamentos.push({
    chave: "agenda:cancelado",
    clienteIndice: escolher(aleatorio, indicesAtivos),
    servicoIndice: 1,
    profissional: "dono",
    inicio: instanteNoFuso(ajustarDomingo(somarDias(hoje, -7), -1), fuso, 17, 0),
    status: StatusAgendamento.CANCELADO,
    origem: OrigemAgendamento.LINK_PUBLICO,
    metodo: null,
  });

  // --- Agenda futura (serviços curtos; horários distintos por dia evitam sobreposição) ---
  const indicesRapidos = cfg.servicos.flatMap((servico, indice) => (servico.rapido ? [indice] : []));
  const indiceNovo = cfg.clientes.findIndex((cliente) => cliente.perfil === "NOVO");
  for (let diasAFrente = 1; diasAFrente <= DIAS_AGENDA_FUTURA; diasAFrente++) {
    const dia = ajustarDomingo(somarDias(hoje, diasAFrente), 1);
    const hora = 9 + diasAFrente;
    agendamentos.push({
      chave: `agenda:futuro:${diasAFrente}:profissional`,
      clienteIndice: diasAFrente === 1 && indiceNovo >= 0 ? indiceNovo : escolher(aleatorio, indicesAtivos),
      servicoIndice: escolher(aleatorio, indicesRapidos),
      profissional: "profissional",
      inicio: instanteNoFuso(dia, fuso, hora, 0),
      status: diasAFrente <= 2 ? StatusAgendamento.CONFIRMADO : StatusAgendamento.PENDENTE,
      origem: diasAFrente % 2 === 0 ? OrigemAgendamento.LINK_PUBLICO : OrigemAgendamento.PAINEL,
      metodo: null,
    });
    agendamentos.push({
      chave: `agenda:futuro:${diasAFrente}:dono`,
      clienteIndice: escolher(aleatorio, indicesAtivos),
      servicoIndice: escolher(aleatorio, indicesRapidos),
      profissional: "dono",
      inicio: instanteNoFuso(dia, fuso, hora + 1, 0),
      status: StatusAgendamento.CONFIRMADO,
      origem: OrigemAgendamento.PAINEL,
      metodo: null,
    });
  }

  for (const agendamento of agendamentos) {
    if (agendamento.status === StatusAgendamento.CONCLUIDO) {
      registrarVisita(agendamento.clienteIndice, { instante: agendamento.inicio, agendamentoChave: agendamento.chave });
    }
  }
  for (const visitas of visitasPorCliente.values()) {
    visitas.sort((a, b) => a.instante.getTime() - b.instante.getTime());
  }

  return { vendas, agendamentos, visitasPorCliente, vendidosPorProduto };
}

// =============================================================================
// Gravação (upserts)
// =============================================================================

type Tx = Prisma.TransactionClient;

interface ResumoEmpresa {
  empresa: string;
  slug: string;
  usuarios: number;
  servicos: number;
  produtos: number;
  produtosEstoqueBaixo: string[];
  clientes: number;
  aniversariantesHoje: string[];
  inativos: string[];
  vendas: number;
  agendamentos: number;
  cupons: number;
  lancamentos: number;
}

async function resolverSlug(tx: Tx, cfg: EmpresaSeed, empresaExistenteId: string | null): Promise<string> {
  const emUso = await tx.empresa.findMany({
    where: { slug: { startsWith: cfg.slug } },
    select: { id: true, slug: true },
  });
  const atual = emUso.find((item) => item.id === empresaExistenteId);
  if (atual) {
    return atual.slug;
  }
  return escolherSlugDisponivel(cfg.slug, new Set(emUso.map((item) => item.slug)));
}

async function seedEmpresa(
  prisma: PrismaClient,
  cfg: EmpresaSeed,
  senhaHash: string,
  agora: Date,
): Promise<ResumoEmpresa> {
  const strategy: CountryStrategy = CountryFactory.get(cfg.pais);
  const fuso = cfg.fusoHorario;
  if (!strategy.isFusoHorarioPermitido(fuso)) {
    throw new Error(`Fuso horário ${fuso} não permitido para ${cfg.pais}`);
  }
  for (const { valor } of cfg.metodosPagamento) {
    if (!strategy.isMetodoPagamentoPermitido(valor)) {
      throw new Error(`Método ${valor} não permitido para ${cfg.pais}`);
    }
  }
  for (const despesa of cfg.lancamentosMensais) {
    if (!strategy.isMetodoPagamentoPermitido(despesa.metodo)) {
      throw new Error(`Método ${despesa.metodo} não permitido para ${cfg.pais}`);
    }
  }

  const documento = exigirNormalizado("documento da empresa", strategy.normalizarDocumento(cfg.tipoDocumento, cfg.documento));
  const codigoPostal = exigirNormalizado("código postal", strategy.normalizarCodigoPostal(cfg.codigoPostal));
  const telefoneEmpresa = exigirNormalizado("telefone da empresa", strategy.normalizarTelefone(cfg.telefone));
  const hoje = hojeNoFuso(fuso, agora);
  const plano = planejarHistorico(cfg, hoje);
  const id = (chave: string): string => idDeterministico(`${cfg.chave}:${chave}`);

  return prisma.$transaction(
    async (tx) => {
      // ----------------------------------------------------------------- Empresa
      const existente = await tx.empresa.findUnique({
        where: { pais_documento: { pais: cfg.pais, documento } },
        select: { id: true },
      });
      const slug = await resolverSlug(tx, cfg, existente?.id ?? null);
      const dadosEmpresa = {
        razaoSocial: cfg.razaoSocial,
        nomeFantasia: cfg.nomeFantasia,
        slug,
        pais: cfg.pais,
        moeda: cfg.moeda,
        fusoHorario: fuso,
        idioma: cfg.idioma,
        tipoDocumento: cfg.tipoDocumento,
        documento,
        email: cfg.email,
        telefone: telefoneEmpresa,
        codigoPostal,
        logradouro: cfg.logradouro,
        numero: cfg.numero,
        complemento: cfg.complemento,
        bairro: cfg.bairro,
        cidade: cfg.cidade,
        regiao: cfg.regiao,
        horarioFuncionamento: cfg.horario,
        intervaloSlotMinutos: 15,
        antecedenciaMinimaMinutos: 60,
        agendamentoOnlineAtivo: true,
        confirmacaoAutomatica: false,
        diasInatividadeCliente: 45,
        ativo: true,
      } satisfies Prisma.EmpresaUncheckedCreateInput;
      const empresa = await tx.empresa.upsert({
        where: { pais_documento: { pais: cfg.pais, documento } },
        create: { id: id("empresa"), ...dadosEmpresa },
        update: dadosEmpresa,
      });
      const empresaId = empresa.id;

      // ----------------------------------------------------------------- Usuários
      const usuarioIds: Record<"dono" | "profissional", string> = { dono: "", profissional: "" };
      for (const usuario of [cfg.usuarios.dono, cfg.usuarios.profissional]) {
        const email = usuario.email.toLowerCase();
        const atual = await tx.usuario.findUnique({ where: { email }, select: { empresaId: true } });
        if (atual && atual.empresaId !== empresaId) {
          throw new Error(`O e-mail ${email} já pertence a outra empresa; o seed não altera usuários de terceiros`);
        }
        const dados = {
          empresaId,
          nome: usuario.nome,
          email,
          senhaHash,
          papel: usuario.papel,
          telefone: exigirNormalizado(`telefone de ${usuario.nome}`, strategy.normalizarTelefone(usuario.telefone)),
          atendeClientes: usuario.atendeClientes,
          comissaoServicoBp: usuario.comissaoServicoBp,
          comissaoProdutoBp: usuario.comissaoProdutoBp,
          horarioTrabalho: cfg.horario,
          corAgenda: usuario.corAgenda,
          ativo: true,
        } satisfies Prisma.UsuarioUncheckedCreateInput;
        const salvo = await tx.usuario.upsert({
          where: { email },
          create: { id: id(`usuario:${usuario.chave}`), ...dados },
          update: dados,
        });
        usuarioIds[usuario.chave as "dono" | "profissional"] = salvo.id;
      }
      const profissionais = {
        dono: cfg.usuarios.dono,
        profissional: cfg.usuarios.profissional,
      } as const;

      // ----------------------------------------------------------------- Serviços
      const servicoIds: string[] = [];
      for (const servico of cfg.servicos) {
        const dados = {
          empresaId,
          nome: servico.nome,
          descricao: servico.descricao,
          categoria: servico.categoria,
          duracaoMinutos: servico.duracaoMinutos,
          precoCentavos: servico.precoCentavos,
          comissaoBp: servico.comissaoBp,
          disponivelOnline: true,
          ativo: true,
        } satisfies Prisma.ServicoUncheckedCreateInput;
        const salvo = await tx.servico.upsert({
          where: { empresaId_nome: { empresaId, nome: servico.nome } },
          create: { id: id(`servico:${servico.nome}`), ...dados },
          update: dados,
        });
        servicoIds.push(salvo.id);
      }

      // ----------------------------------------------------------------- Produtos (+ entrada inicial)
      const produtoIds: string[] = [];
      const saldoPorProduto = new Map<number, number>();
      const inicioHistorico = somarDias(hoje, -(DIAS_HISTORICO + 1));
      for (const [indice, produto] of cfg.produtos.entries()) {
        const vendidos = plano.vendidosPorProduto.get(indice) ?? 0;
        const entradaInicial = vendidos + produto.saldoFinal;
        const dados = {
          empresaId,
          nome: produto.nome,
          descricao: produto.descricao,
          categoria: produto.categoria,
          sku: produto.sku,
          codigoBarras: ean13(produto.ean12),
          unidade: "UN",
          precoVendaCentavos: produto.precoVendaCentavos,
          precoCustoCentavos: produto.precoCustoCentavos,
          comissaoBp: produto.comissaoBp,
          estoqueAtual: produto.saldoFinal,
          estoqueMinimo: produto.estoqueMinimo,
          ativo: true,
        } satisfies Prisma.ProdutoUncheckedCreateInput;
        const salvo = await tx.produto.upsert({
          where: { empresaId_sku: { empresaId, sku: produto.sku } },
          create: { id: id(`produto:${produto.sku}`), ...dados },
          update: dados,
        });
        produtoIds.push(salvo.id);
        saldoPorProduto.set(indice, entradaInicial);

        const movimentoId = id(`movimentacao:entrada:${produto.sku}`);
        const movimento = {
          empresaId,
          produtoId: salvo.id,
          tipo: TipoMovimentacaoEstoque.ENTRADA,
          quantidade: entradaInicial,
          estoqueAnterior: 0,
          estoquePosterior: entradaInicial,
          custoUnitarioCentavos: produto.precoCustoCentavos,
          motivo: "Estoque inicial (seed de demonstração)",
          usuarioId: usuarioIds.dono,
          vendaId: null,
          createdAt: instanteNoFuso(inicioHistorico, fuso, 8, 0),
        } satisfies Prisma.MovimentacaoEstoqueUncheckedCreateInput;
        await tx.movimentacaoEstoque.upsert({
          where: { id: movimentoId },
          create: { id: movimentoId, ...movimento },
          update: movimento,
        });
      }

      // ----------------------------------------------------------------- Regra de fidelidade
      const regra = cfg.regraFidelidade;
      const servicoGratisIndice = regra.servicoGratisNome
        ? cfg.servicos.findIndex((servico) => servico.nome === regra.servicoGratisNome)
        : -1;
      const servicoGratisId = servicoGratisIndice >= 0 ? (servicoIds[servicoGratisIndice] ?? null) : null;
      const regraId = id("regra-fidelidade");
      const dadosRegra = {
        empresaId,
        nome: regra.nome,
        ativo: true,
        visitasNecessarias: regra.visitasNecessarias,
        tipoRecompensa: regra.tipoRecompensa,
        descontoBp: regra.descontoBp,
        descontoValorCentavos: regra.descontoValorCentavos,
        servicoId: servicoGratisId,
        descricaoBrinde: regra.descricaoBrinde,
        validadeCupomDias: regra.validadeCupomDias,
      } satisfies Prisma.RegraFidelidadeUncheckedCreateInput;
      await tx.regraFidelidade.upsert({
        where: { id: regraId },
        create: { id: regraId, ...dadosRegra },
        update: dadosRegra,
      });

      // ----------------------------------------------------------------- Clientes
      const clienteIds: string[] = [];
      const aniversariantesHoje: string[] = [];
      const inativos: string[] = [];
      for (const [indice, cliente] of cfg.clientes.entries()) {
        const telefone = exigirNormalizado(`telefone de ${cliente.nome}`, strategy.normalizarTelefone(cliente.telefone));
        let dataNascimento: Date;
        if (cliente.perfil === "ANIVERSARIO_HOJE") {
          dataNascimento = nascimentoNoDia(hoje, cliente.anoNascimento);
          aniversariantesHoje.push(cliente.nome);
        } else if (cliente.perfil === "ANIVERSARIO_SEMANA") {
          dataNascimento = nascimentoNoDia(somarDias(hoje, 3), cliente.anoNascimento);
        } else if (cliente.perfil === "ANIVERSARIO_MES") {
          // Outro dia do mês corrente (alerta "aniversariantes do mês")
          const deslocamento = hoje.dia + 10 <= diasNoMes(hoje.ano, hoje.mes) ? 10 : -10;
          dataNascimento = nascimentoNoDia(somarDias(hoje, deslocamento), cliente.anoNascimento);
        } else if (cliente.nascimentoFixo) {
          dataNascimento = dateDaDataCivil({ ano: cliente.anoNascimento, ...cliente.nascimentoFixo });
        } else {
          throw new Error(`Cliente ${cliente.nome} sem data de nascimento definida`);
        }

        const visitas = plano.visitasPorCliente.get(indice) ?? [];
        const ultimaVisita = visitas[visitas.length - 1]?.instante ?? null;
        if (cliente.perfil === "INATIVO") inativos.push(cliente.nome);

        const documentoCliente = cliente.documento
          ? exigirNormalizado(
              `documento de ${cliente.nome}`,
              strategy.normalizarDocumento(cliente.documento.tipo, cliente.documento.valor),
            )
          : null;

        const dados = {
          empresaId,
          nome: cliente.nome,
          telefone,
          email: cliente.email,
          dataNascimento,
          tipoDocumento: cliente.documento?.tipo ?? null,
          documento: documentoCliente,
          codigoPostal: null,
          logradouro: null,
          numero: null,
          complemento: null,
          bairro: null,
          cidade: cfg.cidade,
          regiao: cfg.regiao,
          observacoes: cliente.observacoes,
          fichaTecnica: cliente.fichaTecnica ?? Prisma.DbNull,
          visitasCicloAtual: visitas.length % regra.visitasNecessarias,
          totalVisitasAcumuladas: visitas.length,
          ultimaVisitaEm: ultimaVisita,
          ultimaNotaNps: cliente.ultimaNotaNps,
          ultimoNpsEm: cliente.ultimaNotaNps !== null ? ultimaVisita : null,
          aceitaWhatsapp: true,
          aceitaMarketing: cliente.aceitaMarketing,
          ativo: true,
        } satisfies Prisma.ClienteUncheckedCreateInput;
        const salvo = await tx.cliente.upsert({
          where: { empresaId_telefone: { empresaId, telefone } },
          create: { id: id(`cliente:${telefone}`), ...dados },
          update: dados,
        });
        clienteIds.push(salvo.id);
      }

      const clienteIdDe = (indice: number): string => {
        const clienteId = clienteIds[indice];
        if (!clienteId) throw new Error(`Cliente de índice ${indice} não gravado`);
        return clienteId;
      };

      // ----------------------------------------------------------------- Agendamentos (+ receitas AGENDAMENTO)
      const agendamentoIds = new Map<string, string>();
      let totalLancamentos = 0;
      for (const agendamento of plano.agendamentos) {
        const servico = cfg.servicos[agendamento.servicoIndice];
        const servicoId = servicoIds[agendamento.servicoIndice];
        const cliente = cfg.clientes[agendamento.clienteIndice];
        if (!servico || !servicoId || !cliente) throw new Error("Agendamento planejado inconsistente");
        const agendamentoId = id(agendamento.chave);
        agendamentoIds.set(agendamento.chave, agendamentoId);
        const fim = new Date(agendamento.inicio.getTime() + servico.duracaoMinutos * 60_000);
        const confirmado =
          agendamento.status === StatusAgendamento.PENDENTE ? null : new Date(agendamento.inicio.getTime() - 86_400_000);
        const dados = {
          empresaId,
          clienteId: clienteIdDe(agendamento.clienteIndice),
          profissionalId: usuarioIds[agendamento.profissional],
          servicoId,
          inicio: agendamento.inicio,
          fim,
          status: agendamento.status,
          origem: agendamento.origem,
          precoCentavos: servico.precoCentavos,
          duracaoMinutos: servico.duracaoMinutos,
          observacoes: null,
          confirmadoEm: agendamento.status === StatusAgendamento.CANCELADO ? null : confirmado,
          iniciadoEm: agendamento.status === StatusAgendamento.CONCLUIDO ? agendamento.inicio : null,
          concluidoEm: agendamento.status === StatusAgendamento.CONCLUIDO ? fim : null,
          canceladoEm:
            agendamento.status === StatusAgendamento.CANCELADO
              ? new Date(agendamento.inicio.getTime() - 3 * 3_600_000)
              : null,
          motivoCancelamento: agendamento.status === StatusAgendamento.CANCELADO ? "Imprevisto do cliente" : null,
          fidelidadeContabilizada: agendamento.status === StatusAgendamento.CONCLUIDO,
          lembreteEnviadoEm: null,
          pesquisaEnviadaEm: null,
        } satisfies Prisma.AgendamentoUncheckedCreateInput;
        await tx.agendamento.upsert({
          where: { id: agendamentoId },
          create: { id: agendamentoId, ...dados },
          update: dados,
        });

        if (agendamento.status === StatusAgendamento.CONCLUIDO) {
          const lancamentoId = id(`lancamento:${agendamento.chave}`);
          const lancamento = {
            empresaId,
            tipo: TipoLancamento.RECEITA,
            status: StatusLancamento.PAGO,
            origem: OrigemLancamento.AGENDAMENTO,
            descricao: `${servico.nome} — ${cliente.nome}`.slice(0, 200),
            categoria: CATEGORIA_RECEITA_SERVICOS,
            valorCentavos: servico.precoCentavos,
            metodoPagamento: agendamento.metodo,
            dataVencimento: dateDaDataCivil(dataCivilDoInstante(fim, fuso)),
            dataPagamento: fim,
            vendaId: null,
            profissionalId: null,
            agendamentoId,
            observacoes: `Receita automática do agendamento concluído (profissional: ${profissionais[agendamento.profissional].nome})`,
          } satisfies Prisma.FinanceiroLancamentoUncheckedCreateInput;
          await tx.financeiroLancamento.upsert({
            where: { id: lancamentoId },
            create: { id: lancamentoId, ...lancamento },
            update: lancamento,
          });
          totalLancamentos++;
        }
      }

      // ----------------------------------------------------------------- Cupons
      let totalCupons = 0;
      // (a) Campanha ativa, sem titular
      const campanha = cfg.cupomCampanha;
      const dadosCampanha = {
        empresaId,
        codigo: campanha.codigo,
        origem: OrigemCupom.CAMPANHA,
        status: StatusCupom.ATIVO,
        clienteId: null,
        regraFidelidadeId: null,
        agendamentoOrigemId: null,
        tipoRecompensa: TipoRecompensa.DESCONTO_PERCENTUAL,
        descontoBp: campanha.descontoBp,
        descontoValorCentavos: null,
        servicoId: null,
        descricaoBrinde: null,
        valorMinimoCentavos: campanha.valorMinimoCentavos,
        validoDe: instanteNoFuso(somarDias(hoje, -7), fuso, 0, 0),
        validoAte: fimDoDiaNoFuso(somarDias(hoje, campanha.validadeDias), fuso),
        utilizadoEm: null,
        notificadoEm: null,
      } satisfies Prisma.CupomUncheckedCreateInput;
      await tx.cupom.upsert({
        where: { empresaId_codigo: { empresaId, codigo: campanha.codigo } },
        create: { id: id(`cupom:${campanha.codigo}`), ...dadosCampanha },
        update: dadosCampanha,
      });
      totalCupons++;

      // (b) Cupom já utilizado numa venda (gravado antes das vendas por causa da FK venda → cupom)
      const vendaComCupom = plano.vendas.find((venda) => venda.cupomUtilizado);
      if (!vendaComCupom || vendaComCupom.clienteIndice === null) {
        throw new Error("Venda com cupom não planejada");
      }
      const utilizado = cfg.cupomUtilizado;
      const dadosUtilizado = {
        empresaId,
        codigo: utilizado.codigo,
        origem: OrigemCupom.CAMPANHA,
        status: StatusCupom.UTILIZADO,
        clienteId: clienteIdDe(vendaComCupom.clienteIndice),
        regraFidelidadeId: null,
        agendamentoOrigemId: null,
        tipoRecompensa: TipoRecompensa.DESCONTO_VALOR,
        descontoBp: null,
        descontoValorCentavos: utilizado.descontoValorCentavos,
        servicoId: null,
        descricaoBrinde: null,
        valorMinimoCentavos: utilizado.valorMinimoCentavos,
        validoDe: new Date(vendaComCupom.concluidaEm.getTime() - 10 * 86_400_000),
        validoAte: fimDoDiaNoFuso(somarDias(dataCivilDoInstante(vendaComCupom.concluidaEm, fuso), 30), fuso),
        utilizadoEm: vendaComCupom.concluidaEm,
        notificadoEm: new Date(vendaComCupom.concluidaEm.getTime() - 10 * 86_400_000),
      } satisfies Prisma.CupomUncheckedCreateInput;
      const cupomUtilizado = await tx.cupom.upsert({
        where: { empresaId_codigo: { empresaId, codigo: utilizado.codigo } },
        create: { id: id(`cupom:${utilizado.codigo}`), ...dadosUtilizado },
        update: dadosUtilizado,
      });
      totalCupons++;

      // (c) Cupons de fidelidade: um a cada ciclo completo de visitas de cada cliente
      for (const [clienteIndice, visitas] of plano.visitasPorCliente.entries()) {
        const ciclos = Math.floor(visitas.length / regra.visitasNecessarias);
        for (let ciclo = 1; ciclo <= ciclos; ciclo++) {
          const visita = visitas[ciclo * regra.visitasNecessarias - 1];
          if (!visita) continue;
          const telefone = exigirNormalizado(
            "telefone do titular do cupom",
            strategy.normalizarTelefone(cfg.clientes[clienteIndice]?.telefone ?? ""),
          );
          const codigo = codigoCupomDeterministico(`${cfg.chave}:${telefone}:ciclo:${ciclo}`);
          const validoAte = fimDoDiaNoFuso(
            somarDias(dataCivilDoInstante(visita.instante, fuso), regra.validadeCupomDias),
            fuso,
          );
          const dados = {
            empresaId,
            codigo,
            origem: OrigemCupom.FIDELIDADE,
            status: validoAte.getTime() < agora.getTime() ? StatusCupom.EXPIRADO : StatusCupom.ATIVO,
            clienteId: clienteIdDe(clienteIndice),
            regraFidelidadeId: regraId,
            agendamentoOrigemId: visita.agendamentoChave ? (agendamentoIds.get(visita.agendamentoChave) ?? null) : null,
            tipoRecompensa: regra.tipoRecompensa,
            descontoBp: regra.descontoBp,
            descontoValorCentavos: regra.descontoValorCentavos,
            servicoId: servicoGratisId,
            descricaoBrinde: regra.descricaoBrinde,
            valorMinimoCentavos: null,
            validoDe: visita.instante,
            validoAte,
            utilizadoEm: null,
            notificadoEm: visita.instante,
          } satisfies Prisma.CupomUncheckedCreateInput;
          await tx.cupom.upsert({
            where: { empresaId_codigo: { empresaId, codigo } },
            create: { id: id(`cupom:fidelidade:${telefone}:${ciclo}`), ...dados },
            update: dados,
          });
          totalCupons++;
        }
      }

      // ----------------------------------------------------------------- Vendas, itens, saídas de estoque e receitas
      for (const venda of plano.vendas) {
        const vendaId = id(`venda:${venda.numero}`);
        const subtotal = venda.itens.reduce((acc, item) => acc + totalBrutoItem(item), 0);
        const desconto = venda.itens.reduce((acc, item) => acc + item.descontoCentavos, 0);
        const total = subtotal - desconto;
        const metodoUnico = venda.pagamentos.length === 1 ? (venda.pagamentos[0]?.metodo ?? null) : null;
        const dadosVenda = {
          empresaId,
          numero: venda.numero,
          status: StatusVenda.CONCLUIDA,
          clienteId: venda.clienteIndice !== null ? clienteIdDe(venda.clienteIndice) : null,
          operadorId: usuarioIds[venda.operador],
          cupomId: venda.cupomUtilizado ? cupomUtilizado.id : null,
          subtotalCentavos: subtotal,
          descontoCentavos: desconto,
          totalCentavos: total,
          metodoPagamento: metodoUnico,
          observacoes: null,
          concluidaEm: venda.concluidaEm,
          canceladaEm: null,
          motivoCancelamento: null,
          createdAt: venda.concluidaEm,
        } satisfies Prisma.VendaUncheckedCreateInput;
        await tx.venda.upsert({
          where: { id: vendaId },
          create: { id: vendaId, ...dadosVenda },
          update: dadosVenda,
        });

        for (const [indiceItem, item] of venda.itens.entries()) {
          const itemId = id(`venda:${venda.numero}:item:${indiceItem}`);
          const totalItem = totalLiquidoItem(item);
          const profissional = item.profissional ? profissionais[item.profissional] : null;
          const comissaoBp = profissional
            ? (item.comissaoBpCatalogo ??
              (item.tipo === TipoItemVenda.PRODUTO ? profissional.comissaoProdutoBp : profissional.comissaoServicoBp))
            : 0;
          const produtoId = item.produtoIndice !== null ? (produtoIds[item.produtoIndice] ?? null) : null;
          const dadosItem = {
            empresaId,
            vendaId,
            tipo: item.tipo,
            produtoId,
            servicoId: item.servicoIndice !== null ? (servicoIds[item.servicoIndice] ?? null) : null,
            agendamentoId: null,
            profissionalId: item.profissional ? usuarioIds[item.profissional] : null,
            descricao: item.descricao.slice(0, 200),
            quantidade: item.quantidade,
            precoUnitarioCentavos: item.precoUnitarioCentavos,
            descontoCentavos: item.descontoCentavos,
            totalCentavos: totalItem,
            custoUnitarioCentavos: item.custoUnitarioCentavos,
            comissaoBp,
            comissaoCentavos: aplicarBpArredondado(totalItem, comissaoBp),
            comissaoLancamentoId: null,
            comissaoDescontoLancamentoId: null,
            createdAt: venda.concluidaEm,
          } satisfies Prisma.VendaItemUncheckedCreateInput;
          await tx.vendaItem.upsert({
            where: { id: itemId },
            create: { id: itemId, ...dadosItem },
            update: dadosItem,
          });

          if (item.tipo === TipoItemVenda.PRODUTO && item.produtoIndice !== null && produtoId) {
            const anterior = saldoPorProduto.get(item.produtoIndice) ?? 0;
            const posterior = anterior - item.quantidade;
            if (posterior < 0) {
              throw new Error(`Estoque negativo planejado para ${item.descricao}`);
            }
            saldoPorProduto.set(item.produtoIndice, posterior);
            const movimentoId = id(`movimentacao:venda:${venda.numero}:${indiceItem}`);
            const movimento = {
              empresaId,
              produtoId,
              tipo: TipoMovimentacaoEstoque.SAIDA,
              quantidade: item.quantidade,
              estoqueAnterior: anterior,
              estoquePosterior: posterior,
              custoUnitarioCentavos: item.custoUnitarioCentavos,
              motivo: `Venda #${venda.numero}`,
              usuarioId: usuarioIds[venda.operador],
              vendaId,
              createdAt: venda.concluidaEm,
            } satisfies Prisma.MovimentacaoEstoqueUncheckedCreateInput;
            await tx.movimentacaoEstoque.upsert({
              where: { id: movimentoId },
              create: { id: movimentoId, ...movimento },
              update: movimento,
            });
          }
        }

        for (const [indicePagamento, pagamento] of venda.pagamentos.entries()) {
          const lancamentoId = id(`lancamento:venda:${venda.numero}:${indicePagamento}`);
          const lancamento = {
            empresaId,
            tipo: TipoLancamento.RECEITA,
            status: StatusLancamento.PAGO,
            origem: OrigemLancamento.VENDA,
            descricao: `Venda #${venda.numero} — ${pagamento.metodo}`,
            categoria: CATEGORIA_RECEITA_VENDAS,
            valorCentavos: pagamento.valorCentavos,
            metodoPagamento: pagamento.metodo,
            dataVencimento: dateDaDataCivil(dataCivilDoInstante(venda.concluidaEm, fuso)),
            dataPagamento: venda.concluidaEm,
            vendaId,
            profissionalId: null,
            agendamentoId: null,
            observacoes: null,
            createdAt: venda.concluidaEm,
          } satisfies Prisma.FinanceiroLancamentoUncheckedCreateInput;
          await tx.financeiroLancamento.upsert({
            where: { id: lancamentoId },
            create: { id: lancamentoId, ...lancamento },
            update: lancamento,
          });
          totalLancamentos++;
        }
      }

      // Conferência: o saldo final calculado pelas movimentações bate com o estoque gravado
      for (const [indice, produto] of cfg.produtos.entries()) {
        if (saldoPorProduto.get(indice) !== produto.saldoFinal) {
          throw new Error(`Saldo de estoque inconsistente para ${produto.nome}`);
        }
      }

      // ----------------------------------------------------------------- Despesas e receitas manuais (6 meses)
      const aleatorioFinanceiro = criarAleatorio(`financeiro:${cfg.chave}`);
      for (let mesesAtras = MESES_FINANCEIRO - 1; mesesAtras >= 0; mesesAtras--) {
        const indiceMes = hoje.ano * 12 + (hoje.mes - 1) - mesesAtras;
        const ano = Math.floor(indiceMes / 12);
        const mes = (indiceMes % 12) + 1;
        for (const modelo of cfg.lancamentosMensais) {
          const variacao = Math.round((aleatorioFinanceiro() * 2 - 1) * modelo.variacaoCentavos);
          const vencimento: DataCivil = { ano, mes, dia: modelo.dia };
          const jaVenceu = formatarDataCivil(vencimento) <= formatarDataCivil(hoje);
          // Uma despesa do mês anterior fica em aberto (conta vencida para testar "a pagar")
          const emAberto = !jaVenceu || (mesesAtras === 1 && modelo.chave === cfg.lancamentosMensais[1]?.chave);
          const lancamentoId = id(`lancamento:manual:${modelo.chave}:${mesesAtras}`);
          const lancamento = {
            empresaId,
            tipo: modelo.tipo,
            status: emAberto ? StatusLancamento.PENDENTE : StatusLancamento.PAGO,
            origem: OrigemLancamento.MANUAL,
            descricao: modelo.descricao,
            categoria: modelo.categoria,
            valorCentavos: modelo.valorBaseCentavos + variacao,
            metodoPagamento: modelo.metodo,
            dataVencimento: dateDaDataCivil(vencimento),
            dataPagamento: emAberto ? null : instanteNoFuso(vencimento, fuso, 10, 0),
            vendaId: null,
            profissionalId: null,
            agendamentoId: null,
            observacoes: null,
          } satisfies Prisma.FinanceiroLancamentoUncheckedCreateInput;
          await tx.financeiroLancamento.upsert({
            where: { id: lancamentoId },
            create: { id: lancamentoId, ...lancamento },
            update: lancamento,
          });
          totalLancamentos++;
        }
      }

      return {
        empresa: `${cfg.nomeFantasia} (${cfg.pais})`,
        slug,
        usuarios: 2,
        servicos: servicoIds.length,
        produtos: produtoIds.length,
        produtosEstoqueBaixo: cfg.produtos.filter((p) => p.saldoFinal < p.estoqueMinimo).map((p) => p.nome),
        clientes: clienteIds.length,
        aniversariantesHoje,
        inativos,
        vendas: plano.vendas.length,
        agendamentos: plano.agendamentos.length,
        cupons: totalCupons,
        lancamentos: totalLancamentos,
      };
    },
    { maxWait: 30_000, timeout: 300_000 },
  );
}

// =============================================================================
// Execução
// =============================================================================

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error("DATABASE_URL não definida (configure o backend/.env)");
  }
  if (process.env.NODE_ENV === "production" && process.env.SEED_ALLOW_PRODUCTION !== "true") {
    throw new Error("Seed bloqueado em produção. Defina SEED_ALLOW_PRODUCTION=true para executar conscientemente.");
  }
  const senha = process.env.SEED_SENHA_PADRAO ?? "Jirevale2026";
  if (senha.length < 8 || !/[A-Za-z]/.test(senha) || !/\d/.test(senha)) {
    throw new Error("SEED_SENHA_PADRAO deve ter 8+ caracteres, com letras e números");
  }

  const prisma = new PrismaClient({ adapter: new PrismaPg({ connectionString: databaseUrl }), log: ["warn", "error"] });
  try {
    const senhaHash = await hashPassword(senha);
    const agora = new Date();
    for (const empresa of [EMPRESA_BR, EMPRESA_PT]) {
      const inicio = Date.now();
      const resumo = await seedEmpresa(prisma, empresa, senhaHash, agora);
      console.log(`\n✔ ${resumo.empresa} — ${((Date.now() - inicio) / 1000).toFixed(1)}s`);
      console.log(`  link público: /agendar/${resumo.slug}`);
      console.log(
        `  usuários ${resumo.usuarios} · serviços ${resumo.servicos} · produtos ${resumo.produtos} · clientes ${resumo.clientes}`,
      );
      console.log(
        `  vendas ${resumo.vendas} · agendamentos ${resumo.agendamentos} · cupons ${resumo.cupons} · lançamentos ${resumo.lancamentos}`,
      );
      console.log(`  estoque baixo: ${resumo.produtosEstoqueBaixo.join(", ") || "—"}`);
      console.log(`  aniversariantes hoje: ${resumo.aniversariantesHoje.join(", ") || "—"}`);
      console.log(`  clientes inativos: ${resumo.inativos.join(", ") || "—"}`);
    }
    console.log("\nLogins de demonstração (senha: SEED_SENHA_PADRAO, padrão Jirevale2026):");
    for (const empresa of [EMPRESA_BR, EMPRESA_PT]) {
      console.log(`  ${empresa.pais}: ${empresa.usuarios.dono.email} (DONO) · ${empresa.usuarios.profissional.email} (PROFISSIONAL)`);
    }
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((erro: unknown) => {
  console.error("✖ Falha no seed:", erro instanceof Error ? erro.message : erro);
  process.exitCode = 1;
});
