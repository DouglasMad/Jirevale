"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Copy, ExternalLink, LogOut, Menu, ShieldAlert } from "lucide-react";
import { toast } from "sonner";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Carregando } from "@/components/shared/feedback";
import { useAuth } from "@/contexts/AuthContext";
import { PAPEL_LABEL } from "@/lib/constants";
import { iniciais, rotuloFuso } from "@/lib/formatters";
import { menuDoPapel, podeAcessar, rotaInicial } from "@/lib/navegacao";
import { cn } from "@/lib/utils";
import type { Empresa, Papel } from "@/types/api";

function Marca() {
  return (
    <div className="flex items-center gap-2 px-2">
      <div className="flex size-8 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground">J</div>
      <span className="text-lg font-semibold tracking-tight">Jirevale</span>
    </div>
  );
}

function Navegacao({ papel, onNavegar }: { papel: Papel; onNavegar?: () => void }) {
  const pathname = usePathname();
  return (
    <nav className="flex flex-col gap-1">
      {menuDoPapel(papel).map((item) => {
        const ativo = pathname === item.href || pathname.startsWith(`${item.href}/`);
        const Icone = item.icone;
        return (
          <Link
            key={item.href}
            href={item.href}
            onClick={onNavegar}
            className={cn(
              "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              ativo ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            <Icone className="size-4" />
            {item.titulo}
          </Link>
        );
      })}
    </nav>
  );
}

function RodapeEmpresa({ empresa }: { empresa: Empresa }) {
  return (
    <div className="space-y-2 rounded-lg border bg-muted/40 p-3 text-xs">
      <p className="font-medium">{empresa.nomeFantasia}</p>
      <p className="text-muted-foreground">
        {empresa.pais === "BR" ? "🇧🇷 Brasil" : "🇵🇹 Portugal"} · {empresa.moeda} · {rotuloFuso(empresa.fusoHorario)}
      </p>
      <div className="flex gap-1">
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            void navigator.clipboard.writeText(empresa.linkAgendamento).then(() => toast.success("Link de agendamento copiado"));
          }}
        >
          <Copy /> Link público
        </Button>
        <Button size="xs" variant="ghost" asChild>
          <a href={`/agendar/${empresa.slug}`} target="_blank" rel="noreferrer" aria-label="Abrir link público">
            <ExternalLink />
          </a>
        </Button>
      </div>
    </div>
  );
}

/**
 * Casca do painel: menu lateral (fixo no desktop, gaveta no mobile), barra
 * superior com o usuário e controle de acesso por papel. Só renderiza as
 * telas com sessão válida; sem sessão redireciona para /login.
 */
export function AppShell({ children }: { children: ReactNode }) {
  const { status, usuario, empresa, logout } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const [menuAberto, setMenuAberto] = useState(false);

  useEffect(() => {
    if (status === "anonimo") {
      router.replace(`/login?redirect=${encodeURIComponent(pathname)}`);
    }
  }, [status, router, pathname]);

  if (status !== "autenticado" || !usuario) {
    return <Carregando texto="Verificando sessão..." className="min-h-screen" />;
  }

  if (!empresa) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 p-6 text-center">
        <ShieldAlert className="size-10 text-muted-foreground" />
        <p className="font-medium">Usuário sem empresa vinculada</p>
        <p className="max-w-md text-sm text-muted-foreground">O painel do Jirevale é usado por equipes de um comércio. Entre com um usuário de empresa.</p>
        <Button variant="outline" onClick={logout}>
          Sair
        </Button>
      </div>
    );
  }

  const permitido = podeAcessar(usuario.papel, pathname);

  return (
    <div className="flex min-h-screen bg-muted/30">
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col gap-6 border-r bg-background p-4 md:flex">
        <Marca />
        <div className="flex-1 overflow-y-auto">
          <Navegacao papel={usuario.papel} />
        </div>
        <RodapeEmpresa empresa={empresa} />
      </aside>

      <Sheet open={menuAberto} onOpenChange={setMenuAberto}>
        <SheetContent side="left" className="w-72 gap-6 p-4">
          <SheetHeader className="p-0">
            <SheetTitle>
              <Marca />
            </SheetTitle>
            <SheetDescription className="sr-only">Menu de navegação</SheetDescription>
          </SheetHeader>
          <div className="flex-1 overflow-y-auto">
            <Navegacao papel={usuario.papel} onNavegar={() => setMenuAberto(false)} />
          </div>
          <RodapeEmpresa empresa={empresa} />
        </SheetContent>
      </Sheet>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b bg-background/95 px-4 backdrop-blur md:px-6">
          <Button variant="ghost" size="icon" className="md:hidden" aria-label="Abrir menu" onClick={() => setMenuAberto(true)}>
            <Menu />
          </Button>
          <p className="truncate text-sm font-medium md:hidden">{empresa.nomeFantasia}</p>
          <div className="ml-auto flex items-center gap-2">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" className="h-9 gap-2 px-2">
                  <Avatar className="size-7">
                    <AvatarFallback className="text-xs">{iniciais(usuario.nome)}</AvatarFallback>
                  </Avatar>
                  <span className="hidden text-left text-sm leading-tight sm:block">
                    <span className="block font-medium">{usuario.nome}</span>
                    <span className="block text-xs text-muted-foreground">{PAPEL_LABEL[usuario.papel]}</span>
                  </span>
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuLabel>
                  <p className="font-medium">{usuario.nome}</p>
                  <p className="text-xs font-normal text-muted-foreground">{usuario.email}</p>
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={logout}>
                  <LogOut /> Sair
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 space-y-6 p-4 md:p-6">
          {permitido ? (
            children
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
              <ShieldAlert className="size-10 text-muted-foreground" />
              <p className="font-medium">Acesso restrito</p>
              <p className="text-sm text-muted-foreground">O perfil {PAPEL_LABEL[usuario.papel]} não tem acesso a esta tela.</p>
              <Button asChild variant="outline">
                <Link href={rotaInicial(usuario.papel)}>Voltar ao início</Link>
              </Button>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}
