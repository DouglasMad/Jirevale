import { z } from "zod";
import {
  StatusMensagemWhatsapp,
  TipoMensagemWhatsapp,
  WhatsappProvider as WhatsappProviderTipo,
} from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";
import { criarPeriodoRefine } from "../../shared/utils/periodo.js";
import { minutosDeHorario } from "../../shared/utils/timezone.js";
import { dataCivilSchema } from "../agendamentos/agendamentos.schema.js";
import { TAMANHO_MAXIMO_TEMPLATE, TIPOS_TEMPLATE_EDITAVEIS } from "./whatsapp.templates.js";

/** Aceita os nomes curtos (EVOLUTION, META_CLOUD) e os do enum (EVOLUTION_API, META_CLOUD_API). */
export const providerSchema = z
  .enum(["EVOLUTION", "META_CLOUD", "EVOLUTION_API", "META_CLOUD_API"], "provider deve ser EVOLUTION ou META_CLOUD")
  .transform((valor) =>
    valor === "EVOLUTION" || valor === "EVOLUTION_API" ? WhatsappProviderTipo.EVOLUTION_API : WhatsappProviderTipo.META_CLOUD_API,
  );

const segredoSchema = (campo: string) =>
  z
    .string(`${campo} deve ser texto`)
    .trim()
    .min(8, `${campo} muito curto`)
    .max(2000, `${campo} muito longo`);

const metaTemplateItemSchema = z.object({
  /** Nome do template aprovado no WhatsApp Manager */
  nome: z
    .string("nome do template é obrigatório")
    .trim()
    .regex(/^[a-z0-9_]{1,512}$/, "nome do template: apenas minúsculas, números e _"),
  /** Código de idioma do template na Meta (ex.: pt_BR, pt_PT) */
  idioma: z
    .string("idioma do template é obrigatório")
    .trim()
    .regex(/^[a-z]{2,3}(_[A-Z]{2})?$/, "idioma do template inválido (ex.: pt_BR, pt_PT)"),
});

export const whatsappConfigSchema = z
  .object({
    /** Obrigatório na primeira configuração */
    provider: providerSchema.optional(),
    ativo: z.boolean("ativo deve ser booleano").optional(),
    /** Número remetente (qualquer formato; normalizado para E.164) */
    numeroRemetente: z.string().trim().max(30).nullable().optional(),
    evolution: z
      .object({
        /** Padrão: EVOLUTION_API_BASE_URL do ambiente */
        baseUrl: z.url("baseUrl deve ser uma URL válida").nullable().optional(),
        /** Padrão: jirevale-<slug da empresa> */
        instancia: z
          .string()
          .trim()
          .regex(/^[A-Za-z0-9_-]{3,80}$/, "instancia: 3 a 80 caracteres (letras, números, _ e -)")
          .optional(),
        /** Token da instância (gravado cifrado). Opcional se a chave global criar a instância */
        apiKey: segredoSchema("apiKey").nullable().optional(),
      })
      .optional(),
    meta: z
      .object({
        phoneNumberId: z.string().trim().regex(/^\d{5,30}$/, "phoneNumberId deve conter apenas dígitos").optional(),
        businessAccountId: z.string().trim().regex(/^\d{5,30}$/, "businessAccountId deve conter apenas dígitos").nullable().optional(),
        /** Access token permanente (gravado cifrado) */
        accessToken: segredoSchema("accessToken").nullable().optional(),
        /** Templates aprovados por tipo de mensagem; null remove o mapeamento */
        templates: z
          .partialRecord(z.enum(TipoMensagemWhatsapp, "tipo de mensagem inválido"), metaTemplateItemSchema)
          .nullable()
          .optional(),
      })
      .optional(),
    automacoes: z
      .object({
        lembreteAtivo: z.boolean().optional(),
        /** Antecedência máxima do lembrete (horas antes do início) */
        lembreteHorasAntes: z.number().int("lembreteHorasAntes deve ser inteiro").min(1).max(72).optional(),
        aniversarioAtivo: z.boolean().optional(),
        /** Horário local (fuso da empresa) a partir do qual os parabéns são enviados */
        aniversarioHorarioEnvio: z
          .string()
          .trim()
          .refine((valor) => {
            const minutos = minutosDeHorario(valor);
            return minutos !== null && minutos < 24 * 60;
          }, "aniversarioHorarioEnvio deve estar no formato HH:mm")
          .optional(),
        cupomGanhoAtivo: z.boolean().optional(),
        reativacaoAtiva: z.boolean().optional(),
      })
      .optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo");

export const tipoTemplateParamSchema = z.object({
  tipo: z.enum(TIPOS_TEMPLATE_EDITAVEIS, "tipo deve ser LEMBRETE_AGENDAMENTO, ANIVERSARIO, CUPOM_GANHO ou REATIVACAO"),
});

export const templateUpdateSchema = z.object({
  /** Texto com variáveis {{nome}}. null restaura o template padrão */
  conteudo: z
    .string("conteudo deve ser texto")
    .trim()
    .min(5, "conteudo muito curto")
    .max(TAMANHO_MAXIMO_TEMPLATE, `conteudo deve ter no máximo ${TAMANHO_MAXIMO_TEMPLATE} caracteres`)
    .nullable(),
});

export const logsQuerySchema = paginacaoQuerySchema
  .extend({
    tipo: z.enum(TipoMensagemWhatsapp, "tipo inválido").optional(),
    status: z.enum(StatusMensagemWhatsapp, "status inválido").optional(),
    clienteId: z.uuid("clienteId inválido").optional(),
    agendamentoId: z.uuid("agendamentoId inválido").optional(),
    /** Busca por parte do telefone de destino */
    telefone: z.string().trim().regex(/^\+?\d{3,16}$/, "telefone inválido").optional(),
    dataInicio: dataCivilSchema.optional(),
    dataFim: dataCivilSchema.optional(),
  })
  .superRefine(criarPeriodoRefine(366));

export const mensagemTesteSchema = z.object({
  telefone: z.string("telefone é obrigatório").trim().min(8, "telefone inválido").max(30, "telefone inválido"),
  mensagem: z.string().trim().min(1).max(1000, "mensagem deve ter no máximo 1000 caracteres").optional(),
});

/** Verificação do webhook da Meta (GET com hub.mode, hub.verify_token e hub.challenge). */
export const metaVerificacaoQuerySchema = z.object({
  "hub.mode": z.string().optional(),
  "hub.verify_token": z.string().optional(),
  "hub.challenge": z.string().max(200).optional(),
});

export type WhatsappConfigInput = z.output<typeof whatsappConfigSchema>;
export type TemplateUpdateInput = z.output<typeof templateUpdateSchema>;
export type LogsQuery = z.output<typeof logsQuerySchema>;
export type MensagemTesteInput = z.output<typeof mensagemTesteSchema>;
export type MetaVerificacaoQuery = z.output<typeof metaVerificacaoQuerySchema>;
