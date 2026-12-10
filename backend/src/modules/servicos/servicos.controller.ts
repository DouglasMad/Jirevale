import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import { servicoCreateSchema, servicoListQuerySchema, servicoUpdateSchema } from "./servicos.schema.js";
import type { ServicosService } from "./servicos.service.js";

/** Camada HTTP de Serviços. O tenant vem SEMPRE do token (getEmpresaId). */
export class ServicosController {
  constructor(private readonly servicosService: ServicosService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = servicoListQuerySchema.parse(request.query);
    return reply.send(await this.servicosService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.servicosService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = servicoCreateSchema.parse(request.body);
    return reply.status(201).send(await this.servicosService.criar(empresaId, input));
  };

  atualizar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = servicoUpdateSchema.parse(request.body);
    return reply.send(await this.servicosService.atualizar(empresaId, id, input));
  };

  /** 204 quando removido; 200 com o serviço desativado quando havia histórico. */
  remover = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const resultado = await this.servicosService.remover(empresaId, id);
    if (resultado.removido) {
      return reply.status(204).send();
    }
    return reply.send({
      desativado: true,
      mensagem: "Serviço possui histórico e foi desativado em vez de excluído",
      servico: resultado.servico,
    });
  };
}
