"use client";

import { useMemo, useState } from "react";
import { BadgePercent, CheckCircle2, Loader2, Minus, Package, Plus, Scissors, Search, ShoppingCart, Ticket, Trash2, X } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ClienteBusca, type ClienteSelecionado } from "@/components/shared/ClienteBusca";
import { Carregando, PageHeader, Vazio } from "@/components/shared/feedback";
import { MoneyInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useProfissionais, useServicos } from "@/hooks/useCatalogo";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { METODO_LABEL } from "@/lib/constants";
import { duracaoTexto, formatBp } from "@/lib/formatters";
import type {
  ComissoesResumoResponse,
  ItemVendaInput,
  MetodoPagamento,
  Paginado,
  Produto,
  ResultadoValidacaoCupom,
  Servico,
  VendaCriadaResponse,
} from "@/types/api";

interface ItemCarrinho {
  chave: string;
  tipo: "PRODUTO" | "SERVICO";
  refId: string;
  nome: string;
  precoUnitarioCentavos: number;
  quantidade: number;
  descontoCentavos: number;
  profissionalId: string | null;
  estoqueDisponivel: number | null;
  brindeDoCupom: boolean;
}

interface LinhaPagamento {
  chave: string;
  metodo: MetodoPagamento;
  valorCentavos: number | null;
  pendente: boolean;
  dataVencimento: string;
}

let sequencia = 0;
const novaChave = () => `k${++sequencia}`;
const SEM_PROFISSIONAL = "nenhum";

