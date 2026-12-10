import { z } from "zod";
import { MetodoPagamento, StatusVenda, TipoItemVenda } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";
import { dataCivilParaDate } from "../../shared/utils/timezone.js";
import { dataCivilSchema } from "../agendamentos/agendamentos.schema.js";
import { normalizarCodigoCupom } from "../fidelidade/fidelidade.schema.js";

const MS_POR_DIA = 86_400_000;
const LIMITE_CENTAVOS = 100_000_000;

const descontoItemSchema = z
  .number("descontoCentavos deve ser inteiro em centavos")
  .int("descontoCentavos deve ser inteiro (centavos)")
  .min(0, "descontoCentavos não pode ser negativo")
  .max(LIMITE_CENTAVOS, "descontoCentavos acima do limite permitido")
  .default(0);

const quantidadeSchema = z
  .number("quantidade deve ser um número inteiro")
  .int("quantidade deve ser inteira")
  .min(1, "quantidade deve ser no mínimo 1")
  .max(10_000, "quantidade acima do limite permitido");

const itemProdutoSchema = z.object({
  tipo: z.literal(TipoItemVenda.PRODUTO),
  produtoId: z.uuid("produtoId inválido"),
  quantidade: quantidadeSchema,
  /** Desconto manual no item (centavos), além do cupom */
  descontoCentavos: descontoItemSchema,
  /** Profissional que recebe a comissão do item (opcional em produtos) */
  profissionalId: z.uuid("profissionalId inválido").optional(),
  /** Marca 1 unidade deste item como o brinde de um cupom do tipo BRINDE */
  brindeDoCupom: z.boolean("brindeDoCupom deve ser booleano").default(false),
});

const itemServicoSchema = z.object({
  tipo: z.literal(TipoItemVenda.SERVICO),
  servicoId: z.uuid("servicoId inválido"),
  quantidade: quantidadeSchema.default(1),
  descontoCentavos: descontoItemSchema,
  /** Profissional que executou o serviço (recebe a comissão). Padrão: o do agendamento */
  profissionalId: z.uuid("profissionalId inválido").optional(),
  /** Agendamento atendido (preço do snapshot do agendamento) */
  agendamentoId: z.uuid("agendamentoId inválido").optional(),
});

export const itemVendaSchema = z.discriminatedUnion("tipo", [itemProdutoSchema, itemServicoSchema], {
  error: "tipo do item deve ser PRODUTO ou SERVICO",
});

export const pagamentoSchema = z.object({
  /** Validado contra os métodos permitidos do país da empresa (CountryFactory) */
  metodo: z.enum(MetodoPagamento, "Método de pagamento inválido"),
  valorCentavos: z
    .number("valorCentavos deve ser inteiro em centavos")
    .int("valorCentavos deve ser inteiro (centavos)")
    .min(1, "valorCentavos deve ser maior que zero")
    .max(LIMITE_CENTAVOS, "valorCentavos acima do limite permitido"),
  /** true = a receber (ex.: boleto, fiado); gera a receita como PENDENTE */
  pendente: z.boolean("pendente deve ser booleano").default(false),
  /** Vencimento da parcela pendente (AAAA-MM-DD). Padrão: hoje no fuso da empresa */
  dataVencimento: dataCivilSchema.optional(),
});

export const vendaCreateSchema = z
  .object({
    clienteId: z.uuid("clienteId inválido").optional(),
    cupomCodigo: z
      .string()
      .trim()
      .min(3, "Código de cupom inválido")
      .max(40, "Código de cupom inválido")
      .transform(normalizarCodigoCupom)
      .optional(),
    itens: z.array(itemVendaSchema, "itens é obrigatório").min(1, "A venda precisa de ao menos um item").max(100, "Máximo de 100 itens por venda"),
    /** Pagamentos mistos: a soma deve ser igual ao total da venda */
    pagamentos: z.array(pagamentoSchema, "pagamentos deve ser uma lista").max(10, "Máximo de 10 pagamentos por venda").default([]),
    observacoes: z
      .string()
      .trim()
      .max(2000, "Observações devem ter no máximo 2000 caracteres")
      .optional()
      .transform((valor) => (valor === "" ? undefined : valor)),
  })
  .superRefine((dados, ctx) => {
    const agendamentos = new Set<string>();
    let brindes = 0;
    dados.itens.forEach((item, indice) => {
      if (item.tipo === TipoItemVenda.SERVICO && item.agendamentoId) {
        if (agendamentos.has(item.agendamentoId)) {
          ctx.addIssue({ code: "custom", path: ["itens", indice, "agendamentoId"], message: "Agendamento repetido na mesma venda" });
        }
        agendamentos.add(item.agendamentoId);
      }
      if (item.tipo === TipoItemVenda.PRODUTO && item.brindeDoCupom) {
        brindes++;
        if (!dados.cupomCodigo) {
          ctx.addIssue({ code: "custom", path: ["itens", indice, "brindeDoCupom"], message: "brindeDoCupom exige cupomCodigo" });
        }
      }
    });
    if (brindes > 1) {
      ctx.addIssue({ code: "custom", path: ["itens"], message: "Apenas um item pode ser marcado como brinde do cupom" });
    }
  });

export const vendaCancelarSchema = z.object({
  motivo: z.string("Informe o motivo do cancelamento").trim().min(3, "Informe o motivo do cancelamento").max(500, "Motivo muito longo"),
});

const periodoRefine = (dados: { dataInicio?: string | undefined; dataFim?: string | undefined }, ctx: z.RefinementCtx): void => {
  if (dados.dataInicio && dados.dataFim) {
    const inicio = dataCivilParaDate(dados.dataInicio).getTime();
    const fim = dataCivilParaDate(dados.dataFim).getTime();
    if (fim < inicio) {
      ctx.addIssue({ code: "custom", path: ["dataFim"], message: "dataFim deve ser igual ou posterior a dataInicio" });
    } else if ((fim - inicio) / MS_POR_DIA > 366) {
      ctx.addIssue({ code: "custom", path: ["dataFim"], message: "O período máximo de consulta é de 366 dias" });
    }
  }
};

export const vendaListQuerySchema = paginacaoQuerySchema
  .extend({
    dataInicio: dataCivilSchema.optional(),
    dataFim: dataCivilSchema.optional(),
    status: z.enum(StatusVenda, "Status inválido").optional(),
    clienteId: z.uuid("clienteId inválido").optional(),
    operadorId: z.uuid("operadorId inválido").optional(),
    /** Vendas com ao menos um item do profissional */
    profissionalId: z.uuid("profissionalId inválido").optional(),
    numero: z.coerce.number().int().min(1).optional(),
    ordem: z.enum(["asc", "desc"]).default("desc"),
  })
  .superRefine(periodoRefine);

export const comissoesResumoQuerySchema = z
  .object({
    /** Padrão: primeiro dia do mês corrente (fuso da empresa) */
    dataInicio: dataCivilSchema.optional(),
    /** Padrão: hoje (fuso da empresa) */
    dataFim: dataCivilSchema.optional(),
    profissionalId: z.uuid("profissionalId inválido").optional(),
  })
  .superRefine(periodoRefine);

export type ItemVendaInput = z.output<typeof itemVendaSchema>;
export type PagamentoInput = z.output<typeof pagamentoSchema>;
export type VendaCreateInput = z.output<typeof vendaCreateSchema>;
export type VendaCancelarInput = z.output<typeof vendaCancelarSchema>;
export type VendaListQuery = z.output<typeof vendaListQuerySchema>;
export type ComissoesResumoQuery = z.output<typeof comissoesResumoQuerySchema>;
