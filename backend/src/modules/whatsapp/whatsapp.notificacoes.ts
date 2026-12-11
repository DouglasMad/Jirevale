import { env } from "../../config/env.js";
import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import { Prisma, type PrismaClient, type WhatsappConfig, type WhatsappLog } from "../../generated/prisma/client.js";
import {
  Idioma,
  StatusAgendamento,
  StatusMensagemWhatsapp,
  TipoMensagemWhatsapp,
  WhatsappProvider as WhatsappProviderTipo,
} from "../../generated/prisma/enums.js";
import { prisma } from "../../lib/prisma.js";
import { enfileirarEnvios } from "../../queues/whatsapp.queue.js";
import {
  formatarDataCivil,
  horarioLocalNoFuso,
  instanteNoFuso,
  isAnoBissexto,
  minutosDeHorario,
} from "../../shared/utils/timezone.js";
import { descreverRecompensa, type NotificadorCupomGanho } from "../fidelidade/fidelidade.service.js";
import {
  lerMetaTemplates,
  renderizarTemplate,
  templateEfetivo,
  variaveisUsadas,
  type TipoComTemplate,
} from "./whatsapp.templates.js";

type Db = PrismaClient | Prisma.TransactionClient;

const MS_POR_DIA = 86_400_000;
/** Status que ainda vão acontecer (recebem lembrete / aceitam resposta do cliente). */
const STATUS_FUTUROS: StatusAgendamento[] = [StatusAgendamento.PENDENTE, StatusAgendamento.CONFIRMADO];
/** Reativação só em horário comercial local, para não incomodar o cliente. */
const JANELA_REATIVACAO = { horaInicio: 10, horaFim: 20 } as const;
const LIMITE_POR_EXECUCAO = 500;
const LIMITE_REATIVACAO_POR_EMPRESA = 100;
/** Logs PENDENTES sem job há mais que isso são reenfileirados pelo varredor. */
const ATRASO_VARREDOR_MS = 15_000;

export interface ContextoEnvio {
  empresa: {
    id: string;
    nomeFantasia: string;
    slug: string;
    fusoHorario: string;
    idioma: Idioma;
    diasInatividadeCliente: number;
  };
  config: WhatsappConfig;
  strategy: CountryStrategy;
}

interface DadosLog {
  tipo: TipoComTemplate | typeof TipoMensagemWhatsapp.MANUAL;
  clienteId: string | null;
  telefone: string;
  agendamentoId?: string | null;
  cupomId?: string | null;
  variaveis?: Record<string, string>;
  /** Texto pronto (mensagem MANUAL) — ignora templates */
  textoLivre?: string;
}

export interface ResumoExecucao {
  empresas: number;
  mensagens: number;
}

/** "dd/mm/aaaa" e "HH:mm" de um instante no fuso da empresa. */
export function dataHoraLocal(instante: Date, fuso: string): { data: string; hora: string } {
  const local = horarioLocalNoFuso(instante, fuso);
  const [ano, mes, dia] = formatarDataCivil(local.data).split("-");
  return {
    data: `${dia}/${mes}/${ano}`,
    hora: `${String(local.hora).padStart(2, "0")}:${String(local.minuto).padStart(2, "0")}`,
  };
}

function primeiroNome(nome: string): string {
  return nome.trim().split(/\s+/)[0] ?? nome;
}

/**
 * Geração das mensagens automáticas (padrão outbox): cada mensagem é primeiro
 * gravada como WhatsappLog PENDENTE e depois enfileirada em whatsappSendQueue.
 * O worker lê o log, envia pelo provider e grava o resultado.
 */
export class WhatsappNotificacoes implements NotificadorCupomGanho {
  constructor(private readonly prisma: PrismaClient) {}

  // ---------------------------------------------------------------------------
  // Base
  // ---------------------------------------------------------------------------

