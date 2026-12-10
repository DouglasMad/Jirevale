import { randomUUID, timingSafeEqual } from "node:crypto";
import { env } from "../../config/env.js";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import { Prisma, type Empresa, type PrismaClient, type Usuario } from "../../generated/prisma/client.js";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { ConflictError, ForbiddenError, NotFoundError, UnauthorizedError } from "../../shared/errors/AppError.js";
import { getDummyPasswordHash, hashPassword, verifyPassword } from "../../shared/security/password.js";
import { emitirTokens, hashToken, verifyRefreshToken, type TokensEmitidos } from "../../shared/security/tokens.js";
import { escolherSlugDisponivel, slugify } from "../../shared/utils/slug.js";
import type { AuthContext } from "../../types/fastify.js";
import type { LoginInput, RefreshInput, RegisterEmpresaInput } from "./auth.schema.js";

const MAX_TENTATIVAS_REGISTRO = 3;

// =============================================================================
// DTOs de resposta (nunca expõem senha_hash / refresh_token_hash)
// =============================================================================

export interface UsuarioDTO {
  id: string;
  empresaId: string | null;
  nome: string;
  email: string;
  papel: PapelUsuario;
  telefone: string | null;
  atendeClientes: boolean;
  comissaoServicoBp: number;
  comissaoProdutoBp: number;
  corAgenda: string | null;
  ultimoLoginEm: Date | null;
  createdAt: Date;
}

export interface EmpresaDTO {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  slug: string;
  linkAgendamento: string;
  pais: Empresa["pais"];
  moeda: Empresa["moeda"];
  /** Código BCP 47 ("pt-BR" | "pt-PT") */
  idioma: "pt-BR" | "pt-PT";
  fusoHorario: string;
  tipoDocumento: Empresa["tipoDocumento"];
  documento: string;
  documentoFormatado: string;
  email: string | null;
  telefone: string | null;
  telefoneFormatado: string | null;
  endereco: {
    codigoPostal: string | null;
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    regiao: string | null;
  };
  configuracoes: {
    horarioFuncionamento: Empresa["horarioFuncionamento"];
    intervaloSlotMinutos: number;
    antecedenciaMinimaMinutos: number;
    agendamentoOnlineAtivo: boolean;
    confirmacaoAutomatica: boolean;
    diasInatividadeCliente: number;
  };
  regional: {
    metodosPagamento: string[];
    tiposDocumentoPessoa: string[];
    codigoDiscagem: string;
    fusosHorariosPermitidos: string[];
  };
  logoUrl: string | null;
  ativo: boolean;
  createdAt: Date;
}

export interface AuthResponse {
  usuario: UsuarioDTO;
  empresa: EmpresaDTO | null;
  tokens: TokensEmitidos;
}

export interface MeResponse {
  usuario: UsuarioDTO;
  empresa: EmpresaDTO | null;
}

function toUsuarioDTO(usuario: Usuario): UsuarioDTO {
  return {
    id: usuario.id,
    empresaId: usuario.empresaId,
    nome: usuario.nome,
    email: usuario.email,
    papel: usuario.papel,
    telefone: usuario.telefone,
    atendeClientes: usuario.atendeClientes,
    comissaoServicoBp: usuario.comissaoServicoBp,
    comissaoProdutoBp: usuario.comissaoProdutoBp,
    corAgenda: usuario.corAgenda,
    ultimoLoginEm: usuario.ultimoLoginEm,
    createdAt: usuario.createdAt,
  };
}

