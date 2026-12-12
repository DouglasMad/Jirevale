import { CountryFactory } from "../../core/country/CountryFactory.js";
import { Prisma, type PrismaClient, type Usuario } from "../../generated/prisma/client.js";
import { PapelUsuario, StatusAgendamento, type Pais } from "../../generated/prisma/enums.js";
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { hashPassword } from "../../shared/security/password.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import type { MembroCreateInput, MembroListQuery, MembroSenhaInput, MembroUpdateInput, PapelEquipe } from "./equipe.schema.js";

export interface MembroDTO {
  id: string;
  nome: string;
  email: string;
  papel: PapelUsuario;
  telefone: string | null;
  telefoneFormatado: string | null;
  atendeClientes: boolean;
  comissaoServicoBp: number;
  comissaoProdutoBp: number;
  corAgenda: string | null;
  ativo: boolean;
  ultimoLoginEm: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Quem está executando a operação (vem do token). */
export interface AtorEquipe {
  usuarioId: string;
  role: PapelUsuario;
}

/** Agendamentos que ainda vão acontecer e bloqueiam desativar o profissional. */
const STATUS_AGENDAMENTO_EM_ABERTO = [StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO, StatusAgendamento.EM_ATENDIMENTO];

/** DONO gerencia toda a equipe; GERENTE só profissionais e atendentes. */
const PAPEIS_GERENCIAVEIS: Readonly<Record<PapelUsuario, readonly PapelUsuario[]>> = {
  [PapelUsuario.ADMIN_GERAL]: [],
  [PapelUsuario.DONO]: [PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE],
  [PapelUsuario.GERENTE]: [PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE],
  [PapelUsuario.PROFISSIONAL]: [],
  [PapelUsuario.ATENDENTE]: [],
};

function podeGerenciar(ator: AtorEquipe, papelAlvo: PapelUsuario): boolean {
  return PAPEIS_GERENCIAVEIS[ator.role].includes(papelAlvo);
}

function formatarTelefone(telefone: string | null, paisEmpresa: Pais): string | null {
  if (!telefone) return null;
  const pais = CountryFactory.detectarPaisPorTelefone(telefone) ?? paisEmpresa;
  return CountryFactory.get(pais).formatarTelefone(telefone);
}

export function toMembroDTO(usuario: Usuario, paisEmpresa: Pais): MembroDTO {
  return {
    id: usuario.id,
    nome: usuario.nome,
    email: usuario.email,
    papel: usuario.papel,
    telefone: usuario.telefone,
    telefoneFormatado: formatarTelefone(usuario.telefone, paisEmpresa),
    atendeClientes: usuario.atendeClientes,
    comissaoServicoBp: usuario.comissaoServicoBp,
    comissaoProdutoBp: usuario.comissaoProdutoBp,
    corAgenda: usuario.corAgenda,
    ativo: usuario.ativo,
    ultimoLoginEm: usuario.ultimoLoginEm,
    createdAt: usuario.createdAt,
    updatedAt: usuario.updatedAt,
  };
}

function isUniqueViolation(erro: unknown): boolean {
  return erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002";
}

type Tx = Prisma.TransactionClient;

/**
 * Gestão da equipe do comércio (usuários, perfis e comissões padrão).
 * Toda query é filtrada pelo `empresaId` do token; ADMIN_GERAL nunca é listado nem alterado.
 */
export class EquipeService {
  constructor(private readonly prisma: PrismaClient) {}

