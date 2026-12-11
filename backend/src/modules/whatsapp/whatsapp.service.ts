import { env } from "../../config/env.js";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import { Prisma, type PrismaClient, type WhatsappConfig, type WhatsappLog } from "../../generated/prisma/client.js";
import {
  Idioma,
  Pais,
  StatusAgendamento,
  StatusMensagemWhatsapp,
  TipoMensagemWhatsapp,
  WhatsappProvider as WhatsappProviderTipo,
} from "../../generated/prisma/enums.js";
import {
  AppError,
  BadGatewayError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
  UnauthorizedError,
  ValidationError,
  type ErroDeCampo,
} from "../../shared/errors/AppError.js";
import { cifrar, decifrar, decifrarOpcional, gerarSegredo, hmacSha256Hex, segredosIguais } from "../../shared/security/crypto.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import { fimDoDiaNoFuso, instanteNoFuso, parseDataCivil } from "../../shared/utils/timezone.js";
import { HEADER_TOKEN_WEBHOOK } from "./evolution.provider.js";
import { lerCaminho, lerTexto, WhatsappProviderError, type EstadoConexao } from "./whatsapp.provider.js";
import { criarProvider, evolutionBaseUrl } from "./whatsapp.provider-factory.js";
import type { WhatsappNotificacoes } from "./whatsapp.notificacoes.js";
import type { LogsQuery, MensagemTesteInput, MetaVerificacaoQuery, WhatsappConfigInput } from "./whatsapp.schema.js";
import {
  EXEMPLO_VARIAVEIS,
  lerMetaTemplates,
  renderizarTemplate,
  templateEfetivo,
  templatePadrao,
  TIPOS_TEMPLATE_EDITAVEIS,
  VARIAVEIS_POR_TIPO,
  variaveisInvalidas,
  COLUNA_TEMPLATE,
  type MetaTemplateConfig,
  type TipoTemplateEditavel,
} from "./whatsapp.templates.js";

// =============================================================================
// DTOs
// =============================================================================

export interface WhatsappConfigDTO {
  configurado: boolean;
  provider: WhatsappProviderTipo | null;
  ativo: boolean;
  numeroRemetente: string | null;
  evolution: {
    /** URL efetiva (da empresa ou a padrão do ambiente) */
    baseUrl: string | null;
    baseUrlPersonalizada: boolean;
    instancia: string | null;
    apiKeyDefinida: boolean;
    chaveGlobalDisponivel: boolean;
  };
  meta: {
    phoneNumberId: string | null;
    businessAccountId: string | null;
    accessTokenDefinido: boolean;
    templates: Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>>;
  };
  automacoes: {
    lembreteAtivo: boolean;
    lembreteHorasAntes: number;
    aniversarioAtivo: boolean;
    aniversarioHorarioEnvio: string;
    cupomGanhoAtivo: boolean;
    reativacaoAtiva: boolean;
  };
  webhooks: {
    evolution: { url: string; header: string; token: string | null };
    meta: { url: string; verifyTokenConfigurado: boolean; assinaturaConfigurada: boolean };
  };
  updatedAt: Date | null;
}

export interface ConexaoDTO {
  provider: WhatsappProviderTipo;
  ativo: boolean;
  estado: EstadoConexao;
  detalhes: Record<string, unknown>;
  verificadoEm: Date;
}

export interface QrCodeDTO {
  provider: WhatsappProviderTipo;
  estado: EstadoConexao;
  qrCodeBase64: string | null;
  codigo: string | null;
  pairingCode: string | null;
  instancia: string;
  geradoEm: Date;
}

export interface TemplateDTO {
  tipo: TipoTemplateEditavel;
  conteudo: string;
  personalizado: boolean;
  padrao: string;
  variaveis: readonly string[];
  /** Conteúdo renderizado com valores de exemplo */
  exemplo: string;
  /** Template aprovado na Meta usado para este tipo (apenas META_CLOUD) */
  metaTemplate: MetaTemplateConfig | null;
}

