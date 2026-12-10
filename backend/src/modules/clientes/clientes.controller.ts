import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import {
  aniversariantesQuerySchema,
  clienteCreateSchema,
  clienteListQuerySchema,
  clienteUpdateSchema,
  historicoQuerySchema,
  inativosQuerySchema,
} from "./clientes.schema.js";
import type { ClientesService } from "./clientes.service.js";

/** Camada HTTP de Clientes. O tenant vem SEMPRE do token (getEmpresaId). */
export class ClientesController {
  constructor(private readonly clientesService: ClientesService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = clienteListQuerySchema.parse(request.query);
    return reply.send(await this.clientesService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.clientesService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = clienteCreateSchema.parse(request.body);
    return reply.status(201).send(await this.clientesService.criar(empresaId, input));
  };

  atualizar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = clienteUpdateSchema.parse(request.body);
    return reply.send(await this.clientesService.atualizar(empresaId, id, input));
  };

  inativar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    await this.clientesService.inativar(empresaId, id);
    return reply.status(204).send();
  };

  aniversariantes = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { periodo } = aniversariantesQuerySchema.parse(request.query);
    return reply.send(await this.clientesService.aniversariantes(empresaId, periodo));
  };

  inativos = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = inativosQuerySchema.parse(request.query);
    return reply.send(await this.clientesService.inativos(empresaId, filtros));
  };

  historico = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const { limite } = historicoQuerySchema.parse(request.query);
    return reply.send(await this.clientesService.historico(empresaId, id, limite));
  };
}
