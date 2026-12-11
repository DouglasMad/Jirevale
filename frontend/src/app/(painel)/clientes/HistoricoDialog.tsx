"use client";

import { Cake, Gift, Mail, MessageCircle, Pencil, Phone } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { StatusAgendamentoBadge, StatusCupomBadge } from "@/components/shared/badges";
import { Carregando, ErroCarga } from "@/components/shared/feedback";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api } from "@/lib/api";
import { STATUS_AGENDAMENTO_LABEL } from "@/lib/constants";
import { formatDataCivil, linkWhatsapp } from "@/lib/formatters";
import type { Cliente, HistoricoCliente, StatusAgendamento } from "@/types/api";

/** Histórico completo do cliente: perfil, ficha técnica, fidelidade, agendamentos, compras e cupons. */
export function HistoricoDialog({
  clienteId,
  onOpenChange,
  onEditar,
}: {
  clienteId: string | null;
  onOpenChange: (aberto: boolean) => void;
  onEditar?: (cliente: Cliente) => void;
}) {
  const { empresa, fmt } = useEmpresa();
  const historico = useApiQuery<HistoricoCliente>(clienteId ? `historico-${clienteId}` : null, (signal) =>
    api.get(`/clientes/${clienteId}/historico`, { query: { limite: 20 }, signal }),
  );
  const h = historico.data;

  return (
    <Dialog open={clienteId !== null} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle className="flex flex-wrap items-center gap-2">
            {h?.perfil.nome ?? "Histórico do cliente"}
            {h && !h.perfil.ativo ? <Badge variant="secondary">Inativo</Badge> : null}
          </DialogTitle>
          <DialogDescription>Histórico, ficha técnica e fidelidade</DialogDescription>
        </DialogHeader>

        {historico.error ? <ErroCarga erro={historico.error} onRetry={historico.reload} /> : null}
        {historico.loading && !h ? <Carregando /> : null}

        {h ? (
          <div className="space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3 text-sm">
              <div className="space-y-1">
                <p className="flex items-center gap-2">
                  <Phone className="size-4 text-muted-foreground" /> {h.perfil.telefoneFormatado}
                  {h.perfil.aceitaWhatsapp ? (
                    <a href={linkWhatsapp(h.perfil.telefone)} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                      <MessageCircle className="size-3.5" /> WhatsApp
                    </a>
                  ) : (
                    <Badge variant="outline">sem WhatsApp</Badge>
                  )}
                </p>
                {h.perfil.email ? (
                  <p className="flex items-center gap-2">
                    <Mail className="size-4 text-muted-foreground" /> {h.perfil.email}
                  </p>
                ) : null}
                {h.perfil.dataNascimento ? (
                  <p className="flex items-center gap-2">
                    <Cake className="size-4 text-muted-foreground" /> {formatDataCivil(h.perfil.dataNascimento, empresa.idioma)}
                  </p>
                ) : null}
                {h.perfil.documento ? (
                  <p className="text-muted-foreground">
                    {h.perfil.tipoDocumento}: {h.perfil.documentoFormatado ?? h.perfil.documento}
                  </p>
                ) : null}
              </div>
              {onEditar ? (
                <Button variant="outline" size="sm" onClick={() => onEditar(h.perfil)}>
                  <Pencil /> Editar
                </Button>
              ) : null}
            </div>

            <div className="grid gap-3 sm:grid-cols-4">
              <Resumo rotulo="Total gasto" valor={h.resumo.totalGastoFormatado} />
              <Resumo rotulo="Compras" valor={String(h.resumo.totalCompras)} />
              <Resumo rotulo="Ticket médio" valor={fmt.moeda(h.resumo.ticketMedioCentavos)} />
              <Resumo rotulo="Última visita" valor={h.fidelidade.ultimaVisitaEm ? fmt.data(h.fidelidade.ultimaVisitaEm) : "—"} />
            </div>

            <div className="rounded-lg border p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-sm">
                <p className="flex items-center gap-2 font-medium">
                  <Gift className="size-4 text-primary" /> Fidelidade
                </p>
                <p className="text-muted-foreground">{h.fidelidade.totalVisitasAcumuladas} visita(s) no total</p>
              </div>
              {h.fidelidade.regraAtiva && h.fidelidade.visitasNecessarias ? (
                <>
                  <Progress value={h.fidelidade.percentual ?? 0} />
                  <p className="mt-2 text-sm">
                    {h.fidelidade.visitasCicloAtual}/{h.fidelidade.visitasNecessarias} visitas para <strong>{h.fidelidade.regraAtiva.descricaoRecompensa}</strong>
                    {h.fidelidade.visitasRestantes ? ` · faltam ${h.fidelidade.visitasRestantes}` : ""}
                  </p>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Nenhuma regra de fidelidade ativa.</p>
              )}
            </div>

            <Tabs defaultValue="ficha">
              <TabsList className="flex-wrap">
                <TabsTrigger value="ficha">Ficha técnica</TabsTrigger>
                <TabsTrigger value="agendamentos">Agendamentos ({h.ultimosAgendamentos.length})</TabsTrigger>
                <TabsTrigger value="compras">Compras ({h.compras.length})</TabsTrigger>
                <TabsTrigger value="cupons">Cupons ({h.cupons.length})</TabsTrigger>
              </TabsList>

              <TabsContent value="ficha" className="space-y-3 pt-2">
                <div>
                  <p className="mb-1 text-sm font-medium">Observações técnicas</p>
                  <p className="text-sm whitespace-pre-wrap text-muted-foreground">{h.fichaTecnica.observacoesTecnicas || "Nenhuma observação registrada."}</p>
                </div>
                {h.fichaTecnica.dados && Object.keys(h.fichaTecnica.dados).length > 0 ? (
                  <dl className="grid gap-2 sm:grid-cols-2">
                    {Object.entries(h.fichaTecnica.dados).map(([chave, valor]) => (
                      <div key={chave} className="rounded-md border p-2">
                        <dt className="text-xs text-muted-foreground">{chave}</dt>
                        <dd className="text-sm">{typeof valor === "string" ? valor : JSON.stringify(valor)}</dd>
                      </div>
                    ))}
                  </dl>
                ) : (
                  <p className="text-sm text-muted-foreground">Ficha técnica sem campos estruturados.</p>
                )}
                {Object.keys(h.resumo.agendamentosPorStatus).length > 0 ? (
                  <div className="flex flex-wrap gap-2">
                    {Object.entries(h.resumo.agendamentosPorStatus).map(([status, total]) => (
                      <Badge key={status} variant="outline">
                        {STATUS_AGENDAMENTO_LABEL[status as StatusAgendamento] ?? status}: {total}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </TabsContent>

              <TabsContent value="agendamentos" className="pt-2">
                {h.ultimosAgendamentos.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">Nenhum agendamento.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Data</TableHead>
                        <TableHead>Serviço</TableHead>
                        <TableHead>Profissional</TableHead>
                        <TableHead>Status</TableHead>
                        <TableHead className="text-right">Valor</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {h.ultimosAgendamentos.map((a) => (
                        <TableRow key={a.id}>
                          <TableCell className="whitespace-nowrap">{fmt.dataHora(a.inicio)}</TableCell>
                          <TableCell>{a.servico.nome}</TableCell>
                          <TableCell>{a.profissional.nome}</TableCell>
                          <TableCell>
                            <StatusAgendamentoBadge status={a.status} />
                          </TableCell>
                          <TableCell className="text-right tabular-nums">{fmt.moeda(a.precoCentavos)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>

              <TabsContent value="compras" className="space-y-2 pt-2">
                {h.compras.length === 0 ? <p className="py-4 text-sm text-muted-foreground">Nenhuma compra.</p> : null}
                {h.compras.map((c) => (
                  <div key={c.id} className="rounded-lg border p-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-medium">
                        Venda #{c.numero} · {fmt.dataHora(c.concluidaEm ?? c.createdAt)}
                      </p>
                      <div className="flex items-center gap-2">
                        {c.status !== "CONCLUIDA" ? <Badge variant="secondary">{c.status === "CANCELADA" ? "Cancelada" : "Aberta"}</Badge> : null}
                        <span className="font-semibold tabular-nums">{fmt.moeda(c.totalCentavos)}</span>
                      </div>
                    </div>
                    <ul className="mt-1 text-muted-foreground">
                      {c.itens.map((i) => (
                        <li key={i.id} className="flex justify-between gap-2">
                          <span>
                            {i.quantidade}× {i.descricao}
                          </span>
                          <span className="tabular-nums">{fmt.moeda(i.totalCentavos)}</span>
                        </li>
                      ))}
                    </ul>
                    {c.cupomCodigo || c.descontoCentavos > 0 ? (
                      <p className="mt-1 text-xs">
                        {c.cupomCodigo ? `Cupom ${c.cupomCodigo} · ` : ""}desconto {fmt.moeda(c.descontoCentavos)}
                      </p>
                    ) : null}
                  </div>
                ))}
              </TabsContent>

              <TabsContent value="cupons" className="pt-2">
                {h.cupons.length === 0 ? (
                  <p className="py-4 text-sm text-muted-foreground">Nenhum cupom.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Código</TableHead>
                        <TableHead>Recompensa</TableHead>
                        <TableHead>Validade</TableHead>
                        <TableHead>Status</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {h.cupons.map((c) => (
                        <TableRow key={c.id}>
                          <TableCell className="font-mono">{c.codigo}</TableCell>
                          <TableCell>{c.descricaoRecompensa}</TableCell>
                          <TableCell>{c.validoAte ? fmt.data(c.validoAte) : "Sem validade"}</TableCell>
                          <TableCell>
                            <StatusCupomBadge status={c.status} />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </TabsContent>
            </Tabs>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function Resumo({ rotulo, valor }: { rotulo: string; valor: string }) {
  return (
    <div className="rounded-lg border p-3">
      <p className="text-xs text-muted-foreground">{rotulo}</p>
      <p className="font-semibold tabular-nums">{valor}</p>
    </div>
  );
}
