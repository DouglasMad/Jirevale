/**
 * Estado do ciclo de vida do processo, consultado pelo GET /ready.
 *
 * - `iniciando`: servidor ainda subindo filas/workers — não recebe tráfego.
 * - `pronto`: aceitando tráfego normalmente.
 * - `encerrando`: SIGTERM/SIGINT recebido — /ready passa a responder 503 para o
 *   balanceador tirar a instância de rotação enquanto as requisições em curso terminam.
 */
export type EstadoProcesso = "iniciando" | "pronto" | "encerrando";

let estado: EstadoProcesso = "iniciando";

export function obterEstadoProcesso(): EstadoProcesso {
  return estado;
}

export function marcarProcessoPronto(): void {
  if (estado !== "encerrando") {
    estado = "pronto";
  }
}

export function marcarProcessoEncerrando(): void {
  estado = "encerrando";
}

/** Resolve com o resultado da verificação ou `false` se ela não terminar dentro do prazo. */
export async function verificarComTimeout(verificacao: () => Promise<boolean>, timeoutMs: number): Promise<boolean> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<boolean>((resolve) => {
    temporizador = setTimeout(() => resolve(false), timeoutMs);
    temporizador.unref();
  });
  try {
    return await Promise.race([verificacao().catch(() => false), limite]);
  } finally {
    clearTimeout(temporizador);
  }
}
