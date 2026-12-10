import { z } from "zod";
import { MetodoPagamento, StatusAgendamento } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";
import { dataCivilParaDate, isDataCivilValida } from "../../shared/utils/timezone.js";

const MS_POR_DIA = 86_400_000;

/** Data civil "AAAA-MM-DD", interpretada no fuso horário da empresa. */
export const dataCivilSchema = z
  .string("Data é obrigatória (AAAA-MM-DD)")
  .trim()
  .refine(isDataCivilValida, "Data inválida; use o formato AAAA-MM-DD");

/** Instante ISO 8601 com fuso explícito (ex.: 2026-12-15T14:30:00-03:00 ou ...Z). */
export const instanteSchema = z
  .string("inicio é obrigatório (ISO 8601)")
  .trim()
  .pipe(z.iso.datetime({ offset: true, message: "inicio deve ser data/hora ISO 8601 com fuso (ex.: 2026-12-15T14:30:00-03:00)" }))
  .transform((valor) => new Date(valor));

const observacoesSchema = z
  .string()
  .trim()
  .max(2000, "Observações devem ter no máximo 2000 caracteres")
  .nullable()
  .optional()
  .transform((valor) => (valor === "" ? null : valor));

// =============================================================================
// Disponibilidade
// =============================================================================

export const disponibilidadeQuerySchema = z.object({
  profissionalId: z.uuid("profissionalId inválido"),
  servicoId: z.uuid("servicoId inválido"),
  data: dataCivilSchema,
});

export const disponibilidadeDiaQuerySchema = z.object({
  servicoId: z.uuid("servicoId inválido"),
  data: dataCivilSchema,
  /** Opcional: restringe a um profissional; omitido = todos ("qualquer profissional") */
  profissionalId: z.uuid("profissionalId inválido").optional(),
});

// =============================================================================
// Listagem
// =============================================================================

const statusListaSchema = z
  .string()
  .trim()
  .transform((valor) => valor.split(",").map((item) => item.trim().toUpperCase()).filter(Boolean))
  .pipe(z.array(z.enum(StatusAgendamento, "Status inválido")).min(1, "Informe ao menos um status"));

export const agendamentoListQuerySchema = paginacaoQuerySchema
  .extend({
    porPagina: z.coerce.number().int().min(1).max(200, "porPagina deve ser <= 200").default(50),
    dataInicio: dataCivilSchema.optional(),
    dataFim: dataCivilSchema.optional(),
    profissionalId: z.uuid("profissionalId inválido").optional(),
    clienteId: z.uuid("clienteId inválido").optional(),
    servicoId: z.uuid("servicoId inválido").optional(),
    /** Um ou mais status separados por vírgula: ?status=PENDENTE,CONFIRMADO */
    status: statusListaSchema.optional(),
    ordem: z.enum(["asc", "desc"]).default("asc"),
  })
  .superRefine((dados, ctx) => {
    if (dados.dataInicio && dados.dataFim) {
      const inicio = dataCivilParaDate(dados.dataInicio).getTime();
      const fim = dataCivilParaDate(dados.dataFim).getTime();
      if (fim < inicio) {
        ctx.addIssue({ code: "custom", path: ["dataFim"], message: "dataFim deve ser igual ou posterior a dataInicio" });
      } else if ((fim - inicio) / MS_POR_DIA > 366) {
        ctx.addIssue({ code: "custom", path: ["dataFim"], message: "O período máximo de consulta é de 366 dias" });
      }
    }
  });

// =============================================================================
// Criação, reagendamento e status
// =============================================================================

export const agendamentoCreateSchema = z.object({
  clienteId: z.uuid("clienteId inválido"),
  profissionalId: z.uuid("profissionalId inválido"),
  servicoId: z.uuid("servicoId inválido"),
  inicio: instanteSchema,
  observacoes: observacoesSchema,
  /** Agendamentos do painel entram confirmados por padrão */
  status: z
    .enum([StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO], "status inicial deve ser PENDENTE ou CONFIRMADO")
    .default(StatusAgendamento.CONFIRMADO),
  /**
   * Encaixe: permite horário fora da jornada do profissional ou no passado
   * (registro retroativo). Conflito com outro agendamento continua bloqueado.
   */
  encaixe: z.boolean("encaixe deve ser booleano").default(false),
});

export const agendamentoReagendarSchema = z.object({
  inicio: instanteSchema,
  /** Opcional: troca o profissional junto com o horário */
  profissionalId: z.uuid("profissionalId inválido").optional(),
  observacoes: observacoesSchema,
  encaixe: z.boolean("encaixe deve ser booleano").default(false),
});

export const agendamentoStatusSchema = z
  .object({
    status: z.enum(StatusAgendamento, "Status inválido"),
    motivoCancelamento: z
      .string()
      .trim()
      .max(500, "motivoCancelamento deve ter no máximo 500 caracteres")
      .optional()
      .transform((valor) => (valor === "" ? undefined : valor)),
    /** Somente para CONCLUIDO: o cliente pagou no ato? (gera a receita como PAGO) */
    pago: z.boolean("pago deve ser booleano").default(false),
    /** Método de pagamento (validado conforme o país da empresa). Obrigatório quando pago = true */
    metodoPagamento: z.enum(MetodoPagamento, "Método de pagamento inválido").optional(),
  })
  .superRefine((dados, ctx) => {
    if (dados.status !== StatusAgendamento.CONCLUIDO) {
      if (dados.pago) {
        ctx.addIssue({ code: "custom", path: ["pago"], message: "pago só se aplica ao status CONCLUIDO" });
      }
      if (dados.metodoPagamento) {
        ctx.addIssue({ code: "custom", path: ["metodoPagamento"], message: "metodoPagamento só se aplica ao status CONCLUIDO" });
      }
    }
    if (dados.pago && !dados.metodoPagamento) {
      ctx.addIssue({ code: "custom", path: ["metodoPagamento"], message: "Informe o método de pagamento quando pago = true" });
    }
    if (dados.motivoCancelamento && dados.status !== StatusAgendamento.CANCELADO) {
      ctx.addIssue({ code: "custom", path: ["motivoCancelamento"], message: "motivoCancelamento só se aplica ao status CANCELADO" });
    }
  });

export type DisponibilidadeQuery = z.output<typeof disponibilidadeQuerySchema>;
export type DisponibilidadeDiaQuery = z.output<typeof disponibilidadeDiaQuerySchema>;
export type AgendamentoListQuery = z.output<typeof agendamentoListQuerySchema>;
export type AgendamentoCreateInput = z.output<typeof agendamentoCreateSchema>;
export type AgendamentoReagendarInput = z.output<typeof agendamentoReagendarSchema>;
export type AgendamentoStatusInput = z.output<typeof agendamentoStatusSchema>;
