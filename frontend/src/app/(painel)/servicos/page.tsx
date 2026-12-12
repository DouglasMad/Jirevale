"use client";

import { useState } from "react";
import { Globe, Loader2, MoreHorizontal, Pencil, Plus, Power, Search, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Campo, Carregando, ErroCarga, PageHeader, Paginacao, Vazio } from "@/components/shared/feedback";
import { InteiroInput, MoneyInput, PercentualInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { duracaoTexto, formatBp } from "@/lib/formatters";
import type { Paginado, ResultadoRemocao, Servico } from "@/types/api";

export default function ServicosPage() {
  const [versao, setVersao] = useState(0);
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Servico | null>(null);

  const recarregar = () => setVersao((v) => v + 1);

  return (
    <>
      <PageHeader
        titulo="Serviços"
        descricao="Catálogo da agenda e do PDV: preço, duração, agendamento online e comissão"
        acoes={
          <Button
            onClick={() => {
              setEditando(null);
              setFormAberto(true);
            }}
          >
            <Plus /> Novo serviço
          </Button>
        }
      />

      <ListaServicos
        versao={versao}
        onEditar={(s) => {
          setEditando(s);
          setFormAberto(true);
        }}
        onAlterado={recarregar}
      />

      <Dialog open={formAberto} onOpenChange={setFormAberto}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-2xl">
          {formAberto ? (
            <ServicoForm
              key={editando?.id ?? "novo"}
              servico={editando}
              onCancelar={() => setFormAberto(false)}
              onSalvo={() => {
                setFormAberto(false);
                recarregar();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>
    </>
  );
}

// =============================================================================
// Lista
// =============================================================================

function ListaServicos({ versao, onEditar, onAlterado }: { versao: number; onEditar: (servico: Servico) => void; onAlterado: () => void }) {
  const { empresa } = useEmpresa();
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 350);
  const [ativo, setAtivo] = useState<"true" | "false" | "todos">("true");
  const [ordenarPor, setOrdenarPor] = useState<"nome" | "precoCentavos" | "duracaoMinutos" | "createdAt">("nome");
  const [pagina, setPagina] = useState(1);
  const [removendo, setRemovendo] = useState<Servico | null>(null);
  const [processando, setProcessando] = useState(false);

  const lista = useApiQuery<Paginado<Servico>>(`servicos-${termo}-${ativo}-${ordenarPor}-${pagina}-${versao}`, (signal) =>
    api.get("/servicos", {
      query: { busca: termo || undefined, ativo, ordenarPor, ordem: ordenarPor === "createdAt" ? "desc" : "asc", pagina, porPagina: 20 },
      signal,
    }),
  );

  async function alternar(servico: Servico, campo: "ativo" | "disponivelOnline") {
    try {
      await api.patch(`/servicos/${servico.id}`, { [campo]: !servico[campo] });
      if (campo === "ativo") toast.success(servico.ativo ? "Serviço desativado" : "Serviço reativado");
      else toast.success(servico.disponivelOnline ? "Serviço retirado do agendamento online" : "Serviço disponível no agendamento online");
      onAlterado();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    }
  }

  async function remover() {
    if (!removendo) return;
    setProcessando(true);
    try {
      const resposta = await api.delete<ResultadoRemocao<"servico", Servico> | null>(`/servicos/${removendo.id}`);
      toast.success(resposta && !resposta.removido ? "O serviço tem histórico e foi desativado" : "Serviço removido");
      setRemovendo(null);
      onAlterado();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Nome, categoria ou descrição"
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
            <SelectItem value="precoCentavos">Menor preço</SelectItem>
            <SelectItem value="duracaoMinutos">Menor duração</SelectItem>
            <SelectItem value="createdAt">Mais recentes</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum serviço encontrado" /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Serviço</TableHead>
                  <TableHead className="text-right">Duração</TableHead>
                  <TableHead className="text-right">Preço</TableHead>
                  <TableHead className="text-right">Comissão</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((s) => (
                  <TableRow key={s.id} className={s.ativo ? undefined : "opacity-60"}>
                    <TableCell>
                      <p className="font-medium">{s.nome}</p>
                      <p className="text-xs text-muted-foreground">{s.categoria ?? "Sem categoria"}</p>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {s.disponivelOnline && s.ativo ? (
                          <Badge variant="outline" className="border-sky-200 bg-sky-50 text-sky-800">
                            <Globe /> Online
                          </Badge>
                        ) : null}
                        {!s.ativo ? <Badge variant="secondary">Inativo</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{duracaoTexto(s.duracaoMinutos)}</TableCell>
                    <TableCell className="text-right tabular-nums">{s.precoFormatado}</TableCell>
                    <TableCell className="text-right">
                      {s.comissaoBp !== null ? (
                        <span className="tabular-nums">{formatBp(s.comissaoBp, empresa.idioma)}</span>
                      ) : (
                        <span className="text-xs text-muted-foreground">Padrão do profissional</span>
                      )}
                    </TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Ações para ${s.nome}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => onEditar(s)}>
                            <Pencil /> Editar
                          </DropdownMenuItem>
                          {s.ativo ? (
                            <DropdownMenuItem onSelect={() => alternar(s, "disponivelOnline")}>
                              <Globe /> {s.disponivelOnline ? "Tirar do agendamento online" : "Disponibilizar online"}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuItem onSelect={() => alternar(s, "ativo")}>
                            <Power /> {s.ativo ? "Desativar" : "Reativar"}
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemovendo(s)}>
                            <Trash2 /> Remover
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </CardContent>

      <Dialog open={removendo !== null} onOpenChange={(v) => !v && setRemovendo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover “{removendo?.nome}”?</DialogTitle>
            <DialogDescription>Serviços com agendamentos, vendas, regras de fidelidade ou cupons são apenas desativados, preservando o histórico.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemovendo(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" onClick={remover} disabled={processando}>
              {processando ? <Loader2 className="animate-spin" /> : null}
              Remover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// =============================================================================
// Formulário
// =============================================================================

function ServicoForm({ servico, onSalvo, onCancelar }: { servico: Servico | null; onSalvo: () => void; onCancelar: () => void }) {
  const { regional } = useEmpresa();
  const [nome, setNome] = useState(servico?.nome ?? "");
  const [categoria, setCategoria] = useState(servico?.categoria ?? "");
  const [descricao, setDescricao] = useState(servico?.descricao ?? "");
  const [duracao, setDuracao] = useState<number | null>(servico?.duracaoMinutos ?? 30);
  const [preco, setPreco] = useState<number | null>(servico?.precoCentavos ?? null);
  const [comissaoBp, setComissaoBp] = useState<number | null>(servico?.comissaoBp ?? null);
  const [disponivelOnline, setDisponivelOnline] = useState(servico?.disponivelOnline ?? true);
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    const novos: Record<string, string> = {};
    if (nome.trim().length < 2) novos.nome = "Informe o nome";
    if (duracao === null || duracao < 5) novos.duracaoMinutos = "Mínimo de 5 minutos";
    else if (duracao > 720) novos.duracaoMinutos = "Máximo de 12 horas";
    if (preco === null) novos.precoCentavos = "Informe o preço";
    if (comissaoBp !== null && (comissaoBp < 0 || comissaoBp > 10000)) novos.comissaoBp = "Entre 0% e 100%";
    setErros(novos);
    if (Object.keys(novos).length > 0) return;

    const dados = {
      nome: nome.trim(),
      categoria: categoria.trim() || null,
      descricao: descricao.trim() || null,
      duracaoMinutos: duracao,
      precoCentavos: preco,
      comissaoBp,
      disponivelOnline,
    };

    setSalvando(true);
    try {
      if (servico) await api.patch(`/servicos/${servico.id}`, dados);
      else await api.post("/servicos", dados);
      toast.success(servico ? "Serviço atualizado" : "Serviço cadastrado");
      onSalvo();
    } catch (falha) {
      if (falha instanceof ApiError) {
        const mapeados = { ...falha.fieldErrors };
        if (falha.status === 409) mapeados.nome = falha.message;
        setErros(mapeados);
      }
      toast.error(mensagemDeErro(falha));
    } finally {
      setSalvando(false);
    }
  }

  return (
    <form onSubmit={salvar} className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{servico ? "Editar serviço" : "Novo serviço"}</DialogTitle>
        <DialogDescription>
          {servico ? "Mudanças de preço e duração não alteram agendamentos já marcados." : "O serviço passa a aparecer na agenda e no PDV."}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4 sm:grid-cols-2">
        <Campo rotulo="Nome *" htmlFor="srv-nome" erro={erros.nome} className="sm:col-span-2">
          <Input id="srv-nome" value={nome} onChange={(e) => setNome(e.target.value)} maxLength={150} />
        </Campo>
        <Campo rotulo="Categoria" htmlFor="srv-cat" erro={erros.categoria} ajuda="Ex.: Cabelo, Unhas, Barbearia">
          <Input id="srv-cat" value={categoria} onChange={(e) => setCategoria(e.target.value)} maxLength={80} />
        </Campo>
        <Campo rotulo="Duração (minutos) *" htmlFor="srv-dur" erro={erros.duracaoMinutos} ajuda={duracao && duracao >= 5 ? duracaoTexto(duracao) : undefined}>
          <InteiroInput id="srv-dur" valor={duracao} onChange={setDuracao} />
        </Campo>
        <Campo rotulo="Preço *" htmlFor="srv-preco" erro={erros.precoCentavos}>
          <MoneyInput id="srv-preco" simbolo={regional.simboloMoeda} valor={preco} onChange={setPreco} />
        </Campo>
        <Campo rotulo="Comissão do serviço" htmlFor="srv-com" erro={erros.comissaoBp} ajuda="Vazio = usa a comissão padrão de cada profissional (tela Equipe)">
          <PercentualInput id="srv-com" valorBp={comissaoBp} onChange={setComissaoBp} />
        </Campo>
        <div className="flex items-start justify-between gap-4 rounded-lg border p-3 sm:col-span-2">
          <div>
            <label htmlFor="srv-online" className="text-sm font-medium">
              Disponível no agendamento online
            </label>
            <p className="text-xs text-muted-foreground">Clientes podem escolher este serviço pelo link público de agendamento.</p>
          </div>
          <Switch id="srv-online" checked={disponivelOnline} onCheckedChange={setDisponivelOnline} />
        </div>
        <Campo rotulo="Descrição" htmlFor="srv-desc" className="sm:col-span-2">
          <Textarea id="srv-desc" value={descricao} onChange={(e) => setDescricao(e.target.value)} rows={2} maxLength={5000} />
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
