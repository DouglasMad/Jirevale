import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import {
  cupomListQuerySchema,
  cupomValidarSchema,
  regraCreateSchema,
  regraListQuerySchema,
  regraUpdateSchema,
} from "./fidelidade.schema.js";
import type { FidelidadeService } from "./fidelidade.service.js";

/** Camada HTTP de Regras de Fidelidade e Cupons. O tenant vem SEMPRE do token. */
export class FidelidadeController {
  constructor(private readonly fidelidadeService: FidelidadeService) {}

  // --- Regras -----------------------------------------------------------------

  listarRegras = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { ativo } = regraListQuerySchema.parse(request.query);
    return reply.send(await this.fidelidadeService.listarRegras(empresaId, ativo));
  };

  obterRegra = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.fidelidadeService.obterRegra(empresaId, id));
  };

  criarRegra = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const dados = regraCreateSchema.parse(request.body);
    return reply.status(201).send(await this.fidelidadeService.criarRegra(empresaId, dados));
  };

  atualizarRegra = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const alteracoes = regraUpdateSchema.parse(request.body);
    return reply.send(await this.fidelidadeService.atualizarRegra(empresaId, id, alteracoes));
  };

  removerRegra = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const resultado = await this.fidelidadeService.removerRegra(empresaId, id);
    if (resultado.removida) {
      return reply.status(204).send();
    }
    return reply.send({
      ...resultado,
      mensagem: "A regra já gerou cupons e foi desativada para preservar o histórico",
    });
  };

  // --- Cupons -----------------------------------------------------------------

  listarCupons = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = cupomListQuerySchema.parse(request.query);
    return reply.send(await this.fidelidadeService.listarCupons(empresaId, filtros));
  };

  validarCupom = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = cupomValidarSchema.parse(request.body);
    return reply.send(await this.fidelidadeService.validarCupom(empresaId, input));
  };
}
