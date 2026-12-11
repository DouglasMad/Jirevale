"use client";

import { useState } from "react";
import { BadgeCheck, Gift, Loader2, MoreHorizontal, Pencil, Plus, Power, Search, Ticket, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusCupomBadge } from "@/components/shared/badges";
import { ClienteBusca, type ClienteSelecionado } from "@/components/shared/ClienteBusca";
import { Campo, Carregando, ErroCarga, PageHeader, Paginacao, Vazio } from "@/components/shared/feedback";
import { InteiroInput, MoneyInput, PercentualInput } from "@/components/shared/inputs";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useServicos } from "@/hooks/useCatalogo";
import { useDebounce } from "@/hooks/useDebounce";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { STATUS_CUPOM_LABEL, TIPO_RECOMPENSA_LABEL } from "@/lib/constants";
import type { Cupom, OrigemCupom, Paginado, RegraFidelidade, RegraFidelidadeInput, ResultadoValidacaoCupom, StatusCupom, TipoRecompensa } from "@/types/api";

const ORIGEM_CUPOM_LABEL: Record<OrigemCupom, string> = {
  FIDELIDADE: "Fidelidade",
  MANUAL: "Manual",
  CAMPANHA: "Campanha",
};

const TODOS = "todos";

export default function FidelidadePage() {
  const { temPapel } = useEmpresa();
  const gestao = temPapel("DONO", "GERENTE");

  return (
    <>
      <PageHeader titulo="Fidelidade" descricao="Regras por visitas, cupons gerados e validação no balcão" />
      <Tabs defaultValue={gestao ? "regras" : "validar"}>
        <TabsList className="mb-4 flex-wrap">
          {gestao ? (
            <TabsTrigger value="regras">
              <Gift /> Regras
            </TabsTrigger>
          ) : null}
          <TabsTrigger value="validar">
            <BadgeCheck /> Validar cupom
          </TabsTrigger>
          <TabsTrigger value="cupons">
            <Ticket /> Cupons
          </TabsTrigger>
        </TabsList>
        {gestao ? (
          <TabsContent value="regras">
            <Regras />
          </TabsContent>
        ) : null}
        <TabsContent value="validar">
          <ValidarCupom />
        </TabsContent>
        <TabsContent value="cupons">
          <Cupons />
        </TabsContent>
      </Tabs>
    </>
  );
}

// =============================================================================
// Regras de fidelidade (DONO/GERENTE)
// =============================================================================

