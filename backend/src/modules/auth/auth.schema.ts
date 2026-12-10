import { z } from "zod";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import { Pais, TipoDocumento } from "../../generated/prisma/enums.js";

// =============================================================================
// Campos reutilizáveis
// =============================================================================

const emailSchema = z
  .string("E-mail é obrigatório")
  .trim()
  .toLowerCase()
  .max(254, "E-mail muito longo")
  .pipe(z.email("E-mail inválido"));

const senhaSchema = z
  .string("Senha é obrigatória")
  .min(8, "Senha deve ter no mínimo 8 caracteres")
  .max(128, "Senha deve ter no máximo 128 caracteres")
  .regex(/[A-Za-z]/, "Senha deve conter ao menos uma letra")
  .regex(/\d/, "Senha deve conter ao menos um número");

const textoOpcional = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Deve ter no máximo ${max} caracteres`)
    .optional()
    .transform((valor) => (valor && valor.length > 0 ? valor : undefined));

const enderecoSchema = z.object({
  codigoPostal: z.string("Código postal é obrigatório").trim().min(1, "Código postal é obrigatório"),
  logradouro: textoOpcional(200),
  numero: textoOpcional(20),
  complemento: textoOpcional(120),
  bairro: textoOpcional(120),
  cidade: textoOpcional(120),
  regiao: textoOpcional(120),
});

// =============================================================================
// POST /auth/register-empresa
// =============================================================================

const registerEmpresaBaseSchema = z.object({
  empresa: z.object({
    razaoSocial: z.string("Razão social é obrigatória").trim().min(2, "Razão social muito curta").max(200),
    nomeFantasia: z.string("Nome fantasia é obrigatório").trim().min(2, "Nome fantasia muito curto").max(200),
    pais: z.enum(Pais, "País deve ser BR ou PT"),
    /** Opcional: se omitido, é inferido pelo formato do documento */
    tipoDocumento: z.enum(TipoDocumento, "Tipo de documento inválido").optional(),
    documento: z.string("Documento é obrigatório").trim().min(1, "Documento é obrigatório").max(30),
    email: emailSchema.optional(),
    telefone: z.string().trim().min(1).max(30).optional(),
    /** Opcional: se omitido, usa o fuso padrão do país */
    fusoHorario: z.string().trim().min(1).max(64).optional(),
    endereco: enderecoSchema.optional(),
  }),
  dono: z.object({
    nome: z.string("Nome é obrigatório").trim().min(2, "Nome muito curto").max(150),
    email: emailSchema,
    senha: senhaSchema,
    telefone: z.string().trim().min(1).max(30).optional(),
  }),
});

/**
 * Valida as regras regionais via CountryFactory e devolve os dados
 * já normalizados (documento sem pontuação, código postal formatado,
 * telefones em E.164, moeda/idioma/fuso coerentes com o país).
 */
export const registerEmpresaBodySchema = registerEmpresaBaseSchema.transform((dados, ctx) => {
  const strategy = CountryFactory.get(dados.empresa.pais);
  let valido = true;

  const falhar = (path: (string | number)[], message: string): void => {
    valido = false;
    ctx.issues.push({ code: "custom", path, message, input: dados });
  };

  // --- Documento ---
  const tipoDocumento = dados.empresa.tipoDocumento ?? strategy.inferirTipoDocumento(dados.empresa.documento);
  let documento = "";
  if (!tipoDocumento) {
    falhar(
      ["empresa", "documento"],
      `Documento não reconhecido para ${strategy.nomePais} (aceitos: ${strategy.tiposDocumentoEmpresa.join(", ")})`,
    );
  } else if (!strategy.tiposDocumentoEmpresa.includes(tipoDocumento)) {
    falhar(
      ["empresa", "tipoDocumento"],
      `${tipoDocumento} não é aceito para empresas em ${strategy.nomePais} (aceitos: ${strategy.tiposDocumentoEmpresa.join(", ")})`,
    );
  } else {
    const resultado = strategy.normalizarDocumento(tipoDocumento, dados.empresa.documento);
    if (resultado.ok) documento = resultado.valor;
    else falhar(["empresa", "documento"], resultado.mensagem);
  }

  // --- Fuso horário ---
  const fusoHorario = dados.empresa.fusoHorario ?? strategy.fusoHorarioPadrao;
  if (!strategy.isFusoHorarioPermitido(fusoHorario)) {
    falhar(
      ["empresa", "fusoHorario"],
      `Fuso horário inválido para ${strategy.nomePais} (aceitos: ${strategy.fusosHorariosPermitidos.join(", ")})`,
    );
  }

  // --- Telefone da empresa (sempre do país da empresa) ---
  let telefoneEmpresa: string | undefined;
  if (dados.empresa.telefone) {
    const resultado = strategy.normalizarTelefone(dados.empresa.telefone);
    if (resultado.ok) telefoneEmpresa = resultado.valor;
    else falhar(["empresa", "telefone"], resultado.mensagem);
  }

  // --- Código postal ---
  let endereco: (z.output<typeof enderecoSchema> & { codigoPostal: string }) | undefined;
  if (dados.empresa.endereco) {
    const resultado = strategy.normalizarCodigoPostal(dados.empresa.endereco.codigoPostal);
    if (resultado.ok) endereco = { ...dados.empresa.endereco, codigoPostal: resultado.valor };
    else falhar(["empresa", "endereco", "codigoPostal"], resultado.mensagem);
  }

  // --- Telefone do dono (aceita BR ou PT; sem código internacional assume o país da empresa) ---
  let telefoneDono: string | undefined;
  if (dados.dono.telefone) {
    const resultado = CountryFactory.normalizarTelefone(dados.dono.telefone, dados.empresa.pais);
    if (resultado.ok) telefoneDono = resultado.valor;
    else falhar(["dono", "telefone"], resultado.mensagem);
  }

  if (!valido || !tipoDocumento) {
    return z.NEVER;
  }

  return {
    empresa: {
      razaoSocial: dados.empresa.razaoSocial,
      nomeFantasia: dados.empresa.nomeFantasia,
      pais: strategy.pais,
      moeda: strategy.moeda,
      idioma: strategy.idioma,
      fusoHorario,
      tipoDocumento,
      documento,
      email: dados.empresa.email,
      telefone: telefoneEmpresa,
      endereco,
    },
    dono: {
      nome: dados.dono.nome,
      email: dados.dono.email,
      senha: dados.dono.senha,
      telefone: telefoneDono,
    },
  };
});

export type RegisterEmpresaInput = z.output<typeof registerEmpresaBodySchema>;

// =============================================================================
// POST /auth/login
// =============================================================================

export const loginBodySchema = z.object({
  email: emailSchema,
  senha: z.string("Senha é obrigatória").min(1, "Senha é obrigatória").max(128),
});

export type LoginInput = z.output<typeof loginBodySchema>;

// =============================================================================
// POST /auth/refresh
// =============================================================================

export const refreshBodySchema = z.object({
  refreshToken: z.string("Refresh token é obrigatório").trim().min(20, "Refresh token inválido").max(4096),
});

export type RefreshInput = z.output<typeof refreshBodySchema>;
