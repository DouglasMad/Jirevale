import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { FidelidadeService } from "../fidelidade/fidelidade.service.js";
import { VendasController } from "./vendas.controller.js";
import { VendasService } from "./vendas.service.js";
import { whatsappNotificacoes } from "../whatsapp/whatsapp.notificacoes.js";

const controller = new VendasController(new VendasService(prisma, new FidelidadeService(prisma, whatsappNotificacoes)));

/** Rotas do PDV — prefixo `/vendas`. */
export async function vendasRoutes(app: FastifyInstance): Promise<void> {
  // Toda a equipe opera o caixa
  const equipe = {
    preHandler: [
      authenticate,
      authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE),
    ],
  };
  // Cancelamento mexe em estoque e financeiro: só a gestão
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/", equipe, controller.listar);
  app.post("/", equipe, controller.criar);
  app.get("/:id", equipe, controller.obter);
  app.post("/:id/cancelar", gestao, controller.cancelar);
}

/** Rotas de comissões — prefixo `/comissoes`. */
export async function comissoesRoutes(app: FastifyInstance): Promise<void> {
  // DONO/GERENTE veem todos; PROFISSIONAL vê apenas a própria comissão (filtrado no serviço)
  const acesso = {
    preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL)],
  };

  app.get("/resumo", acesso, controller.resumoComissoes);
}
