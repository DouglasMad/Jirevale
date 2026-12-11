"use client";

import { useMemo, useState } from "react";
import { CalendarClock, ChevronLeft, ChevronRight, MoreHorizontal, Phone, Plus, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusAgendamentoBadge } from "@/components/shared/badges";
import { Carregando, ErroCarga, PageHeader, Vazio } from "@/components/shared/feedback";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useProfissionais, useServicos } from "@/hooks/useCatalogo";
import { api, mensagemDeErro } from "@/lib/api";
import { STATUS_AGENDAMENTO, STATUS_AGENDAMENTO_LABEL, STATUS_REAGENDAVEIS, TRANSICOES_STATUS } from "@/lib/constants";
import { formatDataExtensa, linkWhatsapp, somarDias } from "@/lib/formatters";
import type { Agendamento, Paginado, StatusAgendamento } from "@/types/api";
import { NovoAgendamentoDialog, ReagendarDialog, StatusDialog, alterarStatus } from "./AgendamentoDialogs";

const TODOS = "todos";

function CartaoAgendamento({
  agendamento,
  onStatus,
  onReagendar,
}: {
  agendamento: Agendamento;
  onStatus: (status: StatusAgendamento) => void;
  onReagendar: () => void;
}) {
  const transicoes = TRANSICOES_STATUS[agendamento.status];
  const reagendavel = STATUS_REAGENDAVEIS.includes(agendamento.status);
  const finalizado = transicoes.length === 0;
  return (
    <div
      className="flex items-start gap-3 rounded-lg border bg-background p-3"
      style={{ borderLeft: `4px solid ${agendamento.profissional.corAgenda ?? "var(--primary)"}` }}
    >
      <div className="w-14 shrink-0 text-center">
        <p className="font-semibold tabular-nums">{agendamento.horaInicio}</p>
        <p className="text-xs text-muted-foreground tabular-nums">{agendamento.horaFim}</p>
      </div>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className={finalizado && agendamento.status !== "CONCLUIDO" ? "truncate font-medium line-through opacity-70" : "truncate font-medium"}>
            {agendamento.cliente.nome}
          </p>
          <StatusAgendamentoBadge status={agendamento.status} />
          {agendamento.origem === "LINK_PUBLICO" ? <Badge variant="secondary">Link público</Badge> : null}
        </div>
        <p className="text-sm text-muted-foreground">
          {agendamento.servico.nome} · {agendamento.profissional.nome} · {agendamento.precoFormatado}
        </p>
        <a
          href={linkWhatsapp(agendamento.cliente.telefone)}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-primary"
        >
          <Phone className="size-3" /> {agendamento.cliente.telefoneFormatado}
        </a>
        {agendamento.observacoes ? <p className="text-xs italic text-muted-foreground">“{agendamento.observacoes}”</p> : null}
        {agendamento.motivoCancelamento ? <p className="text-xs text-rose-700">Motivo: {agendamento.motivoCancelamento}</p> : null}
      </div>
      {!finalizado ? (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Ações">
              <MoreHorizontal />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Mudar status</DropdownMenuLabel>
            {transicoes.map((status) => (
              <DropdownMenuItem key={status} onSelect={() => onStatus(status)} variant={status === "CANCELADO" || status === "FALTOU" ? "destructive" : "default"}>
                {STATUS_AGENDAMENTO_LABEL[status]}
              </DropdownMenuItem>
            ))}
            {reagendavel ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={onReagendar}>
                  <CalendarClock /> Reagendar
                </DropdownMenuItem>
              </>
            ) : null}
          </DropdownMenuContent>
        </DropdownMenu>
      ) : null}
    </div>
  );
}

