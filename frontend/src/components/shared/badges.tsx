import { Badge } from "@/components/ui/badge";
import {
  STATUS_AGENDAMENTO_COR,
  STATUS_AGENDAMENTO_LABEL,
  STATUS_CUPOM_LABEL,
  STATUS_LANCAMENTO_LABEL,
  STATUS_MENSAGEM_COR,
  STATUS_MENSAGEM_LABEL,
} from "@/lib/constants";
import { cn } from "@/lib/utils";
import type { StatusAgendamento, StatusCupom, StatusLancamento, StatusMensagemWhatsapp } from "@/types/api";

export function StatusAgendamentoBadge({ status, className }: { status: StatusAgendamento; className?: string }) {
  return (
    <Badge variant="outline" className={cn(STATUS_AGENDAMENTO_COR[status], className)}>
      {STATUS_AGENDAMENTO_LABEL[status]}
    </Badge>
  );
}

export function StatusMensagemBadge({ status }: { status: StatusMensagemWhatsapp }) {
  return (
    <Badge variant="outline" className={STATUS_MENSAGEM_COR[status]}>
      {STATUS_MENSAGEM_LABEL[status]}
    </Badge>
  );
}

const COR_LANCAMENTO: Record<StatusLancamento, string> = {
  PENDENTE: "bg-amber-100 text-amber-800 border-amber-200",
  PAGO: "bg-emerald-100 text-emerald-800 border-emerald-200",
  CANCELADO: "bg-zinc-100 text-zinc-600 border-zinc-200",
};

export function StatusLancamentoBadge({ status, vencido }: { status: StatusLancamento; vencido?: boolean }) {
  if (status === "PENDENTE" && vencido) {
    return (
      <Badge variant="outline" className="border-rose-200 bg-rose-100 text-rose-800">
        Vencido
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className={COR_LANCAMENTO[status]}>
      {STATUS_LANCAMENTO_LABEL[status]}
    </Badge>
  );
}

const COR_CUPOM: Record<StatusCupom, string> = {
  ATIVO: "bg-emerald-100 text-emerald-800 border-emerald-200",
  UTILIZADO: "bg-sky-100 text-sky-800 border-sky-200",
  EXPIRADO: "bg-zinc-100 text-zinc-600 border-zinc-200",
  CANCELADO: "bg-rose-100 text-rose-800 border-rose-200",
};

export function StatusCupomBadge({ status }: { status: StatusCupom }) {
  return (
    <Badge variant="outline" className={COR_CUPOM[status]}>
      {STATUS_CUPOM_LABEL[status]}
    </Badge>
  );
}
