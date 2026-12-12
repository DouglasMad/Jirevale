import { z } from "zod";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";

/** Papéis que podem ser atribuídos pela tela de equipe (ADMIN_GERAL nunca). */
export const PAPEIS_EQUIPE = [PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE] as const;
export type PapelEquipe = (typeof PAPEIS_EQUIPE)[number];

const emailSchema = z
  .string("E-mail é obrigatório")
  .trim()
  .toLowerCase()
  .max(254, "E-mail muito longo")
  .pipe(z.email("E-mail inválido"));

/** Mesma política de senha do cadastro da empresa. */
export const senhaSchema = z
  .string("Senha é obrigatória")
  .min(8, "Senha deve ter no mínimo 8 caracteres")
  .max(128, "Senha deve ter no máximo 128 caracteres")
  .regex(/[A-Za-z]/, "Senha deve conter ao menos uma letra")
  .regex(/\d/, "Senha deve conter ao menos um número");

/** Comissão em pontos-base (4000 = 40,00%). */
const comissaoBpSchema = (campo: string) =>
  z
    .number(`${campo} deve ser inteiro em pontos-base`)
    .int(`${campo} deve ser inteiro`)
    .min(0, `${campo} não pode ser negativa`)
    .max(10_000, `${campo} deve ser no máximo 10000 (100%)`);

const camposMembro = {
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150, "Nome muito longo"),
  email: emailSchema,
  papel: z.enum(PAPEIS_EQUIPE, "Perfil deve ser DONO, GERENTE, PROFISSIONAL ou ATENDENTE"),
  /** Normalizado para E.164 no service, conforme o país da empresa (aceita BR e PT) */
  telefone: z
    .string()
    .trim()
    .max(30, "Telefone muito longo")
    .nullable()
    .optional()
    .transform((valor) => (valor === "" ? null : valor)),
  /** Aparece na agenda e no link público como profissional */
  atendeClientes: z.boolean("atendeClientes deve ser booleano"),
  comissaoServicoBp: comissaoBpSchema("comissaoServicoBp"),
  comissaoProdutoBp: comissaoBpSchema("comissaoProdutoBp"),
  corAgenda: z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, "Cor deve estar no formato #RRGGBB")
    .transform((valor) => valor.toUpperCase())
    .nullable()
    .optional(),
};

export const membroCreateSchema = z.object({
  nome: camposMembro.nome,
  email: camposMembro.email,
  senha: senhaSchema,
  papel: camposMembro.papel,
  telefone: camposMembro.telefone,
  atendeClientes: camposMembro.atendeClientes.optional(),
  comissaoServicoBp: camposMembro.comissaoServicoBp.default(0),
  comissaoProdutoBp: camposMembro.comissaoProdutoBp.default(0),
  corAgenda: camposMembro.corAgenda,
});

export const membroUpdateSchema = z
  .object({
    nome: camposMembro.nome.optional(),
    email: camposMembro.email.optional(),
    papel: camposMembro.papel.optional(),
    telefone: camposMembro.telefone,
    atendeClientes: camposMembro.atendeClientes.optional(),
    comissaoServicoBp: camposMembro.comissaoServicoBp.optional(),
    comissaoProdutoBp: camposMembro.comissaoProdutoBp.optional(),
    corAgenda: camposMembro.corAgenda,
    ativo: z.boolean("ativo deve ser booleano").optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo para atualizar");

export const membroSenhaSchema = z.object({
  senha: senhaSchema,
});

export const membroListQuerySchema = paginacaoQuerySchema.extend({
  busca: z.string().trim().max(150).optional(),
  papel: z.enum(PAPEIS_EQUIPE, "Perfil inválido").optional(),
  ativo: z.enum(["true", "false", "todos"], "Use true, false ou todos").default("true"),
  atendeClientes: z
    .enum(["true", "false"], "Use true ou false")
    .transform((valor) => valor === "true")
    .optional(),
});

export type MembroCreateInput = z.output<typeof membroCreateSchema>;
export type MembroUpdateInput = z.output<typeof membroUpdateSchema>;
export type MembroSenhaInput = z.output<typeof membroSenhaSchema>;
export type MembroListQuery = z.output<typeof membroListQuerySchema>;
