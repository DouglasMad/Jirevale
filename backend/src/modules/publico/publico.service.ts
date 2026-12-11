import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { Empresa, Prisma, PrismaClient } from "../../generated/prisma/client.js";
import { OrigemAgendamento, StatusAgendamento, type Moeda, type Pais } from "../../generated/prisma/enums.js";
import { env } from "../../config/env.js";
import { ConflictError, NotFoundError, ValidationError } from "../../shared/errors/AppError.js";
import { formatarDataCivil, formatarMinutos, horarioLocalNoFuso, instanteNoFuso, somarDias } from "../../shared/utils/timezone.js";
import {
  HORARIO_PADRAO,
  JANELA_PUBLICA_DIAS,
  STATUS_OCUPAM_AGENDA,
  parseHorarioSemanal,
  type DisponibilidadeDiaResponse,
  type DisponibilidadeService,
  type ProfissionalAgenda,
} from "../agendamentos/disponibilidade.service.js";
import type { PublicoAgendarInput, PublicoDisponibilidadeQuery } from "./publico.schema.js";

const NOMES_DIAS = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"] as const;

// =============================================================================
// DTOs públicos (sem dados internos: documento, comissões, e-mails da equipe...)
// =============================================================================

export interface LojaPublicaResponse {
  empresa: {
    nomeFantasia: string;
    slug: string;
    pais: Pais;
    moeda: Moeda;
    idioma: "pt-BR" | "pt-PT";
    fusoHorario: string;
    telefone: string | null;
    telefoneFormatado: string | null;
    email: string | null;
    logoUrl: string | null;
    linkAgendamento: string;
    endereco: {
      logradouro: string | null;
      numero: string | null;
      complemento: string | null;
      bairro: string | null;
      cidade: string | null;
      regiao: string | null;
      codigoPostal: string | null;
    };
  };
  agendamentoOnline: {
    ativo: boolean;
    confirmacaoAutomatica: boolean;
    intervaloSlotMinutos: number;
    antecedenciaMinimaMinutos: number;
    janelaMaximaDias: number;
    horarioFuncionamento: Array<{ diaSemana: number; nomeDia: string; faixas: Array<{ inicio: string; fim: string }> }>;
  };
  servicos: Array<{
    id: string;
    nome: string;
    descricao: string | null;
    categoria: string | null;
    duracaoMinutos: number;
    precoCentavos: number;
    precoFormatado: string;
  }>;
  profissionais: Array<{ id: string; nome: string; corAgenda: string | null }>;
}

export interface AgendamentoPublicoResponse {
  mensagem: string;
  agendamento: {
    id: string;
    status: StatusAgendamento;
    inicio: Date;
    fim: Date;
    dataLocal: string;
    horaInicio: string;
    horaFim: string;
    fusoHorario: string;
    servico: { id: string; nome: string; duracaoMinutos: number; precoCentavos: number; precoFormatado: string };
    profissional: { id: string; nome: string };
  };
  empresa: { nomeFantasia: string; slug: string };
}

// =============================================================================
// Serviço
// =============================================================================

/**
 * Rotas públicas do link de agendamento (jirevale.com/agendar/[slug]).
 * O tenant é resolvido EXCLUSIVAMENTE pelo slug validado; empresas inativas
 * respondem 404 como se não existissem.
 */
