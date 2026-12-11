"use client";

import { useState } from "react";
import { AlertTriangle, ArrowDownToLine, Boxes, ClipboardList, Loader2, MoreHorizontal, PackageMinus, Pencil, Plus, Power, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { Campo, Carregando, ErroCarga, PageHeader, Paginacao, Vazio } from "@/components/shared/feedback";
import { InteiroInput, MoneyInput, PercentualInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { MOVIMENTACAO_LABEL } from "@/lib/constants";
import { formatBp } from "@/lib/formatters";
import type { Movimentacao, Paginado, Produto, ResultadoRemocao, TipoMovimentacaoEstoque } from "@/types/api";

type TipoMovimentacaoManual = Exclude<TipoMovimentacaoEstoque, "SAIDA">;

const COR_MOVIMENTACAO: Record<TipoMovimentacaoEstoque, string> = {
  ENTRADA: "border-emerald-200 bg-emerald-50 text-emerald-800",
  SAIDA: "border-sky-200 bg-sky-50 text-sky-800",
  AJUSTE: "border-violet-200 bg-violet-50 text-violet-800",
  PERDA: "border-rose-200 bg-rose-50 text-rose-800",
};

export default function EstoquePage() {
  const { temPapel } = useEmpresa();
  const gestao = temPapel("DONO", "GERENTE");
  const [versao, setVersao] = useState(0);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Produto | null>(null);
  const [movimentando, setMovimentando] = useState<{ produto: Produto; tipo: TipoMovimentacaoManual } | null>(null);
  const [historico, setHistorico] = useState<Produto | null>(null);

  const recarregar = () => setVersao((v) => v + 1);
  const acoes: AcoesProduto | null = gestao
    ? {
        editar: (p) => {
          setEditando(p);
          setFormAberto(true);
        },
        movimentar: (produto, tipo) => setMovimentando({ produto, tipo }),
        historico: setHistorico,
        recarregar,
      }
    : null;

  return (
    <>
      <PageHeader
        titulo="Estoque"
        descricao={gestao ? "Produtos, alertas de estoque baixo e movimentações" : "Consulta de produtos e saldos (somente leitura)"}
        acoes={
          gestao ? (
            <Button
              onClick={() => {
                setEditando(null);
                setFormAberto(true);
              }}
            >
              <Plus /> Novo produto
            </Button>
          ) : null
        }
      />

      <AlertaEstoqueBaixo versao={versao} />

      <Tabs defaultValue="produtos">
        <TabsList className="mb-4">
          <TabsTrigger value="produtos">
            <Boxes /> Produtos
          </TabsTrigger>
          <TabsTrigger value="baixo">
            <AlertTriangle /> Estoque baixo
          </TabsTrigger>
        </TabsList>
        <TabsContent value="produtos">
          <ListaProdutos versao={versao} acoes={acoes} />
        </TabsContent>
        <TabsContent value="baixo">
          <ListaEstoqueBaixo versao={versao} acoes={acoes} />
        </TabsContent>
      </Tabs>

      <Dialog open={formAberto} onOpenChange={setFormAberto}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          {formAberto ? (
            <ProdutoForm
              key={editando?.id ?? "novo"}
              produto={editando}
              onCancelar={() => setFormAberto(false)}
              onSalvo={() => {
                setFormAberto(false);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={movimentando !== null} onOpenChange={(v) => !v && setMovimentando(null)}>
        <DialogContent className="sm:max-w-md">
          {movimentando ? (
            <MovimentacaoForm
              key={`${movimentando.produto.id}-${movimentando.tipo}`}
              produto={movimentando.produto}
              tipoInicial={movimentando.tipo}
              onCancelar={() => setMovimentando(null)}
              onSalvo={() => {
                setMovimentando(null);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <HistoricoMovimentacoes produto={historico} versao={versao} onOpenChange={(v) => !v && setHistorico(null)} />
    </>
  );
}

interface AcoesProduto {
  editar: (produto: Produto) => void;
  movimentar: (produto: Produto, tipo: TipoMovimentacaoManual) => void;
  historico: (produto: Produto) => void;
  recarregar: () => void;
}

// =============================================================================
// Alerta e lista de estoque baixo
// =============================================================================

function AlertaEstoqueBaixo({ versao }: { versao: number }) {
  const baixo = useApiQuery<Paginado<Produto>>(`estoque-baixo-alerta-${versao}`, (signal) => api.get("/produtos/estoque-baixo", { query: { porPagina: 5 }, signal }));
  const total = baixo.data?.paginacao.total ?? 0;
  if (total === 0) return null;
  return (
    <Alert className="mb-4 border-amber-300 bg-amber-50 text-amber-900">
      <AlertTriangle />
      <AlertTitle>
        {total} produto(s) com estoque no mínimo ou abaixo
      </AlertTitle>
      <AlertDescription className="text-amber-900/80">
        {baixo.data?.dados.map((p) => `${p.nome} (${p.estoqueAtual}/${p.estoqueMinimo})`).join(" · ")}
        {total > 5 ? " ..." : ""}
      </AlertDescription>
    </Alert>
  );
}

function ListaEstoqueBaixo({ versao, acoes }: { versao: number; acoes: AcoesProduto | null }) {
  const [pagina, setPagina] = useState(1);
  const lista = useApiQuery<Paginado<Produto>>(`estoque-baixo-${versao}-${pagina}`, (signal) => api.get("/produtos/estoque-baixo", { query: { pagina, porPagina: 20 }, signal }));
  return (
    <Card>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum produto com estoque baixo" descricao="Todos os saldos estão acima do mínimo." /> : null}
        {lista.data && lista.data.dados.length > 0 ? <TabelaProdutos produtos={lista.data.dados} acoes={acoes} /> : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </CardContent>
    </Card>
  );
}

// =============================================================================
// Lista de produtos
// =============================================================================

function ListaProdutos({ versao, acoes }: { versao: number; acoes: AcoesProduto | null }) {
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 350);
  const [ativo, setAtivo] = useState<"true" | "false" | "todos">("true");
  const [ordenarPor, setOrdenarPor] = useState<"nome" | "estoqueAtual" | "precoVendaCentavos" | "createdAt">("nome");
  const [pagina, setPagina] = useState(1);

  const lista = useApiQuery<Paginado<Produto>>(`produtos-${termo}-${ativo}-${ordenarPor}-${pagina}-${versao}`, (signal) =>
    api.get("/produtos", {
      query: { busca: termo || undefined, ativo, ordenarPor, ordem: ordenarPor === "createdAt" ? "desc" : "asc", pagina, porPagina: 20 },
      signal,
    }),
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Nome, SKU ou código de barras"
            value={busca}
            onChange={(e) => {
              setBusca(e.target.value);
              setPagina(1);
            }}
          />
        </div>
        <Select
          value={ativo}
          onValueChange={(v) => {
            setAtivo(v as typeof ativo);
            setPagina(1);
          }}
        >
          <SelectTrigger className="w-full md:w-36">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="true">Ativos</SelectItem>
            <SelectItem value="false">Inativos</SelectItem>
            <SelectItem value="todos">Todos</SelectItem>
          </SelectContent>
        </Select>
        <Select value={ordenarPor} onValueChange={(v) => setOrdenarPor(v as typeof ordenarPor)}>
          <SelectTrigger className="w-full md:w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nome">Nome</SelectItem>
            <SelectItem value="estoqueAtual">Menor estoque</SelectItem>
            <SelectItem value="precoVendaCentavos">Menor preço</SelectItem>
            <SelectItem value="createdAt">Mais recentes</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum produto encontrado" /> : null}
        {lista.data && lista.data.dados.length > 0 ? <TabelaProdutos produtos={lista.data.dados} acoes={acoes} /> : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </CardContent>
    </Card>
  );
}

function TabelaProdutos({ produtos, acoes }: { produtos: Produto[]; acoes: AcoesProduto | null }) {
  const { empresa } = useEmpresa();
  const [removendo, setRemovendo] = useState<Produto | null>(null);
  const [processando, setProcessando] = useState(false);

  async function alternarAtivo(produto: Produto) {
    try {
      await api.patch(`/produtos/${produto.id}`, { ativo: !produto.ativo });
      toast.success(produto.ativo ? "Produto desativado" : "Produto reativado");
      acoes?.recarregar();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    }
  }

  async function remover() {
    if (!removendo) return;
    setProcessando(true);
    try {
      const resposta = await api.delete<ResultadoRemocao<"produto", Produto> | null>(`/produtos/${removendo.id}`);
      toast.success(resposta && !resposta.removido ? "O produto tem histórico e foi desativado" : "Produto removido");
      setRemovendo(null);
      acoes?.recarregar();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  return (
    <div className="overflow-x-auto">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Produto</TableHead>
            <TableHead className="text-right">Preço</TableHead>
            <TableHead className="hidden text-right md:table-cell">Custo / margem</TableHead>
            <TableHead className="text-right">Estoque</TableHead>
            {acoes ? <TableHead className="w-12" /> : null}
          </TableRow>
        </TableHeader>
        <TableBody>
          {produtos.map((p) => (
            <TableRow key={p.id} className={p.ativo ? undefined : "opacity-60"}>
              <TableCell>
                <p className="font-medium">{p.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {[p.categoria, p.sku ? `SKU ${p.sku}` : null, p.codigoBarras].filter(Boolean).join(" · ") || "—"}
                </p>
                {!p.ativo ? <Badge variant="secondary">Inativo</Badge> : null}
              </TableCell>
              <TableCell className="text-right tabular-nums">{p.precoVendaFormatado}</TableCell>
              <TableCell className="hidden text-right tabular-nums md:table-cell">
                {p.precoCustoFormatado}
                <span className="block text-xs text-muted-foreground">{p.margemBp !== null ? `margem ${formatBp(p.margemBp, empresa.idioma)}` : "—"}</span>
              </TableCell>
              <TableCell className="text-right">
                <span className={p.estoqueBaixo ? "font-semibold text-amber-700 tabular-nums" : "tabular-nums"}>
                  {p.estoqueAtual} {p.unidade}
                </span>
                <span className="block text-xs text-muted-foreground">mín. {p.estoqueMinimo}</span>
                {p.estoqueBaixo ? (
                  <Badge variant="outline" className="border-amber-200 bg-amber-50 text-amber-800">
                    {p.estoqueAtual <= 0 ? "Sem estoque" : "Baixo"}
                  </Badge>
                ) : null}
              </TableCell>
              {acoes ? (
                <TableCell>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label="Ações">
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => acoes.movimentar(p, "ENTRADA")}>
                        <ArrowDownToLine /> Entrada
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => acoes.movimentar(p, "AJUSTE")}>
                        <ClipboardList /> Ajuste (inventário)
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => acoes.movimentar(p, "PERDA")}>
                        <PackageMinus /> Perda
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => acoes.historico(p)}>
                        <Boxes /> Movimentações
                      </DropdownMenuItem>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem onSelect={() => acoes.editar(p)}>
                        <Pencil /> Editar
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => alternarAtivo(p)}>
                        <Power /> {p.ativo ? "Desativar" : "Reativar"}
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => setRemovendo(p)}>
                        <Trash2 /> Remover
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </TableCell>
              ) : null}
            </TableRow>
          ))}
        </TableBody>
      </Table>

      <Dialog open={removendo !== null} onOpenChange={(v) => !v && setRemovendo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover “{removendo?.nome}”?</DialogTitle>
            <DialogDescription>Produtos com vendas ou movimentações são apenas desativados, preservando o histórico.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemovendo(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={remover} disabled={processando}>
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

// =============================================================================
// Formulário de produto
// =============================================================================

function ProdutoForm({ produto, onSalvo, onCancelar }: { produto: Produto | null; onSalvo: () => void; onCancelar: () => void }) {
  const { regional, empresa } = useEmpresa();
  const [nome, setNome] = useState(produto?.nome ?? "");
  const [descricao, setDescricao] = useState(produto?.descricao ?? "");
  const [categoria, setCategoria] = useState(produto?.categoria ?? "");
  const [sku, setSku] = useState(produto?.sku ?? "");
  const [codigoBarras, setCodigoBarras] = useState(produto?.codigoBarras ?? "");
  const [unidade, setUnidade] = useState(produto?.unidade ?? "UN");
  const [precoVenda, setPrecoVenda] = useState<number | null>(produto?.precoVendaCentavos ?? null);
  const [precoCusto, setPrecoCusto] = useState<number | null>(produto?.precoCustoCentavos ?? null);
  const [comissaoBp, setComissaoBp] = useState<number | null>(produto?.comissaoBp ?? null);
  const [estoqueMinimo, setEstoqueMinimo] = useState<number | null>(produto?.estoqueMinimo ?? 0);
  const [estoqueInicial, setEstoqueInicial] = useState<number | null>(0);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  const margem = precoVenda && precoVenda > 0 && precoCusto !== null ? Math.round(((precoVenda - precoCusto) / precoVenda) * 10000) : null;

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    if (nome.trim().length < 2) novos.nome = "Informe o nome";
    if (precoVenda === null) novos.precoVendaCentavos = "Informe o preço de venda";
    if (codigoBarras.trim() && !/^\d{8,14}$/.test(codigoBarras.trim())) novos.codigoBarras = "De 8 a 14 dígitos (EAN/GTIN)";
    if (comissaoBp !== null && (comissaoBp < 0 || comissaoBp > 10000)) novos.comissaoBp = "Entre 0% e 100%";
    if (!unidade.trim()) novos.unidade = "Informe a unidade";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    const comum = {
      nome: nome.trim(),
      descricao: descricao.trim() || null,
      categoria: categoria.trim() || null,
      sku: sku.trim() || null,
      codigoBarras: codigoBarras.trim() || null,
      unidade: unidade.trim().toUpperCase(),
      precoVendaCentavos: precoVenda,
      precoCustoCentavos: precoCusto ?? 0,
      comissaoBp,
      estoqueMinimo: estoqueMinimo ?? 0,
    };

    setSalvando(true);
    try {
      if (produto) await api.patch(`/produtos/${produto.id}`, comum);
      else await api.post("/produtos", { ...comum, estoqueInicial: estoqueInicial ?? 0 });
      toast.success(produto ? "Produto atualizado" : "Produto cadastrado");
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
        <DialogTitle>{produto ? "Editar produto" : "Novo produto"}</DialogTitle>
        <DialogDescription>
          {produto ? "O saldo só muda por movimentações (entrada, ajuste, perda) ou vendas." : "O estoque inicial gera uma movimentação de entrada."}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome *" htmlFor="prod-nome" erro={erros.nome} className="sm:col-span-2">
          <Input id="prod-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={150} />
        </Campo>
        <Campo rotulo="Categoria" htmlFor="prod-cat" erro={erros.categoria}>
          <Input id="prod-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)} maxLength={80} />
        </Campo>
        <Campo rotulo="Unidade" htmlFor="prod-un" erro={erros.unidade}>
          <Input id="prod-un" value={unidade} onChange={(e) => setUnidade(e.target.value.toUpperCase())} maxLength={10} placeholder="UN, ML, KG" />
        </Campo>
        <Campo rotulo="SKU" htmlFor="prod-sku" erro={erros.sku}>
          <Input id="prod-sku" value={sku} onChange={(e) => setSku(e.target.value)} maxLength={60} />
        </Campo>
        <Campo rotulo="Código de barras" htmlFor="prod-ean" erro={erros.codigoBarras}>
          <Input id="prod-ean" inputMode="numeric" value={codigoBarras} onChange={(e) => setCodigoBarras(e.target.value.replace(/\D/g, "").slice(0, 14))} placeholder="EAN-13" />
        </Campo>
        <Campo rotulo="Preço de venda *" htmlFor="prod-preco" erro={erros.precoVendaCentavos}>
          <MoneyInput id="prod-preco" simbolo={regional.simboloMoeda} valor={precoVenda} onChange={setPrecoVenda} />
        </Campo>
        <Campo rotulo="Preço de custo" htmlFor="prod-custo" erro={erros.precoCustoCentavos} ajuda={margem !== null ? `Margem: ${formatBp(margem, empresa.idioma)}` : undefined}>
          <MoneyInput id="prod-custo" simbolo={regional.simboloMoeda} valor={precoCusto} onChange={setPrecoCusto} />
        </Campo>
        <Campo rotulo="Comissão do produto" htmlFor="prod-com" erro={erros.comissaoBp} ajuda="Vazio = usa a comissão padrão do profissional">
          <PercentualInput id="prod-com" valorBp={comissaoBp} onChange={setComissaoBp} />
        </Campo>
        <Campo rotulo="Estoque mínimo" htmlFor="prod-min" erro={erros.estoqueMinimo} ajuda="Abaixo disso o produto entra no alerta">
          <InteiroInput id="prod-min" valor={estoqueMinimo} onChange={setEstoqueMinimo} />
        </Campo>
        {!produto ? (
          <Campo rotulo="Estoque inicial" htmlFor="prod-ini" erro={erros.estoqueInicial}>
            <InteiroInput id="prod-ini" valor={estoqueInicial} onChange={setEstoqueInicial} />
          </Campo>
        ) : null}
        <Campo rotulo="Descrição" htmlFor="prod-desc" className="sm:col-span-2">
          <Textarea id="prod-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} maxLength={5000} />
        </Campo>
      </div>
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
// Movimentações (ENTRADA / AJUSTE / PERDA)
// =============================================================================

function MovimentacaoForm({
  produto,
  tipoInicial,
  onSalvo,
  onCancelar,
}: {
  produto: Produto;
  tipoInicial: TipoMovimentacaoManual;
  onSalvo: () => void;
  onCancelar: () => void;
}) {
  const { regional } = useEmpresa();
  const [tipo, setTipo] = useState<TipoMovimentacaoManual>(tipoInicial);
  const [quantidade, setQuantidade] = useState<number | null>(tipoInicial === "AJUSTE" ? produto.estoqueAtual : 1);
  const [custoUnitario, setCustoUnitario] = useState<number | null>(produto.precoCustoCentavos || null);
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const saldoFinal =
    quantidade === null ? null : tipo === "ENTRADA" ? produto.estoqueAtual + quantidade : tipo === "PERDA" ? produto.estoqueAtual - quantidade : quantidade;

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    setErro(null);
    if (quantidade === null || (tipo !== "AJUSTE" && quantidade < 1)) {
      setErro(tipo === "AJUSTE" ? "Informe o saldo contado" : "Informe a quantidade (mínimo 1)");
      return;
    }
    if (tipo !== "ENTRADA" && motivo.trim().length < 3) {
      setErro("Informe o motivo (mínimo 3 caracteres)");
      return;
    }
    if (tipo === "PERDA" && quantidade > produto.estoqueAtual) {
      setErro(`A perda não pode ser maior que o saldo atual (${produto.estoqueAtual})`);
      return;
    }
    const payload =
      tipo === "ENTRADA"
        ? { tipo, quantidade, custoUnitarioCentavos: custoUnitario ?? undefined, motivo: motivo.trim() || undefined }
        : tipo === "PERDA"
          ? { tipo, quantidade, motivo: motivo.trim() }
          : { tipo, estoqueFinal: quantidade, motivo: motivo.trim() };
    setSalvando(true);
    try {
      await api.post(`/produtos/${produto.id}/movimentacoes`, payload);
      toast.success(`${MOVIMENTACAO_LABEL[tipo]} registrada`);
      onSalvo();
    } catch (falha) {
      setErro(falha instanceof ApiError ? falha.descricao : mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>Movimentar estoque</DialogTitle>
        <DialogDescription>
          {produto.nome} · saldo atual {produto.estoqueAtual} {produto.unidade}
        </DialogDescription>
      </DialogHeader>
      <Tabs
        value={tipo}
        onValueChange={(v) => {
          const novo = v as TipoMovimentacaoManual;
          setTipo(novo);
          setQuantidade(novo === "AJUSTE" ? produto.estoqueAtual : 1);
        }}
      >
        <TabsList className="w-full">
          <TabsTrigger value="ENTRADA">Entrada</TabsTrigger>
          <TabsTrigger value="AJUSTE">Ajuste</TabsTrigger>
          <TabsTrigger value="PERDA">Perda</TabsTrigger>
        </TabsList>
      </Tabs>
      <Campo rotulo={tipo === "AJUSTE" ? "Saldo contado (inventário)" : "Quantidade"} htmlFor="mov-qtd">
        <InteiroInput id="mov-qtd" valor={quantidade} onChange={setQuantidade} />
      </Campo>
      {tipo === "ENTRADA" ? (
        <Campo rotulo="Custo unitário" htmlFor="mov-custo" ajuda="Opcional: recalcula o custo médio ponderado do produto">
          <MoneyInput id="mov-custo" simbolo={regional.simboloMoeda} valor={custoUnitario} onChange={setCustoUnitario} />
        </Campo>
      ) : null}
      <Campo rotulo={tipo === "ENTRADA" ? "Observação" : "Motivo *"} htmlFor="mov-motivo">
        <Input
          id="mov-motivo"
          value={motivo}
          onChange={(e) => setMotivo(e.target.value)}
          maxLength={500}
          placeholder={tipo === "PERDA" ? "Produto vencido, avaria..." : tipo === "AJUSTE" ? "Inventário mensal" : "NF 1234"}
        />
      </Campo>
      {saldoFinal !== null ? (
        <p className="text-sm">
          Saldo após a movimentação:{" "}
          <strong className={saldoFinal < 0 ? "text-destructive" : undefined}>
            {saldoFinal} {produto.unidade}
          </strong>
        </p>
      ) : null}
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
          {salvando ? <Loader2 className="animate-spin" /> : null}
          Registrar
        </Button>
      </DialogFooter>
    </form>
  );
}

function HistoricoMovimentacoes({ produto, versao, onOpenChange }: { produto: Produto | null; versao: number; onOpenChange: (aberto: boolean) => void }) {
  const { fmt } = useEmpresa();
  const [pagina, setPagina] = useState(1);
  const [produtoAtual, setProdutoAtual] = useState<string | null>(null);
  if ((produto?.id ?? null) !== produtoAtual) {
    setProdutoAtual(produto?.id ?? null);
    setPagina(1);
  }

  const lista = useApiQuery<Paginado<Movimentacao>>(produto ? `movimentacoes-${produto.id}-${pagina}-${versao}` : null, (signal) =>
    api.get(`/produtos/${produto?.id}/movimentacoes`, { query: { pagina, porPagina: 15 }, signal }),
  );

  return (
    <Dialog open={produto !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Movimentações · {produto?.nome}</DialogTitle>
          <DialogDescription>Entradas, ajustes, perdas e saídas por venda</DialogDescription>
        </DialogHeader>
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhuma movimentação" /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Tipo</TableHead>
                  <TableHead className="text-right">Qtd.</TableHead>
                  <TableHead className="text-right">Saldo</TableHead>
                  <TableHead>Motivo / origem</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((m) => (
                  <TableRow key={m.id}>
                    <TableCell className="whitespace-nowrap">{fmt.dataHora(m.createdAt)}</TableCell>
                    <TableCell>
                      <Badge variant="outline" className={COR_MOVIMENTACAO[m.tipo]}>
                        {MOVIMENTACAO_LABEL[m.tipo]}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{m.quantidade}</TableCell>
                    <TableCell className="text-right whitespace-nowrap tabular-nums">
                      {m.estoqueAnterior} → {m.estoquePosterior}
                    </TableCell>
                    <TableCell>
                      <p>{m.venda ? `Venda #${m.venda.numero}` : (m.motivo ?? "—")}</p>
                      <p className="text-xs text-muted-foreground">
                        {m.usuario?.nome ?? ""}
                        {m.custoUnitarioCentavos !== null ? ` · custo ${fmt.moeda(m.custoUnitarioCentavos)}` : ""}
                      </p>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </DialogContent>
    </Dialog>
  );
}
