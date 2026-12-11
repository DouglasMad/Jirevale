import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { FidelidadeService } from "../fidelidade/fidelidade.service.js";
import { ClientesController } from "./clientes.controller.js";
import { ClientesService } from "./clientes.service.js";
import { whatsappNotificacoes } from "../whatsapp/whatsapp.notificacoes.js";

const controller = new ClientesController(new ClientesService(prisma, new FidelidadeService(prisma, whatsappNotificacoes)));

/** Rotas de clientes — prefixo `/clientes`. */
export async function clientesRoutes(app: FastifyInstance): Promise<void> {
  // Toda a equipe do comércio lê e edita clientes (profissionais atualizam a ficha técnica)
  const equipe = {
    preHandler: [
      authenticate,
      authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE),
    ],
  };
  // Inativar cliente é restrito à gestão
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  // Rotas estáticas antes das paramétricas (o router do Fastify prioriza estáticas de qualquer forma)
  app.get("/aniversariantes", equipe, controller.aniversariantes);
  app.get("/inativos", equipe, controller.inativos);

  app.get("/", equipe, controller.listar);
  app.post("/", equipe, controller.criar);
  app.get("/:id", equipe, controller.obter);
  app.get("/:id/historico", equipe, controller.historico);
  app.patch("/:id", equipe, controller.atualizar);
  app.delete("/:id", gestao, controller.inativar);
}