  /** Contexto de envio; `null` quando a empresa não tem WhatsApp ativo. */
  async carregarContexto(db: Db, empresaId: string): Promise<ContextoEnvio | null> {
    const empresa = await db.empresa.findUnique({
      where: { id: empresaId },
      select: {
        id: true,
        ativo: true,
        nomeFantasia: true,
        slug: true,
        fusoHorario: true,
        idioma: true,
        pais: true,
        diasInatividadeCliente: true,
        whatsappConfig: true,
      },
    });
    if (!empresa || !empresa.ativo || !empresa.whatsappConfig || !empresa.whatsappConfig.ativo) {
      return null;
    }
    return {
      empresa: {
        id: empresa.id,
        nomeFantasia: empresa.nomeFantasia,
        slug: empresa.slug,
        fusoHorario: empresa.fusoHorario,
        idioma: empresa.idioma,
        diasInatividadeCliente: empresa.diasInatividadeCliente,
      },
      config: empresa.whatsappConfig,
      strategy: CountryFactory.get(empresa.pais),
    };
  }

  linkAgendamento(slug: string): string {
    return `${env.APP_PUBLIC_URL.replace(/\/+$/, "")}/agendar/${slug}`;
  }

  private variaveisBase(ctx: ContextoEnvio, clienteNome: string): Record<string, string> {
    return {
      cliente_nome: primeiroNome(clienteNome),
      empresa_nome: ctx.empresa.nomeFantasia,
      link_agendamento: this.linkAgendamento(ctx.empresa.slug),
    };
  }

  /** Grava o WhatsappLog PENDENTE com o texto já renderizado. */
  async criarLog(db: Db, ctx: ContextoEnvio, dados: DadosLog): Promise<WhatsappLog> {
    const variaveis = dados.variaveis ?? {};
    let texto: string;
    let metaTemplate: Prisma.InputJsonValue | typeof Prisma.DbNull = Prisma.DbNull;

    if (dados.tipo === TipoMensagemWhatsapp.MANUAL) {
      texto = dados.textoLivre ?? "";
    } else {
      const modelo = templateEfetivo(ctx.config, dados.tipo, ctx.empresa.idioma);
      texto = renderizarTemplate(modelo, variaveis);
      // Meta Cloud: fora da janela de 24 h só templates aprovados são entregues
      if (ctx.config.provider === WhatsappProviderTipo.META_CLOUD_API) {
        const mapeado = lerMetaTemplates(ctx.config.metaTemplates)[dados.tipo];
        if (mapeado) {
          metaTemplate = {
            nome: mapeado.nome,
            idioma: mapeado.idioma,
            parametros: variaveisUsadas(modelo).map((nome) => variaveis[nome] ?? ""),
          };
        }
      }
    }

    return db.whatsappLog.create({
      data: {
        empresaId: ctx.empresa.id,
        provider: ctx.config.provider,
        tipo: dados.tipo,
        status: StatusMensagemWhatsapp.PENDENTE,
        clienteId: dados.clienteId,
        agendamentoId: dados.agendamentoId ?? null,
        cupomId: dados.cupomId ?? null,
        telefoneDestino: dados.telefone,
        mensagem: texto,
        metaTemplate,
      },
    });
  }

  /** Enfileira logs PENDENTES (ignora os que já foram processados). */
  async enfileirar(logIds: string[]): Promise<void> {
    if (logIds.length === 0) return;
    const logs = await this.prisma.whatsappLog.findMany({
      where: { id: { in: logIds }, status: StatusMensagemWhatsapp.PENDENTE },
      select: { id: true, empresaId: true },
    });
    await enfileirarEnvios(logs);
  }

  // ---------------------------------------------------------------------------
  // Cupom ganho (chamado dentro da transação da visita)
  // ---------------------------------------------------------------------------

  async prepararCupomGanho(db: Prisma.TransactionClient, empresaId: string, cupomId: string): Promise<string | null> {
    const ctx = await this.carregarContexto(db, empresaId);
    if (!ctx || !ctx.config.cupomGanhoAtivo) return null;

    const cupom = await db.cupom.findUnique({
      where: { empresaId_id: { empresaId, id: cupomId } },
      include: {
        cliente: { select: { id: true, nome: true, telefone: true, ativo: true, aceitaWhatsapp: true } },
        servico: { select: { nome: true } },
      },
    });
    if (!cupom?.cliente || !cupom.cliente.ativo || !cupom.cliente.aceitaWhatsapp) return null;

    const log = await this.criarLog(db, ctx, {
      tipo: TipoMensagemWhatsapp.CUPOM_GANHO,
      clienteId: cupom.cliente.id,
      telefone: cupom.cliente.telefone,
      cupomId: cupom.id,
      variaveis: {
        ...this.variaveisBase(ctx, cupom.cliente.nome),
        cupom_codigo: cupom.codigo,
        cupom_validade: cupom.validoAte
          ? dataHoraLocal(cupom.validoAte, ctx.empresa.fusoHorario).data
          : ctx.empresa.idioma === Idioma.pt_PT
            ? "sem prazo"
            : "sem prazo de validade",
        recompensa: descreverRecompensa(cupom, ctx.strategy),
      },
    });
    return log.id;
  }

