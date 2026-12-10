import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { dashboardPeriodoQuerySchema, evolucaoVendasQuerySchema, rankingsQuerySchema } from "./dashboard.schema.js";
import type { DashboardService } from "./dashboard.service.js";

/** Camada HTTP do dashboard gerencial. O tenant vem SEMPRE do token (getEmpresaId). */
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  resumo = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const query = dashboardPeriodoQuerySchema.parse(request.query);
    return reply.send(await this.dashboardService.resumo(empresaId, query));
  };

  evolucaoVendas = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const query = evolucaoVendasQuerySchema.parse(request.query);
    return reply.send(await this.dashboardService.evolucaoVendas(empresaId, query));
  };

  rankings = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const query = rankingsQuerySchema.parse(request.query);
    return reply.send(await this.dashboardService.rankings(empresaId, query));
  };
}
