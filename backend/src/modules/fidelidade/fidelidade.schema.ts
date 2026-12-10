import { z } from "zod";
import { OrigemCupom, StatusCupom, TipoRecompensa } from "../../generated/prisma/enums.js";
import { paginacaoQuerySchema } from "../../shared/utils/pagination.js";

// =============================================================================
// Regra de Fidelidade
// =============================================================================

/** Campos da regra sem valores padrão (base para criação e atualização parcial). */
const regraCampos = z.object({
  nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(120),
  ativo: z.boolean("ativo deve ser booleano"),
  visitasNecessarias: z
    .number("visitasNecessarias deve ser numérico")
    .int("visitasNecessarias deve ser inteiro")
    .min(1, "visitasNecessarias deve ser >= 1")
    .max(1000, "visitasNecessarias deve ser <= 1000"),
  tipoRecompensa: z.enum(TipoRecompensa, "tipoRecompensa inválido"),
  /** DESCONTO_PERCENTUAL — pontos-base (1000 = 10,00%) */
  descontoBp: z.number().int().min(1, "descontoBp deve ser >= 1").max(10000, "descontoBp deve ser <= 10000").nullable(),
  /** DESCONTO_VALOR — centavos */
  descontoValorCentavos: z
    .number()
    .int("descontoValorCentavos deve ser inteiro (centavos)")
    .min(1, "descontoValorCentavos deve ser >= 1")
    .max(100_000_000)
    .nullable(),
  /** SERVICO_GRATIS */
  servicoId: z.uuid("servicoId inválido").nullable(),
  /** BRINDE */
  descricaoBrinde: z.string().trim().min(2, "descricaoBrinde muito curta").max(200).nullable(),
  /** Validade do cupom gerado, em dias (validade_dias) */
  validadeCupomDias: z
    .number("validadeCupomDias deve ser numérico")
    .int()
    .min(1, "validadeCupomDias deve ser >= 1")
    .max(3650, "validadeCupomDias deve ser <= 3650"),
});

type RegraCampos = z.output<typeof regraCampos>;

/**
 * Garante que os campos exigidos pelo tipo de recompensa estejam presentes
 * e descarta os que não se aplicam (gravados como null).
 */
const regraCompletaSchema = regraCampos
  .superRefine((regra, ctx) => {
    const exigir = (campo: keyof RegraCampos, mensagem: string): void => {
      if (regra[campo] === null || regra[campo] === undefined) {
        ctx.addIssue({ code: "custom", path: [campo], message: mensagem });
      }
    };

    switch (regra.tipoRecompensa) {
      case TipoRecompensa.DESCONTO_PERCENTUAL:
        exigir("descontoBp", "Informe descontoBp para DESCONTO_PERCENTUAL");
        break;
      case TipoRecompensa.DESCONTO_VALOR:
        exigir("descontoValorCentavos", "Informe descontoValorCentavos para DESCONTO_VALOR");
        break;
      case TipoRecompensa.SERVICO_GRATIS:
        exigir("servicoId", "Informe servicoId para SERVICO_GRATIS");
        break;
      case TipoRecompensa.BRINDE:
        exigir("descricaoBrinde", "Informe descricaoBrinde para BRINDE");
        break;
    }
  })
  .transform((regra) => ({
    ...regra,
    descontoBp: regra.tipoRecompensa === TipoRecompensa.DESCONTO_PERCENTUAL ? regra.descontoBp : null,
    descontoValorCentavos: regra.tipoRecompensa === TipoRecompensa.DESCONTO_VALOR ? regra.descontoValorCentavos : null,
    servicoId: regra.tipoRecompensa === TipoRecompensa.SERVICO_GRATIS ? regra.servicoId : null,
    descricaoBrinde: regra.tipoRecompensa === TipoRecompensa.BRINDE ? regra.descricaoBrinde : null,
  }));

export type RegraFidelidadeDados = z.output<typeof regraCompletaSchema>;

/** POST /fidelidade/regras */
export const regraCreateSchema = z
  .object({
    nome: regraCampos.shape.nome,
    ativo: regraCampos.shape.ativo.default(true),
    visitasNecessarias: regraCampos.shape.visitasNecessarias,
    tipoRecompensa: regraCampos.shape.tipoRecompensa,
    descontoBp: regraCampos.shape.descontoBp.optional().default(null),
    descontoValorCentavos: regraCampos.shape.descontoValorCentavos.optional().default(null),
    servicoId: regraCampos.shape.servicoId.optional().default(null),
    descricaoBrinde: regraCampos.shape.descricaoBrinde.optional().default(null),
    validadeCupomDias: regraCampos.shape.validadeCupomDias.default(30),
  })
  .pipe(regraCompletaSchema);

/** PATCH /fidelidade/regras/:id — campos omitidos são mantidos */
export const regraUpdateSchema = regraCampos
  .partial()
  .refine((dados) => Object.keys(dados).length > 0, "Informe ao menos um campo para atualizar");

export type RegraUpdateInput = z.output<typeof regraUpdateSchema>;

/** Revalida a regra resultante (registro atual + alterações) na atualização. */
export function validarRegraCompleta(dados: RegraCampos): RegraFidelidadeDados {
  return regraCompletaSchema.parse(dados);
}

export const regraListQuerySchema = z.object({
  ativo: z.enum(["true", "false", "todos"]).default("todos"),
});

// =============================================================================
// Cupons
// =============================================================================

export const cupomListQuerySchema = paginacaoQuerySchema.extend({
  status: z.enum(StatusCupom, "status inválido").optional(),
  clienteId: z.uuid("clienteId inválido").optional(),
  origem: z.enum(OrigemCupom, "origem inválida").optional(),
  codigo: z.string().trim().min(1).max(32).optional(),
});

export type CupomListQuery = z.output<typeof cupomListQuerySchema>;

/**
 * Normaliza o código digitado no PDV: maiúsculas, sem espaços e, para
 * códigos do Jirevale digitados sem hífen (JRVABCD2345), recoloca o formato JRV-ABCD-2345.
 */
export function normalizarCodigoCupom(codigo: string): string {
  const limpo = codigo.trim().toUpperCase().replace(/\s+/g, "");
  const semHifen = limpo.replace(/-/g, "");
  if (/^JRV[A-Z0-9]{8}$/.test(semHifen)) {
    return `JRV-${semHifen.slice(3, 7)}-${semHifen.slice(7, 11)}`;
  }
  return limpo;
}

/** POST /cupons/validar */
export const cupomValidarSchema = z.object({
  codigo: z.string("Código é obrigatório").trim().min(3, "Código inválido").max(40).transform(normalizarCodigoCupom),
  /** Cliente da venda — obrigatório para cupons nominais (fidelidade) */
  clienteId: z.uuid("clienteId inválido").optional(),
  /** Valor da compra em centavos, para checar valor mínimo e calcular o desconto */
  valorCompraCentavos: z.number().int("valorCompraCentavos deve ser inteiro (centavos)").min(0).optional(),
  /** Serviços da venda, para cupons do tipo SERVICO_GRATIS */
  servicoIds: z.array(z.uuid("servicoId inválido")).max(100).optional(),
});

export type CupomValidarInput = z.output<typeof cupomValidarSchema>;
