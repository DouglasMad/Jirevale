"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Cake, History, MessageCircle, MoreHorizontal, Pencil, Plus, Radar, RotateCcw, Search, UserX, Users } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Carregando, ErroCarga, PageHeader, Paginacao, Vazio } from "@/components/shared/feedback";
import { InteiroInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api, mensagemDeErro } from "@/lib/api";
import { formatDataCivil, linkWhatsapp } from "@/lib/formatters";
import type { AniversariantesResponse, Cliente, InativosResponse, Paginado, PeriodoAniversario } from "@/types/api";
import { ClienteFormDialog } from "./ClienteFormDialog";
import { HistoricoDialog } from "./HistoricoDialog";

const ABAS = ["lista", "aniversariantes", "inativos"] as const;
type Aba = (typeof ABAS)[number];

export default function ClientesPage() {
  return (
    <Suspense fallback={<Carregando />}>
      <Clientes />
    </Suspense>
  );
}

function Clientes() {
  const router = useRouter();
  const params = useSearchParams();
  const abaParam = params.get("aba");
  const aba: Aba = ABAS.includes(abaParam as Aba) ? (abaParam as Aba) : "lista";

  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<Cliente | null>(null);
  const [historicoId, setHistoricoId] = useState<string | null>(null);
  const [versao, setVersao] = useState(0);

  function abrirNovo() {
    setEditando(null);
    setFormAberto(true);
  }

  function abrirEdicao(cliente: Cliente) {
    setHistoricoId(null);
    setEditando(cliente);
    setFormAberto(true);
  }

  return (
    <>
      <PageHeader
        titulo="Clientes"
        descricao="Cadastro, aniversariantes, radar de inativos e histórico"
        acoes={
          <Button onClick={abrirNovo}>
            <Plus /> Novo cliente
          </Button>
        }
      />

      <Tabs value={aba} onValueChange={(v) => router.replace(v === "lista" ? "/clientes" : `/clientes?aba=${v}`)}>
        <TabsList className="mb-4 flex-wrap">
          <TabsTrigger value="lista">
            <Users /> Clientes
          </TabsTrigger>
          <TabsTrigger value="aniversariantes">
            <Cake /> Aniversariantes
          </TabsTrigger>
          <TabsTrigger value="inativos">
            <Radar /> Radar de inativos
          </TabsTrigger>
        </TabsList>
        <TabsContent value="lista">
          <ListaClientes versao={versao} onHistorico={setHistoricoId} onEditar={abrirEdicao} onAlterado={() => setVersao((v) => v + 1)} />
        </TabsContent>
        <TabsContent value="aniversariantes">
          <Aniversariantes onHistorico={setHistoricoId} />
        </TabsContent>
        <TabsContent value="inativos">
          <Inativos onHistorico={setHistoricoId} />
        </TabsContent>
      </Tabs>

      <ClienteFormDialog
        aberto={formAberto}
        onOpenChange={setFormAberto}
        cliente={editando}
        onSalvo={() => {
          setFormAberto(false);
          setVersao((v) => v + 1);
        }}
      />
      <HistoricoDialog clienteId={historicoId} onOpenChange={(v) => !v && setHistoricoId(null)} onEditar={abrirEdicao} />
    </>
  );
}

// =============================================================================
// Lista (CRUD)
// =============================================================================

