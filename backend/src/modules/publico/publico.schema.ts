import { z } from "zod";
import { dataCivilSchema, instanteSchema } from "../agendamentos/agendamentos.schema.js";

export const slugParamSchema = z.object({
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Slug inválido")
    .max(80, "Slug inválido"),
});

export const publicoDisponibilidadeQuerySchema = z.object({
  servicoId: z.uuid("servicoId inválido"),
  data: dataCivilSchema,
  /** Opcional: omitido = qualquer profissional */
  profissionalId: z.uuid("profissionalId inválido").optional(),
});

export const publicoAgendarSchema = z.object({
  servicoId: z.uuid("servicoId inválido"),
  /** Opcional: omitido = o sistema escolhe um profissional livre no horário */
  profissionalId: z.uuid("profissionalId inválido").optional(),
  /** Início escolhido entre os slots retornados pela disponibilidade */
  inicio: instanteSchema,
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150, "Nome muito longo"),
  /** Normalizado para E.164 com CountryFactory (país da empresa como padrão) */
  telefone: z.string("Telefone é obrigatório").trim().min(8, "Telefone inválido").max(30, "Telefone inválido"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .max(254, "E-mail muito longo")
    .optional()
    .transform((valor) => (valor === "" ? undefined : valor))
    .pipe(z.email("E-mail inválido").optional()),
  observacoes: z
    .string()
    .trim()
    .max(500, "Observações devem ter no máximo 500 caracteres")
    .optional()
    .transform((valor) => (valor === "" ? undefined : valor)),
  /** Consentimento para receber confirmações e lembretes pelo WhatsApp (LGPD/RGPD) */
  aceitaWhatsapp: z.boolean("aceitaWhatsapp deve ser booleano").default(true),
  /** Opt-in para mensagens de marketing (aniversário, reativação). Padrão: não aceita */
  aceitaMarketing: z.boolean("aceitaMarketing deve ser booleano").default(false),
});

export type PublicoDisponibilidadeQuery = z.output<typeof publicoDisponibilidadeQuerySchema>;
export type PublicoAgendarInput = z.output<typeof publicoAgendarSchema>;