  // ---------------------------------------------------------------------------
  // Respostas automáticas (confirmação / cancelamento pelo cliente)
  // ---------------------------------------------------------------------------

  async notificarRespostaAgendamento(
    empresaId: string,
    agendamentoId: string,
    tipo: typeof TipoMensagemWhatsapp.CONFIRMACAO_AGENDAMENTO | typeof TipoMensagemWhatsapp.CANCELAMENTO_AGENDAMENTO,
  ): Promise<string | null> {
    const ctx = await this.carregarContexto(this.prisma, empresaId);
    if (!ctx) return null;
    const agendamento = await this.prisma.agendamento.findUnique({
      where: { empresaId_id: { empresaId, id: agendamentoId } },
      include: {
        cliente: { select: { id: true, nome: true, telefone: true, aceitaWhatsapp: true } },
        servico: { select: { nome: true } },
        profissional: { select: { nome: true } },
      },
    });
    if (!agendamento || !agendamento.cliente.aceitaWhatsapp) return null;

    const { data, hora } = dataHoraLocal(agendamento.inicio, ctx.empresa.fusoHorario);
    const log = await this.criarLog(this.prisma, ctx, {
      tipo,
      clienteId: agendamento.cliente.id,
      telefone: agendamento.cliente.telefone,
      agendamentoId: agendamento.id,
      variaveis: {
        ...this.variaveisBase(ctx, agendamento.cliente.nome),
        data,
        hora,
        servico: agendamento.servico.nome,
        profissional: primeiroNome(agendamento.profissional.nome),
      },
    });
    await this.enfileirar([log.id]);
    return log.id;
  }

  /** Mensagem de teste (MANUAL) para validar a configuração do provider. */
  async enviarTeste(ctx: ContextoEnvio, telefone: string, texto: string): Promise<WhatsappLog> {
    const log = await this.criarLog(this.prisma, ctx, {
      tipo: TipoMensagemWhatsapp.MANUAL,
      clienteId: null,
      telefone,
      textoLivre: texto,
    });
    await this.enfileirar([log.id]);
    return log;
  }

  // ---------------------------------------------------------------------------
  // a) Lembretes de agendamento
  // ---------------------------------------------------------------------------

  /**
   * Agendamentos PENDENTE/CONFIRMADO que começam nas próximas
   * `lembreteHorasAntes` horas (padrão 2 h) e ainda sem lembrete. A marcação
   * `lembrete_enviado_em` é condicional e feita na mesma transação do log:
   * execuções concorrentes não duplicam o lembrete.
   */
  async processarLembretes(agora: Date = new Date()): Promise<ResumoExecucao> {
    const configs = await this.prisma.whatsappConfig.findMany({
      where: { ativo: true, lembreteAtivo: true, empresa: { ativo: true } },
      select: { empresaId: true, lembreteHorasAntes: true },
    });

    const criados: string[] = [];
    let empresas = 0;
    for (const { empresaId, lembreteHorasAntes } of configs) {
      const ctx = await this.carregarContexto(this.prisma, empresaId);
      if (!ctx) continue;
      const agendamentos = await this.prisma.agendamento.findMany({
        where: {
          empresaId,
          status: { in: STATUS_FUTUROS },
          lembreteEnviadoEm: null,
          inicio: { gt: agora, lte: new Date(agora.getTime() + lembreteHorasAntes * 3_600_000) },
          cliente: { ativo: true, aceitaWhatsapp: true },
        },
        include: {
          cliente: { select: { id: true, nome: true, telefone: true } },
          servico: { select: { nome: true } },
          profissional: { select: { nome: true } },
        },
        orderBy: { inicio: "asc" },
        take: LIMITE_POR_EXECUCAO,
      });
      if (agendamentos.length > 0) empresas++;

      for (const agendamento of agendamentos) {
        const { data, hora } = dataHoraLocal(agendamento.inicio, ctx.empresa.fusoHorario);
        const logId = await this.prisma.$transaction(async (tx) => {
          const marcado = await tx.agendamento.updateMany({
            where: { empresaId, id: agendamento.id, lembreteEnviadoEm: null, status: { in: STATUS_FUTUROS } },
            data: { lembreteEnviadoEm: agora },
          });
          if (marcado.count === 0) return null;
          const log = await this.criarLog(tx, ctx, {
            tipo: TipoMensagemWhatsapp.LEMBRETE_AGENDAMENTO,
            clienteId: agendamento.cliente.id,
            telefone: agendamento.cliente.telefone,
            agendamentoId: agendamento.id,
            variaveis: {
              ...this.variaveisBase(ctx, agendamento.cliente.nome),
              data,
              hora,
              servico: agendamento.servico.nome,
              profissional: primeiroNome(agendamento.profissional.nome),
            },
          });
          return log.id;
        });
        if (logId) criados.push(logId);
      }
    }

    await this.enfileirar(criados);
    return { empresas, mensagens: criados.length };
  }

