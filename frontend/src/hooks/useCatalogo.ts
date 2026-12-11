"use client";

import { api } from "@/lib/api";
import { useEmpresa } from "@/contexts/AuthContext";
import { useApiQuery } from "@/hooks/useApiQuery";
import type { DisponibilidadeDiaResponse, Paginado, ProfissionalResumo, Servico } from "@/types/api";

/** Serviços ativos da empresa (até 100). */
export function useServicos() {
  return useApiQuery<Servico[]>("servicos-ativos", async (signal) => {
    const resposta = await api.get<Paginado<Servico>>("/servicos", { query: { porPagina: 100, ativo: "true" }, signal });
    return resposta.dados;
  });
}

/**
 * Profissionais que atendem clientes. A API expõe a equipe de atendimento pela
 * agenda do dia (GET /agendamentos/disponibilidade-dia), que exige um serviço:
 * usamos o primeiro serviço ativo e a data de hoje no fuso da empresa.
 */
export function useProfissionais(servicos: Servico[] | null) {
  const { fmt } = useEmpresa();
  const servicoId = servicos?.[0]?.id ?? null;
  return useApiQuery<ProfissionalResumo[]>(servicos === null ? null : `profissionais-${servicoId ?? "nenhum"}`, async (signal) => {
    if (!servicoId) return [];
    const resposta = await api.get<DisponibilidadeDiaResponse>("/agendamentos/disponibilidade-dia", {
      query: { servicoId, data: fmt.hoje() },
      signal,
    });
    return resposta.profissionais.map((p) => p.profissional).sort((a, b) => a.nome.localeCompare(b.nome));
  });
}
