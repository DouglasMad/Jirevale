"use client";

import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { inicioDaSemana, inicioDoMes, parseDataCivil, montarDataCivil, somarDias } from "@/lib/formatters";

export interface Periodo {
  dataInicio: string;
  dataFim: string;
}

export type Atalho = "hoje" | "7d" | "semana" | "mes" | "30d" | "mesAnterior" | "90d" | "ano" | "personalizado";

const ATALHOS: Array<{ valor: Atalho; rotulo: string }> = [
  { valor: "hoje", rotulo: "Hoje" },
  { valor: "semana", rotulo: "Esta semana" },
  { valor: "7d", rotulo: "Últimos 7 dias" },
  { valor: "mes", rotulo: "Este mês" },
  { valor: "30d", rotulo: "Últimos 30 dias" },
  { valor: "mesAnterior", rotulo: "Mês anterior" },
  { valor: "90d", rotulo: "Últimos 90 dias" },
  { valor: "ano", rotulo: "Este ano" },
  { valor: "personalizado", rotulo: "Personalizado" },
];

/** Período a partir de um atalho, sempre relativo ao "hoje" no fuso da empresa. */
export function periodoDoAtalho(atalho: Atalho, hoje: string, atual?: Periodo): Periodo {
  switch (atalho) {
    case "hoje":
      return { dataInicio: hoje, dataFim: hoje };
    case "semana":
      return { dataInicio: inicioDaSemana(hoje), dataFim: hoje };
    case "7d":
      return { dataInicio: somarDias(hoje, -6), dataFim: hoje };
    case "mes":
      return { dataInicio: inicioDoMes(hoje), dataFim: hoje };
    case "30d":
      return { dataInicio: somarDias(hoje, -29), dataFim: hoje };
    case "mesAnterior": {
      const fim = somarDias(inicioDoMes(hoje), -1);
      return { dataInicio: inicioDoMes(fim), dataFim: fim };
    }
    case "90d":
      return { dataInicio: somarDias(hoje, -89), dataFim: hoje };
    case "ano": {
      const { ano } = parseDataCivil(hoje);
      return { dataInicio: montarDataCivil(ano, 1, 1), dataFim: hoje };
    }
    case "personalizado":
      return atual ?? { dataInicio: inicioDoMes(hoje), dataFim: hoje };
  }
}

export function PeriodoSelector({
  atalho,
  periodo,
  hoje,
  onChange,
}: {
  atalho: Atalho;
  periodo: Periodo;
  hoje: string;
  onChange: (atalho: Atalho, periodo: Periodo) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Select value={atalho} onValueChange={(v) => onChange(v as Atalho, periodoDoAtalho(v as Atalho, hoje, periodo))}>
        <SelectTrigger className="w-44">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {ATALHOS.map((a) => (
            <SelectItem key={a.valor} value={a.valor}>
              {a.rotulo}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {atalho === "personalizado" ? (
        <>
          <Input
            type="date"
            className="w-40"
            value={periodo.dataInicio}
            max={periodo.dataFim}
            aria-label="Data inicial"
            onChange={(e) => e.target.value && onChange("personalizado", { ...periodo, dataInicio: e.target.value })}
          />
          <span className="text-sm text-muted-foreground">até</span>
          <Input
            type="date"
            className="w-40"
            value={periodo.dataFim}
            min={periodo.dataInicio}
            aria-label="Data final"
            onChange={(e) => e.target.value && onChange("personalizado", { ...periodo, dataFim: e.target.value })}
          />
        </>
      ) : null}
    </div>
  );
}
