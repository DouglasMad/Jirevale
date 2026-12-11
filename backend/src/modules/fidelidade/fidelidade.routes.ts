import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { FidelidadeController } from "./fidelidade.controller.js";
import { FidelidadeService } from "./fidelidade.service.js";
import { whatsappNotificacoes } from "../whatsapp/whatsapp.notificacoes.js";

const controller = new FidelidadeController(new FidelidadeService(prisma, whatsappNotificacoes));

/** Papéis da equipe do comércio (exclui ADMIN_GERAL, que não tem tenant). */
const EQUIPE = [
  PapelUsuario.DONO,
  PapelUsuario.GERENTE,
  PapelUsuario.PROFISSIONAL,
  PapelUsuario.ATENDENTE,
] as const;

/** Regras de fidelidade — prefixo `/fidelidade`. Restrito a DONO e GERENTE. */
export async function fidelidadeRoutes(app: FastifyInstance): Promise<void> {
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/regras", gestao, controller.listarRegras);
  app.get("/regras/:id", gestao, controller.obterRegra);
  app.post("/regras", gestao, controller.criarRegra);
  app.patch("/regras/:id", gestao, controller.atualizarRegra);
  app.delete("/regras/:id", gestao, controller.removerRegra);
}

/** Cupons — prefixo `/cupons`. Disponível para toda a equipe (uso no PDV). */
export async function cuponsRoutes(app: FastifyInstance): Promise<void> {
  const equipe = { preHandler: [authenticate, authorizeRoles(...EQUIPE)] };

  app.get("/", equipe, controller.listarCupons);
  app.post("/validar", equipe, controller.validarCupom);
}
