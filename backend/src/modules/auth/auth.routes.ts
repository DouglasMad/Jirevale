import type { FastifyInstance } from "fastify";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { AuthController } from "./auth.controller.js";
import { AuthService } from "./auth.service.js";

/** Limite mais rígido para rotas sensíveis a força bruta. */
const limiteAutenticacao = {
  rateLimit: {
    max: 10,
    timeWindow: "1 minute",
  },
};

/** Rotas de autenticação e onboarding. Registradas com prefixo `/auth`. */
export async function authRoutes(app: FastifyInstance): Promise<void> {
  const controller = new AuthController(new AuthService(prisma));

  app.post("/register-empresa", { config: limiteAutenticacao }, controller.registerEmpresa);
  app.post("/login", { config: limiteAutenticacao }, controller.login);
  app.post("/refresh", { config: limiteAutenticacao }, controller.refresh);
  app.get("/me", { preHandler: [authenticate] }, controller.me);
}
