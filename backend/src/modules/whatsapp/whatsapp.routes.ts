import type { FastifyError, FastifyInstance } from "fastify";
import { PapelUsuario } from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { authenticate } from "../../shared/middlewares/authenticate.js";
import { authorizeRoles } from "../../shared/middlewares/authorizeRoles.js";
import { WhatsappController, WhatsappWebhookController } from "./whatsapp.controller.js";
import { whatsappNotificacoes } from "./whatsapp.notificacoes.js";
import { WhatsappService, WhatsappWebhookService } from "./whatsapp.service.js";

const controller = new WhatsappController(new WhatsappService(prisma, whatsappNotificacoes));
const webhookController = new WhatsappWebhookController(new WhatsappWebhookService(prisma, whatsappNotificacoes));

/** Painel de WhatsApp — prefixo `/whatsapp`. Apenas DONO e GERENTE. */
export async function whatsappRoutes(app: FastifyInstance): Promise<void> {
  const gestao = { preHandler: [authenticate, authorizeRoles(PapelUsuario.DONO, PapelUsuario.GERENTE)] };

  app.get("/config", gestao, controller.obterConfig);
  app.put("/config", gestao, controller.salvarConfig);
  app.get("/conexao", gestao, controller.conexao);
  app.get("/conexao/qrcode", gestao, controller.qrCode);
  app.get("/templates", gestao, controller.listarTemplates);
  app.put("/templates/:tipo", gestao, controller.atualizarTemplate);
  app.get("/logs", gestao, controller.listarLogs);
  app.get("/logs/:id", gestao, controller.obterLog);
  app.post("/teste", gestao, controller.enviarTeste);
}

/**
 * Webhooks dos providers — prefixo `/webhooks/whatsapp`. Sem JWT: a origem é
 * validada por segredo (Evolution) ou assinatura HMAC (Meta). O parser JSON
 * deste escopo guarda o corpo bruto em `request.rawBody` para a assinatura.
 */
export async function whatsappWebhookRoutes(app: FastifyInstance): Promise<void> {
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "buffer" }, (request, corpo, done) => {
    const buffer = corpo as Buffer;
    request.rawBody = buffer;
    if (buffer.length === 0) {
      done(null, {});
      return;
    }
    try {
      done(null, JSON.parse(buffer.toString("utf8")));
    } catch {
      const erro = new Error("JSON inválido no corpo do webhook") as FastifyError;
      erro.statusCode = 400;
      done(erro, undefined);
    }
  });

  // Providers enviam rajadas de eventos: limite mais alto que o global
  const limite = { config: { rateLimit: { max: 1200, timeWindow: "1 minute" } } };

  app.post("/evolution", limite, webhookController.evolution);
  app.get("/meta", limite, webhookController.metaVerificar);
  app.post("/meta", limite, webhookController.metaReceber);
}