function Regras() {
  const regras = useApiQuery<RegraFidelidade[]>("regras-fidelidade", (signal) => api.get("/fidelidade/regras", { query: { ativo: "todos" }, signal }));
  const [formAberto, setFormAberto] = useState(false);
  const [editando, setEditando] = useState<RegraFidelidade | null>(null);
  const [removendo, setRemovendo] = useState<RegraFidelidade | null>(null);
  const [processando, setProcessando] = useState(false);

  const ativas = (regras.data ?? []).filter((r) => r.ativo);

  async function alternarAtivo(regra: RegraFidelidade) {
    try {
      await api.patch(`/fidelidade/regras/${regra.id}`, { ativo: !regra.ativo });
      toast.success(regra.ativo ? "Regra desativada" : "Regra ativada");
      regras.reload();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    }
  }

  async function remover() {
    if (!removendo) return;
    setProcessando(true);
    try {
      const resposta = await api.delete<{ removida: boolean; desativada: boolean; mensagem?: string } | null>(`/fidelidade/regras/${removendo.id}`);
      toast.success(resposta?.desativada ? (resposta.mensagem ?? "Regra desativada") : "Regra removida");
      setRemovendo(null);
      regras.reload();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setProcessando(false);
    }
  }

  return (
    <div className="space-y-4">
      {ativas.length > 1 ? (
        <Alert>
          <AlertTitle>Mais de uma regra ativa</AlertTitle>
          <AlertDescription>O motor de fidelidade usa a regra ativa atualizada mais recentemente para contar as visitas. Mantenha apenas uma ativa para evitar confusão.</AlertDescription>
        </Alert>
      ) : null}

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-2">
          <div>
            <CardTitle>Regras por visitas</CardTitle>
            <CardDescription>A cada X visitas concluídas, o cliente ganha um cupom automaticamente (com aviso no WhatsApp).</CardDescription>
          </div>
          <Button
            onClick={() => {
              setEditando(null);
              setFormAberto(true);
            }}
          >
            <Plus /> Nova regra
          </Button>
        </CardHeader>
        <CardContent>
          {regras.error ? <ErroCarga erro={regras.error} onRetry={regras.reload} /> : null}
          {regras.loading && !regras.data ? <Carregando /> : null}
          {regras.data && regras.data.length === 0 ? <Vazio titulo="Nenhuma regra criada" descricao="Ex.: a cada 10 cortes, o próximo é grátis." /> : null}
          {regras.data && regras.data.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {regras.data.map((r) => (
                <div key={r.id} className={r.ativo ? "rounded-lg border p-4" : "rounded-lg border border-dashed p-4 opacity-70"}>
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold">{r.nome}</p>
                      <Badge variant={r.ativo ? "default" : "secondary"} className="mt-1">
                        {r.ativo ? "Ativa" : "Inativa"}
                      </Badge>
                    </div>
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="icon-sm" aria-label="Ações">
                          <MoreHorizontal />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        <DropdownMenuItem
                          onSelect={() => {
                            setEditando(r);
                            setFormAberto(true);
                          }}
                        >
                          <Pencil /> Editar
                        </DropdownMenuItem>
                        <DropdownMenuItem onSelect={() => alternarAtivo(r)}>
                          <Power /> {r.ativo ? "Desativar" : "Ativar"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem variant="destructive" onSelect={() => setRemovendo(r)}>
                          <Trash2 /> Remover
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                  <p className="mt-3 text-sm">
                    A cada <strong>{r.visitasNecessarias}</strong> visita(s): <strong>{r.descricaoRecompensa}</strong>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {TIPO_RECOMPENSA_LABEL[r.tipoRecompensa]} · cupom válido por {r.validadeCupomDias} dia(s)
                  </p>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>

      <Dialog open={formAberto} onOpenChange={setFormAberto}>
        <DialogContent className="sm:max-w-lg">
          {formAberto ? (
            <RegraForm
              key={editando?.id ?? "nova"}
              regra={editando}
              onCancelar={() => setFormAberto(false)}
              onSalvo={() => {
                setFormAberto(false);
                regras.reload();
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog open={removendo !== null} onOpenChange={(v) => !v && setRemovendo(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remover regra “{removendo?.nome}”?</DialogTitle>
            <DialogDescription>Se a regra já gerou cupons, ela será apenas desativada para preservar o histórico. Os cupons emitidos continuam válidos.</DialogDescription>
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

function RegraForm({ regra, onSalvo, onCancelar }: { regra: RegraFidelidade | null; onSalvo: () => void; onCancelar: () => void }) {
  const { regional } = useEmpresa();
  const servicos = useServicos();
  const [form, setForm] = useState<RegraFidelidadeInput>({
    nome: regra?.nome ?? "",
    ativo: regra?.ativo ?? true,
    visitasNecessarias: regra?.visitasNecessarias ?? 10,
    tipoRecompensa: regra?.tipoRecompensa ?? "SERVICO_GRATIS",
    descontoBp: regra?.descontoBp ?? null,
    descontoValorCentavos: regra?.descontoValorCentavos ?? null,
    servicoId: regra?.servicoId ?? null,
    descricaoBrinde: regra?.descricaoBrinde ?? null,
    validadeCupomDias: regra?.validadeCupomDias ?? 30,
  });
  const [erros, setErros] = useState<Record<string, string>>({});
  const [salvando, setSalvando] = useState(false);

  const definir = <K extends keyof RegraFidelidadeInput>(campo: K, valor: RegraFidelidadeInput[K]) => setForm((f) => ({ ...f, [campo]: valor }));

  function validar(): boolean {
    const novos: Record<string, string> = {};
    if (form.nome.trim().length < 2) novos.nome = "Informe o nome da regra";
    if (!form.visitasNecessarias || form.visitasNecessarias < 1 || form.visitasNecessarias > 1000) novos.visitasNecessarias = "Entre 1 e 1000 visitas";
    if (!form.validadeCupomDias || form.validadeCupomDias < 1 || form.validadeCupomDias > 3650) novos.validadeCupomDias = "Entre 1 e 3650 dias";
    switch (form.tipoRecompensa) {
      case "DESCONTO_PERCENTUAL":
        if (!form.descontoBp || form.descontoBp < 1 || form.descontoBp > 10000) novos.descontoBp = "Percentual entre 0,01% e 100%";
        break;
      case "DESCONTO_VALOR":
        if (!form.descontoValorCentavos || form.descontoValorCentavos < 1) novos.descontoValorCentavos = "Informe o valor do desconto";
        break;
      case "SERVICO_GRATIS":
        if (!form.servicoId) novos.servicoId = "Escolha o serviço";
        break;
      case "BRINDE":
        if (!form.descricaoBrinde || form.descricaoBrinde.trim().length < 2) novos.descricaoBrinde = "Descreva o brinde";
        break;
    }
    setErros(novos);
    return Object.keys(novos).length === 0;
  }

  async function salvar(evento: React.FormEvent) {
    evento.preventDefault();
    if (!validar()) return;
    const payload: RegraFidelidadeInput = {
      ...form,
      nome: form.nome.trim(),
      descontoBp: form.tipoRecompensa === "DESCONTO_PERCENTUAL" ? form.descontoBp : null,
      descontoValorCentavos: form.tipoRecompensa === "DESCONTO_VALOR" ? form.descontoValorCentavos : null,
      servicoId: form.tipoRecompensa === "SERVICO_GRATIS" ? form.servicoId : null,
      descricaoBrinde: form.tipoRecompensa === "BRINDE" ? (form.descricaoBrinde?.trim() ?? null) : null,
    };
    setSalvando(true);
    try {
      if (regra) await api.patch(`/fidelidade/regras/${regra.id}`, payload);
      else await api.post("/fidelidade/regras", payload);
      toast.success(regra ? "Regra atualizada" : "Regra criada");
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
        <DialogTitle>{regra ? "Editar regra" : "Nova regra de fidelidade"}</DialogTitle>
        <DialogDescription>Conta visitas de agendamentos concluídos e vendas com cliente identificado.</DialogDescription>
      </DialogHeader>
      <Campo rotulo="Nome" htmlFor="regra-nome" erro={erros.nome}>
        <Input id="regra-nome" value={form.nome} onChange={(e) => definir("nome", e.target.value)} maxLength={120} placeholder="Cartão fidelidade" />
      </Campo>
      <div className="grid grid-cols-2 gap-4">
        <Campo rotulo="Visitas necessárias" htmlFor="regra-visitas" erro={erros.visitasNecessarias}>
          <InteiroInput id="regra-visitas" valor={form.visitasNecessarias} onChange={(v) => definir("visitasNecessarias", v ?? 0)} min={0} />
        </Campo>
        <Campo rotulo="Validade do cupom (dias)" htmlFor="regra-validade" erro={erros.validadeCupomDias}>
          <InteiroInput id="regra-validade" valor={form.validadeCupomDias} onChange={(v) => definir("validadeCupomDias", v ?? 0)} min={0} />
        </Campo>
      </div>
      <Campo rotulo="Recompensa" htmlFor="regra-tipo">
        <Select value={form.tipoRecompensa} onValueChange={(v) => definir("tipoRecompensa", v as TipoRecompensa)}>
          <SelectTrigger id="regra-tipo" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(TIPO_RECOMPENSA_LABEL) as TipoRecompensa[]).map((t) => (
              <SelectItem key={t} value={t}>
                {TIPO_RECOMPENSA_LABEL[t]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Campo>
      {form.tipoRecompensa === "DESCONTO_PERCENTUAL" ? (
        <Campo rotulo="Percentual de desconto" htmlFor="regra-bp" erro={erros.descontoBp}>
          <PercentualInput id="regra-bp" valorBp={form.descontoBp} onChange={(v) => definir("descontoBp", v)} placeholder="10" />
        </Campo>
      ) : null}
      {form.tipoRecompensa === "DESCONTO_VALOR" ? (
        <Campo rotulo="Valor do desconto" htmlFor="regra-valor" erro={erros.descontoValorCentavos}>
          <MoneyInput id="regra-valor" simbolo={regional.simboloMoeda} valor={form.descontoValorCentavos} onChange={(v) => definir("descontoValorCentavos", v)} />
        </Campo>
      ) : null}
      {form.tipoRecompensa === "SERVICO_GRATIS" ? (
        <Campo rotulo="Serviço grátis" htmlFor="regra-servico" erro={erros.servicoId}>
          <Select value={form.servicoId ?? ""} onValueChange={(v) => definir("servicoId", v)}>
            <SelectTrigger id="regra-servico" className="w-full">
              <SelectValue placeholder={servicos.loading ? "Carregando..." : "Escolha o serviço"} />
            </SelectTrigger>
            <SelectContent>
              {(servicos.data ?? []).map((s) => (
                <SelectItem key={s.id} value={s.id}>
                  {s.nome} · {s.precoFormatado}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Campo>
      ) : null}
      {form.tipoRecompensa === "BRINDE" ? (
        <Campo rotulo="Descrição do brinde" htmlFor="regra-brinde" erro={erros.descricaoBrinde}>
          <Input id="regra-brinde" value={form.descricaoBrinde ?? ""} onChange={(e) => definir("descricaoBrinde", e.target.value)} maxLength={200} placeholder="Pomada modeladora" />
        </Campo>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <Switch checked={form.ativo} onCheckedChange={(v) => definir("ativo", v)} />
        Regra ativa
      </label>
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
// Validação de cupom
// =============================================================================

function ValidarCupom() {
  const { fmt, regional } = useEmpresa();
  const [codigo, setCodigo] = useState("");
  const [cliente, setCliente] = useState<ClienteSelecionado | null>(null);
  const [valorCompra, setValorCompra] = useState<number | null>(null);
  const [resultado, setResultado] = useState<ResultadoValidacaoCupom | null>(null);
  const [validando, setValidando] = useState(false);

  async function validar(evento: React.FormEvent) {
    evento.preventDefault();
    if (codigo.trim().length < 3) {
      toast.error("Informe o código do cupom");
      return;
    }
    setValidando(true);
    try {
      setResultado(
        await api.post<ResultadoValidacaoCupom>("/cupons/validar", {
          codigo: codigo.trim(),
          clienteId: cliente?.id,
          valorCompraCentavos: valorCompra ?? undefined,
        }),
      );
    } catch (falha) {
      setResultado(null);
      toast.error(mensagemDeErro(falha));
    } finally {
      setValidando(false);
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Card>
        <CardHeader>
          <CardTitle>Validar cupom</CardTitle>
          <CardDescription>Confira se o cupom é válido antes de aplicar. O uso efetivo acontece ao finalizar a venda no PDV.</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={validar} className="grid gap-4">
            <Campo rotulo="Código" htmlFor="cupom-codigo">
              <Input
                id="cupom-codigo"
                className="font-mono text-lg uppercase"
                placeholder="JRV-XXXX-XXXX"
                value={codigo}
                onChange={(e) => {
                  setCodigo(e.target.value.toUpperCase());
                  setResultado(null);
                }}
                maxLength={40}
              />
            </Campo>
            <Campo rotulo="Cliente (opcional)" ajuda="Cupons de fidelidade só valem para o cliente que os ganhou">
              <ClienteBusca valor={cliente} onChange={setCliente} />
            </Campo>
            <Campo rotulo="Valor da compra (opcional)" htmlFor="cupom-valor" ajuda="Para calcular o desconto e conferir valor mínimo">
              <MoneyInput id="cupom-valor" simbolo={regional.simboloMoeda} valor={valorCompra} onChange={setValorCompra} />
            </Campo>
            <Button type="submit" disabled={validando}>
              {validando ? <Loader2 className="animate-spin" /> : <Search />}
              Validar
            </Button>
          </form>
        </CardContent>
      </Card>

      {resultado ? (
        <Card className={resultado.valido ? "border-emerald-300" : "border-destructive/50"}>
          <CardHeader>
            <CardTitle className={resultado.valido ? "text-emerald-700" : "text-destructive"}>{resultado.valido ? "✓ Cupom válido" : "✗ Cupom inválido"}</CardTitle>
            <CardDescription>{resultado.mensagem}</CardDescription>
          </CardHeader>
          {resultado.cupom ? (
            <CardContent className="space-y-2 text-sm">
              <p className="font-mono text-lg font-semibold">{resultado.cupom.codigo}</p>
              <p>
                <strong>{resultado.cupom.descricaoRecompensa}</strong>
              </p>
              <div className="flex flex-wrap gap-2">
                <StatusCupomBadge status={resultado.cupom.status} />
                <Badge variant="outline">{ORIGEM_CUPOM_LABEL[resultado.cupom.origem]}</Badge>
              </div>
              {resultado.cupom.cliente ? <p>Cliente: {resultado.cupom.cliente.nome}</p> : null}
              <p>Validade: {resultado.cupom.validoAte ? fmt.data(resultado.cupom.validoAte) : "sem validade"}</p>
              {resultado.cupom.valorMinimoCentavos ? <p>Compra mínima: {fmt.moeda(resultado.cupom.valorMinimoCentavos)}</p> : null}
              {resultado.descontoCalculadoCentavos !== null ? <p>Desconto calculado: {fmt.moeda(resultado.descontoCalculadoCentavos)}</p> : null}
            </CardContent>
          ) : null}
        </Card>
      ) : null}
    </div>
  );
}

// =============================================================================
// Lista de cupons
// =============================================================================

function Cupons() {
  const { fmt } = useEmpresa();
  const [status, setStatus] = useState<StatusCupom | typeof TODOS>(TODOS);
  const [origem, setOrigem] = useState<OrigemCupom | typeof TODOS>(TODOS);
  const [codigo, setCodigo] = useState("");
  const termo = useDebounce(codigo.trim(), 350);
  const [cliente, setCliente] = useState<ClienteSelecionado | null>(null);
  const [pagina, setPagina] = useState(1);

  const lista = useApiQuery<Paginado<Cupom>>(`cupons-${status}-${origem}-${termo}-${cliente?.id ?? ""}-${pagina}`, (signal) =>
    api.get("/cupons", {
      query: {
        status: status === TODOS ? undefined : status,
        origem: origem === TODOS ? undefined : origem,
        codigo: termo || undefined,
        clienteId: cliente?.id,
        pagina,
        porPagina: 20,
      },
      signal,
    }),
  );

  const mudar = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPagina(1);
  };

  return (
    <Card>
      <CardHeader className="grid gap-3 md:grid-cols-4">
        <Input placeholder="Código" className="font-mono uppercase" value={codigo} onChange={(e) => mudar(setCodigo)(e.target.value.toUpperCase())} />
        <ClienteBusca valor={cliente} onChange={mudar(setCliente)} placeholder="Filtrar por cliente" />
        <Select value={status} onValueChange={(v) => mudar(setStatus)(v as StatusCupom | typeof TODOS)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todos os status</SelectItem>
            {(Object.keys(STATUS_CUPOM_LABEL) as StatusCupom[]).map((s) => (
              <SelectItem key={s} value={s}>
                {STATUS_CUPOM_LABEL[s]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={origem} onValueChange={(v) => mudar(setOrigem)(v as OrigemCupom | typeof TODOS)}>
          <SelectTrigger className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TODOS}>Todas as origens</SelectItem>
            {(Object.keys(ORIGEM_CUPOM_LABEL) as OrigemCupom[]).map((o) => (
              <SelectItem key={o} value={o}>
                {ORIGEM_CUPOM_LABEL[o]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhum cupom encontrado" /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Código</TableHead>
                  <TableHead>Cliente</TableHead>
                  <TableHead>Recompensa</TableHead>
                  <TableHead className="hidden md:table-cell">Origem</TableHead>
                  <TableHead className="hidden md:table-cell">Validade</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((c) => (
                  <TableRow key={c.id}>
                    <TableCell className="font-mono whitespace-nowrap">{c.codigo}</TableCell>
                    <TableCell>{c.cliente?.nome ?? "—"}</TableCell>
                    <TableCell>{c.descricaoRecompensa}</TableCell>
                    <TableCell className="hidden md:table-cell">{ORIGEM_CUPOM_LABEL[c.origem]}</TableCell>
                    <TableCell className="hidden md:table-cell">
                      {c.utilizadoEm ? `usado em ${fmt.data(c.utilizadoEm)}` : c.validoAte ? fmt.data(c.validoAte) : "Sem validade"}
                    </TableCell>
                    <TableCell>
                      <StatusCupomBadge status={c.status} />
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
  );
}
