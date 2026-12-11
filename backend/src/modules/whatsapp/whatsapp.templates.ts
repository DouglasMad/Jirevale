import type { WhatsappConfig } from "../../generated/prisma/client.js";
import { Idioma, TipoMensagemWhatsapp } from "../../generated/prisma/enums.js";

/** Tipos de mensagem com template editável pelo painel. */
export const TIPOS_TEMPLATE_EDITAVEIS = [
  TipoMensagemWhatsapp.LEMBRETE_AGENDAMENTO,
  TipoMensagemWhatsapp.ANIVERSARIO,
  TipoMensagemWhatsapp.CUPOM_GANHO,
  TipoMensagemWhatsapp.REATIVACAO,
] as const;

export type TipoTemplateEditavel = (typeof TIPOS_TEMPLATE_EDITAVEIS)[number];

/** Tipos com texto gerado pelo sistema (respostas automáticas e teste). */
export type TipoTemplateSistema =
  | typeof TipoMensagemWhatsapp.CONFIRMACAO_AGENDAMENTO
  | typeof TipoMensagemWhatsapp.CANCELAMENTO_AGENDAMENTO;

export type TipoComTemplate = TipoTemplateEditavel | TipoTemplateSistema;

export const VARIAVEIS_POR_TIPO: Readonly<Record<TipoComTemplate, readonly string[]>> = {
  LEMBRETE_AGENDAMENTO: ["cliente_nome", "empresa_nome", "data", "hora", "servico", "profissional", "link_agendamento"],
  ANIVERSARIO: ["cliente_nome", "empresa_nome", "link_agendamento"],
  CUPOM_GANHO: ["cliente_nome", "empresa_nome", "cupom_codigo", "cupom_validade", "recompensa", "link_agendamento"],
  REATIVACAO: ["cliente_nome", "empresa_nome", "dias_sem_visita", "link_agendamento"],
  CONFIRMACAO_AGENDAMENTO: ["cliente_nome", "empresa_nome", "data", "hora", "servico", "profissional", "link_agendamento"],
  CANCELAMENTO_AGENDAMENTO: ["cliente_nome", "empresa_nome", "data", "hora", "servico", "profissional", "link_agendamento"],
};

/** Coluna de WhatsappConfig que guarda o template personalizado de cada tipo. */
export const COLUNA_TEMPLATE: Readonly<Record<TipoComTemplate, keyof WhatsappConfig | null>> = {
  LEMBRETE_AGENDAMENTO: "templateLembrete",
  ANIVERSARIO: "templateAniversario",
  CUPOM_GANHO: "templateCupomGanho",
  REATIVACAO: "templateReativacao",
  CONFIRMACAO_AGENDAMENTO: "templateConfirmacao",
  CANCELAMENTO_AGENDAMENTO: null,
};

const PADROES: Readonly<Record<Idioma, Readonly<Record<TipoComTemplate, string>>>> = {
  [Idioma.pt_BR]: {
    LEMBRETE_AGENDAMENTO:
      "Olá, {{cliente_nome}}! Lembrete do seu horário em {{empresa_nome}}: {{servico}} com {{profissional}} em {{data}} às {{hora}}.\nResponda SIM para confirmar ou NÃO para cancelar.",
    ANIVERSARIO:
      "Feliz aniversário, {{cliente_nome}}! 🎉 Toda a equipe de {{empresa_nome}} deseja um dia incrível. Que tal comemorar com a gente? Agende: {{link_agendamento}}",
    CUPOM_GANHO:
      "Parabéns, {{cliente_nome}}! 🎁 Você ganhou {{recompensa}} em {{empresa_nome}}. Use o cupom {{cupom_codigo}} até {{cupom_validade}}.",
    REATIVACAO:
      "Oi, {{cliente_nome}}! Sentimos sua falta em {{empresa_nome}} — já são {{dias_sem_visita}} dias desde a sua última visita. Agende seu horário: {{link_agendamento}}",
    CONFIRMACAO_AGENDAMENTO: "Obrigado, {{cliente_nome}}! Seu horário de {{data}} às {{hora}} ({{servico}}) está confirmado. ✅",
    CANCELAMENTO_AGENDAMENTO:
      "Tudo bem, {{cliente_nome}}. Seu horário de {{data}} às {{hora}} foi cancelado. Quando quiser, agende de novo: {{link_agendamento}}",
  },
  [Idioma.pt_PT]: {
    LEMBRETE_AGENDAMENTO:
      "Olá, {{cliente_nome}}! Lembramos a sua marcação em {{empresa_nome}}: {{servico}} com {{profissional}} a {{data}} às {{hora}}.\nResponda SIM para confirmar ou NÃO para cancelar.",
    ANIVERSARIO:
      "Parabéns, {{cliente_nome}}! 🎉 Toda a equipa de {{empresa_nome}} deseja-lhe um excelente dia. Marque a sua visita: {{link_agendamento}}",
    CUPOM_GANHO:
      "Parabéns, {{cliente_nome}}! 🎁 Ganhou {{recompensa}} em {{empresa_nome}}. Utilize o cupão {{cupom_codigo}} até {{cupom_validade}}.",
    REATIVACAO:
      "Olá, {{cliente_nome}}! Temos saudades suas em {{empresa_nome}} — já passaram {{dias_sem_visita}} dias desde a sua última visita. Marque já: {{link_agendamento}}",
    CONFIRMACAO_AGENDAMENTO: "Obrigado, {{cliente_nome}}! A sua marcação de {{data}} às {{hora}} ({{servico}}) está confirmada. ✅",
    CANCELAMENTO_AGENDAMENTO:
      "Com certeza, {{cliente_nome}}. A sua marcação de {{data}} às {{hora}} foi cancelada. Quando quiser, marque de novo: {{link_agendamento}}",
  },
};