  // ---------------------------------------------------------------------------
  // b) Aniversariantes do dia
  // ---------------------------------------------------------------------------

  /**
   * Para cada empresa, no fuso dela e a partir do horário configurado
   * (aniversarioHorarioEnvio), envia parabéns a quem faz aniversário hoje —
   * uma vez por ano por cliente. Nascidos em 29/02 recebem em 28/02 nos anos
   * não bissextos. Exige consentimento de marketing (aceita_marketing).
   */
  async processarAniversarios(agora: Date = new Date()): Promise<ResumoExecucao> {
    const configs = await this.prisma.whatsappConfig.findMany({
      where: { ativo: true, aniversarioAtivo: true, empresa: { ativo: true } },
      select: { empresaId: true, aniversarioHorarioEnvio: true },
    });

    const criados: string[] = [];
    let empresas = 0;
    for (const { empresaId, aniversarioHorarioEnvio } of configs) {
      const ctx = await this.carregarContexto(this.prisma, empresaId);
      if (!ctx) continue;
      const local = horarioLocalNoFuso(agora, ctx.empresa.fusoHorario);
      const minutosAgora = local.hora * 60 + local.minuto;
      if (minutosAgora < (minutosDeHorario(aniversarioHorarioEnvio) ?? 9 * 60)) continue;

      const hoje = local.data;
      const incluir29Fev = hoje.mes === 2 && hoje.dia === 28 && !isAnoBissexto(hoje.ano);
      const inicioDoAno = instanteNoFuso({ ano: hoje.ano, mes: 1, dia: 1 }, ctx.empresa.fusoHorario);

      const clientes = await this.prisma.$queryRaw<Array<{ id: string; nome: string; telefone: string }>>`
        SELECT c.id::text AS id, c.nome, c.telefone
        FROM clientes c
        WHERE c.empresa_id = ${empresaId}::uuid
          AND c.ativo = true
          AND c.aceita_whatsapp = true
          AND c.aceita_marketing = true
          AND c.data_nascimento IS NOT NULL
          AND (
            (EXTRACT(MONTH FROM c.data_nascimento) = ${hoje.mes} AND EXTRACT(DAY FROM c.data_nascimento) = ${hoje.dia})
            OR (${incluir29Fev}::boolean AND EXTRACT(MONTH FROM c.data_nascimento) = 2 AND EXTRACT(DAY FROM c.data_nascimento) = 29)
          )
          AND NOT EXISTS (
            SELECT 1 FROM whatsapp_logs l
            WHERE l.empresa_id = c.empresa_id
              AND l.cliente_id = c.id
              AND l.tipo = 'ANIVERSARIO'
              AND l.created_at >= ${inicioDoAno}
          )
        ORDER BY c.nome
        LIMIT ${LIMITE_POR_EXECUCAO}
      `;
      if (clientes.length > 0) empresas++;

      for (const cliente of clientes) {
        const log = await this.criarLog(this.prisma, ctx, {
          tipo: TipoMensagemWhatsapp.ANIVERSARIO,
          clienteId: cliente.id,
          telefone: cliente.telefone,
          variaveis: this.variaveisBase(ctx, cliente.nome),
        });
        criados.push(log.id);
      }
    }

    await this.enfileirar(criados);
    return { empresas, mensagens: criados.length };
  }

