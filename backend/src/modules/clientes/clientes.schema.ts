import { z } from "zod";
import { TipoDocumento } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";
import { isDataCivilValida } from "../../shared/utils/timezone.js";

/** Texto opcional: string vazia vira null (limpa o campo); undefined mantém o valor atual. */
const textoNulavel = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Deve ter no máximo ${max} caracteres`)
    .nullable()
    .optional()
    .transform((valor) => (valor === "" ? null : valor));

const emailNulavel = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, "E-mail muito longo")
  .nullable()
  .optional()
  .transform((valor) => (valor === "" ? null : valor))
  .pipe(z.email("E-mail inválido").nullable().optional());

const dataNascimentoSchema = z
  .string()
  .trim()
  .refine(isDataCivilValida, "dataNascimento deve ser uma data válida no formato AAAA-MM-DD")
  .refine((valor) => valor >= "1900-01-01", "dataNascimento muito antiga")
  .refine((valor) => valor <= new Date().toISOString().slice(0, 10), "dataNascimento não pode estar no futuro")
  .nullable()
  .optional();

const enderecoSchema = z.object({
  codigoPostal: textoNulavel(10),
  logradouro: textoNulavel(200),
  numero: textoNulavel(20),
  complemento: textoNulavel(120),
  bairro: textoNulavel(120),
  cidade: textoNulavel(120),
  regiao: textoNulavel(120),
});

const camposCliente = {
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150),
  /** Normalizado para E.164 no serviço (via CountryFactory, no país da empresa) */
  telefone: z.string("Telefone é obrigatório").trim().min(8, "Telefone inválido").max(30),
  email: emailNulavel,
  dataNascimento: dataNascimentoSchema,
  /** Opcional: se omitido, é inferido pelo formato do documento */
  tipoDocumento: z.enum(TipoDocumento, "Tipo de documento inválido").nullable().optional(),
  documento: textoNulavel(30),
  endereco: enderecoSchema.optional(),
  /** Observações técnicas livres (observacoes_tecnicas) */
  observacoes: textoNulavel(5000),
  /** Ficha técnica estruturada (alergias, fórmulas, preferências...) */
  fichaTecnica: z.record(z.string(), z.unknown()).nullable().optional(),
  aceitaWhatsapp: z.boolean("aceitaWhatsapp deve ser booleano").optional(),
  /** Consentimento para mensagens de marketing (aniversário, reativação) — opt-in (LGPD/RGPD) */
  aceitaMarketing: z.boolean("aceitaMarketing deve ser booleano").optional(),
};

/** POST /clientes */
export const clienteCreateSchema = z.object(camposCliente);
export type ClienteCreateInput = z.output<typeof clienteCreateSchema>;

/** PATCH /clientes/:id — campos omitidos são mantidos; null limpa campos opcionais */
export const clienteUpdateSchema = z
  .object({
    ...camposCliente,
    nome: camposCliente.nome.optional(),
    telefone: camposCliente.telefone.optional(),
    ativo: z.boolean("ativo deve ser booleano").optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo para atualizar");
export type ClienteUpdateInput = z.output<typeof clienteUpdateSchema>;

/** GET /clientes */
export const clienteListQuerySchema = paginacaoQuerySchema.extend({
  /** Busca por nome, e-mail ou telefone */
  busca: z.string().trim().max(100).optional(),
  ativo: z.enum(["true", "false", "todos"]).default("true"),
  ordenarPor: z.enum(["nome", "createdAt", "ultimaVisitaEm"]).default("nome"),
  ordem: z.enum(["asc", "desc"]).default("asc"),
});
export type ClienteListQuery = z.output<typeof clienteListQuerySchema>;

/** GET /clientes/aniversariantes */
export const aniversariantesQuerySchema = z.object({
  /** hoje | semana (hoje + 6 dias) | mes (mês corrente) — no fuso horário da empresa */
  periodo: z.enum(["hoje", "semana", "mes"], "periodo deve ser hoje, semana ou mes").default("hoje"),
});
export type PeriodoAniversario = z.output<typeof aniversariantesQuerySchema>["periodo"];

/** GET /clientes/inativos */
export const inativosQuerySchema = z.object({
  dias: z.coerce.number().int().min(1, "dias deve ser >= 1").max(3650, "dias deve ser <= 3650").default(45),
  /** Inclui clientes cadastrados há mais de `dias` que nunca tiveram visita */
  incluirSemVisita: z
    .enum(["true", "false"])
    .default("false")
    .transform((valor) => valor === "true"),
  limite: z.coerce.number().int().min(1).max(500, "limite deve ser <= 500").default(100),
});
export type InativosQuery = z.output<typeof inativosQuerySchema>;

/** GET /clientes/:id/historico */
export const historicoQuerySchema = z.object({
  limite: z.coerce.number().int().min(1).max(50, "limite deve ser <= 50").default(10),
});
