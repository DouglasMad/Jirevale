"use client";

import { useState } from "react";
import { Check, ChevronsUpDown, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { api } from "@/lib/api";
import { useApiQuery } from "@/hooks/useApiQuery";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";
import type { Cliente, Paginado } from "@/types/api";

export type ClienteSelecionado = Pick<Cliente, "id" | "nome" | "telefoneFormatado">;

/** Busca de cliente por nome, telefone, e-mail ou documento (GET /clientes?busca=). */
export function ClienteBusca({
  valor,
  onChange,
  placeholder = "Buscar cliente...",
  permitirLimpar = true,
}: {
  valor: ClienteSelecionado | null;
  onChange: (cliente: ClienteSelecionado | null) => void;
  placeholder?: string;
  permitirLimpar?: boolean;
}) {
  const [aberto, setAberto] = useState(false);
  const [busca, setBusca] = useState("");
  const termo = useDebounce(busca.trim(), 300);

  const { data, loading } = useApiQuery<Cliente[]>(aberto ? `clientes-busca-${termo}` : null, async (signal) => {
    const resposta = await api.get<Paginado<Cliente>>("/clientes", {
      query: { busca: termo || undefined, porPagina: 15, ordenarPor: termo ? "nome" : "ultimaVisitaEm", ordem: termo ? "asc" : "desc" },
      signal,
    });
    return resposta.dados;
  });

  return (
    <div className="flex gap-2">
      <Popover open={aberto} onOpenChange={setAberto}>
        <PopoverTrigger asChild>
          <Button variant="outline" role="combobox" aria-expanded={aberto} className="w-full justify-between font-normal">
            <span className={cn("flex min-w-0 items-center gap-2 truncate", !valor && "text-muted-foreground")}>
              <UserRound className="size-4 shrink-0" />
              {valor ? (
                <span className="truncate">
                  {valor.nome} <span className="text-muted-foreground">· {valor.telefoneFormatado}</span>
                </span>
              ) : (
                placeholder
              )}
            </span>
            <ChevronsUpDown className="size-4 opacity-50" />
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-(--radix-popover-trigger-width) min-w-72 p-0" align="start">
          <Command shouldFilter={false}>
            <CommandInput placeholder="Nome, telefone, e-mail ou documento" value={busca} onValueChange={setBusca} />
            <CommandList>
              {loading ? <div className="py-6 text-center text-sm text-muted-foreground">Buscando...</div> : null}
              {!loading ? <CommandEmpty>Nenhum cliente encontrado.</CommandEmpty> : null}
              <CommandGroup>
                {(data ?? []).map((cliente) => (
                  <CommandItem
                    key={cliente.id}
                    value={cliente.id}
                    onSelect={() => {
                      onChange({ id: cliente.id, nome: cliente.nome, telefoneFormatado: cliente.telefoneFormatado });
                      setAberto(false);
                    }}
                  >
                    <Check className={cn("size-4", valor?.id === cliente.id ? "opacity-100" : "opacity-0")} />
                    <div className="flex min-w-0 flex-col">
                      <span className="truncate">{cliente.nome}</span>
                      <span className="text-xs text-muted-foreground">{cliente.telefoneFormatado}</span>
                    </div>
                  </CommandItem>
                ))}
              </CommandGroup>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
      {permitirLimpar && valor ? (
        <Button variant="ghost" size="icon" aria-label="Remover cliente" onClick={() => onChange(null)}>
          <X />
        </Button>
      ) : null}
    </div>
  );
}
