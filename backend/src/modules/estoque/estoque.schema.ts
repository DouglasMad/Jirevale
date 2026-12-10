import { z } from "zod";
import { TipoMovimentacaoEstoque } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";

const LIMITE_QUANTIDADE = 1_000_000;
const LIMITE_CENTAVOS = 100_000_000;

/** Texto opcional: string vazia vira null (limpa o campo); undefined mantém o valor atual. */
const textoNulavel = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Deve ter no máximo ${max} caracteres`)
    .nullable()
    .optional()
    .transform((valor) => (valor === "" ? null : valor));

const centavos = (campo: string) =>
  z
    .number(`${campo} deve ser um inteiro em centavos`)
    .int(`${campo} deve ser inteiro (centavos)`)
    .min(0, `${campo} não pode ser negativo`)
    .max(LIMITE_CENTAVOS, `${campo} acima do limite permitido`);

const quantidade = (campo: string, minimo: number) =>
  z
    .number(`${campo} deve ser um número inteiro`)
    .int(`${campo} deve ser inteiro`)
    .min(minimo, `${campo} deve ser no mínimo ${minimo}`)
    .max(LIMITE_QUANTIDADE, `${campo} acima do limite permitido`);

const camposProduto = {
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150, "Nome muito longo"),
  descricao: textoNulavel(5000),
  categoria: textoNulavel(80),
  /** Único por empresa (quando informado) */
  sku: textoNulavel(60),
  /** EAN-13 / GTIN — único por empresa (quando informado) */
  codigoBarras: z
    .string()
    .trim()
    .regex(/^\d{8,14}$/, "codigoBarras deve ter de 8 a 14 dígitos (EAN/GTIN)")
    .nullable()
    .optional()
    .or(z.literal("").transform(() => null)),
  unidade: z.string().trim().min(1).max(10, "unidade deve ter no máximo 10 caracteres").toUpperCase().optional(),
  precoVendaCentavos: centavos("precoVendaCentavos"),
  precoCustoCentavos: centavos("precoCustoCentavos").optional(),
  /** Comissão específica do produto (pontos-base). null = usa a do profissional */
  comissaoBp: z
    .number("comissaoBp deve ser inteiro em pontos-base")
    .int("comissaoBp deve ser inteiro")
    .min(0, "comissaoBp não pode ser negativa")
    .max(10_000, "comissaoBp deve ser no máximo 10000 (100%)")
    .nullable()
    .optional(),
  estoqueMinimo: quantidade("estoqueMinimo", 0).optional(),
};

export const produtoCreateSchema = z.object({
  ...camposProduto,
  unidade: camposProduto.unidade.default("UN"),
  precoCustoCentavos: camposProduto.precoCustoCentavos.default(0),
  estoqueMinimo: camposProduto.estoqueMinimo.default(0),
  /** Saldo inicial: gera uma movimentação de ENTRADA na mesma transação */
  estoqueInicial: quantidade("estoqueInicial", 0).default(0),
});

/**
 * Atualização cadastral. O saldo (estoque_atual) NÃO é editável aqui:
 * só muda por movimentação (ENTRADA/AJUSTE/PERDA) ou venda (SAIDA).
 */
export const produtoUpdateSchema = z
  .object({
    nome: camposProduto.nome.optional(),
    descricao: camposProduto.descricao,
    categoria: camposProduto.categoria,
    sku: camposProduto.sku,
    codigoBarras: camposProduto.codigoBarras,
    unidade: camposProduto.unidade,
    precoVendaCentavos: camposProduto.precoVendaCentavos.optional(),
    precoCustoCentavos: camposProduto.precoCustoCentavos,
    comissaoBp: camposProduto.comissaoBp,
    estoqueMinimo: camposProduto.estoqueMinimo,
    ativo: z.boolean("ativo deve ser booleano").optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo para atualizar");

export const produtoListQuerySchema = paginacaoQuerySchema.extend({
  /** Nome, descrição, SKU ou código de barras */
  busca: z.string().trim().max(150).optional(),
  categoria: z.string().trim().max(80).optional(),
  ativo: z.enum(["true", "false", "todos"], "Use true, false ou todos").default("true"),
  ordenarPor: z.enum(["nome", "precoVendaCentavos", "estoqueAtual", "createdAt"]).default("nome"),
  ordem: z.enum(["asc", "desc"]).default("asc"),
});

export const estoqueBaixoQuerySchema = paginacaoQuerySchema.extend({
  categoria: z.string().trim().max(80).optional(),
});

/**
 * Movimentação manual. SAIDA é exclusiva do PDV (POST /vendas).
 * - ENTRADA: soma `quantidade`; `custoUnitarioCentavos` recalcula o custo médio.
 * - PERDA:   subtrai `quantidade` (não permite saldo negativo).
 * - AJUSTE:  define o saldo final contado em inventário (`estoqueFinal`).
 */
export const movimentacaoCreateSchema = z.discriminatedUnion(
  "tipo",
  [
    z.object({
      tipo: z.literal(TipoMovimentacaoEstoque.ENTRADA),
      quantidade: quantidade("quantidade", 1),
      custoUnitarioCentavos: centavos("custoUnitarioCentavos").optional(),
      motivo: z.string().trim().max(500).optional(),
    }),
    z.object({
      tipo: z.literal(TipoMovimentacaoEstoque.PERDA),
      quantidade: quantidade("quantidade", 1),
      motivo: z.string("Informe o motivo da perda").trim().min(3, "Informe o motivo da perda").max(500),
    }),
    z.object({
      tipo: z.literal(TipoMovimentacaoEstoque.AJUSTE),
      estoqueFinal: quantidade("estoqueFinal", 0),
      motivo: z.string("Informe o motivo do ajuste").trim().min(3, "Informe o motivo do ajuste").max(500),
    }),
  ],
  { error: "tipo deve ser ENTRADA, AJUSTE ou PERDA (SAIDA é registrada pelo PDV)" },
);

export const movimentacaoListQuerySchema = paginacaoQuerySchema.extend({
  tipo: z.enum(TipoMovimentacaoEstoque, "Tipo inválido").optional(),
});

export type ProdutoCreateInput = z.output<typeof produtoCreateSchema>;
export type ProdutoUpdateInput = z.output<typeof produtoUpdateSchema>;
export type ProdutoListQuery = z.output<typeof produtoListQuerySchema>;
export type EstoqueBaixoQuery = z.output<typeof estoqueBaixoQuerySchema>;
export type MovimentacaoCreateInput = z.output<typeof movimentacaoCreateSchema>;
export type MovimentacaoListQuery = z.output<typeof movimentacaoListQuerySchema>;
