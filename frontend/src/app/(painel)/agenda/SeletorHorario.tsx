"use client";

import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Carregando } from "@/components/shared/feedback";
import { useApiQuery } from "@/hooks/useApiQuery";
import { api, mensagemDeErro } from "@/lib/api";
import { cn } from "@/lib/utils";

interface DisponibilidadeResponse {
  trabalhaNoDia: boolean;
  janelas: Array<{ inicio: string; fim: string }>;
  slots: Array<{ inicio: string; fim: string; horario: string }>;
}

/**
 * Horários livres do profissional (GET /agendamentos/disponibilidade) ou hora
 * manual quando "encaixe" está ligado (ignora a grade e a jornada).
 */
export function SeletorHorario({
  profissionalId,
  servicoId,
  data,
  hora,
  onHoraChange,
  encaixe,
  onEncaixeChange,
  horaAtual,
}: {
  profissionalId: string | null;
  servicoId: string | null;
  data: string;
  hora: string | null;
  onHoraChange: (hora: string | null) => void;
  encaixe: boolean;
  onEncaixeChange: (valor: boolean) => void;
  /** No reagendamento: horário atual, exibido como referência */
  horaAtual?: string;
}) {
  const habilitado = Boolean(profissionalId && servicoId && data) && !encaixe;
  const { data: disp, loading, error } = useApiQuery<DisponibilidadeResponse>(
    habilitado ? `disp-${profissionalId}-${servicoId}-${data}` : null,
    (signal) => api.get("/agendamentos/disponibilidade", { query: { profissionalId, servicoId, data }, signal }),
  );

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <p className="text-sm font-medium">Horário{horaAtual ? <span className="font-normal text-muted-foreground"> (atual: {horaAtual})</span> : null}</p>
        <label className="flex items-center gap-2 text-sm text-muted-foreground">
          <Switch
            checked={encaixe}
            onCheckedChange={(v) => {
              onEncaixeChange(v);
              onHoraChange(null);
            }}
          />
          Encaixe (hora livre)
        </label>
      </div>
      {encaixe ? (
        <Input type="time" step={300} value={hora ?? ""} onChange={(e) => onHoraChange(e.target.value || null)} className="w-40" />
      ) : !profissionalId || !servicoId ? (
        <p className="text-sm text-muted-foreground">Escolha serviço e profissional para ver os horários livres.</p>
      ) : loading ? (
        <Carregando texto="Buscando horários..." className="py-4" />
      ) : error ? (
        <p className="text-sm text-destructive">{mensagemDeErro(error)}</p>
      ) : disp && !disp.trabalhaNoDia ? (
        <p className="text-sm text-muted-foreground">O profissional não atende nesta data. Use o encaixe se necessário.</p>
      ) : disp && disp.slots.length === 0 ? (
        <p className="text-sm text-muted-foreground">Sem horários livres nesta data.</p>
      ) : (
        <div className="grid max-h-48 grid-cols-4 gap-2 overflow-y-auto sm:grid-cols-6">
          {(disp?.slots ?? []).map((slot) => (
            <button
              key={slot.inicio}
              type="button"
              onClick={() => onHoraChange(slot.horario)}
              className={cn(
                "rounded-md border px-2 py-1.5 text-sm tabular-nums transition-colors",
                hora === slot.horario ? "border-primary bg-primary text-primary-foreground" : "hover:border-primary/50",
              )}
            >
              {slot.horario}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