function ListaClientes({
  versao,
  onHistorico,
  onEditar,
  onAlterado,
}: {
  versao: number;
  onHistorico: (id: string) => void;
  onEditar: (cliente: Cliente) => void;
  onAlterado: () => void;
}) {
  const { fmt, temPapel } = useEmpresa();
  const gestao = temPapel("DONO", "GERENTE");
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 350);
  const [ativo, setAtivo] = useState<"true" | "false" | "todos">("true");
  const [ordenarPor, setOrdenarPor] = useState<"nome" | "createdAt" | "ultimaVisitaEm">("nome");
  const [pagina, setPagina] = useState(1);
  const [inativando, setInativando] = useState<Cliente | null>(null);
  const [processando, setProcessando] = useState(false);

  const lista = useApiQuery<Paginado<Cliente>>(`clientes-${termo}-${ativo}-${ordenarPor}-${pagina}-${versao}`, (signal) =>
    api.get("/clientes", {
      query: { busca: termo || undefined, ativo, ordenarPor, ordem: ordenarPor === "nome" ? "asc" : "desc", pagina, porPagina: 20 },
      signal,
    }),
  );

  async function confirmarInativacao() {
    if (!inativando) return;
    setProcessando(true);
    try {
      await api.delete(`/clientes/${inativando.id}`);
      toast.success(`${inativando.nome} foi inativado`);
      setInativando(null);
      onAlterado();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  async function reativar(cliente: Cliente) {
    try {
      await api.patch(`/clientes/${cliente.id}`, { ativo: true });
      toast.success(`${cliente.nome} foi reativado`);
      onAlterado();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Buscar por nome, telefone, e-mail ou documento"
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
          <SelectTrigger className="w-full md:w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="nome">Ordenar por nome</SelectItem>
            <SelectItem value="ultimaVisitaEm">Última visita</SelectItem>
            <SelectItem value="createdAt">Mais recentes</SelectItem>
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum cliente encontrado" descricao={termo ? "Tente outro termo de busca." : "Cadastre o primeiro cliente."} /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Cliente</TableHead>
                  <TableHead className="hidden md:table-cell">Contato</TableHead>
                  <TableHead className="hidden lg:table-cell">Visitas</TableHead>
                  <TableHead className="hidden lg:table-cell">Última visita</TableHead>
                  <TableHead className="w-12" />
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((c) => (
                  <TableRow key={c.id} className={c.ativo ? undefined : "opacity-60"}>
                    <TableCell>
                      <button type="button" className="text-left font-medium hover:underline" onClick={() => onHistorico(c.id)}>
                        {c.nome}
                      </button>
                      <p className="text-xs text-muted-foreground md:hidden">{c.telefoneFormatado}</p>
                      <div className="mt-0.5 flex flex-wrap gap-1">
                        {!c.ativo ? <Badge variant="secondary">Inativo</Badge> : null}
                        {!c.aceitaWhatsapp ? <Badge variant="outline">sem WhatsApp</Badge> : null}
                      </div>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">
                      <p>{c.telefoneFormatado}</p>
                      {c.email ? <p className="text-xs text-muted-foreground">{c.email}</p> : null}
                    </TableCell>
                    <TableCell className="hidden tabular-nums lg:table-cell">
                      {c.fidelidade.totalVisitasAcumuladas}
                      <span className="text-xs text-muted-foreground"> (ciclo {c.fidelidade.visitasCicloAtual})</span>
                    </TableCell>
                    <TableCell className="hidden lg:table-cell">{c.fidelidade.ultimaVisitaEm ? fmt.data(c.fidelidade.ultimaVisitaEm) : "—"}</TableCell>
                    <TableCell>
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label="Ações">
                            <MoreHorizontal />
                          </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onSelect={() => onHistorico(c.id)}>
                            <History /> Histórico e ficha
                          </DropdownMenuItem>
                          <DropdownMenuItem onSelect={() => onEditar(c)}>
                            <Pencil /> Editar
                          </DropdownMenuItem>
                          {c.aceitaWhatsapp ? (
                            <DropdownMenuItem asChild>
                              <a href={linkWhatsapp(c.telefone)} target="_blank" rel="noreferrer">
                                <MessageCircle /> Abrir WhatsApp
                              </a>
                            </DropdownMenuItem>
                          ) : null}
                          {gestao ? (
                            <>
                              <DropdownMenuSeparator />
                              {c.ativo ? (
                                <DropdownMenuItem variant="destructive" onSelect={() => setInativando(c)}>
                                  <UserX /> Inativar
                                </DropdownMenuItem>
                              ) : (
                                <DropdownMenuItem onSelect={() => reativar(c)}>
                                  <RotateCcw /> Reativar
                                </DropdownMenuItem>
                              )}
                            </>
                          ) : null}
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

      <Dialog open={inativando !== null} onOpenChange={(v) => !v && setInativando(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Inativar cliente?</DialogTitle>
            <DialogDescription>
              {inativando?.nome} deixará de aparecer nas buscas e não receberá automações. O histórico é mantido e o cliente pode ser reativado depois.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setInativando(null)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={processando} onClick={confirmarInativacao}>
              Inativar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

// =============================================================================
// Aniversariantes
// =============================================================================

function Aniversariantes({ onHistorico }: { onHistorico: (id: string) => void }) {
  const { empresa } = useEmpresa();
  const [periodo, setPeriodo] = useState<PeriodoAniversario>("hoje");
  const dados = useApiQuery<AniversariantesResponse>(`aniversariantes-${periodo}`, (signal) => api.get("/clientes/aniversariantes", { query: { periodo }, signal }));

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <CardTitle>Aniversariantes</CardTitle>
          <CardDescription>
            {dados.data
              ? `${formatDataCivil(dados.data.inicio, empresa.idioma)} a ${formatDataCivil(dados.data.fim, empresa.idioma)} · ${dados.data.total} cliente(s)`
              : "No fuso horário da empresa"}
          </CardDescription>
        </div>
        <Tabs value={periodo} onValueChange={(v) => setPeriodo(v as PeriodoAniversario)}>
          <TabsList>
            <TabsTrigger value="hoje">Hoje</TabsTrigger>
            <TabsTrigger value="semana">Semana</TabsTrigger>
            <TabsTrigger value="mes">Mês</TabsTrigger>
          </TabsList>
        </Tabs>
      </CardHeader>
      <CardContent>
        {dados.error ? <ErroCarga erro={dados.error} onRetry={dados.reload} /> : null}
        {dados.loading && !dados.data ? <Carregando /> : null}
        {dados.data && dados.data.dados.length === 0 ? <Vazio titulo="Nenhum aniversariante no período" /> : null}
        {dados.data && dados.data.dados.length > 0 ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {dados.data.dados.map(({ cliente, dataAniversario, idade, diasAte }) => (
              <div key={cliente.id} className="flex items-start justify-between gap-2 rounded-lg border p-3">
                <div>
                  <button type="button" className="text-left font-medium hover:underline" onClick={() => onHistorico(cliente.id)}>
                    {cliente.nome}
                  </button>
                  <p className="text-sm text-muted-foreground">
                    {formatDataCivil(dataAniversario, empresa.idioma, { day: "2-digit", month: "long" })} · {idade} anos
                  </p>
                  <Badge variant={diasAte === 0 ? "default" : "outline"} className="mt-1">
                    {diasAte === 0 ? "🎉 Hoje" : diasAte === 1 ? "Amanhã" : `Em ${diasAte} dias`}
                  </Badge>
                </div>
                {cliente.aceitaWhatsapp ? (
                  <Button variant="outline" size="icon-sm" asChild>
                    <a href={linkWhatsapp(cliente.telefone)} target="_blank" rel="noreferrer" aria-label="Abrir WhatsApp">
                      <MessageCircle />
                    </a>
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

// =============================================================================
// Radar de inativos
// =============================================================================

function Inativos({ onHistorico }: { onHistorico: (id: string) => void }) {
  const { fmt } = useEmpresa();
  const [diasTexto, setDiasTexto] = useState<number | null>(45);
  const dias = useDebounce(diasTexto, 400);
  const [incluirSemVisita, setIncluirSemVisita] = useState(false);
  const diasValidos = dias !== null && dias >= 1 && dias <= 3650;

  const dados = useApiQuery<InativosResponse>(diasValidos ? `inativos-${dias}-${incluirSemVisita}` : null, (signal) =>
    api.get("/clientes/inativos", { query: { dias: dias ?? 45, incluirSemVisita: String(incluirSemVisita), limite: 200 }, signal }),
  );

  return (
    <Card>
      <CardHeader className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <CardTitle>Radar de inativos</CardTitle>
          <CardDescription>Clientes sem visita há mais de X dias — candidatos a campanha de reativação.</CardDescription>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <label className="flex items-center gap-2 text-sm">
            Sem visita há
            <InteiroInput className="w-20" valor={diasTexto} onChange={setDiasTexto} min={1} aria-label="Dias sem visita" />
            dias
          </label>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox checked={incluirSemVisita} onCheckedChange={(v) => setIncluirSemVisita(v === true)} />
            Incluir quem nunca visitou
          </label>
        </div>
      </CardHeader>
      <CardContent>
        {!diasValidos ? <p className="text-sm text-destructive">Informe um número de dias entre 1 e 3650.</p> : null}
        {dados.error ? <ErroCarga erro={dados.error} onRetry={dados.reload} /> : null}
        {dados.loading && !dados.data ? <Carregando /> : null}
        {dados.data && dados.data.dados.length === 0 ? <Vazio titulo="Nenhum cliente inativo" descricao="Ótimo sinal: todos voltaram dentro do período." /> : null}
        {dados.data && dados.data.dados.length > 0 ? (
          <>
            <p className="mb-2 text-sm text-muted-foreground">
              {dados.data.total} cliente(s) sem visita desde {fmt.data(dados.data.dataCorte)}
            </p>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Cliente</TableHead>
                    <TableHead>Telefone</TableHead>
                    <TableHead>Última visita</TableHead>
                    <TableHead className="text-right">Dias sem visita</TableHead>
                    <TableHead className="w-12" />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dados.data.dados.map(({ cliente, ultimaVisitaEm, diasSemVisita }) => (
                    <TableRow key={cliente.id}>
                      <TableCell>
                        <button type="button" className="text-left font-medium hover:underline" onClick={() => onHistorico(cliente.id)}>
                          {cliente.nome}
                        </button>
                        {!cliente.aceitaMarketing ? <p className="text-xs text-muted-foreground">sem consentimento de marketing</p> : null}
                      </TableCell>
                      <TableCell>{cliente.telefoneFormatado}</TableCell>
                      <TableCell>{ultimaVisitaEm ? fmt.data(ultimaVisitaEm) : "Nunca"}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {diasSemVisita === null ? (
                          "—"
                        ) : (
                          <Badge variant="outline" className={diasSemVisita > 90 ? "border-rose-200 bg-rose-50 text-rose-800" : "border-amber-200 bg-amber-50 text-amber-800"}>
                            {diasSemVisita}
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        {cliente.aceitaWhatsapp ? (
                          <Button variant="ghost" size="icon-sm" asChild>
                            <a href={linkWhatsapp(cliente.telefone)} target="_blank" rel="noreferrer" aria-label="Abrir WhatsApp">
                              <MessageCircle />
                            </a>
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </>
        ) : null}
      </CardContent>
    </Card>
  );
}
