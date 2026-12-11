"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowDownRight, ArrowUpRight, Cake, Minus, Receipt, TrendingUp, Wallet } from "lucide-react";
import { Area, Bar, CartesianGrid, ComposedChart, Legend, Line, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis, Cell } from "recharts";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Carregando, ErroCarga, PageHeader, Vazio } from "@/components/shared/feedback";
import { PeriodoSelector, periodoDoAtalho, type Atalho, type Periodo } from "@/components/shared/PeriodoSelector";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api } from "@/lib/api";
import { CORES_GRAFICO, METODO_LABEL } from "@/lib/constants";
import { diferencaEmDias, formatCurrencyCompact, formatDataCivil, formatPercent } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { Agrupamento, AniversariantesResponse, EvolucaoVendasResponse, Indicador, RankingsResponse, ResumoDashboard } from "@/types/api";

const LIMITE_EVOLUCAO: Record<Agrupamento, number> = { dia: 366, semana: 731, mes: 1827 };

function Variacao({ indicador, inverter = false }: { indicador: Indicador; inverter?: boolean }) {
  const v = indicador.variacaoPercentual;
  if (v === null) return <span className="text-xs text-muted-foreground">sem base anterior</span>;
  const positivo = inverter ? v < 0 : v > 0;
  const Icone = v === 0 ? Minus : v > 0 ? ArrowUpRight : ArrowDownRight;
  return (
    <span className={cn("inline-flex items-center gap-0.5 text-xs font-medium", v === 0 ? "text-muted-foreground" : positivo ? "text-emerald-600" : "text-rose-600")}>
      <Icone className="size-3.5" />
      {formatPercent(Math.abs(v))} vs. período anterior
    </span>
  );
}

function Kpi({
  titulo,
  valor,
  icone: Icone,
  rodape,
}: {
  titulo: string;
  valor: string;
  icone: typeof Wallet;
  rodape: React.ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between pb-2">
        <CardDescription className="font-medium text-foreground">{titulo}</CardDescription>
        <Icone className="size-4 text-muted-foreground" />
      </CardHeader>
      <CardContent className="space-y-1">
        <p className="text-2xl font-semibold tabular-nums">{valor}</p>
        <div>{rodape}</div>
      </CardContent>
    </Card>
  );
}