export class PublicoService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly disponibilidadeService: DisponibilidadeService,
  ) {}

  private async empresaPorSlug(slug: string): Promise<Empresa> {
    const empresa = await this.prisma.empresa.findUnique({ where: { slug } });
    if (!empresa || !empresa.ativo) {
      throw new NotFoundError("Estabelecimento não encontrado");
    }
    return empresa;
  }

  async loja(slug: string): Promise<LojaPublicaResponse> {
    const empresa = await this.empresaPorSlug(slug);
    const strategy = CountryFactory.get(empresa.pais);

    const [servicos, profissionais] = await Promise.all([
      this.prisma.servico.findMany({
        where: { empresaId: empresa.id, ativo: true, disponivelOnline: true },
        orderBy: [{ categoria: "asc" }, { nome: "asc" }],
      }),
      this.disponibilidadeService.listarProfissionais(empresa.id),
    ]);

    const horario = parseHorarioSemanal(empresa.horarioFuncionamento) ?? HORARIO_PADRAO;
    const horarioFuncionamento = NOMES_DIAS.map((nomeDia, diaSemana) => ({
      diaSemana,
      nomeDia,
      faixas: (horario.get(diaSemana) ?? []).map((faixa) => ({
        inicio: formatarMinutos(faixa.inicio),
        fim: formatarMinutos(faixa.fim),
      })),
    }));

    return {
      empresa: {
        nomeFantasia: empresa.nomeFantasia,
        slug: empresa.slug,
        pais: empresa.pais,
        moeda: empresa.moeda,
        idioma: strategy.locale,
        fusoHorario: empresa.fusoHorario,
        telefone: empresa.telefone,
        telefoneFormatado: empresa.telefone ? strategy.formatarTelefone(empresa.telefone) : null,
        email: empresa.email,
        logoUrl: empresa.logoUrl,
        linkAgendamento: `${env.APP_PUBLIC_URL.replace(/\/+$/, "")}/agendar/${empresa.slug}`,
        endereco: {
          logradouro: empresa.logradouro,
          numero: empresa.numero,
          complemento: empresa.complemento,
          bairro: empresa.bairro,
          cidade: empresa.cidade,
          regiao: empresa.regiao,
          codigoPostal: empresa.codigoPostal,
        },
      },
      agendamentoOnline: {
        ativo: empresa.agendamentoOnlineAtivo,
        confirmacaoAutomatica: empresa.confirmacaoAutomatica,
        intervaloSlotMinutos: empresa.intervaloSlotMinutos,
        antecedenciaMinimaMinutos: empresa.antecedenciaMinimaMinutos,
        janelaMaximaDias: JANELA_PUBLICA_DIAS,
        horarioFuncionamento,
      },
      servicos: servicos.map((servico) => ({
        id: servico.id,
        nome: servico.nome,
        descricao: servico.descricao,
        categoria: servico.categoria,
        duracaoMinutos: servico.duracaoMinutos,
        precoCentavos: servico.precoCentavos,
        precoFormatado: strategy.formatarMoeda(servico.precoCentavos),
      })),
      profissionais: profissionais.map((profissional) => ({
        id: profissional.id,
        nome: profissional.nome,
        corAgenda: profissional.corAgenda,
      })),
    };
  }

  async disponibilidade(slug: string, consulta: PublicoDisponibilidadeQuery): Promise<DisponibilidadeDiaResponse> {
    const empresa = await this.empresaPorSlug(slug);
    return this.disponibilidadeService.disponibilidadeDia(empresa.id, consulta, { publico: true });
  }

  /**
   * Agendamento pelo link público. Tudo numa transação:
   *  1. bloqueia a agenda do(s) profissional(is) candidato(s) (advisory lock);
   *  2. reconfere expediente, grade de slots, antecedência e conflitos no banco;
   *  3. busca ou cria o cliente pelo telefone E.164 (único por empresa);
   *  4. cria o agendamento com snapshot de preço/duração.
   * Duas requisições simultâneas para o mesmo horário: a segunda espera o lock,
   * enxerga o agendamento da primeira e recebe 409.
   */
  async agendar(slug: string, input: PublicoAgendarInput): Promise<AgendamentoPublicoResponse> {
    const empresa = await this.empresaPorSlug(slug);

    const telefone = CountryFactory.normalizarTelefone(input.telefone, empresa.pais);
    if (!telefone.ok) {
      throw new ValidationError([{ campo: "telefone", mensagem: telefone.mensagem }]);
    }

    return this.prisma.$transaction(async (tx) => {
      const agora = new Date();
      const ctx = await this.disponibilidadeService.carregarContexto(empresa.id, tx);
      this.disponibilidadeService.garantirOnlineAtivo(ctx);
      this.disponibilidadeService.validarDataPublica(ctx, horarioLocalNoFuso(input.inicio, ctx.fusoHorario).data, agora);

      const servico = await this.disponibilidadeService.buscarServico(empresa.id, input.servicoId, { publico: true }, tx);

      // Candidatos ordenados por id: os locks são sempre adquiridos na mesma ordem (sem deadlock)
      const candidatos: ProfissionalAgenda[] = input.profissionalId
        ? [await this.disponibilidadeService.buscarProfissional(empresa.id, input.profissionalId, tx)]
        : (await this.disponibilidadeService.listarProfissionais(empresa.id, tx)).sort((a, b) => a.id.localeCompare(b.id));

      if (candidatos.length === 0) {
        throw new ConflictError("Não há profissionais disponíveis para agendamento online");
      }

      for (const candidato of candidatos) {
        await this.disponibilidadeService.bloquearAgenda(tx, empresa.id, candidato.id);
      }

      const inicioMinimo = new Date(agora.getTime() + ctx.antecedenciaMinimaMinutos * 60_000);
      const livres: Array<{ profissional: ProfissionalAgenda; fim: Date }> = [];
      let ultimoMotivo: { mensagem: string; motivo: string } | null = null;

      for (const candidato of candidatos) {
        const resultado = await this.disponibilidadeService.verificarHorario(tx, {
          ctx,
          profissional: candidato,
          duracaoMinutos: servico.duracaoMinutos,
          inicio: input.inicio,
          exigirJanela: true,
          exigirGrade: true,
          inicioMinimo,
        });
        if (resultado.ok) {
          livres.push({ profissional: candidato, fim: resultado.fim });
        } else {
          ultimoMotivo = { mensagem: resultado.mensagem, motivo: resultado.motivo };
        }
      }

      const escolhido = await this.escolherProfissional(tx, empresa.id, ctx.fusoHorario, input.inicio, livres);
      if (!escolhido) {
        throw new ConflictError(
          input.profissionalId
            ? (ultimoMotivo?.mensagem ?? "Horário indisponível")
            : "Nenhum profissional está disponível neste horário; escolha outro horário",
          { motivo: ultimoMotivo?.motivo ?? "CONFLITO" },
        );
      }

      // Cliente: busca pelo telefone E.164 dentro da empresa; cria se não existir
      let cliente = await tx.cliente.findUnique({
        where: { empresaId_telefone: { empresaId: empresa.id, telefone: telefone.valor } },
      });
      if (!cliente) {
        cliente = await tx.cliente.create({
          data: {
            empresaId: empresa.id,
            nome: input.nome,
            telefone: telefone.valor,
            email: input.email ?? null,
            aceitaWhatsapp: input.aceitaWhatsapp,
            aceitaMarketing: input.aceitaMarketing,
          },
        });
      } else if (!cliente.ativo || (!cliente.email && input.email)) {
        // Reativa quem voltou e completa o e-mail ausente; não sobrescreve dados já cadastrados pela equipe
        cliente = await tx.cliente.update({
          where: { empresaId_id: { empresaId: empresa.id, id: cliente.id } },
          data: {
            ativo: true,
            ...(!cliente.email && input.email ? { email: input.email } : {}),
          },
        });
      }

      const status = ctx.confirmacaoAutomatica ? StatusAgendamento.CONFIRMADO : StatusAgendamento.PENDENTE;
      const agendamento = await tx.agendamento.create({
        data: {
          empresaId: empresa.id,
          clienteId: cliente.id,
          profissionalId: escolhido.profissional.id,
          servicoId: servico.id,
          inicio: input.inicio,
          fim: escolhido.fim,
          status,
          origem: OrigemAgendamento.LINK_PUBLICO,
          precoCentavos: servico.precoCentavos,
          duracaoMinutos: servico.duracaoMinutos,
          observacoes: input.observacoes ?? null,
          confirmadoEm: status === StatusAgendamento.CONFIRMADO ? agora : null,
        },
      });

      const localInicio = horarioLocalNoFuso(agendamento.inicio, ctx.fusoHorario);
      const localFim = horarioLocalNoFuso(agendamento.fim, ctx.fusoHorario);

      return {
        mensagem:
          status === StatusAgendamento.CONFIRMADO
            ? "Agendamento confirmado!"
            : "Agendamento recebido! O estabelecimento vai confirmar o seu horário.",
        agendamento: {
          id: agendamento.id,
          status: agendamento.status,
          inicio: agendamento.inicio,
          fim: agendamento.fim,
          dataLocal: formatarDataCivil(localInicio.data),
          horaInicio: formatarMinutos(localInicio.hora * 60 + localInicio.minuto),
          horaFim: formatarMinutos(localFim.hora * 60 + localFim.minuto),
          fusoHorario: ctx.fusoHorario,
          servico: this.disponibilidadeService.servicoResumo(servico, ctx.strategy),
          profissional: { id: escolhido.profissional.id, nome: escolhido.profissional.nome },
        },
        empresa: { nomeFantasia: empresa.nomeFantasia, slug: empresa.slug },
      };
    });
  }

  /**
   * "Qualquer profissional": entre os livres, escolhe o com menos agendamentos
   * ativos no dia (distribui a carga); empate → ordem alfabética.
   */
  private async escolherProfissional(
    tx: Prisma.TransactionClient,
    empresaId: string,
    fusoHorario: string,
    inicio: Date,
    livres: Array<{ profissional: ProfissionalAgenda; fim: Date }>,
  ): Promise<{ profissional: ProfissionalAgenda; fim: Date } | null> {
    if (livres.length <= 1) return livres[0] ?? null;

    const dia = horarioLocalNoFuso(inicio, fusoHorario).data;
    const contagem = await tx.agendamento.groupBy({
      by: ["profissionalId"],
      where: {
        empresaId,
        profissionalId: { in: livres.map((livre) => livre.profissional.id) },
        status: { in: STATUS_OCUPAM_AGENDA },
        inicio: { gte: instanteNoFuso(dia, fusoHorario), lt: instanteNoFuso(somarDias(dia, 1), fusoHorario) },
      },
      _count: { _all: true },
    });
    const carga = new Map(contagem.map((linha) => [linha.profissionalId, linha._count._all]));

    return [...livres].sort((a, b) => {
      const diferenca = (carga.get(a.profissional.id) ?? 0) - (carga.get(b.profissional.id) ?? 0);
      return diferenca !== 0 ? diferenca : a.profissional.nome.localeCompare(b.profissional.nome, "pt");
    })[0] ?? null;
  }
}
