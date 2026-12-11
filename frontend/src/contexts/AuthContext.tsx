"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { api, ApiError, ouvirSessao, tokenStorage } from "@/lib/api";
import { formatCurrency, formatDate, formatDateTime, formatTime, hojeNoFuso } from "@/lib/formatters";
import { REGIOES, type ConfigRegional } from "@/lib/regional";
import type { AuthResponse, Empresa, MeResponse, Papel, RegisterEmpresaInput, Usuario } from "@/types/api";

type StatusAuth = "carregando" | "autenticado" | "anonimo";

/** Formatadores já amarrados à moeda, idioma e fuso da empresa logada. */
export interface FormatadoresEmpresa {
  moeda: (centavos: number) => string;
  data: (instante: string | Date | null | undefined) => string;
  dataHora: (instante: string | Date | null | undefined) => string;
  hora: (instante: string | Date) => string;
  hoje: () => string;
}

interface AuthContextValue {
  status: StatusAuth;
  usuario: Usuario | null;
  empresa: Empresa | null;
  regional: ConfigRegional | null;
  fmt: FormatadoresEmpresa;
  login: (email: string, senha: string) => Promise<AuthResponse>;
  cadastrar: (dados: RegisterEmpresaInput) => Promise<AuthResponse>;
  logout: () => void;
  recarregar: () => Promise<void>;
  temPapel: (...papeis: Papel[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

const FUSO_PADRAO = "America/Sao_Paulo";

/** Lê a sessão atual em GET /auth/me; null quando não há login válido. */
async function buscarSessao(): Promise<MeResponse | null> {
  if (!tokenStorage.get()) return null;
  try {
    return await api.get<MeResponse>("/auth/me");
  } catch (erro) {
    // Token recusado: descarta. API fora do ar: mantém deslogado, sem apagar os tokens.
    if (erro instanceof ApiError && (erro.status === 401 || erro.status === 403)) tokenStorage.clear();
    return null;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [status, setStatus] = useState<StatusAuth>("carregando");
  const [usuario, setUsuario] = useState<Usuario | null>(null);
  const [empresa, setEmpresa] = useState<Empresa | null>(null);

  const aplicarSessao = useCallback((dados: { usuario: Usuario; empresa: Empresa | null }) => {
    setUsuario(dados.usuario);
    setEmpresa(dados.empresa);
    setStatus("autenticado");
  }, []);

  const limparSessao = useCallback(() => {
    setUsuario(null);
    setEmpresa(null);
    setStatus("anonimo");
  }, []);

  const recarregar = useCallback(async () => {
    const sessao = await buscarSessao();
    if (sessao) aplicarSessao(sessao);
    else limparSessao();
  }, [aplicarSessao, limparSessao]);

  // Carga inicial: o estado só muda no retorno assíncrono (sem setState síncrono no effect)
  useEffect(() => {
    let ativo = true;
    void buscarSessao().then((sessao) => {
      if (!ativo) return;
      if (sessao) aplicarSessao(sessao);
      else limparSessao();
    });
    return () => {
      ativo = false;
    };
  }, [aplicarSessao, limparSessao]);

  useEffect(
    () =>
      ouvirSessao({
        onRenovada: (dados) => aplicarSessao(dados),
        onEncerrada: (motivo) => {
          limparSessao();
          toast.error(motivo);
          router.replace("/login");
        },
      }),
    [aplicarSessao, limparSessao, router],
  );

  const login = useCallback(
    async (email: string, senha: string) => {
      const resposta = await api.post<AuthResponse>("/auth/login", { email, senha }, { auth: false });
      tokenStorage.set(resposta.tokens);
      aplicarSessao(resposta);
      return resposta;
    },
    [aplicarSessao],
  );

  const cadastrar = useCallback(
    async (dados: RegisterEmpresaInput) => {
      const resposta = await api.post<AuthResponse>("/auth/register-empresa", dados, { auth: false });
      tokenStorage.set(resposta.tokens);
      aplicarSessao(resposta);
      return resposta;
    },
    [aplicarSessao],
  );

  const logout = useCallback(() => {
    tokenStorage.clear();
    limparSessao();
    router.replace("/login");
  }, [limparSessao, router]);

  const temPapel = useCallback((...papeis: Papel[]) => (usuario ? papeis.includes(usuario.papel) : false), [usuario]);

  const fmt = useMemo<FormatadoresEmpresa>(() => {
    const moeda = empresa?.moeda ?? "BRL";
    const idioma = empresa?.idioma ?? "pt-BR";
    const fuso = empresa?.fusoHorario ?? FUSO_PADRAO;
    return {
      moeda: (centavos) => formatCurrency(centavos, moeda, idioma),
      data: (instante) => formatDate(instante, fuso, idioma),
      dataHora: (instante) => formatDateTime(instante, fuso, idioma),
      hora: (instante) => formatTime(instante, fuso),
      hoje: () => hojeNoFuso(fuso),
    };
  }, [empresa]);

  const valor = useMemo<AuthContextValue>(
    () => ({
      status,
      usuario,
      empresa,
      regional: empresa ? REGIOES[empresa.pais] : null,
      fmt,
      login,
      cadastrar,
      logout,
      recarregar,
      temPapel,
    }),
    [status, usuario, empresa, fmt, login, cadastrar, logout, recarregar, temPapel],
  );

  return <AuthContext.Provider value={valor}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const contexto = useContext(AuthContext);
  if (!contexto) throw new Error("useAuth deve ser usado dentro de <AuthProvider>");
  return contexto;
}

/** Para telas do painel: garante empresa e usuário (o AppShell só renderiza autenticado). */
export function useEmpresa(): { empresa: Empresa; usuario: Usuario; regional: ConfigRegional; fmt: FormatadoresEmpresa; temPapel: AuthContextValue["temPapel"] } {
  const { empresa, usuario, regional, fmt, temPapel } = useAuth();
  if (!empresa || !usuario || !regional) {
    throw new Error("Sessão sem empresa vinculada");
  }
  return { empresa, usuario, regional, fmt, temPapel };
}

