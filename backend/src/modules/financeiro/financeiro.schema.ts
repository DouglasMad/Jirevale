import { z } from "zod";
import { MetodoPagamento, OrigemLancamento, StatusLancamento, TipoLancamento } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";
import { criarPeriodoRefine } from "../../shared/utils/periodo.js";
import { dataCivilSchema } from "../agendamentos/agendamentos.schema.js";

const LIMITE_CENTAVOS = 100_000_000;

/** Período máximo das listagens e relatórios financeiros. */
export const PERIODO_MAXIMO_FINANCEIRO_DIAS = 366;

const periodoRefine = criarPeriodoRefine(PERIODO_MAXIMO_FINANCEIRO_DIAS);

const valorCentavosSchema = z
  .number("valorCentavos deve ser inteiro em centavos")
  .int("valorCentavos deve ser inteiro (centavos)")
  .min(1, "valorCentavos deve ser maior que zero")
  .max(LIMITE_CENTAVOS, "valorCentavos acima do limite permitido");

const descricaoSchema = z
  .string("descricao é obrigatória")
  .trim()
  .min(3, "descricao deve ter no mínimo 3 caracteres")
  .max(200, "descricao deve ter no máximo 200 caracteres");

/**
 * Categoria livre, normalizada em MAIÚSCULAS com "_" no lugar de espaços
 * (mesmo padrão das categorias automáticas: VENDAS, SERVICOS, COMISSOES...).
 */
export function normalizarCategoria(valor: string): string {
  return valor.trim().replace(/\s+/g, "_").toUpperCase();
}

const categoriaSchema = z
  .string("categoria deve ser texto")
  .trim()
  .min(2, "categoria deve ter no mínimo 2 caracteres")
  .max(80, "categoria deve ter no máximo 80 caracteres")
  .transform(normalizarCategoria);

const observacoesSchema = z.string("observacoes deve ser texto").trim().max(2000, "Observações devem ter no máximo 2000 caracteres");

const metodoPagamentoSchema = z.enum(MetodoPagamento, "Método de pagamento inválido");

/** Instante ISO 8601 com fuso explícito (ex.: 2026-12-10T18:00:00-03:00 ou ...Z). */
export const instantePagamentoSchema = z
  .string("dataPagamento deve ser data/hora ISO 8601")
  .trim()
  .pipe(z.iso.datetime({ offset: true, message: "dataPagamento deve ser data/hora ISO 8601 com fuso (ex.: 2026-12-10T18:00:00-03:00)" }))
  .transform((valor) => new Date(valor));

// =============================================================================
// Lançamentos
// =============================================================================

export const lancamentoCreateSchema = z
  .object({
    tipo: z.enum(TipoLancamento, "tipo deve ser RECEITA ou DESPESA"),
    descricao: descricaoSchema,
    categoria: categoriaSchema.optional(),
    valorCentavos: valorCentavosSchema,
    /** Validado contra os métodos do país da empresa. Obrigatório quando `pago = true` */
    metodoPagamento: metodoPagamentoSchema.optional(),
    /** Competência/vencimento (AAAA-MM-DD). Padrão: hoje no fuso da empresa */
    dataVencimento: dataCivilSchema.optional(),
    /** true = já pago/recebido (entra no fechamento de caixa) */
    pago: z.boolean("pago deve ser booleano").default(false),
    /** Instante do pagamento (só com `pago = true`). Padrão: agora */
    dataPagamento: instantePagamentoSchema.optional(),
    observacoes: observacoesSchema.optional().transform((valor) => (valor === "" ? undefined : valor)),
  })
  .superRefine((dados, ctx) => {
    if (dados.dataPagamento && !dados.pago) {
      ctx.addIssue({ code: "custom", path: ["dataPagamento"], message: "dataPagamento só pode ser informada com pago = true" });
    }
    if (dados.pago && !dados.metodoPagamento) {
      ctx.addIssue({ code: "custom", path: ["metodoPagamento"], message: "metodoPagamento é obrigatório para lançamento pago" });
    }
  });

/**
 * Edição parcial. As restrições por origem/status (ex.: valor de lançamento
 * pago ou de venda não muda) são aplicadas no serviço.
 */
