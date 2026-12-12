import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { EquipeController } from "./equipe.controller.js";
import { EquipeService } from "./equipe.service.js";

const controller = new EquipeController(new EquipeService(prisma));

/**
 * Rotas da equipe — prefixo `/equipe`. Somente DONO e GERENTE.
 * O service restringe ainda mais: GERENTE só gerencia profissionais e atendentes.
 * Não há exclusão: membros com histórico são desativados (PATCH ativo=false).
 */
export async function equipeRoutes(app: FastifyInstance): Promise<void> {
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/", gestao, controller.listar);
  app.get("/:id", gestao, controller.obter);
  app.post("/", gestao, controller.criar);
  app.patch("/:id", gestao, controller.atualizar);
  app.post("/:id/senha", gestao, controller.redefinirSenha);
}
