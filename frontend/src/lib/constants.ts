import type {
  MetodoCaixa,
  OrigemLancamento,
  Papel,
  StatusAgendamento,
  StatusCupom,
  StatusLancamento,
  StatusMensagemWhatsapp,
  TipoMensagemWhatsapp,
  TipoMovimentacaoEstoque,
  TipoRecompensa,
} from "@/types/api";

export const PAPEL_LABEL: Record<Papel, string> = {
  ADMIN_GERAL: "Administrador geral",
  DONO: "Dono",
  GERENTE: "Gerente",
  PROFISSIONAL: "Profissional",
  ATENDENTE: "Atendente",
};

export const GESTAO: readonly Papel[] = ["DONO", "GERENTE"];
export const EQUIPE: readonly Papel[] = ["DONO", "GERENTE", "PROFISSIONAL", "ATENDENTE"];

export const METODO_LABEL: Record<MetodoCaixa, string> = {
  PIX: "Pix",
  BOLETO: "Boleto",
  MBWAY: "MB WAY",
  MULTIBANCO: "Multibanco",
  CARTAO_CREDITO: "Cartão de crédito",
  CARTAO_DEBITO: "Cartão de débito",
  DINHEIRO: "Dinheiro",
  TRANSFERENCIA: "Transferência",
  NAO_INFORMADO: "Não informado",
};

export const STATUS_AGENDAMENTO: readonly StatusAgendamento[] = [
  "PENDENTE",
  "CONFIRMADO",
  "EM_ATENDIMENTO",
  "CONCLUIDO",
  "CANCELADO",
  "FALTOU",
];

export const STATUS_AGENDAMENTO_LABEL: Record<StatusAgendamento, string> = {
  PENDENTE: "Pendente",
  CONFIRMADO: "Confirmado",
  EM_ATENDIMENTO: "Em atendimento",
  CONCLUIDO: "Concluído",
  CANCELADO: "Cancelado",
  FALTOU: "Faltou",
};

export const STATUS_AGENDAMENTO_COR: Record<StatusAgendamento, string> = {
  PENDENTE: "bg-amber-100 text-amber-800 border-amber-200",
  CONFIRMADO: "bg-sky-100 text-sky-800 border-sky-200",
  EM_ATENDIMENTO: "bg-violet-100 text-violet-800 border-violet-200",
  CONCLUIDO: "bg-emerald-100 text-emerald-800 border-emerald-200",
  CANCELADO: "bg-zinc-100 text-zinc-600 border-zinc-200",
  FALTOU: "bg-rose-100 text-rose-800 border-rose-200",
};

/** Máquina de estados (igual à do backend). */
export const TRANSICOES_STATUS: Record<StatusAgendamento, readonly StatusAgendamento[]> = {
  PENDENTE: ["CONFIRMADO", "EM_ATENDIMENTO", "CONCLUIDO", "CANCELADO", "FALTOU"],
  CONFIRMADO: ["EM_ATENDIMENTO", "CONCLUIDO", "CANCELADO", "FALTOU"],
  EM_ATENDIMENTO: ["CONCLUIDO", "CANCELADO"],
  CONCLUIDO: [],
  CANCELADO: [],
  FALTOU: [],
};

export const STATUS_REAGENDAVEIS: readonly StatusAgendamento[] = ["PENDENTE", "CONFIRMADO"];

export const TIPO_RECOMPENSA_LABEL: Record<TipoRecompensa, string> = {
  BRINDE: "Brinde",
  DESCONTO_PERCENTUAL: "Desconto percentual",
  DESCONTO_VALOR: "Desconto em valor",
  SERVICO_GRATIS: "Serviço grátis",
};

export const STATUS_CUPOM_LABEL: Record<StatusCupom, string> = {
  ATIVO: "Ativo",
  UTILIZADO: "Utilizado",
  EXPIRADO: "Expirado",
  CANCELADO: "Cancelado",
};

export const MOVIMENTACAO_LABEL: Record<TipoMovimentacaoEstoque, string> = {
  ENTRADA: "Entrada",
  SAIDA: "Saída (venda)",
  AJUSTE: "Ajuste",
  PERDA: "Perda",
};

export const STATUS_LANCAMENTO_LABEL: Record<StatusLancamento, string> = {
  PENDENTE: "Pendente",
  PAGO: "Pago",
  CANCELADO: "Cancelado",
};

export const ORIGEM_LANCAMENTO_LABEL: Record<OrigemLancamento, string> = {
  MANUAL: "Manual",
  VENDA: "Venda (PDV)",
  COMISSAO: "Comissão",
  ESTORNO: "Estorno",
  AGENDAMENTO: "Agendamento",
};

export const TIPO_MENSAGEM_LABEL: Record<TipoMensagemWhatsapp, string> = {
  CONFIRMACAO_AGENDAMENTO: "Confirmação de agendamento",
  LEMBRETE_AGENDAMENTO: "Lembrete de agendamento",
  CANCELAMENTO_AGENDAMENTO: "Cancelamento de agendamento",
  ANIVERSARIO: "Aniversário",
  CUPOM_GANHO: "Cupom ganho",
  REATIVACAO: "Reativação",
  PESQUISA_SATISFACAO: "Pesquisa de satisfação",
  MANUAL: "Manual / teste",
};

export const STATUS_MENSAGEM_LABEL: Record<StatusMensagemWhatsapp, string> = {
  PENDENTE: "Na fila",
  ENVIADO: "Enviado",
  ENTREGUE: "Entregue",
  LIDO: "Lido",
  FALHOU: "Falhou",
};

export const STATUS_MENSAGEM_COR: Record<StatusMensagemWhatsapp, string> = {
  PENDENTE: "bg-amber-100 text-amber-800 border-amber-200",
  ENVIADO: "bg-sky-100 text-sky-800 border-sky-200",
  ENTREGUE: "bg-emerald-100 text-emerald-800 border-emerald-200",
  LIDO: "bg-teal-100 text-teal-800 border-teal-200",
  FALHOU: "bg-rose-100 text-rose-800 border-rose-200",
};

/** Paleta das séries do Recharts (variáveis do tema shadcn). */
export const CORES_GRAFICO = ["var(--chart-1)", "var(--chart-2)", "var(--chart-3)", "var(--chart-4)", "var(--chart-5)"];