/** Valores de exemplo para a pré-visualização dos templates no painel. */
export const EXEMPLO_VARIAVEIS: Readonly<Record<string, string>> = {
  cliente_nome: "Maria",
  empresa_nome: "Salão Exemplo",
  data: "15/12/2026",
  hora: "14:30",
  servico: "Corte",
  profissional: "Ana",
  cupom_codigo: "JRV-ABCD-1234",
  cupom_validade: "31/12/2026",
  recompensa: "10% de desconto",
  dias_sem_visita: "60",
  link_agendamento: "https://jirevale.com/agendar/salao-exemplo",
};

const REGEX_VARIAVEL = /\{\{\s*([a-zA-Z_]+)\s*\}\}/g;

export const TAMANHO_MAXIMO_TEMPLATE = 1000;

export function templatePadrao(tipo: TipoComTemplate, idioma: Idioma): string {
  return PADROES[idioma][tipo];
}

/** Template efetivo: o personalizado da empresa ou o padrão do idioma. */
export function templateEfetivo(config: WhatsappConfig | null, tipo: TipoComTemplate, idioma: Idioma): string {
  const coluna = COLUNA_TEMPLATE[tipo];
  const personalizado = config && coluna ? config[coluna] : null;
  return typeof personalizado === "string" && personalizado.trim().length > 0 ? personalizado : templatePadrao(tipo, idioma);
}

/** Variáveis na ordem da primeira ocorrência (base dos parâmetros {{1}}, {{2}}... da Meta). */
export function variaveisUsadas(texto: string): string[] {
  const nomes: string[] = [];
  for (const encontrada of texto.matchAll(REGEX_VARIAVEL)) {
    const nome = (encontrada[1] ?? "").toLowerCase();
    if (!nomes.includes(nome)) nomes.push(nome);
  }
  return nomes;
}

/** Variáveis usadas no texto que não existem para o tipo. */
export function variaveisInvalidas(tipo: TipoComTemplate, texto: string): string[] {
  const permitidas = new Set(VARIAVEIS_POR_TIPO[tipo]);
  return variaveisUsadas(texto).filter((nome) => !permitidas.has(nome));
}

export function renderizarTemplate(texto: string, variaveis: Readonly<Record<string, string>>): string {
  return texto.replace(REGEX_VARIAVEL, (trecho, nome: string) => variaveis[nome.toLowerCase()] ?? trecho);
}

/** Configuração de template aprovado na Meta por tipo (WhatsappConfig.metaTemplates). */
export interface MetaTemplateConfig {
  nome: string;
  idioma: string;
}

export function lerMetaTemplates(valor: unknown): Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>> {
  if (!valor || typeof valor !== "object" || Array.isArray(valor)) return {};
  const resultado: Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>> = {};
  for (const [tipo, item] of Object.entries(valor as Record<string, unknown>)) {
    if (!(tipo in TipoMensagemWhatsapp) || !item || typeof item !== "object") continue;
    const { nome, idioma } = item as Record<string, unknown>;
    if (typeof nome === "string" && typeof idioma === "string") {
      resultado[tipo as TipoMensagemWhatsapp] = { nome, idioma };
    }
  }
  return resultado;
}