export interface WhatsappLogDTO {
  id: string;
  provider: WhatsappProviderTipo;
  tipo: TipoMensagemWhatsapp;
  status: StatusMensagemWhatsapp;
  telefoneDestino: string;
  mensagem: string;
  cliente: { id: string; nome: string } | null;
  agendamentoId: string | null;
  cupomId: string | null;
  providerMessageId: string | null;
  tentativas: number;
  erro: string | null;
  enviadoEm: Date | null;
  entregueEm: Date | null;
  lidoEm: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface LogsResponse extends Paginado<WhatsappLogDTO> {
  totaisPorStatus: Record<StatusMensagemWhatsapp, number>;
}

export interface ResumoWebhook {
  recebidos: number;
  processados: number;
  duplicados: number;
  ignorados: number;
  resultados: string[];
}

type LogComCliente = WhatsappLog & { cliente: { id: string; nome: string } | null };

function toLogDTO(log: LogComCliente): WhatsappLogDTO {
  return {
    id: log.id,
    provider: log.provider,
    tipo: log.tipo,
    status: log.status,
    telefoneDestino: log.telefoneDestino,
    mensagem: log.mensagem,
    cliente: log.cliente,
    agendamentoId: log.agendamentoId,
    cupomId: log.cupomId,
    providerMessageId: log.providerMessageId,
    tentativas: log.tentativas,
    erro: log.erro,
    enviadoEm: log.enviadoEm,
    entregueEm: log.entregueEm,
    lidoEm: log.lidoEm,
    createdAt: log.createdAt,
    updatedAt: log.updatedAt,
  };
}

function urlWebhook(caminho: "evolution" | "meta"): string {
  return `${env.API_PUBLIC_URL.replace(/\/+$/, "")}/webhooks/whatsapp/${caminho}`;
}

/** Erros do provider → HTTP: configuração incompleta = 400; demais = 502. */
function erroDoProvider(erro: unknown): never {
  if (erro instanceof AppError) throw erro;
  if (erro instanceof WhatsappProviderError) {
    if (erro.statusHttp === null && !erro.retentavel) {
      throw new BadRequestError(erro.message);
    }
    throw new BadGatewayError(erro.message);
  }
  throw erro;
}

function isViolacaoUnica(erro: unknown): boolean {
  return erro instanceof Prisma.PrismaClientKnownRequestError && erro.code === "P2002";
}

// =============================================================================
// Painel (configuração, conexão, templates, logs)
// =============================================================================

export class WhatsappService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notificacoes: WhatsappNotificacoes,
  ) {}

  private async empresa(empresaId: string): Promise<{ id: string; slug: string; pais: Pais; idioma: Idioma }> {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id: empresaId },
      select: { id: true, slug: true, pais: true, idioma: true },
    });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return empresa;
  }

  private async configObrigatoria(empresaId: string): Promise<WhatsappConfig> {
    const config = await this.prisma.whatsappConfig.findUnique({ where: { empresaId } });
    if (!config) {
      throw new NotFoundError("WhatsApp não configurado: use PUT /whatsapp/config");
    }
    return config;
  }

  private toConfigDTO(config: WhatsappConfig | null): WhatsappConfigDTO {
    const baseUrl = config ? evolutionBaseUrl(config) : env.EVOLUTION_API_BASE_URL || null;
    return {
      configurado: config !== null,
      provider: config?.provider ?? null,
      ativo: config?.ativo ?? false,
      numeroRemetente: config?.numeroRemetente ?? null,
      evolution: {
        baseUrl,
        baseUrlPersonalizada: Boolean(config?.evolutionBaseUrl),
        instancia: config?.evolutionInstancia ?? null,
        apiKeyDefinida: Boolean(config?.evolutionApiKeyCifrada),
        chaveGlobalDisponivel: Boolean(env.EVOLUTION_API_GLOBAL_KEY),
      },
      meta: {
        phoneNumberId: config?.metaPhoneNumberId ?? null,
        businessAccountId: config?.metaBusinessAccountId ?? null,
        accessTokenDefinido: Boolean(config?.metaAccessTokenCifrado),
        templates: lerMetaTemplates(config?.metaTemplates),
      },
      automacoes: {
        lembreteAtivo: config?.lembreteAtivo ?? true,
        lembreteHorasAntes: config?.lembreteHorasAntes ?? 2,
        aniversarioAtivo: config?.aniversarioAtivo ?? true,
        aniversarioHorarioEnvio: config?.aniversarioHorarioEnvio ?? "09:00",
        cupomGanhoAtivo: config?.cupomGanhoAtivo ?? true,
        reativacaoAtiva: config?.reativacaoAtiva ?? false,
      },
      webhooks: {
        evolution: {
          url: urlWebhook("evolution"),
          header: HEADER_TOKEN_WEBHOOK,
          token: decifrarOpcional(config?.webhookSegredoCifrado),
        },
        meta: {
          url: urlWebhook("meta"),
          verifyTokenConfigurado: Boolean(env.META_WEBHOOK_VERIFY_TOKEN),
          assinaturaConfigurada: Boolean(env.META_APP_SECRET),
        },
      },
      updatedAt: config?.updatedAt ?? null,
    };
  }

  async obterConfig(empresaId: string): Promise<WhatsappConfigDTO> {
    const config = await this.prisma.whatsappConfig.findUnique({ where: { empresaId } });
    return this.toConfigDTO(config);
  }

  /**
   * Cria ou atualiza a configuração (atualização parcial). Credenciais são
   * gravadas cifradas (AES-256-GCM). Para `ativo = true`, o provider escolhido
   * precisa estar completo.
   */
  async salvarConfig(empresaId: string, input: WhatsappConfigInput): Promise<WhatsappConfigDTO> {
    const empresa = await this.empresa(empresaId);
    const atual = await this.prisma.whatsappConfig.findUnique({ where: { empresaId } });

    const provider = input.provider ?? atual?.provider;
    if (!provider) {
      throw new ValidationError([{ campo: "provider", mensagem: "Informe o provider (EVOLUTION ou META_CLOUD)" }]);
    }

    const dados: Prisma.WhatsappConfigUncheckedUpdateInput = { provider };
    const erros: ErroDeCampo[] = [];

    if (input.ativo !== undefined) dados.ativo = input.ativo;

    if (input.numeroRemetente !== undefined) {
      if (input.numeroRemetente === null || input.numeroRemetente === "") {
        dados.numeroRemetente = null;
      } else {
        const telefone = CountryFactory.normalizarTelefone(input.numeroRemetente, empresa.pais);
        if (telefone.ok) dados.numeroRemetente = telefone.valor;
        else erros.push({ campo: "numeroRemetente", mensagem: telefone.mensagem });
      }
    }

    if (input.evolution) {
      if (input.evolution.baseUrl !== undefined) dados.evolutionBaseUrl = input.evolution.baseUrl?.replace(/\/+$/, "") ?? null;
      if (input.evolution.instancia !== undefined) dados.evolutionInstancia = input.evolution.instancia;
      if (input.evolution.apiKey !== undefined) {
        dados.evolutionApiKeyCifrada = input.evolution.apiKey ? cifrar(input.evolution.apiKey) : null;
      }
    }
    if (provider === WhatsappProviderTipo.EVOLUTION_API && !atual?.evolutionInstancia && dados.evolutionInstancia === undefined) {
      // Nome de instância padrão, único por empresa
      dados.evolutionInstancia = `jirevale-${empresa.slug}`.slice(0, 80);
    }

    if (input.meta) {
      if (input.meta.phoneNumberId !== undefined) dados.metaPhoneNumberId = input.meta.phoneNumberId;
      if (input.meta.businessAccountId !== undefined) dados.metaBusinessAccountId = input.meta.businessAccountId;
      if (input.meta.accessToken !== undefined) {
        dados.metaAccessTokenCifrado = input.meta.accessToken ? cifrar(input.meta.accessToken) : null;
      }
      if (input.meta.templates !== undefined) {
        dados.metaTemplates = input.meta.templates === null ? Prisma.DbNull : (input.meta.templates as Prisma.InputJsonValue);
      }
    }

    if (input.automacoes) {
      const a = input.automacoes;
      if (a.lembreteAtivo !== undefined) dados.lembreteAtivo = a.lembreteAtivo;
      if (a.lembreteHorasAntes !== undefined) dados.lembreteHorasAntes = a.lembreteHorasAntes;
      if (a.aniversarioAtivo !== undefined) dados.aniversarioAtivo = a.aniversarioAtivo;
      if (a.aniversarioHorarioEnvio !== undefined) dados.aniversarioHorarioEnvio = a.aniversarioHorarioEnvio;
      if (a.cupomGanhoAtivo !== undefined) dados.cupomGanhoAtivo = a.cupomGanhoAtivo;
      if (a.reativacaoAtiva !== undefined) dados.reativacaoAtiva = a.reativacaoAtiva;
    }

    if (!atual?.webhookSegredoCifrado) {
      dados.webhookSegredoCifrado = cifrar(gerarSegredo());
    }

    // Estado final, para validar a completude quando ativo
    const final = {
      ativo: (dados.ativo as boolean | undefined) ?? atual?.ativo ?? false,
      evolutionBaseUrl: dados.evolutionBaseUrl !== undefined ? (dados.evolutionBaseUrl as string | null) : (atual?.evolutionBaseUrl ?? null),
      evolutionInstancia:
        dados.evolutionInstancia !== undefined ? (dados.evolutionInstancia as string | null) : (atual?.evolutionInstancia ?? null),
      evolutionApiKey:
        dados.evolutionApiKeyCifrada !== undefined
          ? (dados.evolutionApiKeyCifrada as string | null)
          : (atual?.evolutionApiKeyCifrada ?? null),
      metaPhoneNumberId:
        dados.metaPhoneNumberId !== undefined ? (dados.metaPhoneNumberId as string | null) : (atual?.metaPhoneNumberId ?? null),
      metaAccessToken:
        dados.metaAccessTokenCifrado !== undefined
          ? (dados.metaAccessTokenCifrado as string | null)
          : (atual?.metaAccessTokenCifrado ?? null),
    };
    if (final.ativo) {
      if (provider === WhatsappProviderTipo.EVOLUTION_API) {
        if (!(final.evolutionBaseUrl ?? env.EVOLUTION_API_BASE_URL)) {
          erros.push({ campo: "evolution.baseUrl", mensagem: "Informe a URL do servidor Evolution API" });
        }
        if (!final.evolutionApiKey && !env.EVOLUTION_API_GLOBAL_KEY) {
          erros.push({ campo: "evolution.apiKey", mensagem: "Informe o token da instância (não há chave global configurada)" });
        }
      } else {
        if (!final.metaPhoneNumberId) erros.push({ campo: "meta.phoneNumberId", mensagem: "Informe o phone_number_id da Meta" });
        if (!final.metaAccessToken) erros.push({ campo: "meta.accessToken", mensagem: "Informe o access token da Meta" });
      }
    }
    if (erros.length > 0) {
      throw new ValidationError(erros);
    }

    try {
      const salvo = atual
        ? await this.prisma.whatsappConfig.update({ where: { empresaId }, data: dados })
        : await this.prisma.whatsappConfig.create({
            data: { ...(dados as Prisma.WhatsappConfigUncheckedCreateInput), empresaId, provider },
          });
      return this.toConfigDTO(salvo);
    } catch (erro) {
      if (isViolacaoUnica(erro)) {
        throw new ConflictError("Instância Evolution ou phone_number_id da Meta já está em uso por outra empresa");
      }
      throw erro;
    }
  }

  async conexao(empresaId: string): Promise<ConexaoDTO> {
    const config = await this.configObrigatoria(empresaId);
    try {
      const resultado = await criarProvider(config).consultarConexao();
      return { provider: config.provider, ativo: config.ativo, estado: resultado.estado, detalhes: resultado.detalhes, verificadoEm: new Date() };
    } catch (erro) {
      erroDoProvider(erro);
    }
  }

  /** Gera/consulta o QR Code de pareamento (somente Evolution API). */
  async qrCode(empresaId: string): Promise<QrCodeDTO> {
    const config = await this.configObrigatoria(empresaId);
    if (config.provider !== WhatsappProviderTipo.EVOLUTION_API) {
      throw new BadRequestError("A Meta Cloud API não usa QR Code: o número é registrado no painel do WhatsApp Business da Meta");
    }
    let segredo = decifrarOpcional(config.webhookSegredoCifrado);
    if (!segredo) {
      segredo = gerarSegredo();
      await this.prisma.whatsappConfig.update({ where: { empresaId }, data: { webhookSegredoCifrado: cifrar(segredo) } });
    }
    try {
      const resultado = await criarProvider(config).gerarQrCode({ webhookUrl: urlWebhook("evolution"), webhookToken: segredo });
      if (resultado.novaApiKey) {
        await this.prisma.whatsappConfig.update({
          where: { empresaId },
          data: { evolutionApiKeyCifrada: cifrar(resultado.novaApiKey) },
        });
      }
      return {
        provider: config.provider,
        estado: resultado.estado,
        qrCodeBase64: resultado.qrCodeBase64,
        codigo: resultado.codigo,
        pairingCode: resultado.pairingCode,
        instancia: config.evolutionInstancia ?? "",
        geradoEm: new Date(),
      };
    } catch (erro) {
      erroDoProvider(erro);
    }
  }

  // ---------------------------------------------------------------------------
  // Templates
  // ---------------------------------------------------------------------------

  async listarTemplates(empresaId: string): Promise<TemplateDTO[]> {
    const empresa = await this.empresa(empresaId);
    const config = await this.prisma.whatsappConfig.findUnique({ where: { empresaId } });
    const metaTemplates = lerMetaTemplates(config?.metaTemplates);
    return TIPOS_TEMPLATE_EDITAVEIS.map((tipo) => {
      const conteudo = templateEfetivo(config, tipo, empresa.idioma);
      const padrao = templatePadrao(tipo, empresa.idioma);
      const coluna = COLUNA_TEMPLATE[tipo];
      const valorColuna = config && coluna ? config[coluna] : null;
      return {
        tipo,
        conteudo,
        personalizado: typeof valorColuna === "string" && valorColuna.trim().length > 0,
        padrao,
        variaveis: VARIAVEIS_POR_TIPO[tipo],
        exemplo: renderizarTemplate(conteudo, EXEMPLO_VARIAVEIS),
        metaTemplate: metaTemplates[tipo] ?? null,
      };
    });
  }

  async atualizarTemplate(empresaId: string, tipo: TipoTemplateEditavel, conteudo: string | null): Promise<TemplateDTO> {
    await this.configObrigatoria(empresaId);
    if (conteudo !== null) {
      const invalidas = variaveisInvalidas(tipo, conteudo);
      if (invalidas.length > 0) {
        throw new ValidationError([
          {
            campo: "conteudo",
            mensagem: `Variáveis não disponíveis para ${tipo}: ${invalidas.map((nome) => `{{${nome}}}`).join(", ")}. Use: ${VARIAVEIS_POR_TIPO[tipo]
              .map((nome) => `{{${nome}}}`)
              .join(", ")}`,
          },
        ]);
      }
    }
    const coluna = COLUNA_TEMPLATE[tipo];
    if (!coluna) {
      throw new BadRequestError("Template não editável");
    }
    await this.prisma.whatsappConfig.update({ where: { empresaId }, data: { [coluna]: conteudo } });
    const templates = await this.listarTemplates(empresaId);
    const atualizado = templates.find((template) => template.tipo === tipo);
    if (!atualizado) {
      throw new NotFoundError("Template não encontrado");
    }
    return atualizado;
  }

  // ---------------------------------------------------------------------------
  // Logs
  // ---------------------------------------------------------------------------

  async listarLogs(empresaId: string, filtros: LogsQuery): Promise<LogsResponse> {
    const empresa = await this.prisma.empresa.findUnique({ where: { id: empresaId }, select: { fusoHorario: true } });
    const fuso = empresa?.fusoHorario ?? "UTC";
    const where: Prisma.WhatsappLogWhereInput = {
      empresaId,
      ...(filtros.tipo ? { tipo: filtros.tipo } : {}),
      ...(filtros.status ? { status: filtros.status } : {}),
      ...(filtros.clienteId ? { clienteId: filtros.clienteId } : {}),
      ...(filtros.agendamentoId ? { agendamentoId: filtros.agendamentoId } : {}),
      ...(filtros.telefone ? { telefoneDestino: { contains: filtros.telefone.replace(/^\+/, "") } } : {}),
      ...(filtros.dataInicio || filtros.dataFim
        ? {
            createdAt: {
              ...(filtros.dataInicio ? { gte: instanteNoFuso(parseDataCivil(filtros.dataInicio), fuso) } : {}),
              ...(filtros.dataFim ? { lte: fimDoDiaNoFuso(parseDataCivil(filtros.dataFim), fuso) } : {}),
            },
          }
        : {}),
    };

    const total = await this.prisma.whatsappLog.count({ where });
    const logs = await this.prisma.whatsappLog.findMany({
      where,
      include: { cliente: { select: { id: true, nome: true } } },
      orderBy: { createdAt: "desc" },
      ...skipTake(filtros),
    });
    const grupos = await this.prisma.whatsappLog.groupBy({ by: ["status"], where, _count: { _all: true } });
    const totaisPorStatus = Object.fromEntries(
      Object.values(StatusMensagemWhatsapp).map((status) => [status, grupos.find((g) => g.status === status)?._count._all ?? 0]),
    ) as Record<StatusMensagemWhatsapp, number>;

    return { ...paginar(logs.map(toLogDTO), total, filtros), totaisPorStatus };
  }

  async obterLog(empresaId: string, id: string): Promise<WhatsappLogDTO> {
    const log = await this.prisma.whatsappLog.findUnique({
      where: { empresaId_id: { empresaId, id } },
      include: { cliente: { select: { id: true, nome: true } } },
    });
    if (!log) {
      throw new NotFoundError("Log de mensagem não encontrado");
    }
    return toLogDTO(log);
  }

  /** Mensagem de teste (enfileirada): valida provider, credenciais e o worker. */
  async enviarTeste(empresaId: string, input: MensagemTesteInput): Promise<WhatsappLogDTO> {
    const empresa = await this.empresa(empresaId);
    const ctx = await this.notificacoes.carregarContexto(this.prisma, empresaId);
    if (!ctx) {
      throw new ConflictError("O WhatsApp da empresa não está configurado e ativo");
    }
    const telefone = CountryFactory.normalizarTelefone(input.telefone, empresa.pais);
    if (!telefone.ok) {
      throw new ValidationError([{ campo: "telefone", mensagem: telefone.mensagem }]);
    }
    const texto = input.mensagem ?? `Mensagem de teste do Jirevale para ${ctx.empresa.nomeFantasia}. ✅`;
    const log = await this.notificacoes.enviarTeste(ctx, telefone.valor, texto);
    return this.obterLog(empresaId, log.id);
  }
}

