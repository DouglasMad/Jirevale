"use client";

import { useState } from "react";
import { ChevronLeft, ChevronRight, Printer } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Carregando, ErroCarga } from "@/components/shared/feedback";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api } from "@/lib/api";
import { METODO_LABEL, ORIGEM_LANCAMENTO_LABEL } from "@/lib/constants";
import { formatDataExtensa, somarDias } from "@/lib/formatters";
import type { FechamentoCaixaResponse } from "@/types/api";

/** Fechamento de caixa diário (GET /financeiro/fechamento-caixa?data=). */
export function FechamentoCaixa() {
  const { empresa, fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const [data, setData] = useState(hoje);

  const caixa = useApiQuery<FechamentoCaixaResponse>(`caixa-${data}`, (signal) => api.get("/financeiro/fechamento-caixa", { query: { data }, signal }));
  const c = caixa.data;
  const metodosComMovimento = c?.metodos.filter((m) => m.qtdEntradas + m.qtdSaidas > 0 || m.permitidoNoPais) ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2 print:hidden">
        <Button variant="outline" size="icon" aria-label="Dia anterior" onClick={() => setData((d) => somarDias(d, -1))}>
          <ChevronLeft />
        </Button>
        <Input type="date" className="w-44" max={hoje} value={data} onChange={(e) => e.target.value && setData(e.target.value)} />
        <Button variant="outline" size="icon" aria-label="Próximo dia" disabled={data >= hoje} onClick={() => setData((d) => somarDias(d, 1))}>
          <ChevronRight />
        </Button>
        <Button variant="ghost" onClick={() => setData(hoje)} disabled={data === hoje}>
          Hoje
        </Button>
        <Button variant="outline" className="ml-auto" onClick={() => window.print()}>
          <Printer /> Imprimir
        </Button>
      </div>

      {caixa.error ? <ErroCarga erro={caixa.error} onRetry={caixa.reload} /> : null}
      {caixa.loading && !c ? <Carregando /> : null}

      {c ? (
        <>
          <div>
            <h2 className="text-lg font-semibold capitalize">{formatDataExtensa(c.data, empresa.idioma)}</h2>
            <p className="text-sm text-muted-foreground">
              Fuso {c.fusoHorario} · {fmt.dataHora(c.intervalo.inicio)} até {fmt.dataHora(c.intervalo.fim)}
              {c.diaEmAndamento ? (
                <Badge variant="outline" className="ml-2 border-amber-200 bg-amber-50 text-amber-800">
                  Dia em andamento
                </Badge>
              ) : null}
            </p>
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <Card className="gap-1 py-4">
              <CardContent>
                <p className="text-xs text-muted-foreground">Entradas</p>
                <p className="text-2xl font-semibold text-emerald-700 tabular-nums">{c.totais.entradasFormatado}</p>
              </CardContent>
            </Card>
            <Card className="gap-1 py-4">
              <CardContent>
                <p className="text-xs text-muted-foreground">Saídas</p>
                <p className="text-2xl font-semibold text-rose-700 tabular-nums">{c.totais.saidasFormatado}</p>
              </CardContent>
            </Card>
            <Card className="gap-1 py-4">
              <CardContent>
                <p className="text-xs text-muted-foreground">Saldo líquido do dia</p>
                <p className={c.totais.saldoLiquidoCentavos < 0 ? "text-2xl font-semibold text-rose-700 tabular-nums" : "text-2xl font-semibold tabular-nums"}>
                  {c.totais.saldoLiquidoFormatado}
                </p>
                <p className="text-xs text-muted-foreground">{c.totais.qtdLancamentos} lançamento(s)</p>
              </CardContent>
            </Card>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Card className="lg:col-span-2">
              <CardHeader>
                <CardTitle className="text-base">Por método de pagamento</CardTitle>
                <CardDescription>Confira com a gaveta, maquininha e extratos</CardDescription>
              </CardHeader>
              <CardContent className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Método</TableHead>
                      <TableHead className="text-right">Entradas</TableHead>
                      <TableHead className="text-right">Saídas</TableHead>
                      <TableHead className="text-right">Saldo</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {metodosComMovimento.map((m) => (
                      <TableRow key={m.metodo} className={m.qtdEntradas + m.qtdSaidas === 0 ? "text-muted-foreground" : undefined}>
                        <TableCell>
                          {METODO_LABEL[m.metodo]}
                          {!m.permitidoNoPais ? <span className="block text-xs text-amber-700">fora dos métodos do país</span> : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.entradasFormatado}
                          <span className="block text-xs text-muted-foreground">{m.qtdEntradas}×</span>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {m.saidasFormatado}
                          <span className="block text-xs text-muted-foreground">{m.qtdSaidas}×</span>
                        </TableCell>
                        <TableCell className="text-right font-medium tabular-nums">{m.saldoFormatado}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                  <TableFooter>
                    <TableRow>
                      <TableCell>Total</TableCell>
                      <TableCell className="text-right tabular-nums">{c.totais.entradasFormatado}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.totais.saidasFormatado}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.totais.saldoLiquidoFormatado}</TableCell>
                    </TableRow>
                  </TableFooter>
                </Table>
              </CardContent>
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Por origem</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Entradas</p>
                    {c.porOrigem.entradas.length === 0 ? <p className="text-muted-foreground">—</p> : null}
                    {c.porOrigem.entradas.map((o) => (
                      <p key={o.origem} className="flex justify-between">
                        <span>
                          {ORIGEM_LANCAMENTO_LABEL[o.origem]} ({o.quantidade})
                        </span>
                        <span className="tabular-nums">{fmt.moeda(o.valorCentavos)}</span>
                      </p>
                    ))}
                  </div>
                  <div>
                    <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Saídas</p>
                    {c.porOrigem.saidas.length === 0 ? <p className="text-muted-foreground">—</p> : null}
                    {c.porOrigem.saidas.map((o) => (
                      <p key={o.origem} className="flex justify-between">
                        <span>
                          {ORIGEM_LANCAMENTO_LABEL[o.origem]} ({o.quantidade})
                        </span>
                        <span className="tabular-nums">{fmt.moeda(o.valorCentavos)}</span>
                      </p>
                    ))}
                  </div>
                </CardContent>
              </Card>
              <Card>
                <CardHeader>
                  <CardTitle className="text-base">Vendas e pendências</CardTitle>
                </CardHeader>
                <CardContent className="space-y-1 text-sm">
                  <p className="flex justify-between">
                    <span>Vendas concluídas</span>
                    <span className="tabular-nums">
                      {c.vendas.concluidas} · {fmt.moeda(c.vendas.totalConcluidasCentavos)}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>Vendas canceladas</span>
                    <span className="tabular-nums">{c.vendas.canceladas}</span>
                  </p>
                  <p className="flex justify-between">
                    <span>A receber com vencimento no dia</span>
                    <span className="tabular-nums">
                      {c.pendentesNoDia.qtdAReceber} · {fmt.moeda(c.pendentesNoDia.aReceberCentavos)}
                    </span>
                  </p>
                  <p className="flex justify-between">
                    <span>A pagar com vencimento no dia</span>
                    <span className="tabular-nums">
                      {c.pendentesNoDia.qtdAPagar} · {fmt.moeda(c.pendentesNoDia.aPagarCentavos)}
                    </span>
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
