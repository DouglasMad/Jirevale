import type { FastifyReply, FastifyRequest } from "fastify";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import { HEADER_TOKEN_WEBHOOK } from "./evolution.provider.js";
import {
  logsQuerySchema,
  mensagemTesteSchema,
  metaVerificacaoQuerySchema,
  templateUpdateSchema,
  tipoTemplateParamSchema,
  whatsappConfigSchema,
} from "./whatsapp.schema.js";
import type { WhatsappService, WhatsappWebhookService } from "./whatsapp.service.js";

/** Painel de WhatsApp. O tenant vem SEMPRE do token (getEmpresaId). */
export class WhatsappController {
  constructor(private readonly whatsappService: WhatsappService) {}

  obterConfig = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    return reply.send(await this.whatsappService.obterConfig(getEmpresaId(request)));
  };

  salvarConfig = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = whatsappConfigSchema.parse(request.body);
    return reply.send(await this.whatsappService.salvarConfig(empresaId, input));
  };

  conexao = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    return reply.send(await this.whatsappService.conexao(getEmpresaId(request)));
  };

  qrCode = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    return reply.send(await this.whatsappService.qrCode(getEmpresaId(request)));
  };

  listarTemplates = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    return reply.send({ templates: await this.whatsappService.listarTemplates(getEmpresaId(request)) });
  };

  atualizarTemplate = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { tipo } = tipoTemplateParamSchema.parse(request.params);
    const { conteudo } = templateUpdateSchema.parse(request.body);
    return reply.send(await this.whatsappService.atualizarTemplate(empresaId, tipo, conteudo));
  };

  listarLogs = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = logsQuerySchema.parse(request.query);
    return reply.send(await this.whatsappService.listarLogs(empresaId, filtros));
  };

  obterLog = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.whatsappService.obterLog(empresaId, id));
  };

  /** 202: a mensagem foi enfileirada; o resultado aparece no log. */
  enviarTeste = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = mensagemTesteSchema.parse(request.body);
    return reply.status(202).send(await this.whatsappService.enviarTeste(empresaId, input));
  };
}

/** Webhooks públicos dos providers (autenticados por segredo/assinatura, sem JWT). */
export class WhatsappWebhookController {
  constructor(private readonly webhookService: WhatsappWebhookService) {}

  evolution = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const header = request.headers[HEADER_TOKEN_WEBHOOK];
    const query = request.query as Record<string, unknown> | undefined;
    const token = (typeof header === "string" ? header : null) ?? (typeof query?.["token"] === "string" ? query["token"] : null);
    return reply.send(await this.webhookService.processarEvolution(request.body, token));
  };

  metaVerificar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const query = metaVerificacaoQuerySchema.parse(request.query);
    const challenge = this.webhookService.verificarMeta(query);
    return reply.type("text/plain; charset=utf-8").send(challenge);
  };

  metaReceber = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const assinatura = request.headers["x-hub-signature-256"];
    this.webhookService.validarAssinaturaMeta(request.rawBody, typeof assinatura === "string" ? assinatura : undefined);
    return reply.send(await this.webhookService.processarMeta(request.body));
  };
}