export const lancamentoUpdateSchema = z
  .object({
    descricao: descricaoSchema.optional(),
    categoria: categoriaSchema.nullable().optional(),
    valorCentavos: valorCentavosSchema.optional(),
    metodoPagamento: metodoPagamentoSchema.nullable().optional(),
    dataVencimento: dataCivilSchema.optional(),
    observacoes: observacoesSchema
      .nullable()
      .optional()
      .transform((valor) => (valor === "" ? null : valor)),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo para atualizar");

export const lancamentoPagarSchema = z.object({
  /** Obrigatório quando o lançamento não tem método definido */
  metodoPagamento: metodoPagamentoSchema.optional(),
  /** Instante do pagamento. Padrão: agora */
  dataPagamento: instantePagamentoSchema.optional(),
  observacoes: observacoesSchema.optional().transform((valor) => (valor === "" ? undefined : valor)),
});

export const lancamentoListQuerySchema = paginacaoQuerySchema
  .extend({
    tipo: z.enum(TipoLancamento, "tipo deve ser RECEITA ou DESPESA").optional(),
    status: z.enum(StatusLancamento, "status inválido").optional(),
    origem: z.enum(OrigemLancamento, "origem inválida").optional(),
    categoria: z.string().trim().min(1).max(80).transform(normalizarCategoria).optional(),
    metodoPagamento: metodoPagamentoSchema.optional(),
    profissionalId: z.uuid("profissionalId inválido").optional(),
    vendaId: z.uuid("vendaId inválido").optional(),
    /** Busca na descrição */
    busca: z.string().trim().min(1).max(100).optional(),
    dataInicio: dataCivilSchema.optional(),
    dataFim: dataCivilSchema.optional(),
    /** Campo de data filtrado: vencimento (competência) ou pagamento (caixa) */
    campoData: z.enum(["vencimento", "pagamento"], "campoData deve ser vencimento ou pagamento").default("vencimento"),
    /** Apenas pendentes com vencimento anterior a hoje */
    vencidos: z.enum(["true", "false"], "vencidos deve ser true ou false").transform((valor) => valor === "true").optional(),
    ordem: z.enum(["asc", "desc"], "ordem deve ser asc ou desc").default("desc"),
  })
  .superRefine(periodoRefine);

// =============================================================================
// Fechamento de caixa
// =============================================================================

export const fechamentoCaixaQuerySchema = z.object({
  /** Dia do fechamento (AAAA-MM-DD) no fuso da empresa. Padrão: hoje */
  data: dataCivilSchema.optional(),
});

// =============================================================================
// Comissões
// =============================================================================

export const comissoesQuerySchema = z
  .object({
    /** Padrão: primeiro dia do mês de dataFim */
    dataInicio: dataCivilSchema.optional(),
    /** Padrão: hoje (fuso da empresa) */
    dataFim: dataCivilSchema.optional(),
    profissionalId: z.uuid("profissionalId inválido").optional(),
  })
  .superRefine(periodoRefine);

export const comissoesPagarSchema = z
  .object({
    profissionalId: z.uuid("profissionalId inválido"),
    /** Vendas concluídas a partir desta data. Omitido = todas as pendentes até dataFim */
    dataInicio: dataCivilSchema.optional(),
    /** Vendas concluídas até esta data. Padrão: hoje */
    dataFim: dataCivilSchema.optional(),
    metodoPagamento: metodoPagamentoSchema,
    /** Instante do pagamento. Padrão: agora */
    dataPagamento: instantePagamentoSchema.optional(),
    /**
     * Valor que o usuário viu na tela (GET /financeiro/comissoes). Se informado e
     * diferente do apurado no momento do pagamento, a operação é recusada (409).
     */
    valorEsperadoCentavos: z
      .number("valorEsperadoCentavos deve ser inteiro em centavos")
      .int("valorEsperadoCentavos deve ser inteiro (centavos)")
      .min(1, "valorEsperadoCentavos deve ser maior que zero")
      .max(LIMITE_CENTAVOS, "valorEsperadoCentavos acima do limite permitido")
      .optional(),
    observacoes: observacoesSchema.optional().transform((valor) => (valor === "" ? undefined : valor)),
  })
  .superRefine(criarPeriodoRefine(3660));

export type LancamentoCreateInput = z.output<typeof lancamentoCreateSchema>;
export type LancamentoUpdateInput = z.output<typeof lancamentoUpdateSchema>;
export type LancamentoPagarInput = z.output<typeof lancamentoPagarSchema>;
export type LancamentoListQuery = z.output<typeof lancamentoListQuerySchema>;
export type FechamentoCaixaQuery = z.output<typeof fechamentoCaixaQuerySchema>;
export type ComissoesQuery = z.output<typeof comissoesQuerySchema>;
export type ComissoesPagarInput = z.output<typeof comissoesPagarSchema>;
