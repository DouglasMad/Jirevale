import {
  CalendarDays,
  Gift,
  LayoutDashboard,
  MessageCircle,
  Package,
  Scissors,
  ShoppingCart,
  UserCog,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import type { Papel } from "@/types/api";

export interface ItemMenu {
  href: string;
  titulo: string;
  icone: LucideIcon;
  /** Papéis com acesso (espelha o RBAC das rotas da API) */
  papeis: readonly Papel[];
}

export const MENU: readonly ItemMenu[] = [
  { href: "/dashboard", titulo: "Dashboard", icone: LayoutDashboard, papeis: ["DONO", "GERENTE"] },
  { href: "/agenda", titulo: "Agenda", icone: CalendarDays, papeis: ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"] },
  { href: "/pdv", titulo: "PDV", icone: ShoppingCart, papeis: ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"] },
  { href: "/clientes", titulo: "Clientes", icone: Users, papeis: ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"] },
  { href: "/fidelidade", titulo: "Fidelidade", icone: Gift, papeis: ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"] },
  { href: "/estoque", titulo: "Estoque", icone: Package, papeis: ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"] },
  { href: "/servicos", titulo: "Serviços", icone: Scissors, papeis: ["DONO", "GERENTE"] },
  { href: "/equipe", titulo: "Equipe", icone: UserCog, papeis: ["DONO", "GERENTE"] },
  { href: "/financeiro", titulo: "Financeiro", icone: Wallet, papeis: ["DONO", "GERENTE", "PROFISSIONAL"] },
  { href: "/whatsapp", titulo: "WhatsApp", icone: MessageCircle, papeis: ["DONO", "GERENTE"] },
];

export function menuDoPapel(papel: Papel): ItemMenu[] {
  return MENU.filter((item) => item.papeis.includes(papel));
}

export function podeAcessar(papel: Papel, caminho: string): boolean {
  const item = MENU.find((m) => caminho === m.href || caminho.startsWith(`${m.href}/`));
  return item ? item.papeis.includes(papel) : true;
}

/** Tela inicial após o login: gestão vai ao dashboard; equipe, à agenda. */
export function rotaInicial(papel: Papel): string {
  return papel === "DONO" || papel === "GERENTE" ? "/dashboard" : "/agenda";
}