// =============================================================================
// Webhooks (Evolution API e Meta Cloud API)
// =============================================================================

/** Rank para nunca regredir o status (ex.: LIDO não volta para ENTREGUE). */
const ORIGENS_PERMITIDAS: Readonly<Record<"ENVIADO" | "ENTREGUE" | "LIDO" | "FALHOU", StatusMensagemWhatsapp[]>> = {
  ENVIADO: [StatusMensagemWhatsapp.PENDENTE],
  ENTREGUE: [StatusMensagemWhatsapp.PENDENTE, StatusMensagemWhatsapp.ENVIADO, StatusMensagemWhatsapp.FALHOU],
  LIDO: [StatusMensagemWhatsapp.PENDENTE, StatusMensagemWhatsapp.ENVIADO, StatusMensagemWhatsapp.ENTREGUE, StatusMensagemWhatsapp.FALHOU],
  FALHOU: [StatusMensagemWhatsapp.PENDENTE, StatusMensagemWhatsapp.ENVIADO],
};

type StatusWebhook = keyof typeof ORIGENS_PERMITIDAS;

const RESPOSTAS_CONFIRMAR = new Set(["SIM", "S", "1", "CONFIRMAR", "CONFIRMO", "CONFIRMADO", "OK", "SIM CONFIRMO"]);
const RESPOSTAS_CANCELAR = new Set(["NAO", "N", "2", "CANCELAR", "CANCELA", "CANCELO", "DESMARCAR", "NAO VOU"]);

