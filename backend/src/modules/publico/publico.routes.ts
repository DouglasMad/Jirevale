import type { FastifyInstance } from "fastify";
import { prisma } from "../../lib/prisma.js";
import { DisponibilidadeService } from "../agendamentos/disponibilidade.service.js";
import { PublicoController } from "./publico.controller.js";
import { PublicoService } from "./publico.service.js";

const controller = new PublicoController(new PublicoService(prisma, new DisponibilidadeService(prisma)));

/** Consultas públicas: limite moderado por IP. */
const limiteConsulta = { rateLimit: { max: 120, timeWindow: "1 minute" } };
/** Criação de agendamento: limite rígido contra spam/abuso. */
const limiteAgendamento = { rateLimit: { max: 10, timeWindow: "1 minute" } };

/** Rotas públicas do link de agendamento — prefixo `/public`. Sem autenticação. */
export async function publicoRoutes(app: FastifyInstance): Promise<void> {
  app.get("/loja/:slug", { config: limiteConsulta }, controller.loja);
  app.get("/loja/:slug/disponibilidade", { config: limiteConsulta }, controller.disponibilidade);
  app.post("/loja/:slug/agendar", { config: limiteAgendamento }, controller.agendar);
}
