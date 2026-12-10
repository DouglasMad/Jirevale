import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import type { Prisma, PrismaClient, Produto } from "../../generated/prisma/client.js";
import { TipoMovimentacaoEstoque } from "../../generated/prisma/enums.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import type {
  EstoqueBaixoQuery,
  MovimentacaoCreateInput,
  MovimentacaoListQuery,
  ProdutoCreateInput,
  ProdutoListQuery,
  ProdutoUpdateInput,
} from "./estoque.schema.js";

const INCLUDE_MOVIMENTACAO = {
  usuario: { select: { id: true, nome: true } },
  venda: { select: { id: true, numero: true } },
} as const satisfies Prisma.MovimentacaoEstoqueInclude;

type MovimentacaoCompleta = Prisma.MovimentacaoEstoqueGetPayload<{ include: typeof INCLUDE_MOVIMENTACAO }>;

// =============================================================================
// DTOs
// =============================================================================

export interface ProdutoDTO {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  sku: string | null;
  codigoBarras: string | null;
  unidade: string;
  precoVendaCentavos: number;
  precoVendaFormatado: string;
  /** Custo médio ponderado atual */
  precoCustoCentavos: number;
  precoCustoFormatado: string;
  /** Margem bruta sobre o preço de venda, em pontos-base (null se preço = 0) */
  margemBp: number | null;
  comissaoBp: number | null;
  estoqueAtual: number;
  estoqueMinimo: number;
  estoqueBaixo: boolean;
  ativo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MovimentacaoDTO {
  id: string;
  tipo: TipoMovimentacaoEstoque;
  quantidade: number;
  estoqueAnterior: number;
  estoquePosterior: number;
  custoUnitarioCentavos: number | null;
  motivo: string | null;
  usuario: { id: string; nome: string } | null;
  venda: { id: string; numero: number } | null;
  createdAt: Date;
}

export interface MovimentacaoResponse {
  produto: ProdutoDTO;
  movimentacao: MovimentacaoDTO;
}

export type ResultadoRemocaoProduto = { removido: true } | { removido: false; desativado: true; produto: ProdutoDTO };

export function toProdutoDTO(produto: Produto, strategy: CountryStrategy): ProdutoDTO {
  return {
    id: produto.id,
    nome: produto.nome,
    descricao: produto.descricao,
    categoria: produto.categoria,
    sku: produto.sku,
    codigoBarras: produto.codigoBarras,
    unidade: produto.unidade,
    precoVendaCentavos: produto.precoVendaCentavos,
    precoVendaFormatado: strategy.formatarMoeda(produto.precoVendaCentavos),
    precoCustoCentavos: produto.precoCustoCentavos,
    precoCustoFormatado: strategy.formatarMoeda(produto.precoCustoCentavos),
    margemBp:
      produto.precoVendaCentavos > 0
        ? Math.round(((produto.precoVendaCentavos - produto.precoCustoCentavos) * 10_000) / produto.precoVendaCentavos)
        : null,
    comissaoBp: produto.comissaoBp,
    estoqueAtual: produto.estoqueAtual,
    estoqueMinimo: produto.estoqueMinimo,
    estoqueBaixo: produto.estoqueAtual <= produto.estoqueMinimo,
    ativo: produto.ativo,
    createdAt: produto.createdAt,
    updatedAt: produto.updatedAt,
  };
}

export function toMovimentacaoDTO(movimentacao: MovimentacaoCompleta): MovimentacaoDTO {
  return {
    id: movimentacao.id,
    tipo: movimentacao.tipo,
    quantidade: movimentacao.quantidade,
    estoqueAnterior: movimentacao.estoqueAnterior,
    estoquePosterior: movimentacao.estoquePosterior,
    custoUnitarioCentavos: movimentacao.custoUnitarioCentavos,
    motivo: movimentacao.motivo,
    usuario: movimentacao.usuario,
    venda: movimentacao.venda,
    createdAt: movimentacao.createdAt,
  };
}

/**
 * Custo médio ponderado após uma entrada.
 * Saldo anterior ≤ 0 → o custo passa a ser o da entrada.
 */
export function calcularCustoMedio(estoqueAnterior: number, custoAtual: number, quantidadeEntrada: number, custoEntrada: number): number {
  if (estoqueAnterior <= 0) return custoEntrada;
  return Math.round((estoqueAnterior * custoAtual + quantidadeEntrada * custoEntrada) / (estoqueAnterior + quantidadeEntrada));
}

/**
 * Trava (SELECT ... FOR UPDATE) as linhas dos produtos até o fim da transação
 * e devolve o saldo atual de cada um. As linhas são travadas em ordem de id,
 * evitando deadlock entre vendas simultâneas com os mesmos produtos.
 */
export async function bloquearProdutos(
  tx: Prisma.TransactionClient,
  empresaId: string,
  produtoIds: string[],
): Promise<Map<string, number>> {
  const ids = [...new Set(produtoIds)].sort();
  const saldos = new Map<string, number>();
  if (ids.length === 0) return saldos;

  const linhas = await tx.$queryRaw<Array<{ id: string; estoque_atual: number }>>`
    SELECT id::text AS id, estoque_atual
    FROM produtos
    WHERE empresa_id = ${empresaId}::uuid
      AND id = ANY(${ids}::uuid[])
    ORDER BY id
    FOR UPDATE
  `;
  for (const linha of linhas) {
    saldos.set(linha.id, Number(linha.estoque_atual));
  }
  return saldos;
}

// =============================================================================
// Serviço
// =============================================================================

/** Produtos e movimentações de estoque. Toda query é filtrada pelo `empresaId` do token. */
export class EstoqueService {
  constructor(private readonly prisma: PrismaClient) {}