/** Status da Evolution (texto na v2, número em versões antigas). */
function mapearStatusEvolution(bruto: unknown): StatusWebhook | null {
  switch (bruto) {
    case "SERVER_ACK":
    case 2:
      return "ENVIADO";
    case "DELIVERY_ACK":
    case 3:
      return "ENTREGUE";
    case "READ":
    case "PLAYED":
    case 4:
    case 5:
      return "LIDO";
    case "ERROR":
    case 0:
      return "FALHOU";
    default:
      return null;
  }
}

function mapearStatusMeta(bruto: unknown): StatusWebhook | null {
  switch (bruto) {
    case "sent":
      return "ENVIADO";
    case "delivered":
      return "ENTREGUE";
    case "read":
      return "LIDO";
    case "failed":
      return "FALHOU";
    default:
      return null;
  }
}

/** Normaliza a resposta: sem acentos, maiúsculas, sem pontuação. */
export function normalizarResposta(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function classificarResposta(texto: string): "CONFIRMAR" | "CANCELAR" | null {
  const normalizado = normalizarResposta(texto);
  if (RESPOSTAS_CONFIRMAR.has(normalizado)) return "CONFIRMAR";
  if (RESPOSTAS_CANCELAR.has(normalizado)) return "CANCELAR";
  return null;
}

/** "5511999999999@s.whatsapp.net" → "+5511999999999"; grupos/broadcast → null. */
function telefoneDeJid(jid: string | null): string | null {
  if (!jid || jid.endsWith("@g.us") || jid.endsWith("@broadcast") || jid.endsWith("@newsletter")) return null;
  const digitos = jid.split("@")[0]?.split(":")[0]?.replace(/\D/g, "") ?? "";
  return digitos.length >= 8 ? `+${digitos}` : null;
}

/**
 * Variações do número para localizar o cliente: no Brasil o WhatsApp às vezes
 * informa celulares sem o 9º dígito (+55 DD 8 dígitos).
 */
function variacoesTelefone(e164: string): string[] {
  const variacoes = [e164];
  const brasil = /^\+55(\d{2})(\d+)$/.exec(e164);
  if (brasil) {
    const [, ddd, numero] = brasil as unknown as [string, string, string];
    if (numero.length === 8) variacoes.push(`+55${ddd}9${numero}`);
    if (numero.length === 9 && numero.startsWith("9")) variacoes.push(`+55${ddd}${numero.slice(1)}`);
  }
  return variacoes;
}

function listaDe(valor: unknown): unknown[] {
  if (Array.isArray(valor)) return valor;
  return valor === undefined || valor === null ? [] : [valor];
}

export class WhatsappWebhookService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly notificacoes: WhatsappNotificacoes,
  ) {}

  // ---------------------------------------------------------------------------
  // Deduplicação
  // ---------------------------------------------------------------------------

  /** Registra o evento; `null` quando ele já foi processado (duplicado). */
  private async registrarEvento(
    provider: WhatsappProviderTipo,
    eventoId: string,
    empresaId: string | null,
    tipo: string,
  ): Promise<string | null> {
    try {
      const evento = await this.prisma.whatsappWebhookEvento.create({
        data: { provider, eventoId: eventoId.slice(0, 200), empresaId, tipo },
        select: { id: true },
      });
      return evento.id;
    } catch (erro) {
      if (isViolacaoUnica(erro)) return null;
      throw erro;
    }
  }

  /**
   * Processa um evento uma única vez. Se o processamento falhar, o registro é
   * removido para que o reenvio do provider seja processado de novo.
   */
  private async processarUmaVez(
    resumo: ResumoWebhook,
    provider: WhatsappProviderTipo,
    eventoId: string,
    empresaId: string,
    tipo: string,
    executar: () => Promise<string>,
  ): Promise<void> {
    resumo.recebidos++;
    const registro = await this.registrarEvento(provider, eventoId, empresaId, tipo);
    if (!registro) {
      resumo.duplicados++;
      resumo.resultados.push(`DUPLICADO:${eventoId}`);
      return;
    }
    try {
      const resultado = await executar();
      await this.prisma.whatsappWebhookEvento.update({ where: { id: registro }, data: { resultado: resultado.slice(0, 500) } });
      resumo.processados++;
      resumo.resultados.push(resultado);
    } catch (erro) {
      await this.prisma.whatsappWebhookEvento.delete({ where: { id: registro } }).catch(() => undefined);
      throw erro;
    }
  }

  // ---------------------------------------------------------------------------
  // Regras comuns
  // ---------------------------------------------------------------------------

  /** Atualiza o status de um WhatsappLog sem regredir (ENTREGUE não volta para ENVIADO). */
  private async atualizarStatus(
    empresaId: string,
    providerMessageId: string,
    novo: StatusWebhook,
    instante: Date,
    erro: string | null,
  ): Promise<string> {
    const base = { empresaId, providerMessageId, status: { in: ORIGENS_PERMITIDAS[novo] } };
    let count = 0;
    if (novo === "ENVIADO") {
      ({ count } = await this.prisma.whatsappLog.updateMany({
        where: base,
        data: { status: StatusMensagemWhatsapp.ENVIADO, enviadoEm: instante },
      }));
    } else if (novo === "ENTREGUE") {
      ({ count } = await this.prisma.whatsappLog.updateMany({
        where: base,
        data: { status: StatusMensagemWhatsapp.ENTREGUE, entregueEm: instante, erro: null },
      }));
    } else if (novo === "LIDO") {
      await this.prisma.whatsappLog.updateMany({ where: { ...base, entregueEm: null }, data: { entregueEm: instante } });
      ({ count } = await this.prisma.whatsappLog.updateMany({
        where: base,
        data: { status: StatusMensagemWhatsapp.LIDO, lidoEm: instante, erro: null },
      }));
    } else {
      ({ count } = await this.prisma.whatsappLog.updateMany({
        where: base,
        data: { status: StatusMensagemWhatsapp.FALHOU, erro: erro ?? "Falha informada pelo provider" },
      }));
    }
    return count > 0 ? `STATUS_${novo}:${providerMessageId}` : `STATUS_SEM_EFEITO:${providerMessageId}`;
  }

  /**
   * Resposta do cliente: "SIM" confirma e "NÃO" cancela o próximo agendamento
   * dele (PENDENTE/CONFIRMADO). Outras mensagens são apenas registradas.
   */
  async processarResposta(empresaId: string, telefone: string, texto: string | null): Promise<string> {
    if (!texto) return "SEM_TEXTO";
    const acao = classificarResposta(texto);
    if (!acao) return "RESPOSTA_NAO_RECONHECIDA";

    const cliente = await this.prisma.cliente.findFirst({
      where: { empresaId, telefone: { in: variacoesTelefone(telefone) } },
      select: { id: true },
    });
    if (!cliente) return "CLIENTE_NAO_ENCONTRADO";

    const agora = new Date();
    const agendamento = await this.prisma.agendamento.findFirst({
      where: {
        empresaId,
        clienteId: cliente.id,
        status: { in: [StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO] },
        inicio: { gt: agora },
      },
      orderBy: { inicio: "asc" },
      select: { id: true, status: true },
    });
    if (!agendamento) return "SEM_AGENDAMENTO_FUTURO";

    if (acao === "CONFIRMAR") {
      if (agendamento.status === StatusAgendamento.CONFIRMADO) {
        return `JA_CONFIRMADO:${agendamento.id}`;
      }
      const { count } = await this.prisma.agendamento.updateMany({
        where: { empresaId, id: agendamento.id, status: StatusAgendamento.PENDENTE },
        data: { status: StatusAgendamento.CONFIRMADO, confirmadoEm: agora },
      });
      if (count === 0) return `SEM_EFEITO:${agendamento.id}`;
      await this.responder(empresaId, agendamento.id, TipoMensagemWhatsapp.CONFIRMACAO_AGENDAMENTO);
      return `AGENDAMENTO_CONFIRMADO:${agendamento.id}`;
    }

    const { count } = await this.prisma.agendamento.updateMany({
      where: { empresaId, id: agendamento.id, status: { in: [StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO] } },
      data: { status: StatusAgendamento.CANCELADO, canceladoEm: agora, motivoCancelamento: "Cancelado pelo cliente via WhatsApp" },
    });
    if (count === 0) return `SEM_EFEITO:${agendamento.id}`;
    await this.responder(empresaId, agendamento.id, TipoMensagemWhatsapp.CANCELAMENTO_AGENDAMENTO);
    return `AGENDAMENTO_CANCELADO:${agendamento.id}`;
  }

  /** A confirmação ao cliente é best-effort: falha no envio não desfaz a ação. */
  private async responder(
    empresaId: string,
    agendamentoId: string,
    tipo: typeof TipoMensagemWhatsapp.CONFIRMACAO_AGENDAMENTO | typeof TipoMensagemWhatsapp.CANCELAMENTO_AGENDAMENTO,
  ): Promise<void> {
    try {
      await this.notificacoes.notificarRespostaAgendamento(empresaId, agendamentoId, tipo);
    } catch {
      // O log PENDENTE (se gravado) é reenfileirado pelo varredor do agendador
    }
  }

  // ---------------------------------------------------------------------------
  // Evolution API
  // ---------------------------------------------------------------------------

  /**
   * POST /webhooks/whatsapp/evolution
   * Autenticação: segredo do webhook (header x-jirevale-webhook-token ou ?token=),
   * configurado automaticamente ao gerar o QR Code, ou o `apikey` da instância
   * que a Evolution envia no corpo.
   */
  async processarEvolution(corpo: unknown, tokenRecebido: string | null): Promise<ResumoWebhook> {
    const instancia = lerTexto(corpo, ["instance"]);
    if (!instancia) {
      throw new UnauthorizedError("Webhook da Evolution sem instância");
    }
    const config = await this.prisma.whatsappConfig.findUnique({ where: { evolutionInstancia: instancia } });
    if (!config) {
      throw new UnauthorizedError("Instância desconhecida");
    }

    const segredo = decifrarOpcional(config.webhookSegredoCifrado);
    const apiKeyInstancia = decifrarOpcional(config.evolutionApiKeyCifrada);
    const apiKeyRecebida = lerTexto(corpo, ["apikey"]);
    const autenticado =
      (tokenRecebido !== null && segredo !== null && segredosIguais(tokenRecebido, segredo)) ||
      (apiKeyRecebida !== null && apiKeyInstancia !== null && segredosIguais(apiKeyRecebida, apiKeyInstancia));
    if (!autenticado) {
      throw new UnauthorizedError("Segredo do webhook inválido");
    }

    const resumo: ResumoWebhook = { recebidos: 0, processados: 0, duplicados: 0, ignorados: 0, resultados: [] };
    const evento = (lerTexto(corpo, ["event"]) ?? "").toLowerCase().replace(/_/g, ".");
    const dados = lerCaminho(corpo, ["data"]);
    const provider = WhatsappProviderTipo.EVOLUTION_API;

    if (evento === "messages.upsert") {
      const mensagens = Array.isArray(lerCaminho(dados, ["messages"])) ? listaDe(lerCaminho(dados, ["messages"])) : listaDe(dados);
      for (const mensagem of mensagens) {
        const id = lerTexto(mensagem, ["key", "id"]);
        if (!id || lerCaminho(mensagem, ["key", "fromMe"]) === true) {
          resumo.ignorados++;
          continue;
        }
        const jid = lerTexto(mensagem, ["key", "remoteJid"]);
        const jidReal = jid?.endsWith("@lid")
          ? (lerTexto(mensagem, ["key", "senderPn"]) ?? lerTexto(mensagem, ["key", "remoteJidAlt"]) ?? lerTexto(mensagem, ["senderPn"]))
          : jid;
        const telefone = telefoneDeJid(jidReal);
        if (!telefone) {
          resumo.ignorados++;
          continue;
        }
        const texto =
          lerTexto(mensagem, ["message", "conversation"]) ??
          lerTexto(mensagem, ["message", "extendedTextMessage", "text"]) ??
          lerTexto(mensagem, ["message", "buttonsResponseMessage", "selectedDisplayText"]) ??
          lerTexto(mensagem, ["message", "templateButtonReplyMessage", "selectedDisplayText"]) ??
          lerTexto(mensagem, ["message", "listResponseMessage", "title"]);
        await this.processarUmaVez(resumo, provider, `msg:${id}`, config.empresaId, "MENSAGEM", () =>
          this.processarResposta(config.empresaId, telefone, texto),
        );
      }
      return resumo;
    }

    if (evento === "messages.update") {
      for (const item of listaDe(dados)) {
        const id = lerTexto(item, ["keyId"]) ?? lerTexto(item, ["key", "id"]) ?? lerTexto(item, ["messageId"]);
        const statusBruto = lerCaminho(item, ["status"]) ?? lerCaminho(item, ["update", "status"]);
        const novo = mapearStatusEvolution(statusBruto);
        if (!id || !novo) {
          resumo.ignorados++;
          continue;
        }
        const instante = new Date();
        await this.processarUmaVez(resumo, provider, `status:${id}:${novo}`, config.empresaId, "STATUS", () =>
          this.atualizarStatus(config.empresaId, id, novo, instante, novo === "FALHOU" ? "Falha informada pela Evolution API" : null),
        );
      }
      return resumo;
    }

    // connection.update e demais eventos: aceitos e ignorados
    resumo.recebidos++;
    resumo.ignorados++;
    resumo.resultados.push(`EVENTO_IGNORADO:${evento || "desconhecido"}`);
    return resumo;
  }

  // ---------------------------------------------------------------------------
  // Meta Cloud API
  // ---------------------------------------------------------------------------

  /** GET /webhooks/whatsapp/meta — handshake de verificação do painel da Meta. */
  verificarMeta(query: MetaVerificacaoQuery): string {
    const esperado = env.META_WEBHOOK_VERIFY_TOKEN;
    const recebido = query["hub.verify_token"];
    if (
      !esperado ||
      query["hub.mode"] !== "subscribe" ||
      !recebido ||
      !segredosIguais(recebido, esperado) ||
      !query["hub.challenge"]
    ) {
      throw new ForbiddenError("Verificação do webhook recusada");
    }
    return query["hub.challenge"];
  }

  /** Valida X-Hub-Signature-256 = "sha256=" + HMAC-SHA256(META_APP_SECRET, corpo bruto). */
  validarAssinaturaMeta(corpoBruto: Buffer | undefined, assinatura: string | undefined): void {
    if (!env.META_APP_SECRET) {
      throw new UnauthorizedError("Webhook da Meta desabilitado: META_APP_SECRET não configurado");
    }
    if (!corpoBruto || !assinatura || !assinatura.startsWith("sha256=")) {
      throw new UnauthorizedError("Assinatura do webhook ausente");
    }
    const esperada = `sha256=${hmacSha256Hex(env.META_APP_SECRET, corpoBruto)}`;
    if (!segredosIguais(assinatura, esperada)) {
      throw new UnauthorizedError("Assinatura do webhook inválida");
    }
  }

  async processarMeta(corpo: unknown): Promise<ResumoWebhook> {
    const resumo: ResumoWebhook = { recebidos: 0, processados: 0, duplicados: 0, ignorados: 0, resultados: [] };
    if (lerTexto(corpo, ["object"]) !== "whatsapp_business_account") {
      resumo.ignorados++;
      resumo.resultados.push("OBJETO_IGNORADO");
      return resumo;
    }
    const provider = WhatsappProviderTipo.META_CLOUD_API;

    for (const entrada of listaDe(lerCaminho(corpo, ["entry"]))) {
      for (const mudanca of listaDe(lerCaminho(entrada, ["changes"]))) {
        const valor = lerCaminho(mudanca, ["value"]);
        const phoneNumberId = lerTexto(valor, ["metadata", "phone_number_id"]);
        const config = phoneNumberId
          ? await this.prisma.whatsappConfig.findUnique({ where: { metaPhoneNumberId: phoneNumberId }, select: { empresaId: true } })
          : null;
        if (!config) {
          resumo.ignorados++;
          resumo.resultados.push(`NUMERO_DESCONHECIDO:${phoneNumberId ?? "?"}`);
          continue;
        }

        for (const status of listaDe(lerCaminho(valor, ["statuses"]))) {
          const id = lerTexto(status, ["id"]);
          const novo = mapearStatusMeta(lerCaminho(status, ["status"]));
          if (!id || !novo) {
            resumo.ignorados++;
            continue;
          }
          const timestamp = Number(lerTexto(status, ["timestamp"]));
          const instante = Number.isFinite(timestamp) && timestamp > 0 ? new Date(timestamp * 1000) : new Date();
          const erro =
            lerTexto(status, ["errors", 0, "error_data", "details"]) ??
            lerTexto(status, ["errors", 0, "message"]) ??
            lerTexto(status, ["errors", 0, "title"]);
          await this.processarUmaVez(resumo, provider, `status:${id}:${novo}`, config.empresaId, "STATUS", () =>
            this.atualizarStatus(config.empresaId, id, novo, instante, erro),
          );
        }

        for (const mensagem of listaDe(lerCaminho(valor, ["messages"]))) {
          const id = lerTexto(mensagem, ["id"]);
          const de = lerTexto(mensagem, ["from"]);
          if (!id || !de) {
            resumo.ignorados++;
            continue;
          }
          const telefone = `+${de.replace(/\D/g, "")}`;
          const texto =
            lerTexto(mensagem, ["text", "body"]) ??
            lerTexto(mensagem, ["button", "text"]) ??
            lerTexto(mensagem, ["button", "payload"]) ??
            lerTexto(mensagem, ["interactive", "button_reply", "title"]) ??
            lerTexto(mensagem, ["interactive", "list_reply", "title"]);
          await this.processarUmaVez(resumo, provider, `msg:${id}`, config.empresaId, "MENSAGEM", () =>
            this.processarResposta(config.empresaId, telefone, texto),
          );
        }
      }
    }
    return resumo;
  }
}
