import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../../shared/errors/AppError.js";
import { getEmpresaId, getUsuarioId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import { comissoesResumoQuerySchema, vendaCancelarSchema, vendaCreateSchema, vendaListQuerySchema } from "./vendas.schema.js";
import type { VendasService } from "./vendas.service.js";

/** Camada HTTP do PDV e das comissões. O tenant vem SEMPRE do token (getEmpresaId). */
export class VendasController {
  constructor(private readonly vendasService: VendasService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = vendaListQuerySchema.parse(request.query);
    return reply.send(await this.vendasService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.vendasService.obter(empresaId, id));
  };

  /** O operador da venda é o usuário autenticado. */
  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = vendaCreateSchema.parse(request.body);
    return reply.status(201).send(await this.vendasService.criar(empresaId, getUsuarioId(request), input));
  };

  cancelar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = vendaCancelarSchema.parse(request.body);
    return reply.send(await this.vendasService.cancelar(empresaId, getUsuarioId(request), id, input));
  };

  resumoComissoes = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    if (!request.auth) {
      throw new UnauthorizedError();
    }
    const filtros = comissoesResumoQuerySchema.parse(request.query);
    return reply.send(
      await this.vendasService.resumoComissoes(empresaId, { usuarioId: request.auth.usuarioId, papel: request.auth.role }, filtros),
    );
  };
}
