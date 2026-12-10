import { z } from "zod";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";

/** Texto opcional: string vazia vira null (limpa o campo); undefined mantém o valor atual. */
const textoNulavel = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Deve ter no máximo ${max} caracteres`)
    .nullable()
    .optional()
    .transform((valor) => (valor === "" ? null : valor));

const booleanoQuery = z.enum(["true", "false"], "Use true ou false").transform((valor) => valor === "true");

const camposServico = {
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150, "Nome muito longo"),
  descricao: textoNulavel(5000),
  categoria: textoNulavel(80),
  duracaoMinutos: z
    .number("duracaoMinutos deve ser um número inteiro de minutos")
    .int("duracaoMinutos deve ser inteiro")
    .min(5, "Duração mínima de 5 minutos")
    .max(720, "Duração máxima de 12 horas"),
  /** Preço em centavos na moeda da empresa (BRL/EUR) */
  precoCentavos: z
    .number("precoCentavos deve ser um inteiro em centavos")
    .int("precoCentavos deve ser inteiro (centavos)")
    .min(0, "Preço não pode ser negativo")
    .max(100_000_000, "Preço acima do limite permitido"),
  /** Comissão específica do serviço em pontos-base (4000 = 40,00%). null = usa a do profissional */
  comissaoBp: z
    .number("comissaoBp deve ser inteiro em pontos-base")
    .int("comissaoBp deve ser inteiro")
    .min(0, "comissaoBp não pode ser negativa")
    .max(10_000, "comissaoBp deve ser no máximo 10000 (100%)")
    .nullable()
    .optional(),
  disponivelOnline: z.boolean("disponivelOnline deve ser booleano").optional(),
};

export const servicoCreateSchema = z.object({
  ...camposServico,
  disponivelOnline: camposServico.disponivelOnline.default(true),
});

export const servicoUpdateSchema = z
  .object({
    nome: camposServico.nome.optional(),
    descricao: camposServico.descricao,
    categoria: camposServico.categoria,
    duracaoMinutos: camposServico.duracaoMinutos.optional(),
    precoCentavos: camposServico.precoCentavos.optional(),
    comissaoBp: camposServico.comissaoBp,
    disponivelOnline: camposServico.disponivelOnline,
    ativo: z.boolean("ativo deve ser booleano").optional(),
  })
  .refine((dados) => Object.values(dados).some((valor) => valor !== undefined), "Informe ao menos um campo para atualizar");

export const servicoListQuerySchema = paginacaoQuerySchema.extend({
  busca: z.string().trim().max(150).optional(),
  categoria: z.string().trim().max(80).optional(),
  ativo: z.enum(["true", "false", "todos"], "Use true, false ou todos").default("true"),
  disponivelOnline: booleanoQuery.optional(),
  ordenarPor: z.enum(["nome", "precoCentavos", "duracaoMinutos", "createdAt"]).default("nome"),
  ordem: z.enum(["asc", "desc"]).default("asc"),
});

export type ServicoCreateInput = z.output<typeof servicoCreateSchema>;
export type ServicoUpdateInput = z.output<typeof servicoUpdateSchema>;
export type ServicoListQuery = z.output<typeof servicoListQuerySchema>;