  private async paisDaEmpresa(empresaId: string, db: Tx | PrismaClient = this.prisma): Promise<Pais> {
    const empresa = await db.empresa.findUnique({ where: { id: empresaId }, select: { pais: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return empresa.pais;
  }

  private async buscar(empresaId: string, id: string, db: Tx | PrismaClient = this.prisma): Promise<Usuario> {
    const usuario = await db.usuario.findUnique({ where: { empresaId_id: { empresaId, id } } });
    if (!usuario || usuario.papel === PapelUsuario.ADMIN_GERAL) {
      throw new NotFoundError("Membro da equipe não encontrado");
    }
    return usuario;
  }

  /** Telefone em E.164; aceita números do Brasil e de Portugal (sem DDI assume o país da empresa). */
  private normalizarTelefone(telefone: string | null | undefined, pais: Pais): string | null | undefined {
    if (telefone === undefined || telefone === null) return telefone;
    const resultado = CountryFactory.normalizarTelefone(telefone, pais);
    if (!resultado.ok) {
      throw new ValidationError([{ campo: "telefone", mensagem: resultado.mensagem }]);
    }
    return resultado.valor;
  }

  /** E-mail é o login: único em todo o sistema (não só na empresa). */
  private async garantirEmailDisponivel(email: string, db: Tx | PrismaClient, ignorarId?: string): Promise<void> {
    const existente = await db.usuario.findUnique({ where: { email }, select: { id: true } });
    if (existente && existente.id !== ignorarId) {
      throw new ConflictError("Já existe um usuário cadastrado com este e-mail");
    }
  }

  private async contarAgendamentosEmAberto(empresaId: string, profissionalId: string, db: Tx): Promise<number> {
    return db.agendamento.count({
      where: {
        empresaId,
        profissionalId,
        status: { in: STATUS_AGENDAMENTO_EM_ABERTO },
        fim: { gte: new Date() },
      },
    });
  }

  async listar(empresaId: string, filtros: MembroListQuery): Promise<Paginado<MembroDTO>> {
    const pais = await this.paisDaEmpresa(empresaId);

    const where: Prisma.UsuarioWhereInput = { empresaId, papel: { not: PapelUsuario.ADMIN_GERAL } };
    if (filtros.papel) where.papel = filtros.papel;
    if (filtros.ativo !== "todos") where.ativo = filtros.ativo === "true";
    if (filtros.atendeClientes !== undefined) where.atendeClientes = filtros.atendeClientes;
    if (filtros.busca) {
      where.OR = [
        { nome: { contains: filtros.busca, mode: "insensitive" } },
        { email: { contains: filtros.busca, mode: "insensitive" } },
        { telefone: { contains: filtros.busca.replace(/[^\d+]/g, "") || filtros.busca } },
      ];
    }

    const [total, usuarios] = await this.prisma.$transaction([
      this.prisma.usuario.count({ where }),
      this.prisma.usuario.findMany({
        where,
        orderBy: [{ ativo: "desc" }, { nome: "asc" }, { id: "asc" }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      usuarios.map((usuario) => toMembroDTO(usuario, pais)),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<MembroDTO> {
    const [pais, usuario] = await Promise.all([this.paisDaEmpresa(empresaId), this.buscar(empresaId, id)]);
    return toMembroDTO(usuario, pais);
  }

  async criar(empresaId: string, ator: AtorEquipe, input: MembroCreateInput): Promise<MembroDTO> {
    if (!podeGerenciar(ator, input.papel)) {
      throw new ForbiddenError("Seu perfil não pode cadastrar membros com este perfil");
    }

    const pais = await this.paisDaEmpresa(empresaId);
    const telefone = this.normalizarTelefone(input.telefone, pais) ?? null;
    const senhaHash = await hashPassword(input.senha);

    try {
      const usuario = await this.prisma.$transaction(async (tx) => {
        await this.garantirEmailDisponivel(input.email, tx);
        return tx.usuario.create({
          data: {
            empresaId,
            nome: input.nome,
            email: input.email,
            senhaHash,
            papel: input.papel,
            telefone,
            // Padrão: profissionais atendem; os demais perfis só se marcado
            atendeClientes: input.atendeClientes ?? input.papel === PapelUsuario.PROFISSIONAL,
            comissaoServicoBp: input.comissaoServicoBp,
            comissaoProdutoBp: input.comissaoProdutoBp,
            corAgenda: input.corAgenda ?? null,
          },
        });
      });
      return toMembroDTO(usuario, pais);
    } catch (erro) {
      if (isUniqueViolation(erro)) {
        throw new ConflictError("Já existe um usuário cadastrado com este e-mail");
      }
      throw erro;
    }
  }

  /**
   * Regras:
   * - o ator precisa poder gerenciar o perfil atual E o novo perfil do membro;
   * - ninguém altera o próprio perfil nem desativa a própria conta;
   * - a empresa nunca fica sem um DONO ativo;
   * - não desativa nem tira da agenda quem tem agendamentos em aberto;
   * - mudança de perfil ou desativação encerra as sessões do membro.
   */
  async atualizar(empresaId: string, ator: AtorEquipe, id: string, input: MembroUpdateInput): Promise<MembroDTO> {
    const pais = await this.paisDaEmpresa(empresaId);
    const telefone = this.normalizarTelefone(input.telefone, pais);

    try {
      const usuario = await this.prisma.$transaction(async (tx) => {
        const atual = await this.buscar(empresaId, id, tx);
        const proprio = atual.id === ator.usuarioId;

        if (!podeGerenciar(ator, atual.papel) || (input.papel !== undefined && !podeGerenciar(ator, input.papel))) {
          throw new ForbiddenError("Seu perfil não pode alterar este membro da equipe");
        }
        if (proprio && input.papel !== undefined && input.papel !== atual.papel) {
          throw new ForbiddenError("Você não pode alterar o seu próprio perfil");
        }
        if (proprio && input.ativo === false) {
          throw new ForbiddenError("Você não pode desativar a sua própria conta");
        }

        const novoPapel: PapelEquipe | PapelUsuario = input.papel ?? atual.papel;
        const novoAtivo = input.ativo ?? atual.ativo;
        const novoAtende = input.atendeClientes ?? atual.atendeClientes;

        const deixaDeSerDonoAtivo = atual.papel === PapelUsuario.DONO && atual.ativo && (novoPapel !== PapelUsuario.DONO || !novoAtivo);
        if (deixaDeSerDonoAtivo) {
          const outrosDonos = await tx.usuario.count({
            where: { empresaId, papel: PapelUsuario.DONO, ativo: true, id: { not: id } },
          });
          if (outrosDonos === 0) {
            throw new ConflictError("A empresa precisa de ao menos um Dono ativo");
          }
        }

        const saiDaAgenda = atual.ativo && atual.atendeClientes && (!novoAtivo || !novoAtende);
        if (saiDaAgenda) {
          const emAberto = await this.contarAgendamentosEmAberto(empresaId, id, tx);
          if (emAberto > 0) {
            throw new ConflictError(
              `Este profissional tem ${emAberto} agendamento(s) em aberto. Reagende ou cancele antes de ${novoAtivo ? "tirá-lo da agenda" : "desativá-lo"}.`,
              { agendamentosEmAberto: emAberto },
            );
          }
        }

        if (input.email !== undefined && input.email !== atual.email) {
          await this.garantirEmailDisponivel(input.email, tx, id);
        }

        const data: Prisma.UsuarioUpdateInput = {};
        if (input.nome !== undefined) data.nome = input.nome;
        if (input.email !== undefined) data.email = input.email;
        if (input.papel !== undefined) data.papel = input.papel;
        if (telefone !== undefined) data.telefone = telefone;
        if (input.atendeClientes !== undefined) data.atendeClientes = input.atendeClientes;
        if (input.comissaoServicoBp !== undefined) data.comissaoServicoBp = input.comissaoServicoBp;
        if (input.comissaoProdutoBp !== undefined) data.comissaoProdutoBp = input.comissaoProdutoBp;
        if (input.corAgenda !== undefined) data.corAgenda = input.corAgenda;
        if (input.ativo !== undefined) data.ativo = input.ativo;

        // Novo perfil, conta desativada ou novo login: o refresh token deixa de valer.
        // O access token já é recusado pelo authenticate (confere papel e ativo no banco).
        const encerraSessao = novoPapel !== atual.papel || !novoAtivo || (input.email !== undefined && input.email !== atual.email);
        if (encerraSessao) data.refreshTokenHash = null;

        return tx.usuario.update({ where: { empresaId_id: { empresaId, id } }, data });
      });
      return toMembroDTO(usuario, pais);
    } catch (erro) {
      if (isUniqueViolation(erro)) {
        throw new ConflictError("Já existe um usuário cadastrado com este e-mail");
      }
      throw erro;
    }
  }

  /** Define uma nova senha para o membro e encerra as sessões abertas dele. */
  async redefinirSenha(empresaId: string, ator: AtorEquipe, id: string, input: MembroSenhaInput): Promise<void> {
    const atual = await this.buscar(empresaId, id);
    if (!podeGerenciar(ator, atual.papel)) {
      throw new ForbiddenError("Seu perfil não pode redefinir a senha deste membro");
    }
    const senhaHash = await hashPassword(input.senha);
    await this.prisma.usuario.update({
      where: { empresaId_id: { empresaId, id } },
      data: { senhaHash, refreshTokenHash: null },
    });
  }
}