  private async strategy(empresaId: string): Promise<CountryStrategy> {
    const empresa = await this.prisma.empresa.findUnique({ where: { id: empresaId }, select: { pais: true } });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return CountryFactory.get(empresa.pais);
  }

  private async buscar(empresaId: string, id: string): Promise<Produto> {
    const produto = await this.prisma.produto.findUnique({ where: { empresaId_id: { empresaId, id } } });
    if (!produto) {
      throw new NotFoundError("Produto não encontrado");
    }
    return produto;
  }

  /** SKU e código de barras são únicos por empresa (quando informados). */
  private async garantirIdentificadoresDisponiveis(
    empresaId: string,
    dados: { sku?: string | null | undefined; codigoBarras?: string | null | undefined },
    ignorarId?: string,
  ): Promise<void> {
    const filtroId = ignorarId ? { id: { not: ignorarId } } : {};
    if (dados.sku) {
      const existente = await this.prisma.produto.findFirst({
        where: { empresaId, sku: { equals: dados.sku, mode: "insensitive" }, ...filtroId },
        select: { id: true },
      });
      if (existente) {
        throw new ConflictError("Já existe um produto com este SKU", { campo: "sku", produtoId: existente.id });
      }
    }
    if (dados.codigoBarras) {
      const existente = await this.prisma.produto.findFirst({
        where: { empresaId, codigoBarras: dados.codigoBarras, ...filtroId },
        select: { id: true },
      });
      if (existente) {
        throw new ConflictError("Já existe um produto com este código de barras", {
          campo: "codigoBarras",
          produtoId: existente.id,
        });
      }
    }
  }

  // ---------------------------------------------------------------------------
  // Produtos
  // ---------------------------------------------------------------------------