function toEmpresaDTO(empresa: Empresa): EmpresaDTO {
  const strategy = CountryFactory.get(empresa.pais);
  return {
    id: empresa.id,
    razaoSocial: empresa.razaoSocial,
    nomeFantasia: empresa.nomeFantasia,
    slug: empresa.slug,
    linkAgendamento: `${env.APP_PUBLIC_URL.replace(/\/+$/, "")}/agendar/${empresa.slug}`,
    pais: empresa.pais,
    moeda: empresa.moeda,
    idioma: empresa.idioma === "pt_BR" ? "pt-BR" : "pt-PT",
    fusoHorario: empresa.fusoHorario,
    tipoDocumento: empresa.tipoDocumento,
    documento: empresa.documento,
    documentoFormatado: strategy.formatarDocumento(empresa.tipoDocumento, empresa.documento),
    email: empresa.email,
    telefone: empresa.telefone,
    telefoneFormatado: empresa.telefone ? strategy.formatarTelefone(empresa.telefone) : null,
    endereco: {
      codigoPostal: empresa.codigoPostal,
      logradouro: empresa.logradouro,
      numero: empresa.numero,
      complemento: empresa.complemento,
      bairro: empresa.bairro,
      cidade: empresa.cidade,
      regiao: empresa.regiao,
    },
    configuracoes: {
      horarioFuncionamento: empresa.horarioFuncionamento,
      intervaloSlotMinutos: empresa.intervaloSlotMinutos,
      antecedenciaMinimaMinutos: empresa.antecedenciaMinimaMinutos,
      agendamentoOnlineAtivo: empresa.agendamentoOnlineAtivo,
      confirmacaoAutomatica: empresa.confirmacaoAutomatica,
      diasInatividadeCliente: empresa.diasInatividadeCliente,
    },
    regional: {
      metodosPagamento: [...strategy.metodosPagamento],
      tiposDocumentoPessoa: [...strategy.tiposDocumentoPessoa],
      codigoDiscagem: strategy.codigoDiscagem,
      fusosHorariosPermitidos: [...strategy.fusosHorariosPermitidos],
    },
    logoUrl: empresa.logoUrl,
    ativo: empresa.ativo,
    createdAt: empresa.createdAt,
  };
}

function isUniqueViolation(erro: unknown): boolean {
  return erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002";
}

/** Garante que o usuário (e sua empresa) podem iniciar ou manter uma sessão. */
function assertPodeAutenticar(usuario: Usuario & { empresa: Empresa | null }): void {
  if (!usuario.ativo) {
    throw new ForbiddenError("Usuário inativo");
  }
  if (usuario.papel !== PapelUsuario.ADMIN_GERAL && !usuario.empresa) {
    throw new ForbiddenError("Usuário sem empresa vinculada");
  }
  if (usuario.empresa && !usuario.empresa.ativo) {
    throw new ForbiddenError("Empresa inativa");
  }
}

function hashesIguais(a: string, b: string): boolean {
  const bufferA = Buffer.from(a, "hex");
  const bufferB = Buffer.from(b, "hex");
  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}

// =============================================================================
// Serviço
// =============================================================================

export class AuthService {
  constructor(private readonly prisma: PrismaClient) {}

  /**
   * Onboarding: cria a Empresa e o usuário DONO na mesma transação.
   * O slug é gerado a partir do nome fantasia e garantido único.
   * Em caso de corrida (P2002), a transação é refeita e as checagens de
   * conflito rodam de novo, devolvendo 409 com a mensagem correta.
   */
  async registerEmpresa(input: RegisterEmpresaInput): Promise<AuthResponse> {
    const senhaHash = await hashPassword(input.dono.senha);

    for (let tentativa = 1; ; tentativa++) {
      try {
        return await this.prisma.$transaction(async (tx) => {
          const emailEmUso = await tx.usuario.findUnique({
            where: { email: input.dono.email },
            select: { id: true },
          });
          if (emailEmUso) {
            throw new ConflictError("Já existe um usuário cadastrado com este e-mail");
          }

          const documentoEmUso = await tx.empresa.findUnique({
            where: { pais_documento: { pais: input.empresa.pais, documento: input.empresa.documento } },
            select: { id: true },
          });
          if (documentoEmUso) {
            throw new ConflictError("Já existe uma empresa cadastrada com este documento");
          }

          const baseSlug = slugify(input.empresa.nomeFantasia);
          const slugsExistentes = await tx.empresa.findMany({
            where: { slug: { startsWith: baseSlug } },
            select: { slug: true },
          });
          const slug = escolherSlugDisponivel(baseSlug, new Set(slugsExistentes.map((e) => e.slug)));

          const empresa = await tx.empresa.create({
            data: {
              razaoSocial: input.empresa.razaoSocial,
              nomeFantasia: input.empresa.nomeFantasia,
              slug,
              pais: input.empresa.pais,
              moeda: input.empresa.moeda,
              idioma: input.empresa.idioma,
              fusoHorario: input.empresa.fusoHorario,
              tipoDocumento: input.empresa.tipoDocumento,
              documento: input.empresa.documento,
              email: input.empresa.email ?? null,
              telefone: input.empresa.telefone ?? null,
              codigoPostal: input.empresa.endereco?.codigoPostal ?? null,
              logradouro: input.empresa.endereco?.logradouro ?? null,
              numero: input.empresa.endereco?.numero ?? null,
              complemento: input.empresa.endereco?.complemento ?? null,
              bairro: input.empresa.endereco?.bairro ?? null,
              cidade: input.empresa.endereco?.cidade ?? null,
              regiao: input.empresa.endereco?.regiao ?? null,
            },
          });

          const usuarioId = randomUUID();
          const tokens = emitirTokens({
            usuario_id: usuarioId,
            empresa_id: empresa.id,
            role: PapelUsuario.DONO,
          });

          const usuario = await tx.usuario.create({
            data: {
              id: usuarioId,
              empresaId: empresa.id,
              nome: input.dono.nome,
              email: input.dono.email,
              senhaHash,
              papel: PapelUsuario.DONO,
              telefone: input.dono.telefone ?? null,
              atendeClientes: true,
              refreshTokenHash: hashToken(tokens.refreshToken),
              ultimoLoginEm: new Date(),
            },
          });

          return {
            usuario: toUsuarioDTO(usuario),
            empresa: toEmpresaDTO(empresa),
            tokens,
          };
        });
      } catch (erro) {
        if (isUniqueViolation(erro) && tentativa < MAX_TENTATIVAS_REGISTRO) {
          continue;
        }
        throw erro;
      }
    }
  }

