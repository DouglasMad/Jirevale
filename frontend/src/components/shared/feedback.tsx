"use client";

import type { ReactNode } from "react";
import { AlertCircle, Inbox, Loader2, RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { mensagemDeErro } from "@/lib/api";
import { cn } from "@/lib/utils";

export function PageHeader({ titulo, descricao, acoes }: { titulo: string; descricao?: ReactNode; acoes?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        {descricao ? <p className="text-sm text-muted-foreground">{descricao}</p> : null}
      </div>
      {acoes ? <div className="flex flex-wrap items-center gap-2">{acoes}</div> : null}
    </div>
  );
}

export function Carregando({ texto = "Carregando...", className }: { texto?: string; className?: string }) {
  return (
    <div className={cn("flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground", className)}>
      <Loader2 className="size-4 animate-spin" />
      {texto}
    </div>
  );
}

export function Vazio({ titulo, descricao, acao, className }: { titulo: string; descricao?: string; acao?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed py-10 text-center", className)}>
      <Inbox className="size-8 text-muted-foreground" />
      <p className="font-medium">{titulo}</p>
      {descricao ? <p className="max-w-sm text-sm text-muted-foreground">{descricao}</p> : null}
      {acao}
    </div>
  );
}

export function ErroCarga({ erro, onRetry }: { erro: unknown; onRetry?: () => void }) {
  return (
    <Alert variant="destructive">
      <AlertCircle />
      <AlertTitle>Não foi possível carregar</AlertTitle>
      <AlertDescription>
        <p>{mensagemDeErro(erro)}</p>
        {onRetry ? (
          <Button size="sm" variant="outline" className="mt-2" onClick={onRetry}>
            <RotateCw /> Tentar novamente
          </Button>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

/** Campo de formulário com rótulo, ajuda e mensagem de erro. */
export function Campo({
  rotulo,
  htmlFor,
  erro,
  ajuda,
  children,
  className,
}: {
  rotulo: ReactNode;
  htmlFor?: string;
  erro?: string | null;
  ajuda?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("grid gap-1.5", className)}>
      <label htmlFor={htmlFor} className="text-sm font-medium leading-none">
        {rotulo}
      </label>
      {children}
      {erro ? (
        <p className="text-xs text-destructive" role="alert">
          {erro}
        </p>
      ) : ajuda ? (
        <p className="text-xs text-muted-foreground">{ajuda}</p>
      ) : null}
    </div>
  );
}

export function Paginacao({
  pagina,
  totalPaginas,
  total,
  onChange,
}: {
  pagina: number;
  totalPaginas: number;
  total: number;
  onChange: (pagina: number) => void;
}) {
  if (totalPaginas <= 1) {
    return <p className="text-xs text-muted-foreground">{total} registro(s)</p>;
  }
  return (
    <div className="flex items-center justify-between gap-2">
      <p className="text-xs text-muted-foreground">
        Página {pagina} de {totalPaginas} · {total} registro(s)
      </p>
      <div className="flex gap-2">
        <Button size="sm" variant="outline" disabled={pagina <= 1} onClick={() => onChange(pagina - 1)}>
          Anterior
        </Button>
        <Button size="sm" variant="outline" disabled={pagina >= totalPaginas} onClick={() => onChange(pagina + 1)}>
          Próxima
        </Button>
      </div>
    </div>
  );
}
