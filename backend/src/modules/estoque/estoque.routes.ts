import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { EstoqueController } from "./estoque.controller.js";
import { EstoqueService } from "./estoque.service.js";

const controller = new EstoqueController(new EstoqueService(prisma));

/** Rotas de produtos e estoque — prefixo `/produtos`. */
export async function produtosRoutes(app: FastifyInstance): Promise<void> {
  // Toda a equipe consulta produtos e saldos (PDV, recepção)
  const equipe = {
    preHandler: [
      authenticate,
      authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE),
    ],
  };
  // Cadastro, preços e movimentações manuais de estoque são da gestão
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  // Estáticas antes das paramétricas
  app.get("/estoque-baixo", equipe, controller.estoqueBaixo);

  app.get("/", equipe, controller.listar);
  app.post("/", gestao, controller.criar);
  app.get("/:id", equipe, controller.obter);
  app.patch("/:id", gestao, controller.atualizar);
  app.delete("/:id", gestao, controller.remover);

  app.get("/:id/movimentacoes", gestao, controller.listarMovimentacoes);
  app.post("/:id/movimentacoes", gestao, controller.movimentar);
}
