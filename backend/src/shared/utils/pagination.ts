import { z } from "zod";

/** Parâmetros de paginação aceitos via query string. */
export const paginacaoQuerySchema = z.object({
  pagina: z.coerce.number().int().min(1, "pagina deve ser >= 1").default(1),
  porPagina: z.coerce.number().int().min(1).max(100, "porPagina deve ser <= 100").default(20),
});

export type PaginacaoInput = z.output<typeof paginacaoQuerySchema>;

export interface Paginado<T> {
  dados: T[];
  paginacao: {
    pagina: number;
    porPagina: number;
    total: number;
    totalPaginas: number;
  };
}

export function paginar<T>(dados: T[], total: number, { pagina, porPagina }: PaginacaoInput): Paginado<T> {
  return {
    dados,
    paginacao: {
      pagina,
      porPagina,
      total,
      totalPaginas: Math.max(1, Math.ceil(total / porPagina)),
    },
  };
}

export function skipTake({ pagina, porPagina }: PaginacaoInput): { skip: number; take: number } {
  return { skip: (pagina - 1) * porPagina, take: porPagina };
}

/** `:id` de rota como UUID. */
export const idParamSchema = z.object({
  id: z.uuid("ID inválido"),
});
