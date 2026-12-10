import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../../shared/errors/AppError.js";
import { loginBodySchema, refreshBodySchema, registerEmpresaBodySchema } from "./auth.schema.js";
import type { AuthService } from "./auth.service.js";

/**
 * Camada HTTP: valida o payload com Zod (ZodError → 400 no handler global),
 * delega ao serviço e define o status da resposta.
 */
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  registerEmpresa = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const input = registerEmpresaBodySchema.parse(request.body);
    const resultado = await this.authService.registerEmpresa(input);
    return reply.status(201).send(resultado);
  };

  login = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const input = loginBodySchema.parse(request.body);
    const resultado = await this.authService.login(input);
    return reply.status(200).send(resultado);
  };

  refresh = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const input = refreshBodySchema.parse(request.body);
    const resultado = await this.authService.refresh(input);
    return reply.status(200).send(resultado);
  };

  me = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    if (!request.auth) {
      throw new UnauthorizedError();
    }
    const resultado = await this.authService.me(request.auth);
    return reply.status(200).send(resultado);
  };
}