  // ---------------------------------------------------------------------------
  // c) Reativação de clientes inativos
  // ---------------------------------------------------------------------------

  /**
   * Clientes sem visita há `dias_inatividade_cliente` dias (configuração da
   * empresa), com consentimento de marketing, sem agendamento futuro e sem
   * mensagem de reativação no mesmo intervalo. Só em horário comercial local.
   */
  async processarReativacao(agora: Date = new Date()): Promise<ResumoExecucao> {
    const configs = await this.prisma.whatsappConfig.findMany({
      where: { ativo: true, reativacaoAtiva: true, empresa: { ativo: true } },
      select: { empresaId: true },
    });

    const criados: string[] = [];
    let empresas = 0;
    for (const { empresaId } of configs) {
      const ctx = await this.carregarContexto(this.prisma, empresaId);
      if (!ctx) continue;
      const local = horarioLocalNoFuso(agora, ctx.empresa.fusoHorario);
      if (local.hora < JANELA_REATIVACAO.horaInicio || local.hora >= JANELA_REATIVACAO.horaFim) continue;

      const limite = new Date(agora.getTime() - ctx.empresa.diasInatividadeCliente * MS_POR_DIA);
      const clientes = await this.prisma.$queryRaw<Array<{ id: string; nome: string; telefone: string; ultima_visita_em: Date }>>`
        SELECT c.id::text AS id, c.nome, c.telefone, c.ultima_visita_em
        FROM clientes c
        WHERE c.empresa_id = ${empresaId}::uuid
          AND c.ativo = true
          AND c.aceita_whatsapp = true
          AND c.aceita_marketing = true
          AND c.ultima_visita_em IS NOT NULL
          AND c.ultima_visita_em < ${limite}
          AND NOT EXISTS (
            SELECT 1 FROM agendamentos a
            WHERE a.empresa_id = c.empresa_id
              AND a.cliente_id = c.id
              AND a.status IN ('PENDENTE', 'CONFIRMADO')
              AND a.inicio > ${agora}
          )
          AND NOT EXISTS (
            SELECT 1 FROM whatsapp_logs l
            WHERE l.empresa_id = c.empresa_id
              AND l.cliente_id = c.id
              AND l.tipo = 'REATIVACAO'
              AND l.created_at >= ${limite}
          )
        ORDER BY c.ultima_visita_em DESC
        LIMIT ${LIMITE_REATIVACAO_POR_EMPRESA}
      `;
      if (clientes.length > 0) empresas++;

      for (const cliente of clientes) {
        const dias = Math.floor((agora.getTime() - new Date(cliente.ultima_visita_em).getTime()) / MS_POR_DIA);
        const log = await this.criarLog(this.prisma, ctx, {
          tipo: TipoMensagemWhatsapp.REATIVACAO,
          clienteId: cliente.id,
          telefone: cliente.telefone,
          variaveis: { ...this.variaveisBase(ctx, cliente.nome), dias_sem_visita: String(dias) },
        });
        criados.push(log.id);
      }
    }

    await this.enfileirar(criados);
    return { empresas, mensagens: criados.length };
  }

  // ---------------------------------------------------------------------------
  // Varredor do outbox
  // ---------------------------------------------------------------------------

  /** Enfileira logs PENDENTES que ficaram sem job (ex.: Redis fora do ar após o commit). */
  async despacharPendentes(agora: Date = new Date()): Promise<number> {
    const logs = await this.prisma.whatsappLog.findMany({
      where: {
        status: StatusMensagemWhatsapp.PENDENTE,
        jobId: null,
        createdAt: { lt: new Date(agora.getTime() - ATRASO_VARREDOR_MS) },
      },
      select: { id: true, empresaId: true },
      orderBy: { createdAt: "asc" },
      take: LIMITE_POR_EXECUCAO,
    });
    return enfileirarEnvios(logs);
  }
}

/** Instância compartilhada (rotas, fidelidade e agendadores). */
export const whatsappNotificacoes = new WhatsappNotificacoes(prisma);