export default function AgendaPage() {
  const { empresa, fmt, usuario } = useEmpresa();
  const hoje = fmt.hoje();
  const [data, setData] = useState(hoje);
  const [profissionalFiltro, setProfissionalFiltro] = useState<string>(usuario.papel === "PROFISSIONAL" ? usuario.id : TODOS);
  const [statusFiltro, setStatusFiltro] = useState<string>(TODOS);
  const [visao, setVisao] = useState<"lista" | "profissional">("lista");
  const [novoAberto, setNovoAberto] = useState(false);
  const [reagendando, setReagendando] = useState<Agendamento | null>(null);
  const [statusAlvo, setStatusAlvo] = useState<{ agendamento: Agendamento; status: StatusAgendamento } | null>(null);

  const servicos = useServicos();
  const profissionais = useProfissionais(servicos.data);

  const chave = `agenda-${data}-${profissionalFiltro}-${statusFiltro}`;
  const agenda = useApiQuery<Paginado<Agendamento>>(chave, (signal) =>
    api.get("/agendamentos", {
      query: {
        dataInicio: data,
        dataFim: data,
        porPagina: 200,
        ordem: "asc",
        profissionalId: profissionalFiltro === TODOS ? undefined : profissionalFiltro,
        status: statusFiltro === TODOS ? undefined : statusFiltro,
      },
      signal,
    }),
  );

  const agendamentos = useMemo(() => agenda.data?.dados ?? [], [agenda.data]);

  const resumo = useMemo(() => {
    const ativos = agendamentos.filter((a) => a.status !== "CANCELADO" && a.status !== "FALTOU");
    return {
      total: agendamentos.length,
      ativos: ativos.length,
      previstoCentavos: ativos.reduce((s, a) => s + a.precoCentavos, 0),
      concluidos: agendamentos.filter((a) => a.status === "CONCLUIDO").length,
    };
  }, [agendamentos]);

  const porProfissional = useMemo(() => {
    const grupos = new Map<string, { nome: string; cor: string | null; itens: Agendamento[] }>();
    for (const a of agendamentos) {
      const grupo = grupos.get(a.profissional.id) ?? { nome: a.profissional.nome, cor: a.profissional.corAgenda, itens: [] };
      grupo.itens.push(a);
      grupos.set(a.profissional.id, grupo);
    }
    return [...grupos.entries()].sort((a, b) => a[1].nome.localeCompare(b[1].nome));
  }, [agendamentos]);

  function substituir(atualizado: Agendamento) {
    if (!agenda.data) return;
    if (atualizado.dataLocal !== data) {
      agenda.reload();
      return;
    }
    agenda.setData({ ...agenda.data, dados: agenda.data.dados.map((a) => (a.id === atualizado.id ? atualizado : a)) });
  }

  async function mudarStatus(agendamento: Agendamento, status: StatusAgendamento) {
    if (status === "CANCELADO" || status === "CONCLUIDO") {
      setStatusAlvo({ agendamento, status });
      return;
    }
    try {
      const resposta = await alterarStatus(agendamento, status);
      substituir(resposta.agendamento);
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    }
  }

  const lista = (itens: Agendamento[]) =>
    itens.map((a) => (
      <CartaoAgendamento key={a.id} agendamento={a} onStatus={(s) => void mudarStatus(a, s)} onReagendar={() => setReagendando(a)} />
    ));

  return (
    <>
      <PageHeader
        titulo="Agenda"
        descricao={formatDataExtensa(data, empresa.idioma)}
        acoes={
          <>
            <Button variant="outline" size="icon" onClick={agenda.reload} aria-label="Atualizar">
              <RefreshCw />
            </Button>
            <Button onClick={() => setNovoAberto(true)} disabled={!servicos.data || servicos.data.length === 0}>
              <Plus /> Novo agendamento
            </Button>
          </>
        }
      />

      <Card>
        <CardContent className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-2">
            <Button variant="outline" size="icon" onClick={() => setData(somarDias(data, -1))} aria-label="Dia anterior">
              <ChevronLeft />
            </Button>
            <Input type="date" value={data} onChange={(e) => e.target.value && setData(e.target.value)} className="w-40" />
            <Button variant="outline" size="icon" onClick={() => setData(somarDias(data, 1))} aria-label="Próximo dia">
              <ChevronRight />
            </Button>
            <Button variant="ghost" onClick={() => setData(hoje)} disabled={data === hoje}>
              Hoje
            </Button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Select value={profissionalFiltro} onValueChange={setProfissionalFiltro}>
              <SelectTrigger className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos os profissionais</SelectItem>
                {(profissionais.data ?? []).map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFiltro} onValueChange={setStatusFiltro}>
              <SelectTrigger className="w-44">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={TODOS}>Todos os status</SelectItem>
                {STATUS_AGENDAMENTO.map((s) => (
                  <SelectItem key={s} value={s}>
                    {STATUS_AGENDAMENTO_LABEL[s]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Tabs value={visao} onValueChange={(v) => setVisao(v as "lista" | "profissional")}>
              <TabsList>
                <TabsTrigger value="lista">Horário</TabsTrigger>
                <TabsTrigger value="profissional">Profissional</TabsTrigger>
              </TabsList>
            </Tabs>
          </div>
        </CardContent>
      </Card>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          ["Agendamentos", String(resumo.total)],
          ["Ativos", String(resumo.ativos)],
          ["Concluídos", String(resumo.concluidos)],
          ["Previsto", fmt.moeda(resumo.previstoCentavos)],
        ].map(([rotulo, valor]) => (
          <div key={rotulo} className="rounded-lg border bg-background px-4 py-3">
            <p className="text-xs text-muted-foreground">{rotulo}</p>
            <p className="text-lg font-semibold tabular-nums">{valor}</p>
          </div>
        ))}
      </div>

      {agenda.error ? <ErroCarga erro={agenda.error} onRetry={agenda.reload} /> : null}
      {servicos.data && servicos.data.length === 0 ? (
        <ErroCarga erro={new Error("Cadastre ao menos um serviço ativo para usar a agenda (API: POST /servicos).")} />
      ) : null}

      {agenda.loading && !agenda.data ? (
        <Carregando />
      ) : agendamentos.length === 0 ? (
        <Vazio titulo="Nenhum agendamento neste dia" acao={<Button onClick={() => setNovoAberto(true)}>Agendar</Button>} />
      ) : visao === "lista" ? (
        <div className="space-y-2">{lista(agendamentos)}</div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {porProfissional.map(([id, grupo]) => (
            <Card key={id}>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-base">
                  <span className="size-3 rounded-full" style={{ background: grupo.cor ?? "var(--primary)" }} />
                  {grupo.nome}
                  <Badge variant="secondary">{grupo.itens.length}</Badge>
                </CardTitle>
              </CardHeader>
              <CardContent className="space-y-2">{lista(grupo.itens)}</CardContent>
            </Card>
          ))}
        </div>
      )}

      {servicos.data ? (
        <NovoAgendamentoDialog
          aberto={novoAberto}
          onOpenChange={setNovoAberto}
          servicos={servicos.data}
          profissionais={profissionais.data ?? []}
          dataInicial={data}
          profissionalInicial={profissionalFiltro === TODOS ? null : profissionalFiltro}
          onCriado={(criado) => {
            if (criado.dataLocal === data) agenda.reload();
            else setData(criado.dataLocal);
          }}
        />
      ) : null}
      <ReagendarDialog
        agendamento={reagendando}
        onOpenChange={(v) => !v && setReagendando(null)}
        profissionais={profissionais.data ?? []}
        onSalvo={substituir}
      />
      <StatusDialog alvo={statusAlvo} onOpenChange={(v) => !v && setStatusAlvo(null)} onAlterado={(r) => substituir(r.agendamento)} />
    </>
  );
}
