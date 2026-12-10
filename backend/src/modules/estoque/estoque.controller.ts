import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId, getUsuarioId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import {
  estoqueBaixoQuerySchema,
  movimentacaoCreateSchema,
  movimentacaoListQuerySchema,
  produtoCreateSchema,
  produtoListQuerySchema,
  produtoUpdateSchema,
} from "./estoque.schema.js";
import type { EstoqueService } from "./estoque.service.js";

/** Camada HTTP de Produtos/Estoque. O tenant vem SEMPRE do token (getEmpresaId). */
export class EstoqueController {
  constructor(private readonly estoqueService: EstoqueService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = produtoListQuerySchema.parse(request.query);
    return reply.send(await this.estoqueService.listar(empresaId, filtros));
  };

  estoqueBaixo = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = estoqueBaixoQuerySchema.parse(request.query);
    return reply.send(await this.estoqueService.estoqueBaixo(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.estoqueService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = produtoCreateSchema.parse(request.body);
    return reply.status(201).send(await this.estoqueService.criar(empresaId, getUsuarioId(request), input));
  };

  atualizar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = produtoUpdateSchema.parse(request.body);
    return reply.send(await this.estoqueService.atualizar(empresaId, id, input));
  };

  /** 204 quando removido; 200 com o produto desativado quando havia histórico ou saldo. */
  remover = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const resultado = await this.estoqueService.remover(empresaId, id);
    if (resultado.removido) {
      return reply.status(204).send();
    }
    return reply.send({
      desativado: true,
      mensagem: "Produto possui histórico de estoque/vendas e foi desativado em vez de excluído",
      produto: resultado.produto,
    });
  };

  listarMovimentacoes = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const filtros = movimentacaoListQuerySchema.parse(request.query);
    return reply.send(await this.estoqueService.listarMovimentacoes(empresaId, id, filtros));
  };

  movimentar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = movimentacaoCreateSchema.parse(request.body);
    return reply.status(201).send(await this.estoqueService.movimentar(empresaId, getUsuarioId(request), id, input));
  };
}