  async login(input: LoginInput): Promise<AuthResponse> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { email: input.email },
      include: { empresa: true },
    });

    // Sempre executa o scrypt, mesmo sem usuário, para não revelar e-mails cadastrados pelo tempo de resposta
    const senhaValida = await verifyPassword(input.senha, usuario?.senhaHash ?? (await getDummyPasswordHash()));
    if (!usuario || !senhaValida) {
      throw new UnauthorizedError("E-mail ou senha inválidos");
    }

    assertPodeAutenticar(usuario);

    const tokens = emitirTokens({
      usuario_id: usuario.id,
      empresa_id: usuario.empresaId,
      role: usuario.papel,
    });

    const atualizado = await this.prisma.usuario.update({
      where: { id: usuario.id },
      data: {
        refreshTokenHash: hashToken(tokens.refreshToken),
        ultimoLoginEm: new Date(),
      },
    });

    return {
      usuario: toUsuarioDTO(atualizado),
      empresa: usuario.empresa ? toEmpresaDTO(usuario.empresa) : null,
      tokens,
    };
  }

  /**
   * Rotação de refresh token: cada refresh token só pode ser usado uma vez.
   * Reutilização de um token antigo (possível vazamento) encerra a sessão.
   */
  async refresh(input: RefreshInput): Promise<AuthResponse> {
    const claims = verifyRefreshToken(input.refreshToken);
    const hashRecebido = hashToken(input.refreshToken);

    const usuario = await this.prisma.usuario.findUnique({
      where: { id: claims.usuario_id },
      include: { empresa: true },
    });

    if (!usuario || !usuario.refreshTokenHash) {
      throw new UnauthorizedError("Sessão expirada, faça login novamente");
    }

    if (!hashesIguais(usuario.refreshTokenHash, hashRecebido)) {
      await this.prisma.usuario.update({
        where: { id: usuario.id },
        data: { refreshTokenHash: null },
      });
      throw new UnauthorizedError("Refresh token inválido ou já utilizado; sessão encerrada");
    }

    assertPodeAutenticar(usuario);

    const tokens = emitirTokens({
      usuario_id: usuario.id,
      empresa_id: usuario.empresaId,
      role: usuario.papel,
    });

    // Troca atômica: só grava o novo hash se o antigo ainda for o vigente (evita refresh concorrente)
    const { count } = await this.prisma.usuario.updateMany({
      where: { id: usuario.id, refreshTokenHash: hashRecebido },
      data: { refreshTokenHash: hashToken(tokens.refreshToken) },
    });
    if (count === 0) {
      throw new UnauthorizedError("Refresh token já utilizado; faça login novamente");
    }

    return {
      usuario: toUsuarioDTO(usuario),
      empresa: usuario.empresa ? toEmpresaDTO(usuario.empresa) : null,
      tokens,
    };
  }

  async me(auth: AuthContext): Promise<MeResponse> {
    const usuario = await this.prisma.usuario.findUnique({
      where: { id: auth.usuarioId },
      include: { empresa: true },
    });

    if (!usuario || usuario.empresaId !== auth.empresaId) {
      throw new NotFoundError("Usuário não encontrado");
    }

    return {
      usuario: toUsuarioDTO(usuario),
      empresa: usuario.empresa ? toEmpresaDTO(usuario.empresa) : null,
    };
  }
}
