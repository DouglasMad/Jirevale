"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ClienteBusca, type ClienteSelecionado } from "@/components/shared/ClienteBusca";
import { Campo } from "@/components/shared/feedback";
import { useEmpresa } from "@/contexts/AuthContext";
import { api, ApiError, mensagemDeErro } from "@/lib/api";
import { METODO_LABEL, STATUS_AGENDAMENTO_LABEL } from "@/lib/constants";
import { duracaoTexto, instanteNoFuso } from "@/lib/formatters";
import type { Agendamento, AlteracaoStatusResponse, MetodoPagamento, ProfissionalResumo, Servico, StatusAgendamento } from "@/types/api";
import { SeletorHorario } from "./SeletorHorario";

// =============================================================================
// Novo agendamento
// =============================================================================

export function NovoAgendamentoDialog({
  aberto,
  onOpenChange,
  servicos,
  profissionais,
  dataInicial,
  profissionalInicial,
  onCriado,
}: {
  aberto: boolean;
  onOpenChange: (aberto: boolean) => void;
  servicos: Servico[];
  profissionais: ProfissionalResumo[];
  dataInicial: string;
  profissionalInicial: string | null;
  onCriado: (agendamento: Agendamento) => void;
}) {
  const { empresa } = useEmpresa();
  const [cliente, setCliente] = useState<ClienteSelecionado | null>(null);
  const [servicoId, setServicoId] = useState<string | null>(null);
  const [profissionalId, setProfissionalId] = useState<string | null>(profissionalInicial);
  const [data, setData] = useState(dataInicial);
  const [hora, setHora] = useState<string | null>(null);
  const [encaixe, setEncaixe] = useState(false);
  const [confirmado, setConfirmado] = useState(true);
  const [observacoes, setObservacoes] = useState("");
  const [erros, setErros] = useState<Record<string, string>>({});
  const [enviando, setEnviando] = useState(false);

  const servico = servicos.find((s) => s.id === servicoId);

  function reiniciar() {
    setCliente(null);
    setServicoId(null);
    setProfissionalId(profissionalInicial);
    setData(dataInicial);
    setHora(null);
    setEncaixe(false);
    setConfirmado(true);
    setObservacoes("");
    setErros({});
  }

  async function salvar() {
    const locais: Record<string, string> = {};
    if (!cliente) locais.clienteId = "Selecione o cliente";
    if (!servicoId) locais.servicoId = "Selecione o serviço";
    if (!profissionalId) locais.profissionalId = "Selecione o profissional";
    if (!data) locais.data = "Informe a data";
    if (!hora) locais.inicio = "Escolha um horário";
    setErros(locais);
    if (Object.keys(locais).length > 0 || !cliente || !servicoId || !profissionalId || !hora) return;

    setEnviando(true);
    try {
      const criado = await api.post<Agendamento>("/agendamentos", {
        clienteId: cliente.id,
        servicoId,
        profissionalId,
        inicio: instanteNoFuso(data, hora, empresa.fusoHorario),
        status: confirmado ? "CONFIRMADO" : "PENDENTE",
        encaixe,
        observacoes: observacoes.trim() || undefined,
      });
      toast.success(`Agendamento criado: ${criado.cliente.nome} às ${criado.horaInicio}`);
      onCriado(criado);
      reiniciar();
      onOpenChange(false);
    } catch (falha) {
      if (falha instanceof ApiError) setErros(falha.fieldErrors);
      toast.error(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <Dialog
      open={aberto}
      onOpenChange={(v) => {
        if (!v) reiniciar();
        onOpenChange(v);
      }}
    >
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Novo agendamento</DialogTitle>
          <DialogDescription>Horários no fuso da empresa ({empresa.fusoHorario}).</DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <Campo rotulo="Cliente" erro={erros.clienteId}>
            <ClienteBusca valor={cliente} onChange={setCliente} />
          </Campo>
          <div className="grid gap-4 sm:grid-cols-2">
            <Campo rotulo="Serviço" erro={erros.servicoId}>
              <Select
                value={servicoId ?? ""}
                onValueChange={(v) => {
                  setServicoId(v);
                  setHora(null);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {servicos.map((s) => (
                    <SelectItem key={s.id} value={s.id}>
                      {s.nome} · {duracaoTexto(s.duracaoMinutos)} · {s.precoFormatado}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo rotulo="Profissional" erro={erros.profissionalId}>
              <Select
                value={profissionalId ?? ""}
                onValueChange={(v) => {
                  setProfissionalId(v);
                  setHora(null);
                }}
              >
                <SelectTrigger className="w-full">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {profissionais.map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.nome}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Campo>
            <Campo rotulo="Data" erro={erros.data}>
              <Input
                type="date"
                value={data}
                onChange={(e) => {
                  setData(e.target.value);
                  setHora(null);
                }}
              />
            </Campo>
            <label className="flex items-center gap-2 self-end pb-2 text-sm">
              <Switch checked={confirmado} onCheckedChange={setConfirmado} />
              Já confirmado
            </label>
          </div>
          <div>
            <SeletorHorario
              profissionalId={profissionalId}
              servicoId={servicoId}
              data={data}
              hora={hora}
              onHoraChange={setHora}
              encaixe={encaixe}
              onEncaixeChange={setEncaixe}
            />
            {erros.inicio ? <p className="mt-1 text-xs text-destructive">{erros.inicio}</p> : null}
          </div>
          {servico && hora ? (
            <p className="rounded-md bg-muted px-3 py-2 text-sm">
              {servico.nome} às <strong>{hora}</strong> · {duracaoTexto(servico.duracaoMinutos)} · {servico.precoFormatado}
            </p>
          ) : null}
          <Campo rotulo="Observações" erro={erros.observacoes}>
            <Textarea value={observacoes} onChange={(e) => setObservacoes(e.target.value)} rows={2} maxLength={2000} />
          </Campo>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancelar
          </Button>
          <Button onClick={salvar} disabled={enviando}>
            {enviando ? <Loader2 className="animate-spin" /> : null}
            Agendar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// =============================================================================
// Reagendamento
// =============================================================================

export function ReagendarDialog({
  agendamento,
  onOpenChange,
  profissionais,
  onSalvo,
}: {
  agendamento: Agendamento | null;
  onOpenChange: (aberto: boolean) => void;
  profissionais: ProfissionalResumo[];
  onSalvo: (agendamento: Agendamento) => void;
}) {
  return (
    <Dialog open={agendamento !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-xl">
        {agendamento ? (
          <FormularioReagendar key={agendamento.id} agendamento={agendamento} profissionais={profissionais} onSalvo={onSalvo} onFechar={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function FormularioReagendar({
  agendamento,
  profissionais,
  onSalvo,
  onFechar,
}: {
  agendamento: Agendamento;
  profissionais: ProfissionalResumo[];
  onSalvo: (agendamento: Agendamento) => void;
  onFechar: () => void;
}) {
  const { empresa } = useEmpresa();
  const [data, setData] = useState(agendamento.dataLocal);
  const [profissionalId, setProfissionalId] = useState(agendamento.profissional.id);
  const [hora, setHora] = useState<string | null>(null);
  const [encaixe, setEncaixe] = useState(false);
  const [enviando, setEnviando] = useState(false);

  async function salvar() {
    if (!hora) {
      toast.error("Escolha o novo horário");
      return;
    }
    setEnviando(true);
    try {
      const atualizado = await api.patch<Agendamento>(`/agendamentos/${agendamento.id}/reagendar`, {
        inicio: instanteNoFuso(data, hora, empresa.fusoHorario),
        profissionalId: profissionalId !== agendamento.profissional.id ? profissionalId : undefined,
        encaixe,
      });
      toast.success(`Reagendado para ${atualizado.dataLocal.split("-").reverse().join("/")} às ${atualizado.horaInicio}`);
      onSalvo(atualizado);
      onFechar();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>Reagendar</DialogTitle>
        <DialogDescription>
          {agendamento.cliente.nome} · {agendamento.servico.nome}
        </DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Campo rotulo="Nova data">
            <Input
              type="date"
              value={data}
              onChange={(e) => {
                setData(e.target.value);
                setHora(null);
              }}
            />
          </Campo>
          <Campo rotulo="Profissional">
            <Select
              value={profissionalId}
              onValueChange={(v) => {
                setProfissionalId(v);
                setHora(null);
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {profissionais.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.nome}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Campo>
        </div>
        <SeletorHorario
          profissionalId={profissionalId}
          servicoId={agendamento.servico.id}
          data={data}
          hora={hora}
          onHoraChange={setHora}
          encaixe={encaixe}
          onEncaixeChange={setEncaixe}
          horaAtual={`${agendamento.dataLocal.split("-").reverse().join("/")} ${agendamento.horaInicio}`}
        />
      </div>
      <DialogFooter>
        <Button variant="outline" onClick={onFechar}>
          Cancelar
        </Button>
        <Button onClick={salvar} disabled={enviando || !hora}>
          {enviando ? <Loader2 className="animate-spin" /> : null}
          Confirmar novo horário
        </Button>
      </DialogFooter>
    </>
  );
}

// =============================================================================
// Mudança de status (cancelamento com motivo; conclusão com pagamento)
// =============================================================================

export function StatusDialog({
  alvo,
  onOpenChange,
  onAlterado,
}: {
  alvo: { agendamento: Agendamento; status: StatusAgendamento } | null;
  onOpenChange: (aberto: boolean) => void;
  onAlterado: (resposta: AlteracaoStatusResponse) => void;
}) {
  return (
    <Dialog open={alvo !== null} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        {alvo ? (
          <FormularioStatus key={`${alvo.agendamento.id}-${alvo.status}`} alvo={alvo} onAlterado={onAlterado} onFechar={() => onOpenChange(false)} />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/** Altera o status e avisa o usuário sobre cupom gerado pela fidelidade. */
export async function alterarStatus(
  agendamento: Agendamento,
  status: StatusAgendamento,
  extra: { motivoCancelamento?: string; pago?: boolean; metodoPagamento?: MetodoPagamento } = {},
): Promise<AlteracaoStatusResponse> {
  const resposta = await api.patch<AlteracaoStatusResponse>(`/agendamentos/${agendamento.id}/status`, { status, ...extra });
  toast.success(`${agendamento.cliente.nome}: ${STATUS_AGENDAMENTO_LABEL[status]}`);
  const cupom = resposta.fidelidade?.cupomGerado;
  if (cupom) {
    toast.success(`🎁 Cupom de fidelidade gerado: ${cupom.codigo} (${cupom.descricaoRecompensa})`, { duration: 10_000 });
  }
  return resposta;
}

function FormularioStatus({
  alvo,
  onAlterado,
  onFechar,
}: {
  alvo: { agendamento: Agendamento; status: StatusAgendamento };
  onAlterado: (resposta: AlteracaoStatusResponse) => void;
  onFechar: () => void;
}) {
  const { empresa } = useEmpresa();
  const { agendamento, status } = alvo;
  const [motivo, setMotivo] = useState("");
  const [pago, setPago] = useState(true);
  const [metodo, setMetodo] = useState<MetodoPagamento | null>(empresa.regional.metodosPagamento[0] ?? null);
  const [enviando, setEnviando] = useState(false);

  async function confirmar() {
    setEnviando(true);
    try {
      const extra =
        status === "CANCELADO"
          ? { motivoCancelamento: motivo.trim() || undefined }
          : status === "CONCLUIDO" && pago && metodo
            ? { pago: true, metodoPagamento: metodo }
            : {};
      onAlterado(await alterarStatus(agendamento, status, extra));
      onFechar();
    } catch (falha) {
      toast.error(mensagemDeErro(falha));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{status === "CANCELADO" ? "Cancelar agendamento" : "Concluir atendimento"}</DialogTitle>
        <DialogDescription>
          {agendamento.cliente.nome} · {agendamento.servico.nome} · {agendamento.horaInicio} · {agendamento.precoFormatado}
        </DialogDescription>
      </DialogHeader>
      {status === "CANCELADO" ? (
        <Campo rotulo="Motivo (opcional)">
          <Textarea value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} rows={3} />
        </Campo>
      ) : (
        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            A conclusão contabiliza a visita na fidelidade e lança a receita no financeiro. Para vender produtos junto, finalize pelo PDV.
          </p>
          <label className="flex items-center gap-2 text-sm">
            <Switch checked={pago} onCheckedChange={setPago} />
            Pagamento recebido agora
          </label>
          {pago ? (
            <Campo rotulo="Método de pagamento">
              <Select value={metodo ?? ""} onValueChange={(v) => setMetodo(v as MetodoPagamento)}>
                <SelectTrigger className="w-full">
                  <SelectValue />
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
          ) : (
            <p className="text-xs text-muted-foreground">A receita ficará pendente no financeiro.</p>
          )}
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onFechar}>
          Voltar
        </Button>
        <Button variant={status === "CANCELADO" ? "destructive" : "default"} onClick={confirmar} disabled={enviando || (status === "CONCLUIDO" && pago && !metodo)}>
          {enviando ? <Loader2 className="animate-spin" /> : null}
          {status === "CANCELADO" ? "Cancelar agendamento" : "Concluir"}
        </Button>
      </DialogFooter>
    </>
  );
}
