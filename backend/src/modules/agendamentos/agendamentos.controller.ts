import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import {
  agendamentoCreateSchema,
  agendamentoListQuerySchema,
  agendamentoReagendarSchema,
  agendamentoStatusSchema,
  disponibilidadeDiaQuerySchema,
  disponibilidadeQuerySchema,
} from "./agendamentos.schema.js";
import type { AgendamentosService } from "./agendamentos.service.js";
import type { DisponibilidadeService } from "./disponibilidade.service.js";

/** Camada HTTP de Agendamentos. O tenant vem SEMPRE do token (getEmpresaId). */
export class AgendamentosController {
  constructor(
    private readonly agendamentosService: AgendamentosService,
    private readonly disponibilidadeService: DisponibilidadeService,
  ) {}

  disponibilidade = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const consulta = disponibilidadeQuerySchema.parse(request.query);
    return reply.send(await this.disponibilidadeService.disponibilidade(empresaId, consulta, { publico: false }));
  };

  disponibilidadeDia = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const consulta = disponibilidadeDiaQuerySchema.parse(request.query);
    return reply.send(await this.disponibilidadeService.disponibilidadeDia(empresaId, consulta, { publico: false }));
  };

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = agendamentoListQuerySchema.parse(request.query);
    return reply.send(await this.agendamentosService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.agendamentosService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = agendamentoCreateSchema.parse(request.body);
    return reply.status(201).send(await this.agendamentosService.criar(empresaId, input));
  };

  reagendar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = agendamentoReagendarSchema.parse(request.body);
    return reply.send(await this.agendamentosService.reagendar(empresaId, id, input));
  };

  alterarStatus = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = agendamentoStatusSchema.parse(request.body);
    return reply.send(await this.agendamentosService.alterarStatus(empresaId, id, input));
  };
}