  async listar(empresaId: string, filtros: ProdutoListQuery): Promise<Paginado<ProdutoDTO>> {
    const strategy = await this.strategy(empresaId);

    const where: Prisma.ProdutoWhereInput = { empresaId };
    if (filtros.ativo !== "todos") where.ativo = filtros.ativo === "true";
    if (filtros.categoria) where.categoria = { equals: filtros.categoria, mode: "insensitive" };
    if (filtros.busca) {
      where.OR = [
        { nome: { contains: filtros.busca, mode: "insensitive" } },
        { descricao: { contains: filtros.busca, mode: "insensitive" } },
        { sku: { contains: filtros.busca, mode: "insensitive" } },
        { codigoBarras: { contains: filtros.busca } },
      ];
    }

    const [total, produtos] = await this.prisma.$transaction([
      this.prisma.produto.count({ where }),
      this.prisma.produto.findMany({
        where,
        orderBy: [{ [filtros.ordenarPor]: filtros.ordem }, { id: "asc" }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      produtos.map((produto) => toProdutoDTO(produto, strategy)),
      total,
      filtros,
    );
  }

  /** Produtos ativos com estoque_atual <= estoque_minimo, os mais críticos primeiro. */
  async estoqueBaixo(empresaId: string, filtros: EstoqueBaixoQuery): Promise<Paginado<ProdutoDTO & { faltaParaMinimo: number }>> {
    const strategy = await this.strategy(empresaId);

    const where: Prisma.ProdutoWhereInput = {
      empresaId,
      ativo: true,
      estoqueAtual: { lte: this.prisma.produto.fields.estoqueMinimo },
    };
    if (filtros.categoria) where.categoria = { equals: filtros.categoria, mode: "insensitive" };

    const [total, produtos] = await this.prisma.$transaction([
      this.prisma.produto.count({ where }),
      this.prisma.produto.findMany({
        where,
        orderBy: [{ estoqueAtual: "asc" }, { nome: "asc" }],
        ...skipTake(filtros),
      }),
    ]);

    return paginar(
      produtos.map((produto) => ({
        ...toProdutoDTO(produto, strategy),
        faltaParaMinimo: Math.max(0, produto.estoqueMinimo - produto.estoqueAtual),
      })),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<ProdutoDTO> {
    const [strategy, produto] = await Promise.all([this.strategy(empresaId), this.buscar(empresaId, id)]);
    return toProdutoDTO(produto, strategy);
  }

  /** Cria o produto; saldo inicial > 0 vira uma ENTRADA na mesma transação. */
  async criar(empresaId: string, usuarioId: string, input: ProdutoCreateInput): Promise<ProdutoDTO> {
    const strategy = await this.strategy(empresaId);
    await this.garantirIdentificadoresDisponiveis(empresaId, input);

    const produto = await this.prisma.$transaction(async (tx) => {
      const criado = await tx.produto.create({
        data: {
          empresaId,
          nome: input.nome,
          descricao: input.descricao ?? null,
          categoria: input.categoria ?? null,
          sku: input.sku ?? null,
          codigoBarras: input.codigoBarras ?? null,
          unidade: input.unidade,
          precoVendaCentavos: input.precoVendaCentavos,
          precoCustoCentavos: input.precoCustoCentavos,
          comissaoBp: input.comissaoBp ?? null,
          estoqueMinimo: input.estoqueMinimo,
          estoqueAtual: input.estoqueInicial,
        },
      });

      if (input.estoqueInicial > 0) {
        await tx.movimentacaoEstoque.create({
          data: {
            empresaId,
            produtoId: criado.id,
            tipo: TipoMovimentacaoEstoque.ENTRADA,
            quantidade: input.estoqueInicial,
            estoqueAnterior: 0,
            estoquePosterior: input.estoqueInicial,
            custoUnitarioCentavos: input.precoCustoCentavos,
            motivo: "Estoque inicial no cadastro do produto",
            usuarioId,
          },
        });
      }
      return criado;
    });

    return toProdutoDTO(produto, strategy);
  }

  async atualizar(empresaId: string, id: string, input: ProdutoUpdateInput): Promise<ProdutoDTO> {
    const strategy = await this.strategy(empresaId);
    await this.buscar(empresaId, id);
    await this.garantirIdentificadoresDisponiveis(empresaId, input, id);

    const data: Prisma.ProdutoUpdateInput = {};
    if (input.nome !== undefined) data.nome = input.nome;
    if (input.descricao !== undefined) data.descricao = input.descricao;
    if (input.categoria !== undefined) data.categoria = input.categoria;
    if (input.sku !== undefined) data.sku = input.sku;
    if (input.codigoBarras !== undefined) data.codigoBarras = input.codigoBarras;
    if (input.unidade !== undefined) data.unidade = input.unidade;
    if (input.precoVendaCentavos !== undefined) data.precoVendaCentavos = input.precoVendaCentavos;
    if (input.precoCustoCentavos !== undefined) data.precoCustoCentavos = input.precoCustoCentavos;
    if (input.comissaoBp !== undefined) data.comissaoBp = input.comissaoBp;
    if (input.estoqueMinimo !== undefined) data.estoqueMinimo = input.estoqueMinimo;
    if (input.ativo !== undefined) data.ativo = input.ativo;

    const produto = await this.prisma.produto.update({ where: { empresaId_id: { empresaId, id } }, data });
    return toProdutoDTO(produto, strategy);
  }

  /**
   * Exclui o produto quando não há histórico. Com movimentações ou vendas,
   * apenas desativa (preserva o kardex e os relatórios de vendas).
   */
  async remover(empresaId: string, id: string): Promise<ResultadoRemocaoProduto> {
    const strategy = await this.strategy(empresaId);

    return this.prisma.$transaction(async (tx) => {
      const produto = await tx.produto.findUnique({ where: { empresaId_id: { empresaId, id } } });
      if (!produto) {
        throw new NotFoundError("Produto não encontrado");
      }

      // Sequencial: dentro da transação há uma única conexão (consultas paralelas nela são desaconselhadas pelo driver pg)
      const movimentacoes = await tx.movimentacaoEstoque.count({ where: { empresaId, produtoId: id } });
      const vendaItens = await tx.vendaItem.count({ where: { empresaId, produtoId: id } });

      if (movimentacoes + vendaItens === 0 && produto.estoqueAtual === 0) {
        await tx.produto.delete({ where: { empresaId_id: { empresaId, id } } });
        return { removido: true } as const;
      }

      const desativado = await tx.produto.update({ where: { empresaId_id: { empresaId, id } }, data: { ativo: false } });
      return { removido: false, desativado: true, produto: toProdutoDTO(desativado, strategy) } as const;
    });
  }

  // ---------------------------------------------------------------------------
  // Movimentações
  // ---------------------------------------------------------------------------

  async listarMovimentacoes(empresaId: string, produtoId: string, filtros: MovimentacaoListQuery): Promise<Paginado<MovimentacaoDTO>> {
    await this.buscar(empresaId, produtoId);
    const where: Prisma.MovimentacaoEstoqueWhereInput = { empresaId, produtoId };
    if (filtros.tipo) where.tipo = filtros.tipo;

    const [total, movimentacoes] = await this.prisma.$transaction([
      this.prisma.movimentacaoEstoque.count({ where }),
      this.prisma.movimentacaoEstoque.findMany({
        where,
        include: INCLUDE_MOVIMENTACAO,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        ...skipTake(filtros),
      }),
    ]);
    return paginar(movimentacoes.map(toMovimentacaoDTO), total, filtros);
  }

  /**
   * ENTRADA / AJUSTE / PERDA manual. Dentro da transação: trava a linha do
   * produto (FOR UPDATE), calcula o novo saldo, atualiza `estoque_atual`
   * (e o custo médio na ENTRADA) e grava a MovimentacaoEstoque.
   */
  async movimentar(empresaId: string, usuarioId: string, produtoId: string, input: MovimentacaoCreateInput): Promise<MovimentacaoResponse> {
    const strategy = await this.strategy(empresaId);

    return this.prisma.$transaction(async (tx) => {
      const saldos = await bloquearProdutos(tx, empresaId, [produtoId]);
      const estoqueAnterior = saldos.get(produtoId);
      if (estoqueAnterior === undefined) {
        throw new NotFoundError("Produto não encontrado");
      }
      const produto = await tx.produto.findUniqueOrThrow({ where: { empresaId_id: { empresaId, id: produtoId } } });

      let quantidadeMovimentada: number;
      let estoquePosterior: number;
      let custoUnitario: number | null = null;
      let novoCusto: number | undefined;
      let motivo: string | null;

      switch (input.tipo) {
        case TipoMovimentacaoEstoque.ENTRADA: {
          if (!produto.ativo) {
            throw new BadRequestError("Produto inativo não recebe entradas; reative-o primeiro");
          }
          quantidadeMovimentada = input.quantidade;
          estoquePosterior = estoqueAnterior + input.quantidade;
          motivo = input.motivo ?? null;
          if (input.custoUnitarioCentavos !== undefined) {
            custoUnitario = input.custoUnitarioCentavos;
            novoCusto = calcularCustoMedio(estoqueAnterior, produto.precoCustoCentavos, input.quantidade, input.custoUnitarioCentavos);
          }
          break;
        }
        case TipoMovimentacaoEstoque.PERDA: {
          if (input.quantidade > estoqueAnterior) {
            throw new ConflictError(`Saldo insuficiente: estoque atual ${estoqueAnterior}, perda informada ${input.quantidade}`, {
              estoqueAtual: estoqueAnterior,
            });
          }
          quantidadeMovimentada = input.quantidade;
          estoquePosterior = estoqueAnterior - input.quantidade;
          motivo = input.motivo;
          break;
        }
        case TipoMovimentacaoEstoque.AJUSTE: {
          if (input.estoqueFinal === estoqueAnterior) {
            throw new ConflictError(`O estoque já está em ${estoqueAnterior}; nenhum ajuste necessário`);
          }
          quantidadeMovimentada = Math.abs(input.estoqueFinal - estoqueAnterior);
          estoquePosterior = input.estoqueFinal;
          motivo = `${input.motivo} (${input.estoqueFinal > estoqueAnterior ? "+" : "-"}${quantidadeMovimentada})`;
          break;
        }
      }

      const atualizado = await tx.produto.update({
        where: { empresaId_id: { empresaId, id: produtoId } },
        data: {
          estoqueAtual: estoquePosterior,
          ...(novoCusto !== undefined ? { precoCustoCentavos: novoCusto } : {}),
        },
      });

      const movimentacao = await tx.movimentacaoEstoque.create({
        data: {
          empresaId,
          produtoId,
          tipo: input.tipo,
          quantidade: quantidadeMovimentada,
          estoqueAnterior,
          estoquePosterior,
          custoUnitarioCentavos: custoUnitario,
          motivo,
          usuarioId,
        },
        include: INCLUDE_MOVIMENTACAO,
      });

      return { produto: toProdutoDTO(atualizado, strategy), movimentacao: toMovimentacaoDTO(movimentacao) };
    });
  }
}
