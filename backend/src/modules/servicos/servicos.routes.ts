import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { ServicosController } from "./servicos.controller.js";
import { ServicosService } from "./servicos.service.js";

const controller = new ServicosController(new ServicosService(prisma));

/** Rotas de serviços — prefixo `/servicos`. */
export async function servicosRoutes(app: FastifyInstance): Promise<void> {
  // Toda a equipe consulta o catálogo (agenda, PDV)
  const equipe = {
    preHandler: [
      authenticate,
      authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE),
    ],
  };
  // Preço, duração e comissão são definidos pela gestão
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/", equipe, controller.listar);
  app.get("/:id", equipe, controller.obter);
  app.post("/", gestao, controller.criar);
  app.patch("/:id", gestao, controller.atualizar);
  app.delete("/:id", gestao, controller.remover);
}
