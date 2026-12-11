"use client";

import { useState } from "react";
import { ArrowDownCircle, ArrowUpCircle, Ban, CheckCircle2, Loader2, MoreHorizontal, Pencil, Plus, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { StatusLancamentoBadge } from "@/components/shared/badges";
import { Campo, Carregando, ErroCarga, Paginacao, Vazio } from "@/components/shared/feedback";
import { MoneyInput } from "@/components/shared/inputs";
import { PeriodoSelector, periodoDoAtalho, type Atalho, type Periodo } from "@/components/shared/PeriodoSelector";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { METODO_LABEL, ORIGEM_LANCAMENTO_LABEL, STATUS_LANCAMENTO_LABEL } from "@/lib/constants";
import { formatDataCivil, instanteNoFuso } from "@/lib/formatters";
import type { Lancamento, LancamentoListResponse, MetodoPagamento, OrigemLancamento, RemocaoLancamentoResponse, StatusLancamento, TipoLancamento } from "@/types/api";

const TODOS = "todos";

/** Só lançamentos manuais pendentes são apagados; os demais são cancelados (auditoria). */
const seraRemovido = (l: Lancamento) => l.origem === "MANUAL" && l.status === "PENDENTE";
const SEM_METODO = "nenhum";

/** Instante de pagamento: hoje → omitido (a API usa "agora"); outra data → meio-dia no fuso da empresa. */
function instantePagamento(data: string, hoje: string, fuso: string): string | undefined {
  return !data || data === hoje ? undefined : instanteNoFuso(data, "12:00", fuso);
}

export function Lancamentos() {
  const { empresa, fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const [atalho, setAtalho] = useState<Atalho>("mes");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("mes", hoje));
  const [tipo, setTipo] = useState<TipoLancamento | typeof TODOS>(TODOS);
  const [status, setStatus] = useState<StatusLancamento | typeof TODOS>(TODOS);
  const [origem, setOrigem] = useState<OrigemLancamento | typeof TODOS>(TODOS);
  const [campoData, setCampoData] = useState<"vencimento" | "pagamento">("vencimento");
  const [apenasVencidos, setApenasVencidos] = useState(false);
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 350);
  const [pagina, setPagina] = useState(1);
  const [versao, setVersao] = useState(0);

  const [criando, setCriando] = useState(false);
  const [editando, setEditando] = useState<Lancamento | null>(null);
  const [pagando, setPagando] = useState<Lancamento | null>(null);
  const [removendo, setRemovendo] = useState<Lancamento | null>(null);

  const chave = [periodo.dataInicio, periodo.dataFim, tipo, status, origem, campoData, apenasVencidos, termo, pagina, versao].join("|");
  const lista = useApiQuery<LancamentoListResponse>(`lancamentos-${chave}`, (signal) =>
    api.get("/financeiro", {
      query: {
        dataInicio: apenasVencidos ? undefined : periodo.dataInicio,
        dataFim: apenasVencidos ? undefined : periodo.dataFim,
        campoData,
        tipo: tipo === TODOS ? undefined : tipo,
        status: apenasVencidos ? undefined : status === TODOS ? undefined : status,
        origem: origem === TODOS ? undefined : origem,
        vencidos: apenasVencidos ? "true" : undefined,
        busca: termo || undefined,
        ordem: "desc",
        pagina,
        porPagina: 25,
      },
      signal,
    }),
  );

  const recarregar = () => setVersao((v) => v + 1);
  const resetar = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPagina(1);
  };
  const totais = lista.data?.totais;

  return (
    <div className="space-y-4">
      {totais ? (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <Resumo rotulo="Receitas recebidas" valor={fmt.moeda(totais.receitas.pagoCentavos)} detalhe={`${fmt.moeda(totais.receitas.pendenteCentavos)} a receber`} cor="text-emerald-700" />
          <Resumo rotulo="Despesas pagas" valor={fmt.moeda(totais.despesas.pagoCentavos)} detalhe={`${fmt.moeda(totais.despesas.pendenteCentavos)} a pagar`} cor="text-rose-700" />
          <Resumo rotulo="Saldo realizado" valor={totais.saldoRealizadoFormatado} detalhe="Pagos no filtro atual" cor={totais.saldoRealizadoCentavos < 0 ? "text-rose-700" : undefined} />
          <Resumo rotulo="Saldo previsto" valor={totais.saldoPrevistoFormatado} detalhe="Incluindo pendentes" cor={totais.saldoPrevistoCentavos < 0 ? "text-rose-700" : undefined} />
        </div>
      ) : null}

      <Card>
        <CardHeader className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <PeriodoSelector
              atalho={atalho}
              periodo={periodo}
              hoje={hoje}
              onChange={(a, p) => {
                setAtalho(a);
                setPeriodo(p);
                setPagina(1);
              }}
            />
            <Button onClick={() => setCriando(true)}>
              <Plus /> Novo lançamento
            </Button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
            <div className="relative lg:col-span-2">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar na descrição" value={busca} onChange={(e) => resetar(setBusca)(e.target.value)} />
            </div>
            <Select value={tipo} onValueChange={(v) => resetar(setTipo)(v as TipoLancamento | typeof TODOS)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Receitas e despesas</SelectItem>
                <SelectItem value="RECEITA">A receber (receitas)</SelectItem>
                <SelectItem value="DESPESA">A pagar (despesas)</SelectItem>
              </SelectContent>
            </Select>
            <Select value={status} onValueChange={(v) => resetar(setStatus)(v as StatusLancamento | typeof TODOS)} disabled={apenasVencidos}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos os status</SelectItem>
                {(Object.keys(STATUS_LANCAMENTO_LABEL) as StatusLancamento[]).map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_LANCAMENTO_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={origem} onValueChange={(v) => resetar(setOrigem)(v as OrigemLancamento | typeof TODOS)}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todas as origens</SelectItem>
                {(Object.keys(ORIGEM_LANCAMENTO_LABEL) as OrigemLancamento[]).map((o) => (
                  <SelectItem key={o} value={o}>
                    {ORIGEM_LANCAMENTO_LABEL[o]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={campoData} onValueChange={(v) => resetar(setCampoData)(v as "vencimento" | "pagamento")} disabled={apenasVencidos}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="vencimento">Por vencimento</SelectItem>
                <SelectItem value="pagamento">Por data de pagamento</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={apenasVencidos} onCheckedChange={(v) => resetar(setApenasVencidos)(v === true)} />
            Somente pendentes vencidos (ignora o período)
          </label>
        </CardHeader>
        <CardContent className="space-y-3">
          {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
          {lista.loading && !lista.data ? <Carregando /> : null}
          {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum lançamento no filtro" /> : null}
          {lista.data && lista.data.dados.length > 0 ? (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Descrição</TableHead>
                    <TableHead className="hidden md:table-cell">Vencimento</TableHead>
                    <TableHead className="hidden lg:table-cell">Pagamento</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Valor</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {lista.data.dados.map((l) => (
                    <TableRow key={l.id} className={l.status === "CANCELADO" ? "opacity-60" : undefined}>
                      <TableCell>
                        <p className="flex items-center gap-1.5 font-medium">
                          {l.tipo === "RECEITA" ? <ArrowUpCircle className="size-4 shrink-0 text-emerald-600" /> : <ArrowDownCircle className="size-4 shrink-0 text-rose-600" />}
                          {l.descricao}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {[ORIGEM_LANCAMENTO_LABEL[l.origem], l.categoria, l.venda ? `Venda #${l.venda.numero}` : null, l.profissional?.nome].filter(Boolean).join(" · ")}
                        </p>
                      </TableCell>
                      <TableCell className="hidden whitespace-nowrap md:table-cell">{formatDataCivil(l.dataVencimento, empresa.idioma)}</TableCell>
                      <TableCell className="hidden lg:table-cell">
                        {l.dataPagamento ? fmt.data(l.dataPagamento) : "—"}
                        {l.metodoPagamento ? <span className="block text-xs text-muted-foreground">{METODO_LABEL[l.metodoPagamento]}</span> : null}
                      </TableCell>
                      <TableCell>
                        <StatusLancamentoBadge status={l.status} vencido={l.vencido} />
                      </TableCell>
                      <TableCell className={l.tipo === "RECEITA" ? "text-right font-medium text-emerald-700 tabular-nums" : "text-right font-medium text-rose-700 tabular-nums"}>
                        {l.tipo === "DESPESA" ? "− " : ""}
                        {l.valorFormatado}
                      </TableCell>
                      <TableCell>
                        {l.status !== "CANCELADO" ? (
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button variant="ghost" size="icon-sm" aria-label="Ações">
                                <MoreHorizontal />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              {l.status === "PENDENTE" ? (
                                <DropdownMenuItem onSelect={() => setPagando(l)}>
                                  <CheckCircle2 /> {l.tipo === "RECEITA" ? "Registrar recebimento" : "Registrar pagamento"}
                                </DropdownMenuItem>
                              ) : null}
                              {l.camposEditaveis.length > 0 ? (
                                <DropdownMenuItem onSelect={() => setEditando(l)}>
                                  <Pencil /> Editar
                                </DropdownMenuItem>
                              ) : null}
                              {l.origem !== "VENDA" && l.origem !== "ESTORNO" ? (
                                <>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem variant="destructive" onSelect={() => setRemovendo(l)}>
                                    {seraRemovido(l) ? <Trash2 /> : <Ban />} {seraRemovido(l) ? "Excluir" : "Cancelar"}
                                  </DropdownMenuItem>
                                </>
                              ) : null}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
          {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
        </CardContent>
      </Card>

      <Dialog open={criando || editando !== null} onOpenChange={(v) => !v && (setCriando(false), setEditando(null))}>
        <DialogContent className="sm:max-w-lg">
          {criando || editando ? (
            <LancamentoForm
              key={editando?.id ?? "novo"}
              lancamento={editando}
              onCancelar={() => {
                setCriando(false);
                setEditando(null);
              }}
              onSalvo={() => {
                setCriando(false);
                setEditando(null);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={pagando !== null} onOpenChange={(v) => !v && setPagando(null)}>
        <DialogContent className="sm:max-w-md">
          {pagando ? (
            <PagarForm
              key={pagando.id}
              lancamento={pagando}
              onCancelar={() => setPagando(null)}
              onSalvo={() => {
                setPagando(null);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <RemoverDialog
        lancamento={removendo}
        onFechar={() => setRemovendo(null)}
        onRemovido={() => {
          setRemovendo(null);
          recarregar();
        }}
      />
    </div>
  );
}

function Resumo({ rotulo, valor, detalhe, cor }: { rotulo: string; valor: string; detalhe: string; cor?: string }) {
  return (
    <Card className="gap-1 py-4">
      <CardContent>
        <p className="text-xs text-muted-foreground">{rotulo}</p>
        <p className={`text-xl font-semibold tabular-nums ${cor ?? ""}`}>{valor}</p>
        <p className="text-xs text-muted-foreground">{detalhe}</p>
      </CardContent>
    </Card>
  );
}

// =============================================================================
// Criar / editar
// =============================================================================

function LancamentoForm({ lancamento, onSalvo, onCancelar }: { lancamento: Lancamento | null; onSalvo: () => void; onCancelar: () => void }) {
  const { empresa, regional, fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const editavel = (campo: string) => !lancamento || lancamento.camposEditaveis.includes(campo);

  const [tipo, setTipo] = useState<TipoLancamento>(lancamento?.tipo ?? "DESPESA");
  const [descricao, setDescricao] = useState(lancamento?.descricao ?? "");
  const [categoria, setCategoria] = useState(lancamento?.categoria ?? "");
  const [valor, setValor] = useState<number | null>(lancamento?.valorCentavos ?? null);
  const [metodo, setMetodo] = useState<MetodoPagamento | typeof SEM_METODO>(lancamento?.metodoPagamento ?? SEM_METODO);
  const [dataVencimento, setDataVencimento] = useState(lancamento?.dataVencimento ?? hoje);
  const [pago, setPago] = useState(false);
  const [dataPagamento, setDataPagamento] = useState(hoje);
  const [observacoes, setObservacoes] = useState(lancamento?.observacoes ?? "");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    if (descricao.trim().length < 3) novos.descricao = "Mínimo 3 caracteres";
    if (!valor || valor < 1) novos.valorCentavos = "Informe o valor";
    if (categoria.trim() && categoria.trim().length < 2) novos.categoria = "Mínimo 2 caracteres";
    if (!lancamento && pago && metodo === SEM_METODO) novos.metodoPagamento = "Informe o método para lançamento pago";
    if (!lancamento && pago && dataPagamento > hoje) novos.dataPagamento = "A data de pagamento não pode estar no futuro";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    setSalvando(true);
    try {
      if (lancamento) {
        const payload: Record<string, unknown> = {};
        if (editavel("descricao")) payload.descricao = descricao.trim();
        if (editavel("categoria")) payload.categoria = categoria.trim() || null;
        if (editavel("valorCentavos")) payload.valorCentavos = valor;
        if (editavel("metodoPagamento")) payload.metodoPagamento = metodo === SEM_METODO ? null : metodo;
        if (editavel("dataVencimento")) payload.dataVencimento = dataVencimento;
        if (editavel("observacoes")) payload.observacoes = observacoes.trim() || null;
        await api.patch(`/financeiro/${lancamento.id}`, payload);
      } else {
        await api.post("/financeiro", {
          tipo,
          descricao: descricao.trim(),
          categoria: categoria.trim() || undefined,
          valorCentavos: valor,
          metodoPagamento: metodo === SEM_METODO ? undefined : metodo,
          dataVencimento,
          pago,
          dataPagamento: pago ? instantePagamento(dataPagamento, hoje, empresa.fusoHorario) : undefined,
          observacoes: observacoes.trim() || undefined,
        });
      }
      toast.success(lancamento ? "Lançamento atualizado" : "Lançamento criado");
      onSalvo();
    } catch (falha) {
      if (falha instanceof ApiError) setErros(falha.fieldErrors);
      toast.error(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{lancamento ? "Editar lançamento" : "Novo lançamento"}</DialogTitle>
        <DialogDescription>
          {lancamento && lancamento.camposEditaveis.length < 6
            ? "Alguns campos estão bloqueados pela origem ou status do lançamento."
            : "Contas a pagar (despesas) e a receber (receitas)."}
        </DialogDescription>
      </DialogHeader>
      {!lancamento ? (
        <Tabs value={tipo} onValueChange={(v) => setTipo(v as TipoLancamento)}>
          <TabsList className="w-full">
            <TabsTrigger value="DESPESA">Despesa (a pagar)</TabsTrigger>
            <TabsTrigger value="RECEITA">Receita (a receber)</TabsTrigger>
          </TabsList>
        </Tabs>
      ) : null}
      <Campo rotulo="Descrição" htmlFor="lanc-desc" erro={erros.descricao}>
        <Input id="lanc-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} maxLength={200} disabled={!editavel("descricao")} placeholder="Aluguel de dezembro" />
      </Campo>
      <div className="grid grid-cols-2 gap-4">
        <Campo rotulo="Valor" htmlFor="lanc-valor" erro={erros.valorCentavos}>
          <MoneyInput id="lanc-valor" simbolo={regional.simboloMoeda} valor={valor} onChange={setValor} disabled={!editavel("valorCentavos")} />
        </Campo>
        <Campo rotulo="Vencimento" htmlFor="lanc-venc" erro={erros.dataVencimento}>
          <Input id="lanc-venc" type="date" value={dataVencimento} onChange={(e) => setDataVencimento(e.target.value)} disabled={!editavel("dataVencimento")} />
        </Campo>
        <Campo rotulo="Categoria" htmlFor="lanc-cat" erro={erros.categoria} ajuda="Ex.: ALUGUEL, ENERGIA, FORNECEDORES">
          <Input id="lanc-cat" value={categoria} onChange={(e) => setCategoria(e.target.value.toUpperCase())} maxLength={80} disabled={!editavel("categoria")} />
        </Campo>
        <Campo rotulo="Método" htmlFor="lanc-metodo" erro={erros.metodoPagamento}>
          <Select value={metodo} onValueChange={(v) => setMetodo(v as MetodoPagamento | typeof SEM_METODO)} disabled={!editavel("metodoPagamento")}>
            <SelectTrigger id="lanc-metodo" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={SEM_METODO}>Não definido</SelectItem>
              {empresa.regional.metodosPagamento.map((m) => (
                <SelectItem key={m} value={m}>
                  {METODO_LABEL[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Campo>
      </div>
      {!lancamento ? (
        <div className="grid gap-2 rounded-lg border p-3">
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={pago} onCheckedChange={(v) => setPago(v === true)} />
            Já {tipo === "RECEITA" ? "recebido" : "pago"} (entra no fechamento de caixa)
          </label>
          {pago ? (
            <Campo rotulo="Data do pagamento" htmlFor="lanc-pag" erro={erros.dataPagamento}>
              <Input id="lanc-pag" type="date" max={hoje} value={dataPagamento} onChange={(e) => setDataPagamento(e.target.value)} />
            </Campo>
          ) : null}
        </div>
      ) : null}
      <Campo rotulo="Observações" htmlFor="lanc-obs">
        <Textarea id="lanc-obs" rows={2} value={observacoes} onChange={(e) => setObservacoes(e.target.value)} maxLength={2000} disabled={!editavel("observacoes")} />
      </Campo>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onCancelar}>
          Cancelar
        </Button>
        <Button type="submit" disabled={salvando}>
          {salvando ? <Loader2 className="animate-spin" /> : null}
          Salvar
        </Button>
      </DialogFooter>
    </form>
  );
}

// =============================================================================
// Pagar / receber
// =============================================================================

function PagarForm({ lancamento, onSalvo, onCancelar }: { lancamento: Lancamento; onSalvo: () => void; onCancelar: () => void }) {
  const { empresa, fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const [metodo, setMetodo] = useState<MetodoPagamento | "">(lancamento.metodoPagamento ?? "");
  const [data, setData] = useState(hoje);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  async function confirmar(evento: React.FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (!metodo) {
      setErro("Escolha o método de pagamento");
      return;
    }
    if (data > hoje) {
      setErro("A data não pode estar no futuro");
      return;
    }
    setSalvando(true);
    try {
      await api.patch(`/financeiro/${lancamento.id}/pagar`, { metodoPagamento: metodo, dataPagamento: instantePagamento(data, hoje, empresa.fusoHorario) });
      toast.success(lancamento.tipo === "RECEITA" ? "Recebimento registrado" : "Pagamento registrado");
      onSalvo();
    } catch (falha) {
      setErro(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={confirmar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{lancamento.tipo === "RECEITA" ? "Registrar recebimento" : "Registrar pagamento"}</DialogTitle>
        <DialogDescription>
          {lancamento.descricao} · {lancamento.valorFormatado}
        </DialogDescription>
      </DialogHeader>
      <Campo rotulo="Método" htmlFor="pag-metodo">
        <Select value={metodo} onValueChange={(v) => setMetodo(v as MetodoPagamento)}>
          <SelectTrigger id="pag-metodo" className="w-full">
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
      <Campo rotulo="Data" htmlFor="pag-data" ajuda="Hoje registra com a hora atual">
        <Input id="pag-data" type="date" max={hoje} value={data} onChange={(e) => setData(e.target.value)} />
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
          {salvando ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
          Confirmar
        </Button>
      </DialogFooter>
    </form>
  );
}

// =============================================================================
// Excluir / cancelar
// =============================================================================

function RemoverDialog({ lancamento, onFechar, onRemovido }: { lancamento: Lancamento | null; onFechar: () => void; onRemovido: () => void }) {
  const [processando, setProcessando] = useState(false);

  async function confirmar() {
    if (!lancamento) return;
    setProcessando(true);
    try {
      const resposta = await api.delete<RemocaoLancamentoResponse>(`/financeiro/${lancamento.id}`);
      if (resposta.acao === "REMOVIDO") toast.success("Lançamento excluído");
      else {
        const reabertos = resposta.itensComissaoReabertos + resposta.descontosComissaoReabertos;
        toast.success(`Lançamento cancelado${reabertos > 0 ? ` · ${reabertos} item(ns) de comissão voltaram a ficar pendentes` : ""}`);
      }
      onRemovido();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  const remover = lancamento ? seraRemovido(lancamento) : false;
  return (
    <Dialog open={lancamento !== null} onOpenChange={(v) => !v && onFechar()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{remover ? "Excluir lançamento?" : "Cancelar lançamento?"}</DialogTitle>
          <DialogDescription>
            {lancamento?.descricao} · {lancamento?.valorFormatado}.{" "}
            {remover ? "O lançamento manual pendente será apagado." : "Ele será cancelado (não apagado) para manter a auditoria do caixa e da origem."}
            {lancamento?.origem === "COMISSAO" ? " As comissões pagas por este lançamento voltam a ficar pendentes." : ""}
          </DialogDescription>
        </DialogHeader>
        {lancamento ? (
          <Badge variant="outline" className="w-fit">
            {ORIGEM_LANCAMENTO_LABEL[lancamento.origem]}
          </Badge>
        ) : null}
        <DialogFooter>
          <Button variant="outline" onClick={onFechar}>
            Voltar
          </Button>
          <Button variant="destructive" onClick={confirmar} disabled={processando}>
            {remover ? "Excluir" : "Cancelar lançamento"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
