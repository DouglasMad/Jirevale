"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError } from "@/lib/api";

interface Estado<T> {
  data: T | null;
  error: ApiError | Error | null;
  loading: boolean;
}

/**
 * Consulta à API com cancelamento automático, recarga manual e chave de
 * dependências. `chave = null` desliga a consulta (ex.: aguardando filtro).
 */
export function useApiQuery<T>(
  chave: string | null,
  buscar: (signal: AbortSignal) => Promise<T>,
): Estado<T> & { reload: () => void; setData: (valor: T | null) => void } {
  const [estado, setEstado] = useState<Estado<T>>({ data: null, error: null, loading: chave !== null });
  const [versao, setVersao] = useState(0);
  const buscarRef = useRef(buscar);
  useEffect(() => {
    buscarRef.current = buscar;
  });

  // Nova chave/recarga: marca "carregando" durante o render (padrão recomendado pelo React
  // para estado derivado de props), evitando setState síncrono dentro do effect.
  const pedido = chave === null ? null : `${chave}#${versao}`;
  const [pedidoAtual, setPedidoAtual] = useState(pedido);
  if (pedido !== pedidoAtual) {
    setPedidoAtual(pedido);
    setEstado((anterior) => (pedido === null ? { data: null, error: null, loading: false } : { ...anterior, loading: true, error: null }));
  }

  useEffect(() => {
    if (chave === null) return;
    const controle = new AbortController();
    buscarRef
      .current(controle.signal)
      .then((data) => {
        if (!controle.signal.aborted) setEstado({ data, error: null, loading: false });
      })
      .catch((erro: unknown) => {
        if (controle.signal.aborted || (erro instanceof DOMException && erro.name === "AbortError")) return;
        setEstado((anterior) => ({
          data: anterior.data,
          error: erro instanceof Error ? erro : new Error(String(erro)),
          loading: false,
        }));
      });
    return () => controle.abort();
  }, [chave, versao]);

  const reload = useCallback(() => setVersao((v) => v + 1), []);
  const setData = useCallback((valor: T | null) => setEstado((anterior) => ({ ...anterior, data: valor })), []);

  return { ...estado, reload, setData };
}
