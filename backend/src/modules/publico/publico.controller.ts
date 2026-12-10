import type { FastifyReply, FastifyRequest } from "fastify";
import { publicoAgendarSchema, publicoDisponibilidadeQuerySchema, slugParamSchema } from "./publico.schema.js";
import type { PublicoService } from "./publico.service.js";

/**
 * Camada HTTP pública (sem autenticação). O tenant vem SOMENTE do `:slug`
 * validado — nunca de `empresa_id` enviado pelo cliente.
 */
export class PublicoController {
  constructor(private readonly publicoService: PublicoService) {}

  loja = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const { slug } = slugParamSchema.parse(request.params);
    return reply.send(await this.publicoService.loja(slug));
  };

  disponibilidade = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const { slug } = slugParamSchema.parse(request.params);
    const consulta = publicoDisponibilidadeQuerySchema.parse(request.query);
    return reply.send(await this.publicoService.disponibilidade(slug, consulta));
  };

  agendar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const { slug } = slugParamSchema.parse(request.params);
    const input = publicoAgendarSchema.parse(request.body);
    return reply.status(201).send(await this.publicoService.agendar(slug, input));
  };
}