export default function PdvPage() {
  const { empresa, regional, fmt, usuario, temPapel } = useEmpresa();
  const metodos = empresa.regional.metodosPagamento;

  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 300);
  const [itens, setItens] = useState<ItemCarrinho[]>([]);
  const [cliente, setCliente] = useState<ClienteSelecionado | null>(null);
  const [codigoCupom, setCodigoCupom] = useState("");
  const [cupom, setCupom] = useState<ResultadoValidacaoCupom | null>(null);
  const [validandoCupom, setValidandoCupom] = useState(false);
  const [pagamentos, setPagamentos] = useState<LinhaPagamento[]>([
    { chave: novaChave(), metodo: metodos[0] ?? "DINHEIRO", valorCentavos: null, pendente: false, dataVencimento: "" },
  ]);
  const [observacoes, setObservacoes] = useState("");
  const [finalizando, setFinalizando] = useState(false);
  const [erroVenda, setErroVenda] = useState<string | null>(null);
  const [vendaConcluida, setVendaConcluida] = useState<VendaCriadaResponse | null>(null);

  const servicos = useServicos();
  const profissionais = useProfissionais(servicos.data);
  const profissionalPadrao = usuario.papel === "PROFISSIONAL" ? usuario.id : null;

  const produtos = useApiQuery<Produto[]>(`pdv-produtos-${termo}`, async (signal) => {
    const r = await api.get<Paginado<Produto>>("/produtos", { query: { busca: termo || undefined, porPagina: 50, ativo: "true" }, signal });
    return r.dados;
  });

  const podeVerComissoes = temPapel("DONO", "GERENTE", "PROFISSIONAL");
  const hoje = fmt.hoje();
  const comissoesDia = useApiQuery<ComissoesResumoResponse>(podeVerComissoes ? `comissoes-dia-${hoje}-${vendaConcluida?.venda.id ?? ""}` : null, (signal) =>
    api.get("/comissoes/resumo", { query: { dataInicio: hoje, dataFim: hoje }, signal }),
  );

  const servicosFiltrados = useMemo(() => {
    const t = termo.toLowerCase();
    return (servicos.data ?? []).filter((s) => !t || s.nome.toLowerCase().includes(t) || (s.categoria ?? "").toLowerCase().includes(t));
  }, [servicos.data, termo]);

  // ---------------------------------------------------------------------------
  // Totais (estimativa; a API recalcula e é a fonte da verdade)
  // ---------------------------------------------------------------------------
  const subtotal = itens.reduce((s, i) => s + i.precoUnitarioCentavos * i.quantidade, 0);
  const descontosItens = itens.reduce((s, i) => s + Math.min(i.descontoCentavos, i.precoUnitarioCentavos * i.quantidade), 0);
  const descontoCupom = cupom?.valido ? (cupom.descontoCalculadoCentavos ?? 0) : 0;
  const total = Math.max(0, subtotal - descontosItens - descontoCupom);
  const pago = pagamentos.reduce((s, p) => s + (p.valorCentavos ?? 0), 0);
  const restante = total - pago;

  function invalidarCupom() {
    if (cupom) setCupom(null);
  }

  function adicionarServico(servico: Servico) {
    setItens((atual) => [
      ...atual,
      {
        chave: novaChave(),
        tipo: "SERVICO",
        refId: servico.id,
        nome: servico.nome,
        precoUnitarioCentavos: servico.precoCentavos,
        quantidade: 1,
        descontoCentavos: 0,
        profissionalId: profissionalPadrao,
        estoqueDisponivel: null,
        brindeDoCupom: false,
      },
    ]);
    invalidarCupom();
  }

  function adicionarProduto(produto: Produto) {
    setItens((atual) => {
      const existente = atual.find((i) => i.tipo === "PRODUTO" && i.refId === produto.id && !i.brindeDoCupom);
      if (existente) {
        if (existente.quantidade >= produto.estoqueAtual) {
          toast.warning(`Estoque disponível de ${produto.nome}: ${produto.estoqueAtual}`);
          return atual;
        }
        return atual.map((i) => (i.chave === existente.chave ? { ...i, quantidade: i.quantidade + 1 } : i));
      }
      return [
        ...atual,
        {
          chave: novaChave(),
          tipo: "PRODUTO",
          refId: produto.id,
          nome: produto.nome,
          precoUnitarioCentavos: produto.precoVendaCentavos,
          quantidade: 1,
          descontoCentavos: 0,
          profissionalId: profissionalPadrao,
          estoqueDisponivel: produto.estoqueAtual,
          brindeDoCupom: false,
        },
      ];
    });
    invalidarCupom();
  }

  function atualizarItem(chave: string, mudanca: Partial<ItemCarrinho>) {
    setItens((atual) => atual.map((i) => (i.chave === chave ? { ...i, ...mudanca } : i)));
    if ("quantidade" in mudanca || "descontoCentavos" in mudanca) invalidarCupom();
  }

  async function validarCupom() {
    if (codigoCupom.trim().length < 3) {
      toast.error("Informe o código do cupom");
      return;
    }
    setValidandoCupom(true);
    try {
      const resultado = await api.post<ResultadoValidacaoCupom>("/cupons/validar", {
        codigo: codigoCupom.trim(),
        clienteId: cliente?.id,
        valorCompraCentavos: Math.max(0, subtotal - descontosItens),
        servicoIds: itens.filter((i) => i.tipo === "SERVICO").map((i) => i.refId),
      });
      setCupom(resultado);
      if (resultado.valido) toast.success(resultado.mensagem);
      else toast.error(resultado.mensagem);
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setValidandoCupom(false);
    }
  }

  function preencherRestante(chave: string) {
    const outros = pagamentos.filter((p) => p.chave !== chave).reduce((s, p) => s + (p.valorCentavos ?? 0), 0);
    setPagamentos((atual) => atual.map((p) => (p.chave === chave ? { ...p, valorCentavos: Math.max(0, total - outros) } : p)));
  }

  function limpar() {
    setItens([]);
    setCliente(null);
    setCodigoCupom("");
    setCupom(null);
    setPagamentos([{ chave: novaChave(), metodo: metodos[0] ?? "DINHEIRO", valorCentavos: null, pendente: false, dataVencimento: "" }]);
    setObservacoes("");
    setErroVenda(null);
  }

  async function finalizar() {
    setErroVenda(null);
    if (itens.length === 0) {
      setErroVenda("Adicione ao menos um item.");
      return;
    }
    if (codigoCupom.trim() && !cupom?.valido) {
      setErroVenda("Valide o cupom antes de finalizar (ou remova o código).");
      return;
    }
    const pagamentosValidos = pagamentos.filter((p) => (p.valorCentavos ?? 0) > 0);
    if (total > 0 && pagamentosValidos.length === 0) {
      setErroVenda("Informe ao menos um pagamento.");
      return;
    }
    if (pagamentosValidos.some((p) => p.pendente && !p.dataVencimento)) {
      setErroVenda("Informe o vencimento dos pagamentos a prazo.");
      return;
    }

    const payloadItens: ItemVendaInput[] = itens.map((i) =>
      i.tipo === "PRODUTO"
        ? {
            tipo: "PRODUTO",
            produtoId: i.refId,
            quantidade: i.quantidade,
            descontoCentavos: i.descontoCentavos,
            profissionalId: i.profissionalId ?? undefined,
            brindeDoCupom: i.brindeDoCupom || undefined,
          }
        : {
            tipo: "SERVICO",
            servicoId: i.refId,
            quantidade: i.quantidade,
            descontoCentavos: i.descontoCentavos,
            profissionalId: i.profissionalId ?? undefined,
          },
    );

    setFinalizando(true);
    try {
      const resposta = await api.post<VendaCriadaResponse>("/vendas", {
        clienteId: cliente?.id,
        cupomCodigo: cupom?.valido ? codigoCupom.trim() : undefined,
        itens: payloadItens,
        pagamentos: pagamentosValidos.map((p) => ({
          metodo: p.metodo,
          valorCentavos: p.valorCentavos,
          pendente: p.pendente || undefined,
          dataVencimento: p.pendente ? p.dataVencimento : undefined,
        })),
        observacoes: observacoes.trim() || undefined,
      });
      setVendaConcluida(resposta);
      limpar();
      produtos.reload();
    } catch (falha) {
      setErroVenda(falha instanceof ApiError ? falha.descricao : mensagemDeErro(falha));
    } finally {
      setFinalizando(false);
    }
  }

  const temBrinde = cupom?.valido && cupom.cupom?.tipoRecompensa === "BRINDE";

  return (
    <>
      <PageHeader titulo="PDV" descricao={`Venda de produtos e serviços · ${regional.nome} (${empresa.moeda})`} />

      <div className="grid gap-6 xl:grid-cols-5">
        {/* Catálogo */}
        <Card className="xl:col-span-2">
          <CardHeader>
            <CardTitle>Catálogo</CardTitle>
            <div className="relative">
              <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input className="pl-8" placeholder="Buscar por nome, SKU ou código de barras" value={busca} onChange={(e) => setBusca(e.target.value)} />
            </div>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="servicos">
              <TabsList className="w-full">
                <TabsTrigger value="servicos">
                  <Scissors /> Serviços
                </TabsTrigger>
                <TabsTrigger value="produtos">
                  <Package /> Produtos
                </TabsTrigger>
              </TabsList>
              <TabsContent value="servicos" className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto">
                {servicos.loading && !servicos.data ? <Carregando /> : null}
                {servicosFiltrados.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => adicionarServico(s)}
                    className="flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/50"
                  >
                    <span>
                      <span className="block font-medium">{s.nome}</span>
                      <span className="text-xs text-muted-foreground">
                        {duracaoTexto(s.duracaoMinutos)}
                        {s.comissaoBp !== null ? ` · comissão ${formatBp(s.comissaoBp, empresa.idioma)}` : ""}
                      </span>
                    </span>
                    <span className="font-semibold tabular-nums">{s.precoFormatado}</span>
                  </button>
                ))}
                {servicos.data && servicosFiltrados.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nenhum serviço.</p> : null}
              </TabsContent>
              <TabsContent value="produtos" className="mt-3 max-h-[28rem] space-y-2 overflow-y-auto">
                {produtos.loading && !produtos.data ? <Carregando /> : null}
                {(produtos.data ?? []).map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    disabled={p.estoqueAtual <= 0}
                    onClick={() => adicionarProduto(p)}
                    className="flex w-full items-center justify-between rounded-lg border p-3 text-left transition-colors hover:border-primary/50 hover:bg-muted/50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <span>
                      <span className="block font-medium">{p.nome}</span>
                      <span className="text-xs text-muted-foreground">
                        {p.sku ? `${p.sku} · ` : ""}
                        {p.estoqueAtual <= 0 ? "sem estoque" : `${p.estoqueAtual} ${p.unidade} em estoque`}
                      </span>
                    </span>
                    <span className="flex flex-col items-end">
                      <span className="font-semibold tabular-nums">{p.precoVendaFormatado}</span>
                      {p.estoqueBaixo && p.estoqueAtual > 0 ? (
                        <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
                          estoque baixo
                        </Badge>
                      ) : null}
                    </span>
                  </button>
                ))}
                {produtos.data && produtos.data.length === 0 ? <p className="py-6 text-center text-sm text-muted-foreground">Nenhum produto.</p> : null}
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>

        {/* Carrinho */}
        <div className="space-y-6 xl:col-span-3">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle className="flex items-center gap-2">
                <ShoppingCart className="size-5" /> Venda
              </CardTitle>
              {itens.length > 0 ? (
                <Button variant="ghost" size="sm" onClick={limpar}>
                  <X /> Limpar
                </Button>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="space-y-1.5">
                <p className="text-sm font-medium">Cliente (opcional — necessário para fidelidade e cupons de cliente)</p>
                <ClienteBusca
                  valor={cliente}
                  onChange={(c) => {
                    setCliente(c);
                    invalidarCupom();
                  }}
                />
              </div>

              {itens.length === 0 ? (
                <Vazio titulo="Carrinho vazio" descricao="Toque em um serviço ou produto do catálogo para adicionar." />
              ) : (
                <div className="space-y-3">
                  {itens.map((item) => (
                    <div key={item.chave} className="space-y-2 rounded-lg border p-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="flex items-center gap-2 font-medium">
                            {item.tipo === "SERVICO" ? <Scissors className="size-4 text-muted-foreground" /> : <Package className="size-4 text-muted-foreground" />}
                            {item.nome}
                            {item.brindeDoCupom ? <Badge>Brinde do cupom</Badge> : null}
                          </p>
                          <p className="text-xs text-muted-foreground">{fmt.moeda(item.precoUnitarioCentavos)} / un.</p>
                        </div>
                        <div className="flex items-center gap-2">
                          <p className="font-semibold tabular-nums">{fmt.moeda(Math.max(0, item.precoUnitarioCentavos * item.quantidade - item.descontoCentavos))}</p>
                          <Button variant="ghost" size="icon-sm" aria-label="Remover item" onClick={() => setItens((a) => a.filter((i) => i.chave !== item.chave))}>
                            <Trash2 />
                          </Button>
                        </div>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-3">
                        <div className="flex items-center gap-1">
                          <Button variant="outline" size="icon-sm" aria-label="Diminuir" disabled={item.quantidade <= 1} onClick={() => atualizarItem(item.chave, { quantidade: item.quantidade - 1 })}>
                            <Minus />
                          </Button>
                          <span className="w-10 text-center tabular-nums">{item.quantidade}</span>
                          <Button
                            variant="outline"
                            size="icon-sm"
                            aria-label="Aumentar"
                            disabled={item.estoqueDisponivel !== null && item.quantidade >= item.estoqueDisponivel}
                            onClick={() => atualizarItem(item.chave, { quantidade: item.quantidade + 1 })}
                          >
                            <Plus />
                          </Button>
                        </div>
                        <MoneyInput
                          simbolo={regional.simboloMoeda}
                          valor={item.descontoCentavos || null}
                          onChange={(c) => atualizarItem(item.chave, { descontoCentavos: c ?? 0 })}
                          placeholder="Desconto"
                          aria-label="Desconto do item"
                        />
                        <Select value={item.profissionalId ?? SEM_PROFISSIONAL} onValueChange={(v) => atualizarItem(item.chave, { profissionalId: v === SEM_PROFISSIONAL ? null : v })}>
                          <SelectTrigger className="w-full" aria-label="Profissional (comissão)">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value={SEM_PROFISSIONAL}>Sem comissão</SelectItem>
                            {(profissionais.data ?? []).map((p) => (
                              <SelectItem key={p.id} value={p.id}>
                                {p.nome}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                      {temBrinde && item.tipo === "PRODUTO" ? (
                        <label className="flex items-center gap-2 text-xs">
                          <Checkbox
                            checked={item.brindeDoCupom}
                            onCheckedChange={(v) => setItens((a) => a.map((i) => ({ ...i, brindeDoCupom: i.chave === item.chave ? v === true : false })))}
                          />
                          Usar este produto como brinde do cupom
                        </label>
                      ) : null}
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <Ticket className="size-4" /> Cupom
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex gap-2">
                  <Input
                    placeholder="JRV-XXXX-XXXX"
                    value={codigoCupom}
                    onChange={(e) => {
                      setCodigoCupom(e.target.value.toUpperCase());
                      setCupom(null);
                    }}
                    className="font-mono uppercase"
                  />
                  <Button variant="outline" onClick={validarCupom} disabled={validandoCupom || itens.length === 0}>
                    {validandoCupom ? <Loader2 className="animate-spin" /> : <BadgePercent />}
                    Validar
                  </Button>
                </div>
                {cupom ? (
                  <Alert variant={cupom.valido ? "default" : "destructive"}>
                    <AlertDescription>
                      <p className="font-medium">{cupom.valido ? cupom.cupom?.descricaoRecompensa : cupom.mensagem}</p>
                      {cupom.valido && cupom.descontoCalculadoCentavos ? <p>Desconto estimado: {fmt.moeda(cupom.descontoCalculadoCentavos)}</p> : null}
                      {cupom.valido && cupom.cupom?.tipoRecompensa === "BRINDE" ? <p>Marque o produto entregue como brinde no carrinho.</p> : null}
                      {cupom.valido && cupom.cupom?.cliente ? <p className="text-xs">Cupom de {cupom.cupom.cliente.nome}</p> : null}
                    </AlertDescription>
                  </Alert>
                ) : (
                  <p className="text-xs text-muted-foreground">O cupom é validado com o cliente e os itens atuais; altere o carrinho e valide novamente.</p>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader>
                <CardTitle className="text-base">Pagamentos</CardTitle>
                <CardDescription>Métodos disponíveis em {regional.nome}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {pagamentos.map((p) => (
                  <div key={p.chave} className="space-y-2 rounded-lg border p-2">
                    <div className="flex gap-2">
                      <Select value={p.metodo} onValueChange={(v) => setPagamentos((a) => a.map((x) => (x.chave === p.chave ? { ...x, metodo: v as MetodoPagamento } : x)))}>
                        <SelectTrigger className="w-40 shrink-0">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {metodos.map((m) => (
                            <SelectItem key={m} value={m}>
                              {METODO_LABEL[m]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <MoneyInput
                        simbolo={regional.simboloMoeda}
                        valor={p.valorCentavos}
                        onChange={(c) => setPagamentos((a) => a.map((x) => (x.chave === p.chave ? { ...x, valorCentavos: c } : x)))}
                        aria-label="Valor"
                        className="flex-1"
                      />
                      {pagamentos.length > 1 ? (
                        <Button variant="ghost" size="icon" aria-label="Remover pagamento" onClick={() => setPagamentos((a) => a.filter((x) => x.chave !== p.chave))}>
                          <X />
                        </Button>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 text-xs">
                      <Button variant="link" size="xs" className="px-0" onClick={() => preencherRestante(p.chave)}>
                        Preencher restante
                      </Button>
                      <label className="flex items-center gap-1.5">
                        <Checkbox checked={p.pendente} onCheckedChange={(v) => setPagamentos((a) => a.map((x) => (x.chave === p.chave ? { ...x, pendente: v === true } : x)))} />
                        A prazo
                      </label>
                      {p.pendente ? (
                        <Input
                          type="date"
                          className="h-7 w-36"
                          min={hoje}
                          value={p.dataVencimento}
                          onChange={(e) => setPagamentos((a) => a.map((x) => (x.chave === p.chave ? { ...x, dataVencimento: e.target.value } : x)))}
                        />
                      ) : null}
                    </div>
                  </div>
                ))}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={pagamentos.length >= 10}
                  onClick={() =>
                    setPagamentos((a) => [...a, { chave: novaChave(), metodo: metodos[1] ?? metodos[0] ?? "DINHEIRO", valorCentavos: Math.max(0, restante) || null, pendente: false, dataVencimento: "" }])
                  }
                >
                  <Plus /> Dividir pagamento
                </Button>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardContent className="space-y-3">
              <dl className="grid gap-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="tabular-nums">{fmt.moeda(subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Descontos nos itens</dt>
                  <dd className="tabular-nums">− {fmt.moeda(descontosItens)}</dd>
                </div>
                {descontoCupom > 0 ? (
                  <div className="flex justify-between">
                    <dt className="text-muted-foreground">Cupom</dt>
                    <dd className="tabular-nums">− {fmt.moeda(descontoCupom)}</dd>
                  </div>
                ) : null}
                <Separator className="my-1" />
                <div className="flex justify-between text-lg font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular-nums">{fmt.moeda(total)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Pagamentos</dt>
                  <dd className="tabular-nums">{fmt.moeda(pago)}</dd>
                </div>
                <div className={restante === 0 ? "flex justify-between text-emerald-700" : "flex justify-between text-amber-700"}>
                  <dt>{restante >= 0 ? "Restante" : "Excedente"}</dt>
                  <dd className="tabular-nums">{fmt.moeda(Math.abs(restante))}</dd>
                </div>
              </dl>
              <Input placeholder="Observações da venda (opcional)" value={observacoes} onChange={(e) => setObservacoes(e.target.value)} maxLength={2000} />
              {erroVenda ? (
                <Alert variant="destructive">
                  <AlertDescription>{erroVenda}</AlertDescription>
                </Alert>
              ) : null}
              <Button size="lg" className="w-full" onClick={finalizar} disabled={finalizando || itens.length === 0}>
                {finalizando ? <Loader2 className="animate-spin" /> : <CheckCircle2 />}
                Finalizar venda · {fmt.moeda(total)}
              </Button>
              <p className="text-xs text-muted-foreground">Os valores são conferidos pela API: a soma dos pagamentos precisa ser igual ao total final da venda.</p>
            </CardContent>
          </Card>

          {podeVerComissoes ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Comissões de hoje</CardTitle>
                <CardDescription>
                  {usuario.papel === "PROFISSIONAL" ? "Suas comissões em vendas concluídas hoje" : "Por profissional, em vendas concluídas hoje"}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {comissoesDia.loading && !comissoesDia.data ? (
                  <Carregando />
                ) : (comissoesDia.data?.profissionais.length ?? 0) === 0 ? (
                  <p className="text-sm text-muted-foreground">Nenhuma comissão hoje.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Profissional</TableHead>
                        <TableHead className="text-right">Vendido</TableHead>
                        <TableHead className="text-right">Comissão</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {comissoesDia.data?.profissionais.map((p) => (
                        <TableRow key={p.profissional.id}>
                          <TableCell>{p.profissional.nome}</TableCell>
                          <TableCell className="text-right tabular-nums">{p.totalVendidoFormatado}</TableCell>
                          <TableCell className="text-right font-medium tabular-nums">{p.totalComissaoFormatado}</TableCell>
                        </TableRow>
                      ))}
                      <TableRow>
                        <TableCell className="font-medium">Total</TableCell>
                        <TableCell className="text-right tabular-nums">{comissoesDia.data?.totais.vendidoFormatado}</TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{comissoesDia.data?.totais.comissaoFormatado}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          ) : null}
        </div>
      </div>

      <Dialog open={vendaConcluida !== null} onOpenChange={(v) => !v && setVendaConcluida(null)}>
        <DialogContent className="sm:max-w-lg">
          {vendaConcluida ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <CheckCircle2 className="size-5 text-emerald-600" /> Venda #{vendaConcluida.venda.numero} concluída
                </DialogTitle>
                <DialogDescription>
                  Total {vendaConcluida.venda.totalFormatado}
                  {vendaConcluida.venda.cliente ? ` · ${vendaConcluida.venda.cliente.nome}` : ""}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 text-sm">
                {vendaConcluida.cupomAplicado ? (
                  <p>
                    Cupom <span className="font-mono">{vendaConcluida.cupomAplicado.codigo}</span> aplicado: − {vendaConcluida.cupomAplicado.descontoFormatado}
                  </p>
                ) : null}
                <div>
                  <p className="mb-1 font-medium">Resumo de comissões</p>
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Item</TableHead>
                        <TableHead>Profissional</TableHead>
                        <TableHead className="text-right">Comissão</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {vendaConcluida.venda.itens.map((i) => (
                        <TableRow key={i.id}>
                          <TableCell>
                            {i.quantidade}× {i.descricao}
                          </TableCell>
                          <TableCell>{i.profissional?.nome ?? "—"}</TableCell>
                          <TableCell className="text-right tabular-nums">
                            {fmt.moeda(i.comissaoCentavos)}
                            <span className="block text-xs text-muted-foreground">{formatBp(i.comissaoBp, empresa.idioma)}</span>
                          </TableCell>
                        </TableRow>
                      ))}
                      <TableRow>
                        <TableCell colSpan={2} className="font-medium">
                          Total de comissões
                        </TableCell>
                        <TableCell className="text-right font-semibold tabular-nums">{fmt.moeda(vendaConcluida.venda.comissaoTotalCentavos)}</TableCell>
                      </TableRow>
                    </TableBody>
                  </Table>
                </div>
                <div>
                  <p className="mb-1 font-medium">Pagamentos</p>
                  <ul className="space-y-1">
                    {vendaConcluida.venda.pagamentos.map((p) => (
                      <li key={p.lancamentoId} className="flex justify-between">
                        <span>
                          {p.metodo ? METODO_LABEL[p.metodo] : "—"} {p.status === "PENDENTE" ? `(a receber em ${p.dataVencimento.split("-").reverse().join("/")})` : ""}
                        </span>
                        <span className="tabular-nums">{p.valorFormatado}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                {vendaConcluida.fidelidade ? (
                  <Alert>
                    <AlertDescription>
                      {vendaConcluida.fidelidade.cupomGerado ? (
                        <p>
                          🎁 Cliente ganhou o cupom <span className="font-mono font-semibold">{vendaConcluida.fidelidade.cupomGerado.codigo}</span>:{" "}
                          {vendaConcluida.fidelidade.cupomGerado.descricaoRecompensa}
                          {vendaConcluida.fidelidade.notificacaoWhatsappLogId ? " (aviso enviado por WhatsApp)" : ""}
                        </p>
                      ) : vendaConcluida.fidelidade.progressoAtual.visitasNecessarias ? (
                        <p>
                          Fidelidade: {vendaConcluida.fidelidade.progressoAtual.visitasCicloAtual}/{vendaConcluida.fidelidade.progressoAtual.visitasNecessarias} visitas
                          {vendaConcluida.fidelidade.progressoAtual.visitasRestantes ? ` · faltam ${vendaConcluida.fidelidade.progressoAtual.visitasRestantes}` : ""}
                        </p>
                      ) : (
                        <p>Visita registrada.</p>
                      )}
                    </AlertDescription>
                  </Alert>
                ) : null}
              </div>
              <DialogFooter>
                <Button onClick={() => setVendaConcluida(null)}>Nova venda</Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}
