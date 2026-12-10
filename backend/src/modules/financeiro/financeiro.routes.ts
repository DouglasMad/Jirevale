import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { FinanceiroController } from "./financeiro.controller.js";
import { FinanceiroService } from "./financeiro.service.js";

const controller = new FinanceiroController(new FinanceiroService(prisma));

/** Rotas do financeiro — prefixo `/financeiro`. */
export async function financeiroRoutes(app: FastifyInstance): Promise<void> {
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };
  // Consulta de comissões: PROFISSIONAL vê apenas a própria (filtrado no serviço)
  const comissoesConsulta = {
    preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL)],
  };

  // Rotas estáticas antes das paramétricas (o Fastify já prioriza, mas fica explícito)
  app.get("/fechamento-caixa", gestao, controller.fechamentoCaixa);
  app.get("/comissoes", comissoesConsulta, controller.comissoes);
  app.post("/comissoes/pagar", gestao, controller.pagarComissoes);

  app.get("/", gestao, controller.listar);
  app.post("/", gestao, controller.criar);
  app.get("/:id", gestao, controller.obter);
  app.patch("/:id", gestao, controller.atualizar);
  app.delete("/:id", gestao, controller.remover);
  app.patch("/:id/pagar", gestao, controller.pagar);
}
