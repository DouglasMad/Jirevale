import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Prisma, PrismaClient, Servico } from "../../generated/prisma/client.js";
import { ConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import type { ServicoCreateInput, ServicoListQuery, ServicoUpdateInput } from "./servicos.schema.js";

export interface ServicoDTO {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  duracaoMinutos: number;
  precoCentavos: number;
  precoFormatado: string;
  comissaoBp: number | null;
  disponivelOnline: boolean;
  ativo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export type ResultadoRemocaoServico = { removido: true } | { removido: false; desativado: true; servico: ServicoDTO };

export function toServicoDTO(servico: Servico, strategy: CountryStrategy): ServicoDTO {
  return {
    id: servico.id,
    nome: servico.nome,
    descricao: servico.descricao,
    categoria: servico.categoria,
    duracaoMinutos: servico.duracaoMinutos,
    precoCentavos: servico.precoCentavos,
    precoFormatado: strategy.formatarMoeda(servico.precoCentavos),
    comissaoBp: servico.comissaoBp,
    disponivelOnline: servico.disponivelOnline,
    ativo: servico.ativo,
    createdAt: servico.createdAt,
    updatedAt: servico.updatedAt,
  };
}

/** CRUD de serviços. Toda query é filtrada pelo `empresaId` do token. */
export class ServicosService {
  constructor(private readonly prisma: PrismaClient) {}

  private async strategy(empresaId: string): Promise<CountryStrategy> {
    const empresa = await this.prisma.empresa.findUnique({ where: { id: empresaId }, select: { pais: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return CountryFactory.get(empresa.pais);
  }

  private async buscar(empresaId: string, id: string): Promise<Servico> {
    const servico = await this.prisma.servico.findUnique({ where: { empresaId_id: { empresaId, id } } });
    if (!servico) {
      throw new NotFoundError("Serviço não encontrado");
    }
    return servico;
  }

  /** Nome é único por empresa; a comparação ignora maiúsculas/minúsculas. */
  private async garantirNomeDisponivel(empresaId: string, nome: string, ignorarId?: string): Promise<void> {
    const existente = await this.prisma.servico.findFirst({
      where: {
        empresaId,
        nome: { equals: nome, mode: "insensitive" },
        ...(ignorarId ? { id: { not: ignorarId } } : {}),
      },
      select: { id: true, ativo: true },
    });
    if (existente) {
      throw new ConflictError(
        existente.ativo
          ? "Já existe um serviço com este nome"
          : "Já existe um serviço inativo com este nome; reative-o em vez de criar outro",
        { servicoId: existente.id },
      );
    }
  }

  async listar(empresaId: string, filtros: ServicoListQuery): Promise<Paginado<ServicoDTO>> {
    const strategy = await this.strategy(empresaId);

    const where: Prisma.ServicoWhereInput = { empresaId };
    if (filtros.ativo !== "todos") where.ativo = filtros.ativo === "true";
    if (filtros.disponivelOnline !== undefined) where.disponivelOnline = filtros.disponivelOnline;
    if (filtros.categoria) where.categoria = { equals: filtros.categoria, mode: "insensitive" };
    if (filtros.busca) {
      where.OR = [
        { nome: { contains: filtros.busca, mode: "insensitive" } },
        { descricao: { contains: filtros.busca, mode: "insensitive" } },
        { categoria: { contains: filtros.busca, mode: "insensitive" } },
      ];
    }

    const [total, servicos] = await this.prisma.$transaction([
      this.prisma.servico.count({ where }),
      this.prisma.servico.findMany({
        where,
        orderBy: [{ [filtros.ordenarPor]: filtros.ordem }, { id: "asc" }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      servicos.map((servico) => toServicoDTO(servico, strategy)),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<ServicoDTO> {
    const [strategy, servico] = await Promise.all([this.strategy(empresaId), this.buscar(empresaId, id)]);
    return toServicoDTO(servico, strategy);
  }

  async criar(empresaId: string, input: ServicoCreateInput): Promise<ServicoDTO> {
    const strategy = await this.strategy(empresaId);
    await this.garantirNomeDisponivel(empresaId, input.nome);

    const servico = await this.prisma.servico.create({
      data: {
        empresaId,
        nome: input.nome,
        descricao: input.descricao ?? null,
        categoria: input.categoria ?? null,
        duracaoMinutos: input.duracaoMinutos,
        precoCentavos: input.precoCentavos,
        comissaoBp: input.comissaoBp ?? null,
        disponivelOnline: input.disponivelOnline,
      },
    });
    return toServicoDTO(servico, strategy);
  }

  /**
   * Alterações de preço/duração NÃO afetam agendamentos já criados:
   * cada agendamento guarda um snapshot de preço e duração.
   */
  async atualizar(empresaId: string, id: string, input: ServicoUpdateInput): Promise<ServicoDTO> {
    const strategy = await this.strategy(empresaId);
    await this.buscar(empresaId, id);
    if (input.nome !== undefined) {
      await this.garantirNomeDisponivel(empresaId, input.nome, id);
    }

    const data: Prisma.ServicoUpdateInput = {};
    if (input.nome !== undefined) data.nome = input.nome;
    if (input.descricao !== undefined) data.descricao = input.descricao;
    if (input.categoria !== undefined) data.categoria = input.categoria;
    if (input.duracaoMinutos !== undefined) data.duracaoMinutos = input.duracaoMinutos;
    if (input.precoCentavos !== undefined) data.precoCentavos = input.precoCentavos;
    if (input.comissaoBp !== undefined) data.comissaoBp = input.comissaoBp;
    if (input.disponivelOnline !== undefined) data.disponivelOnline = input.disponivelOnline;
    if (input.ativo !== undefined) data.ativo = input.ativo;

    const servico = await this.prisma.servico.update({
      where: { empresaId_id: { empresaId, id } },
      data,
    });
    return toServicoDTO(servico, strategy);
  }

  /**
   * Remove o serviço quando ele nunca foi usado. Se houver histórico
   * (agendamentos, itens de venda, regras de fidelidade ou cupons),
   * apenas desativa para preservar relatórios e integridade referencial.
   */
  async remover(empresaId: string, id: string): Promise<ResultadoRemocaoServico> {
    const strategy = await this.strategy(empresaId);

    return this.prisma.$transaction(async (tx) => {
      const servico = await tx.servico.findUnique({ where: { empresaId_id: { empresaId, id } } });
      if (!servico) {
        throw new NotFoundError("Serviço não encontrado");
      }

      // Sequencial: dentro da transação há uma única conexão (consultas paralelas nela são desaconselhadas pelo driver pg)
      const agendamentos = await tx.agendamento.count({ where: { empresaId, servicoId: id } });
      const vendaItens = await tx.vendaItem.count({ where: { empresaId, servicoId: id } });
      const regras = await tx.regraFidelidade.count({ where: { empresaId, servicoId: id } });
      const cupons = await tx.cupom.count({ where: { empresaId, servicoId: id } });

      if (agendamentos + vendaItens + regras + cupons === 0) {
        await tx.servico.delete({ where: { empresaId_id: { empresaId, id } } });
        return { removido: true } as const;
      }

      const desativado = await tx.servico.update({
        where: { empresaId_id: { empresaId, id } },
        data: { ativo: false, disponivelOnline: false },
      });
      return { removido: false, desativado: true, servico: toServicoDTO(desativado, strategy) } as const;
    });
  }
}
