import type { z } from "zod";
import { ValidationError } from "../errors/AppError.js";
import {
  dataCivilParaDate,
  diferencaEmDias,
  fimDoDiaNoFuso,
  formatarDataCivil,
  hojeNoFuso,
  instanteNoFuso,
  parseDataCivil,
  somarDias,
  type DataCivil,
} from "./timezone.js";

const MS_POR_DIA = 86_400_000;

/**
 * Período de datas civis (inclusivo nas duas pontas) já convertido para os
 * instantes UTC correspondentes no fuso horário da empresa.
 */
export interface PeriodoResolvido {
  /** "AAAA-MM-DD" */
  dataInicio: string;
  /** "AAAA-MM-DD" */
  dataFim: string;
  inicio: DataCivil;
  fim: DataCivil;
  /** 00:00:00.000 de `dataInicio` no fuso da empresa */
  inicioInstante: Date;
  /** 23:59:59.999 de `dataFim` no fuso da empresa */
  fimInstante: Date;
  /** `dataInicio` como valor aceito por colunas `@db.Date` */
  inicioDate: Date;
  /** `dataFim` como valor aceito por colunas `@db.Date` */
  fimDate: Date;
  /** Quantidade de dias do período (inclusivo) */
  dias: number;
  fusoHorario: string;
}

/** Monta o período a partir de duas datas civis já validadas. */
export function montarPeriodo(inicio: DataCivil, fim: DataCivil, fusoHorario: string): PeriodoResolvido {
  const dataInicio = formatarDataCivil(inicio);
  const dataFim = formatarDataCivil(fim);
  return {
    dataInicio,
    dataFim,
    inicio,
    fim,
    inicioInstante: instanteNoFuso(inicio, fusoHorario),
    fimInstante: fimDoDiaNoFuso(fim, fusoHorario),
    inicioDate: dataCivilParaDate(dataInicio),
    fimDate: dataCivilParaDate(dataFim),
    dias: diferencaEmDias(inicio, fim) + 1,
    fusoHorario,
  };
}

/**
 * Resolve o período de uma consulta no fuso da empresa.
 * - sem `dataFim`: hoje;
 * - sem `dataInicio`: primeiro dia do mês de `dataFim` (ou de hoje).
 * Lança 400 quando o fim é anterior ao início.
 */
export function resolverPeriodo(
  fusoHorario: string,
  dataInicio: string | undefined,
  dataFim: string | undefined,
  agora: Date = new Date(),
): PeriodoResolvido {
  const hoje = hojeNoFuso(fusoHorario, agora);
  const fim = dataFim ? parseDataCivil(dataFim) : hoje;
  const inicio = dataInicio ? parseDataCivil(dataInicio) : { ...fim, dia: 1 };
  if (diferencaEmDias(inicio, fim) < 0) {
    throw new ValidationError([{ campo: "dataInicio", mensagem: "dataInicio deve ser igual ou anterior a dataFim" }]);
  }
  return montarPeriodo(inicio, fim, fusoHorario);
}

/** Período imediatamente anterior, com a mesma quantidade de dias. */
export function periodoAnterior(periodo: PeriodoResolvido): PeriodoResolvido {
  const fim = somarDias(periodo.inicio, -1);
  const inicio = somarDias(fim, -(periodo.dias - 1));
  return montarPeriodo(inicio, fim, periodo.fusoHorario);
}

/**
 * Refinamento Zod para filtros `dataInicio`/`dataFim`: fim ≥ início e
 * período máximo de `maxDias` dias.
 */
export function criarPeriodoRefine(maxDias: number) {
  return (dados: { dataInicio?: string | undefined; dataFim?: string | undefined }, ctx: z.RefinementCtx): void => {
    if (dados.dataInicio && dados.dataFim) {
      const inicio = dataCivilParaDate(dados.dataInicio).getTime();
      const fim = dataCivilParaDate(dados.dataFim).getTime();
      if (fim < inicio) {
        ctx.addIssue({ code: "custom", path: ["dataFim"], message: "dataFim deve ser igual ou posterior a dataInicio" });
      } else if ((fim - inicio) / MS_POR_DIA + 1 > maxDias) {
        ctx.addIssue({ code: "custom", path: ["dataFim"], message: `O período máximo de consulta é de ${maxDias} dias` });
      }
    }
  };
}

/**
 * Variação percentual de `atual` em relação a `anterior`, com 1 casa decimal.
 * `null` quando não há base de comparação (anterior = 0 e atual ≠ 0).
 */
export function variacaoPercentual(atual: number, anterior: number): number | null {
  if (anterior === 0) {
    return atual === 0 ? 0 : null;
  }
  return Math.round(((atual - anterior) / Math.abs(anterior)) * 1000) / 10;
}

/** Percentual `parte/total` com 1 casa decimal (0 quando total = 0). */
export function percentual(parte: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((parte / total) * 1000) / 10;
}
