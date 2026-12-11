import type { FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { FidelidadeService } from "../fidelidade/fidelidade.service.js";
import { AgendamentosController } from "./agendamentos.controller.js";
import { AgendamentosService } from "./agendamentos.service.js";
import { DisponibilidadeService } from "./disponibilidade.service.js";
import { whatsappNotificacoes } from "../whatsapp/whatsapp.notificacoes.js";

const disponibilidadeService = new DisponibilidadeService(prisma);
const controller = new AgendamentosController(
  new AgendamentosService(prisma, disponibilidadeService, new FidelidadeService(prisma, whatsappNotificacoes)),
  disponibilidadeService,
);

/** Rotas da agenda — prefixo `/agendamentos`. */
export async function agendamentosRoutes(app: FastifyInstance): Promise<void> {
  // Toda a equipe opera a agenda (recepção agenda, profissional conclui o atendimento)
  const equipe = {
    preHandler: [
      authenticate,
      authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE, PapelUsuario.PROFISSIONAL, PapelUsuario.ATENDENTE),
    ],
  };

  // Estáticas antes das paramétricas
  app.get("/disponibilidade", equipe, controller.disponibilidade);
  app.get("/disponibilidade-dia", equipe, controller.disponibilidadeDia);

  app.get("/", equipe, controller.listar);
  app.post("/", equipe, controller.criar);
  app.get("/:id", equipe, controller.obter);
  app.patch("/:id/reagendar", equipe, controller.reagendar);
  app.patch("/:id/status", equipe, controller.alterarStatus);
}
