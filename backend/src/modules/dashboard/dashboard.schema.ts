import { z } from "zod";
import { criarPeriodoRefine } from "../../shared/utils/periodo.js";
import { dataCivilSchema } from "../agendamentos/agendamentos.schema.js";

/** Período máximo de /dashboard/resumo e /dashboard/rankings. */
export const PERIODO_MAXIMO_DASHBOARD_DIAS = 366;

/** Período máximo da série de /dashboard/evolucao-vendas por agrupamento (limita a quantidade de pontos). */
export const PERIODO_MAXIMO_EVOLUCAO_DIAS = {
  dia: 366,
  semana: 731,
  mes: 1827,
} as const;

export const AGRUPAMENTOS = ["dia", "semana", "mes"] as const;
export type Agrupamento = (typeof AGRUPAMENTOS)[number];

export const dashboardPeriodoQuerySchema = z
  .object({
    /** Padrão: primeiro dia do mês de dataFim */
    dataInicio: dataCivilSchema.optional(),
    /** Padrão: hoje (fuso da empresa) */
    dataFim: dataCivilSchema.optional(),
  })
  .superRefine(criarPeriodoRefine(PERIODO_MAXIMO_DASHBOARD_DIAS));

export const evolucaoVendasQuerySchema = z
  .object({
    agrupamento: z.enum(AGRUPAMENTOS, "agrupamento deve ser dia, semana ou mes").default("dia"),
    /**
     * Padrão conforme o agrupamento: dia → últimos 30 dias; semana → últimas 12
     * semanas; mes → últimos 12 meses (até dataFim).
     */
    dataInicio: dataCivilSchema.optional(),
    /** Padrão: hoje (fuso da empresa) */
    dataFim: dataCivilSchema.optional(),
  })
  .superRefine((dados, ctx) => {
    criarPeriodoRefine(PERIODO_MAXIMO_EVOLUCAO_DIAS[dados.agrupamento])(dados, ctx);
  });

export const rankingsQuerySchema = z
  .object({
    dataInicio: dataCivilSchema.optional(),
    dataFim: dataCivilSchema.optional(),
    /** Tamanho dos rankings (padrão: Top 5) */
    limite: z.coerce.number("limite deve ser numérico").int("limite deve ser inteiro").min(1, "limite mínimo é 1").max(20, "limite máximo é 20").default(5),
    /** Critério de ordenação dos Top produtos/serviços */
    criterio: z.enum(["faturamento", "quantidade"], "criterio deve ser faturamento ou quantidade").default("faturamento"),
  })
  .superRefine(criarPeriodoRefine(PERIODO_MAXIMO_DASHBOARD_DIAS));

export type DashboardPeriodoQuery = z.output<typeof dashboardPeriodoQuerySchema>;
export type EvolucaoVendasQuery = z.output<typeof evolucaoVendasQuerySchema>;
export type RankingsQuery = z.output<typeof rankingsQuerySchema>;
