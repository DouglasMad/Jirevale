import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { DashboardController } from "./dashboard.controller.js";
import { DashboardService } from "./dashboard.service.js";

const controller = new DashboardController(new DashboardService(prisma));

/** Rotas do dashboard gerencial — prefixo `/dashboard`. Apenas DONO e GERENTE. */
export async function dashboardRoutes(app: FastifyInstance): Promise<void> {
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/resumo", gestao, controller.resumo);
  app.get("/evolucao-vendas", gestao, controller.evolucaoVendas);
  app.get("/rankings", gestao, controller.rankings);
}
