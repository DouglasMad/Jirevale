"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { StatusMensagemBadge } from "@/components/shared/badges";
import { Carregando, ErroCarga, Paginacao, Vazio } from "@/components/shared/feedback";
import { PeriodoSelector, periodoDoAtalho, type Atalho, type Periodo } from "@/components/shared/PeriodoSelector";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { api } from "@/lib/api";
import { STATUS_MENSAGEM_LABEL, TIPO_MENSAGEM_LABEL } from "@/lib/constants";
import { formatTelefone, somenteDigitos } from "@/lib/formatters";
import type { StatusMensagemWhatsapp, TipoMensagemWhatsapp, WhatsappLog, WhatsappLogsResponse } from "@/types/api";

const TODOS = "todos";

/** Histórico de envios (WhatsappLog) com filtros e detalhe. */
export function Logs() {
  const { fmt } = useEmpresa();
  const hoje = fmt.hoje();
  const [atalho, setAtalho] = useState<Atalho>("7d");
  const [periodo, setPeriodo] = useState<Periodo>(() => periodoDoAtalho("7d", hoje));
  const [tipo, setTipo] = useState<TipoMensagemWhatsapp | typeof TODOS>(TODOS);
  const [status, setStatus] = useState<StatusMensagemWhatsapp | typeof TODOS>(TODOS);
  const [telefoneTexto, setTelefoneTexto] = useState("");
  const telefone = useDebounce(somenteDigitos(telefoneTexto), 400);
  const [pagina, setPagina] = useState(1);
  const [detalhe, setDetalhe] = useState<WhatsappLog | null>(null);

  const chave = [periodo.dataInicio, periodo.dataFim, tipo, status, telefone, pagina].join("|");
  const lista = useApiQuery<WhatsappLogsResponse>(`whatsapp-logs-${chave}`, (signal) =>
    api.get("/whatsapp/logs", {
      query: {
        dataInicio: periodo.dataInicio,
        dataFim: periodo.dataFim,
        tipo: tipo === TODOS ? undefined : tipo,
        status: status === TODOS ? undefined : status,
        telefone: telefone.length >= 3 ? telefone : undefined,
        pagina,
        porPagina: 25,
      },
      signal,
    }),
  );

  const resetar = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setPagina(1);
  };

  return (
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
          <Button variant="outline" size="sm" onClick={lista.reload} disabled={lista.loading}>
            <RefreshCw className={lista.loading ? "animate-spin" : undefined} /> Atualizar
          </Button>
        </div>
        <div className="grid gap-2 sm:grid-cols-3">
          <Input inputMode="tel" placeholder="Telefone (parte do número)" value={telefoneTexto} onChange={(e) => resetar(setTelefoneTexto)(e.target.value)} />
          <Select value={tipo} onValueChange={(v) => resetar(setTipo)(v as TipoMensagemWhatsapp | typeof TODOS)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos os tipos</SelectItem>
              {(Object.keys(TIPO_MENSAGEM_LABEL) as TipoMensagemWhatsapp[]).map((t) => (
                <SelectItem key={t} value={t}>
                  {TIPO_MENSAGEM_LABEL[t]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={status} onValueChange={(v) => resetar(setStatus)(v as StatusMensagemWhatsapp | typeof TODOS)}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TODOS}>Todos os status</SelectItem>
              {(Object.keys(STATUS_MENSAGEM_LABEL) as StatusMensagemWhatsapp[]).map((s) => (
                <SelectItem key={s} value={s}>
                  {STATUS_MENSAGEM_LABEL[s]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        {lista.data ? (
          <div className="flex flex-wrap gap-2">
            {(Object.keys(STATUS_MENSAGEM_LABEL) as StatusMensagemWhatsapp[]).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => resetar(setStatus)(status === s ? TODOS : s)}
                className={status === s ? "rounded-md ring-2 ring-ring" : "rounded-md"}
                aria-pressed={status === s}
              >
                <span className="flex items-center gap-1 text-sm">
                  <StatusMensagemBadge status={s} />
                  <span className="tabular-nums">{lista.data!.totaisPorStatus[s] ?? 0}</span>
                </span>
              </button>
            ))}
          </div>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {lista.error ? <ErroCarga erro={lista.error} onRetry={lista.reload} /> : null}
        {lista.loading && !lista.data ? <Carregando /> : null}
        {lista.data && lista.data.dados.length === 0 ? <Vazio titulo="Nenhuma mensagem no filtro" /> : null}
        {lista.data && lista.data.dados.length > 0 ? (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Data</TableHead>
                  <TableHead>Destino</TableHead>
                  <TableHead className="hidden md:table-cell">Tipo</TableHead>
                  <TableHead className="hidden lg:table-cell">Mensagem</TableHead>
                  <TableHead>Status</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {lista.data.dados.map((l) => (
                  <TableRow key={l.id} className="cursor-pointer" onClick={() => setDetalhe(l)}>
                    <TableCell className="whitespace-nowrap">{fmt.dataHora(l.createdAt)}</TableCell>
                    <TableCell>
                      <p>{l.cliente?.nome ?? "—"}</p>
                      <p className="text-xs text-muted-foreground">{formatTelefone(l.telefoneDestino)}</p>
                    </TableCell>
                    <TableCell className="hidden md:table-cell">{TIPO_MENSAGEM_LABEL[l.tipo]}</TableCell>
                    <TableCell className="hidden max-w-xs truncate lg:table-cell">{l.mensagem}</TableCell>
                    <TableCell>
                      <StatusMensagemBadge status={l.status} />
                      {l.erro ? <p className="max-w-40 truncate text-xs text-destructive">{l.erro}</p> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        ) : null}
        {lista.data ? <Paginacao pagina={lista.data.paginacao.pagina} totalPaginas={lista.data.paginacao.totalPaginas} total={lista.data.paginacao.total} onChange={setPagina} /> : null}
      </CardContent>

      <Dialog open={detalhe !== null} onOpenChange={(v) => !v && setDetalhe(null)}>
        <DialogContent className="sm:max-w-lg">
          {detalhe ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  {TIPO_MENSAGEM_LABEL[detalhe.tipo]} <StatusMensagemBadge status={detalhe.status} />
                </DialogTitle>
                <DialogDescription>
                  {detalhe.cliente?.nome ? `${detalhe.cliente.nome} · ` : ""}
                  {formatTelefone(detalhe.telefoneDestino)} · via {detalhe.provider === "EVOLUTION_API" ? "Evolution API" : "Meta Cloud API"}
                </DialogDescription>
              </DialogHeader>
              <div className="rounded-lg bg-emerald-50 p-3 text-sm whitespace-pre-wrap text-emerald-950">{detalhe.mensagem}</div>
              {detalhe.erro ? <p className="text-sm text-destructive">Erro: {detalhe.erro}</p> : null}
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt className="text-muted-foreground">Criada</dt>
                <dd>{fmt.dataHora(detalhe.createdAt)}</dd>
                <dt className="text-muted-foreground">Enviada</dt>
                <dd>{detalhe.enviadoEm ? fmt.dataHora(detalhe.enviadoEm) : "—"}</dd>
                <dt className="text-muted-foreground">Entregue</dt>
                <dd>{detalhe.entregueEm ? fmt.dataHora(detalhe.entregueEm) : "—"}</dd>
                <dt className="text-muted-foreground">Lida</dt>
                <dd>{detalhe.lidoEm ? fmt.dataHora(detalhe.lidoEm) : "—"}</dd>
                <dt className="text-muted-foreground">Tentativas</dt>
                <dd>{detalhe.tentativas}</dd>
                <dt className="text-muted-foreground">ID no provedor</dt>
                <dd className="truncate font-mono text-xs">{detalhe.providerMessageId ?? "—"}</dd>
              </dl>
            </>
          ) : null}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