export default function DashboardPage() {
  const { empresa, fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const [atalho, setAtalho] = useState<Atalho>("mes");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("mes", hoje));
  const [agrupamento, setAgrupamento] = useState<Agrupamento>("dia");
  const [criterio, setCriterio] = useState<"faturamento" | "quantidade">("faturamento");

  const dias = diferencaEmDias(periodo.dataInicio, periodo.dataFim) + 1;
  const periodoValido = dias >= 1 && dias <= 366;
  const evolucaoValida = dias >= 1 && dias <= LIMITE_EVOLUCAO[agrupamento];
  const chavePeriodo = `${periodo.dataInicio}|${periodo.dataFim}`;

  const resumo = useApiQuery<ResumoDashboard>(periodoValido ? `resumo-${chavePeriodo}` : null, (signal) =>
    api.get("/dashboard/resumo", { query: { ...periodo }, signal }),
  );
  const evolucao = useApiQuery<EvolucaoVendasResponse>(evolucaoValida ? `evolucao-${chavePeriodo}-${agrupamento}` : null, (signal) =>
    api.get("/dashboard/evolucao-vendas", { query: { ...periodo, agrupamento }, signal }),
  );
  const rankings = useApiQuery<RankingsResponse>(periodoValido ? `rankings-${chavePeriodo}-${criterio}` : null, (signal) =>
    api.get("/dashboard/rankings", { query: { ...periodo, criterio, limite: 5 }, signal }),
  );
  const aniversariantes = useApiQuery<AniversariantesResponse>("aniversariantes-hoje", (signal) =>
    api.get("/clientes/aniversariantes", { query: { periodo: "hoje" }, signal }),
  );

  const ind = resumo.data?.indicadores;
  const serie = (evolucao.data?.serie ?? []).map((p) => ({
    ...p,
    faturamento: p.faturamentoLiquidoCentavos,
    lucro: p.lucroLiquidoCentavos,
    acumulado: p.faturamentoLiquidoAcumuladoCentavos,
  }));
  const metodos = (rankings.data?.metodosPagamento ?? []).filter((m) => m.totalCentavos > 0);

  return (
    <>
      <PageHeader
        titulo="Dashboard"
        descricao={`${formatDataCivil(periodo.dataInicio, empresa.idioma)} a ${formatDataCivil(periodo.dataFim, empresa.idioma)} · valores em ${empresa.moeda}`}
        acoes={
          <PeriodoSelector
            atalho={atalho}
            periodo={periodo}
            hoje={hoje}
            onChange={(a, p) => {
              setAtalho(a);
              setPeriodo(p);
            }}
          />
        }
      />

      {!periodoValido ? <ErroCarga erro={new Error("Escolha um período de 1 a 366 dias.")} /> : null}
      {resumo.error ? <ErroCarga erro={resumo.error} onRetry={resumo.reload} /> : null}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {ind ? (
          <>
            <Kpi titulo="Faturamento bruto" valor={ind.faturamentoBrutoCentavos.formatado ?? fmt.moeda(ind.faturamentoBrutoCentavos.valor)} icone={TrendingUp} rodape={<Variacao indicador={ind.faturamentoBrutoCentavos} />} />
            <Kpi
              titulo="Lucro líquido real"
              valor={ind.lucroLiquidoCentavos.formatado ?? fmt.moeda(ind.lucroLiquidoCentavos.valor)}
              icone={Wallet}
              rodape={
                <div className="flex flex-col">
                  <Variacao indicador={ind.lucroLiquidoCentavos} />
                  <span className="text-xs text-muted-foreground">Margem líquida {formatPercent(resumo.data?.margemLiquidaPercentual ?? 0, empresa.idioma)}</span>
                </div>
              }
            />
            <Kpi
              titulo="Ticket médio"
              valor={ind.ticketMedioCentavos.formatado ?? fmt.moeda(ind.ticketMedioCentavos.valor)}
              icone={Receipt}
              rodape={
                <div className="flex flex-col">
                  <Variacao indicador={ind.ticketMedioCentavos} />
                  <span className="text-xs text-muted-foreground">
                    {ind.qtdVendas.valor} venda(s) · {ind.qtdAtendimentos.valor} atendimento(s)
                  </span>
                </div>
              }
            />
          </>
        ) : (
          [0, 1, 2].map((i) => (
            <Card key={i}>
              <CardContent>
                <Carregando texto="" className="py-6" />
              </CardContent>
            </Card>
          ))
        )}
        <Kpi
          titulo="Aniversariantes do dia"
          valor={aniversariantes.data ? String(aniversariantes.data.total) : "—"}
          icone={Cake}
          rodape={
            aniversariantes.data && aniversariantes.data.total > 0 ? (
              <div className="flex flex-wrap items-center gap-1">
                {aniversariantes.data.dados.slice(0, 3).map((a) => (
                  <Badge key={a.cliente.id} variant="secondary">
                    {a.cliente.nome.split(" ")[0]} ({a.idade})
                  </Badge>
                ))}
                <Button variant="link" size="xs" asChild className="px-0">
                  <Link href="/clientes?aba=aniversariantes">ver todos</Link>
                </Button>
              </div>
            ) : (
              <span className="text-xs text-muted-foreground">Nenhum aniversário hoje</span>
            )
          }
        />
      </div>

      {ind ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {(
            [
              ["Faturamento líquido", ind.faturamentoLiquidoCentavos],
              ["Custo dos produtos (CMV)", ind.cmvCentavos],
              ["Comissões", ind.comissoesCentavos],
              ["Despesas", ind.despesasCentavos],
            ] as const
          ).map(([rotulo, valor]) => (
            <div key={rotulo} className="rounded-lg border bg-background px-4 py-3">
              <p className="text-xs text-muted-foreground">{rotulo}</p>
              <p className="font-semibold tabular-nums">{valor.formatado ?? fmt.moeda(valor.valor)}</p>
            </div>
          ))}
        </div>
      ) : null}

      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Evolução de vendas</CardTitle>
            <CardDescription>Faturamento líquido, lucro líquido e acumulado do período</CardDescription>
          </div>
          <Tabs value={agrupamento} onValueChange={(v) => setAgrupamento(v as Agrupamento)}>
            <TabsList>
              <TabsTrigger value="dia">Dia</TabsTrigger>
              <TabsTrigger value="semana">Semana</TabsTrigger>
              <TabsTrigger value="mes">Mês</TabsTrigger>
            </TabsList>
          </Tabs>
        </CardHeader>
        <CardContent>
          {!evolucaoValida ? (
            <Vazio titulo="Período longo demais para este agrupamento" descricao="Use semana ou mês para períodos maiores." />
          ) : evolucao.error ? (
            <ErroCarga erro={evolucao.error} onRetry={evolucao.reload} />
          ) : evolucao.loading && !evolucao.data ? (
            <Carregando />
          ) : (
            <div className="h-80 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={serie} margin={{ top: 8, right: 8, left: 8, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} />
                  <XAxis dataKey="rotulo" tickLine={false} axisLine={false} fontSize={12} minTickGap={16} />
                  <YAxis
                    yAxisId="valor"
                    tickLine={false}
                    axisLine={false}
                    fontSize={12}
                    width={80}
                    tickFormatter={(v: number) => formatCurrencyCompact(v, empresa.moeda, empresa.idioma)}
                  />
                  <YAxis yAxisId="acumulado" orientation="right" hide />
                  <Tooltip
                    formatter={(valor, nome) => [fmt.moeda(Number(valor)), String(nome)]}
                    labelFormatter={(rotulo) => String(rotulo)}
                    contentStyle={{ borderRadius: 8, fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Area yAxisId="acumulado" type="monotone" dataKey="acumulado" name="Acumulado" fill="var(--chart-3)" fillOpacity={0.08} stroke="var(--chart-3)" strokeOpacity={0.5} />
                  <Bar yAxisId="valor" dataKey="faturamento" name="Faturamento líquido" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                  <Line yAxisId="valor" type="monotone" dataKey="lucro" name="Lucro líquido" stroke="var(--chart-2)" strokeWidth={2} dot={false} />
                </ComposedChart>
              </ResponsiveContainer>
            </div>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Métodos de pagamento</CardTitle>
            <CardDescription>Recebido e a receber no período</CardDescription>
          </CardHeader>
          <CardContent>
            {rankings.loading && !rankings.data ? (
              <Carregando />
            ) : metodos.length === 0 ? (
              <Vazio titulo="Sem pagamentos no período" />
            ) : (
              <div className="space-y-4">
                <div className="h-48">
                  <ResponsiveContainer width="100%" height="100%">
                    <PieChart>
                      <Pie data={metodos} dataKey="totalCentavos" nameKey="metodo" innerRadius={45} outerRadius={75} paddingAngle={2}>
                        {metodos.map((m, i) => (
                          <Cell key={m.metodo} fill={CORES_GRAFICO[i % CORES_GRAFICO.length]} />
                        ))}
                      </Pie>
                      <Tooltip formatter={(valor, nome) => [fmt.moeda(Number(valor)), METODO_LABEL[nome as keyof typeof METODO_LABEL] ?? String(nome)]} />
                    </PieChart>
                  </ResponsiveContainer>
                </div>
                <ul className="space-y-2 text-sm">
                  {metodos.map((m, i) => (
                    <li key={m.metodo} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-2">
                        <span className="size-2.5 rounded-full" style={{ background: CORES_GRAFICO[i % CORES_GRAFICO.length] }} />
                        {METODO_LABEL[m.metodo]}
                        {!m.permitidoNoPais ? <Badge variant="outline">fora do país</Badge> : null}
                      </span>
                      <span className="text-right tabular-nums">
                        {m.totalFormatado}
                        <span className="block text-xs text-muted-foreground">
                          {formatPercent(m.participacaoPercentual, empresa.idioma)}
                          {m.aReceberCentavos > 0 ? ` · a receber ${fmt.moeda(m.aReceberCentavos)}` : ""}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="lg:col-span-2">
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Top produtos e serviços</CardTitle>
              <CardDescription>
                {rankings.data
                  ? `${rankings.data.clientes.atendidos} cliente(s) atendido(s) · ${rankings.data.clientes.novos} novo(s) · retorno ${formatPercent(rankings.data.clientes.taxaRetornoPercentual, empresa.idioma)}`
                  : "Ranking do período"}
              </CardDescription>
            </div>
            <Select value={criterio} onValueChange={(v) => setCriterio(v as "faturamento" | "quantidade")}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="faturamento">Por faturamento</SelectItem>
                <SelectItem value="quantidade">Por quantidade</SelectItem>
              </SelectContent>
            </Select>
          </CardHeader>
          <CardContent className="grid gap-6 md:grid-cols-2">
            {rankings.error ? <ErroCarga erro={rankings.error} onRetry={rankings.reload} /> : null}
            {(
              [
                ["Serviços", rankings.data?.topServicos ?? []],
                ["Produtos", rankings.data?.topProdutos ?? []],
              ] as const
            ).map(([titulo, itens]) => (
              <div key={titulo}>
                <p className="mb-2 text-sm font-medium">{titulo}</p>
                {itens.length === 0 ? (
                  <p className="text-sm text-muted-foreground">Sem dados no período.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="w-6">#</TableHead>
                        <TableHead>Nome</TableHead>
                        <TableHead className="text-right">Qtd</TableHead>
                        <TableHead className="text-right">Total</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {itens.map((item) => (
                        <TableRow key={item.id}>
                          <TableCell className="text-muted-foreground">{item.posicao}</TableCell>
                          <TableCell className="max-w-40 truncate">{item.nome}</TableCell>
                          <TableCell className="text-right tabular-nums">{item.quantidade}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {item.faturamentoFormatado}
                            <span className="block text-xs text-muted-foreground">{formatPercent(item.participacaoPercentual, empresa.idioma)}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
