"use client";

import { useState } from "react";
import { HandCoins, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Campo, Carregando, ErroCarga, Vazio } from "@/components/shared/feedback";
import { PeriodoSelector, periodoDoAtalho, type Atalho, type Periodo } from "@/components/shared/PeriodoSelector";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { METODO_LABEL, PAPEL_LABEL } from "@/lib/constants";
import { formatDataCivil } from "@/lib/formatters";
import type { ComissaoProfissional, ComissoesPagasResponse, ComissoesResponse, MetodoPagamento } from "@/types/api";

/** Comissões apuradas no período e pagamento ao profissional (gestão). PROFISSIONAL vê apenas as próprias. */
export function Comissoes() {
  const { empresa, fmt, usuario, temPapel } = useEmpresa();
  const gestao = temPapel("DONO", "GERENTE");
  const hoje = fmt.hoje();
  const [atalho, setAtalho] = useState<Atalho>("mes");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("mes", hoje));
  const [versao, setVersao] = useState(0);
  const [pagando, setPagando] = useState<ComissaoProfissional | null>(null);

  const dados = useApiQuery<ComissoesResponse>(`comissoes-${periodo.dataInicio}-${periodo.dataFim}-${versao}`, (signal) =>
    api.get("/financeiro/comissoes", { query: { dataInicio: periodo.dataInicio, dataFim: periodo.dataFim }, signal }),
  );
  const d = dados.data;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <PeriodoSelector
          atalho={atalho}
          periodo={periodo}
          hoje={hoje}
          onChange={(a, p) => {
            setAtalho(a);
            setPeriodo(p);
          }}
        />
        {d ? (
          <p className="text-sm text-muted-foreground">
            {formatDataCivil(d.periodo.dataInicio, empresa.idioma)} a {formatDataCivil(d.periodo.dataFim, empresa.idioma)} · vendas concluídas no período
          </p>
        ) : null}
      </div>

      {dados.error ? <ErroCarga erro={dados.error} onRetry={dados.reload} /> : null}
      {dados.loading && !d ? <Carregando /> : null}

      {d ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Total rotulo="Comissão apurada" valor={d.totais.apuradaFormatado} />
            <Total rotulo="Já paga" valor={d.totais.pagaFormatado} />
            <Total rotulo="Pendente" valor={d.totais.pendenteFormatado} />
            <Total rotulo={usuario.papel === "PROFISSIONAL" ? "Seu saldo a receber" : "Saldo a pagar"} valor={d.totais.saldoAPagarFormatado} destaque />
          </div>

          {d.profissionais.length === 0 ? <Vazio titulo="Nenhuma comissão no período" /> : null}
          <div className="grid gap-4 xl:grid-cols-2">
            {d.profissionais.map((p) => (
              <Card key={p.profissional.id}>
                <CardHeader className="flex flex-row items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{p.profissional.nome}</CardTitle>
                    <CardDescription>
                      {PAPEL_LABEL[p.profissional.papel]}
                      {!p.profissional.ativo ? " · inativo" : ""}
                    </CardDescription>
                  </div>
                  {gestao && p.saldoAPagarCentavos > 0 ? (
                    <Button size="sm" onClick={() => setPagando(p)}>
                      <HandCoins /> Pagar {p.saldoAPagarFormatado}
                    </Button>
                  ) : null}
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead />
                        <TableHead className="text-right">Itens</TableHead>
                        <TableHead className="text-right">Vendido</TableHead>
                        <TableHead className="text-right">Comissão</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      <TableRow>
                        <TableCell>Serviços</TableCell>
                        <TableCell className="text-right tabular-nums">{p.servicos.quantidade}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.moeda(p.servicos.vendidoCentavos)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.moeda(p.servicos.comissaoCentavos)}</TableCell>
                      </TableRow>
                      <TableRow>
                        <TableCell>Produtos</TableCell>
                        <TableCell className="text-right tabular-nums">{p.produtos.quantidade}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.moeda(p.produtos.vendidoCentavos)}</TableCell>
                        <TableCell className="text-right tabular-nums">{fmt.moeda(p.produtos.comissaoCentavos)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-1">
                    <dt className="text-muted-foreground">Apurada</dt>
                    <dd className="text-right tabular-nums">{p.comissaoApuradaFormatado}</dd>
                    <dt className="text-muted-foreground">Paga</dt>
                    <dd className="text-right tabular-nums">{p.comissaoPagaFormatado}</dd>
                    <dt className="text-muted-foreground">Descontos (vendas canceladas)</dt>
                    <dd className="text-right tabular-nums">− {p.descontosVendasCanceladasFormatado}</dd>
                    <dt className="font-medium">Saldo a pagar</dt>
                    <dd className="text-right font-semibold tabular-nums">{p.saldoAPagarFormatado}</dd>
                  </dl>
                  {p.pagamentosNoPeriodo.length > 0 ? (
                    <div>
                      <p className="mb-1 text-xs font-medium text-muted-foreground uppercase">Pagamentos no período</p>
                      <ul className="space-y-1">
                        {p.pagamentosNoPeriodo.map((pg) => (
                          <li key={pg.lancamentoId} className="flex justify-between gap-2">
                            <span>
                              {pg.dataPagamento ? fmt.data(pg.dataPagamento) : "—"} · {pg.metodoPagamento ? METODO_LABEL[pg.metodoPagamento] : "—"}
                            </span>
                            <span className="tabular-nums">{fmt.moeda(pg.valorCentavos)}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardContent>
              </Card>
            ))}
          </div>
        </>
      ) : null}

      <Dialog open={pagando !== null} onOpenChange={(v) => !v && setPagando(null)}>
        <DialogContent className="sm:max-w-md">
          {pagando ? (
            <PagarComissaoForm
              key={pagando.profissional.id}
              comissao={pagando}
              periodo={periodo}
              onCancelar={() => setPagando(null)}
              onPago={() => {
                setPagando(null);
                setVersao((v) => v + 1);
              }}
              onDivergencia={() => {
                setPagando(null);
                setVersao((v) => v + 1);
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Total({ rotulo, valor, destaque }: { rotulo: string; valor: string; destaque?: boolean }) {
  return (
    <Card className={destaque ? "gap-1 border-primary/40 bg-primary/5 py-4" : "gap-1 py-4"}>
      <CardContent>
        <p className="text-xs text-muted-foreground">{rotulo}</p>
        <p className="text-xl font-semibold tabular-nums">{valor}</p>
      </CardContent>
    </Card>
  );
}

function PagarComissaoForm({
  comissao,
  periodo,
  onPago,
  onCancelar,
  onDivergencia,
}: {
  comissao: ComissaoProfissional;
  periodo: Periodo;
  onPago: () => void;
  onCancelar: () => void;
  onDivergencia: () => void;
}) {
  const { empresa } = useEmpresa();
  const [metodo, setMetodo] = useState<MetodoPagamento | "">("");
  const [observacoes, setObservacoes] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function confirmar(evento: React.FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (!metodo) {
      setErro("Escolha o método de pagamento");
      return;
    }
    setSalvando(true);
    try {
      const resposta = await api.post<ComissoesPagasResponse>("/financeiro/comissoes/pagar", {
        profissionalId: comissao.profissional.id,
        dataInicio: periodo.dataInicio,
        dataFim: periodo.dataFim,
        metodoPagamento: metodo,
        valorEsperadoCentavos: comissao.saldoAPagarCentavos,
        observacoes: observacoes.trim() || undefined,
      });
      toast.success(`Comissão de ${resposta.profissional.nome} paga: ${resposta.valorPagoFormatado} (${resposta.itensPagos} item(ns))`);
      onPago();
    } catch (falha) {
      if (falha instanceof ApiError && falha.status === 409) {
        toast.error(`${falha.message} Os valores foram recarregados; confira e tente novamente.`);
        onDivergencia();
      } else {
        setErro(mensagemDeErro(falha));
      }
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={confirmar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Pagar comissão</DialogTitle>
        <DialogDescription>
          {comissao.profissional.nome} · {formatDataCivil(periodo.dataInicio, empresa.idioma)} a {formatDataCivil(periodo.dataFim, empresa.idioma)}
        </DialogDescription>
      </DialogHeader>
      <div className="rounded-lg border bg-muted/40 p-3 text-center">
        <p className="text-xs text-muted-foreground">Valor a pagar</p>
        <p className="text-2xl font-semibold tabular-nums">{comissao.saldoAPagarFormatado}</p>
        <p className="text-xs text-muted-foreground">Gera uma despesa paga (origem Comissão) no financeiro</p>
      </div>
      <Campo rotulo="Método" htmlFor="com-metodo">
        <Select value={metodo} onValueChange={(v) => setMetodo(v as MetodoPagamento)}>
          <SelectTrigger id="com-metodo" className="w-full">
            <SelectValue placeholder="Escolha" />
          </SelectTrigger>
          <SelectContent>
            {empresa.regional.metodosPagamento.map((m) => (
              <SelectItem key={m} value={m}>
                {METODO_LABEL[m]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Campo>
      <Campo rotulo="Observações" htmlFor="com-obs">
        <Input id="com-obs" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} maxLength={2000} />
      </Campo>
      {erro ? (
        <Alert variant="destructive">
          <AlertDescription>{erro}</AlertDescription>
        </Alert>
      ) : null}
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : <HandCoins />}
          Confirmar pagamento
        </Button>
      </DialogFooter>
    </form>
  );
}
