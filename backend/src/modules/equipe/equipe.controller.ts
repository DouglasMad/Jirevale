import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../../shared/errors/AppError.js";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import { membroCreateSchema, membroListQuerySchema, membroSenhaSchema, membroUpdateSchema } from "./equipe.schema.js";
import type { AtorEquipe, EquipeService } from "./equipe.service.js";

function getAtor(request: FastifyRequest): AtorEquipe {
  if (!request.auth) {
    throw new UnauthorizedError();
  }
  return { usuarioId: request.auth.usuarioId, role: request.auth.role };
}

/** Camada HTTP da Equipe. O tenant e o ator vêm SEMPRE do token. */
export class EquipeController {
  constructor(private readonly equipeService: EquipeService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = membroListQuerySchema.parse(request.query);
    return reply.send(await this.equipeService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.equipeService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = membroCreateSchema.parse(request.body);
    return reply.status(201).send(await this.equipeService.criar(empresaId, getAtor(request), input));
  };

  atualizar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = membroUpdateSchema.parse(request.body);
    return reply.send(await this.equipeService.atualizar(empresaId, getAtor(request), id, input));
  };

  redefinirSenha = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = membroSenhaSchema.parse(request.body);
    await this.equipeService.redefinirSenha(empresaId, getAtor(request), id, input);
    return reply.status(204).send();
  };
}
