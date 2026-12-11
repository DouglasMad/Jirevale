import { CountryFactory } from "../../core/country/CountryFactory.js";
import type { CountryStrategy } from "../../core/country/CountryStrategy.js";
import { Prisma, type Cliente, type PrismaClient } from "../../generated/prisma/client.js";
import { StatusAgendamento, StatusVenda, type Pais, type TipoDocumento } from "../../generated/prisma/enums.js";
import { ConflictError, NotFoundError, ValidationError, type ErroDeCampo } from "../../shared/errors/AppError.js";
import { paginar, skipTake, type Paginado } from "../../shared/utils/pagination.js";
import {
  dataCivilDeDate,
  dataCivilParaDate,
  diasNoMes,
  diferencaEmDias,
  formatarDataCivil,
  hojeNoFuso,
  isAnoBissexto,
  somarDias,
  type DataCivil,
} from "../../shared/utils/timezone.js";
import { calcularProgresso, toCupomDTO, type CupomDTO, type FidelidadeService, type ProgressoFidelidade } from "../fidelidade/fidelidade.service.js";
import type {
  ClienteCreateInput,
  ClienteListQuery,
  ClienteUpdateInput,
  InativosQuery,
  PeriodoAniversario,
} from "./clientes.schema.js";

const MS_POR_DIA = 86_400_000;

interface ContextoEmpresa {
  id: string;
  pais: Pais;
  fusoHorario: string;
  strategy: CountryStrategy;
}

// =============================================================================
// DTOs
// =============================================================================

export interface ClienteDTO {
  id: string;
  nome: string;
  /** E.164 */
  telefone: string;
  telefoneFormatado: string;
  email: string | null;
  /** AAAA-MM-DD */
  dataNascimento: string | null;
  tipoDocumento: TipoDocumento | null;
  documento: string | null;
  documentoFormatado: string | null;
  endereco: {
    codigoPostal: string | null;
    logradouro: string | null;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cidade: string | null;
    regiao: string | null;
  };
  observacoes: string | null;
  fichaTecnica: Prisma.JsonValue | null;
  aceitaWhatsapp: boolean;
  aceitaMarketing: boolean;
  fidelidade: {
    visitasCicloAtual: number;
    totalVisitasAcumuladas: number;
    ultimaVisitaEm: Date | null;
  };
  ultimaNotaNps: number | null;
  ultimoNpsEm: Date | null;
  ativo: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface AniversarianteDTO {
  cliente: ClienteDTO;
  /** Data do aniversário dentro do período (AAAA-MM-DD, no fuso da empresa) */
  dataAniversario: string;
  /** Idade que completa nesta data */
  idade: number;
  /** Dias a partir de hoje (0 = hoje; negativo = já passou no mês) */
  diasAte: number;
}

export interface AniversariantesResponse {
  periodo: PeriodoAniversario;
  fusoHorario: string;
  inicio: string;
  fim: string;
  total: number;
  dados: AniversarianteDTO[];
}

export interface ClienteInativoDTO {
  cliente: ClienteDTO;
  ultimaVisitaEm: Date | null;
  diasSemVisita: number | null;
}

export interface InativosResponse {
  dias: number;
  dataCorte: Date;
  total: number;
  dados: ClienteInativoDTO[];
}

export interface HistoricoClienteResponse {
  perfil: ClienteDTO;
  fichaTecnica: {
    observacoesTecnicas: string | null;
    dados: Prisma.JsonValue | null;
  };
  fidelidade: ProgressoFidelidade;
  resumo: {
    totalGastoCentavos: number;
    totalGastoFormatado: string;
    totalCompras: number;
    ticketMedioCentavos: number;
    agendamentosPorStatus: Record<string, number>;
  };
  ultimosAgendamentos: Array<{
    id: string;
    inicio: Date;
    fim: Date;
    status: StatusAgendamento;
    precoCentavos: number;
    servico: { id: string; nome: string };
    profissional: { id: string; nome: string };
    observacoes: string | null;
  }>;
  compras: Array<{
    id: string;
    numero: number;
    status: StatusVenda;
    totalCentavos: number;
    descontoCentavos: number;
    metodoPagamento: string | null;
    cupomCodigo: string | null;
    concluidaEm: Date | null;
    createdAt: Date;
    itens: Array<{
      id: string;
      tipo: string;
      descricao: string;
      quantidade: number;
      precoUnitarioCentavos: number;
      totalCentavos: number;
    }>;
  }>;
  cupons: CupomDTO[];
}

// =============================================================================
// Serviço
// =============================================================================

export class ClientesService {
  constructor(
    private readonly prisma: PrismaClient,
    private readonly fidelidadeService: FidelidadeService,
  ) {}

  private async contexto(empresaId: string): Promise<ContextoEmpresa> {
    const empresa = await this.prisma.empresa.findUnique({
      where: { id: empresaId },
      select: { id: true, pais: true, fusoHorario: true },
    });
    if (!empresa) {
      throw new NotFoundError("Empresa não encontrada");
    }
    return { ...empresa, strategy: CountryFactory.get(empresa.pais) };
  }

  private toDTO(cliente: Cliente, ctx: ContextoEmpresa): ClienteDTO {
    const paisTelefone = CountryFactory.detectarPaisPorTelefone(cliente.telefone) ?? ctx.pais;
    return {
      id: cliente.id,
      nome: cliente.nome,
      telefone: cliente.telefone,
      telefoneFormatado: CountryFactory.get(paisTelefone).formatarTelefone(cliente.telefone),
      email: cliente.email,
      dataNascimento: cliente.dataNascimento ? formatarDataCivil(dataCivilDeDate(cliente.dataNascimento)) : null,
      tipoDocumento: cliente.tipoDocumento,
      documento: cliente.documento,
      documentoFormatado:
        cliente.documento && cliente.tipoDocumento
          ? ctx.strategy.formatarDocumento(cliente.tipoDocumento, cliente.documento)
          : null,
      endereco: {
        codigoPostal: cliente.codigoPostal,
        logradouro: cliente.logradouro,
        numero: cliente.numero,
        complemento: cliente.complemento,
        bairro: cliente.bairro,
        cidade: cliente.cidade,
        regiao: cliente.regiao,
      },
      observacoes: cliente.observacoes,
      fichaTecnica: cliente.fichaTecnica,
      aceitaWhatsapp: cliente.aceitaWhatsapp,
      aceitaMarketing: cliente.aceitaMarketing,
      fidelidade: {
        visitasCicloAtual: cliente.visitasCicloAtual,
        totalVisitasAcumuladas: cliente.totalVisitasAcumuladas,
        ultimaVisitaEm: cliente.ultimaVisitaEm,
      },
      ultimaNotaNps: cliente.ultimaNotaNps,
      ultimoNpsEm: cliente.ultimoNpsEm,
      ativo: cliente.ativo,
      createdAt: cliente.createdAt,
      updatedAt: cliente.updatedAt,
    };
  }

  /**
   * Aplica as regras regionais (CountryFactory) aos campos que as exigem.
   * Retorna apenas os campos presentes em `input` (undefined = não alterar).
   */
  private normalizarRegional(
    ctx: ContextoEmpresa,
    input: Pick<ClienteUpdateInput, "telefone" | "tipoDocumento" | "documento" | "endereco">,
  ): {
    telefone?: string;
    tipoDocumento?: TipoDocumento | null;
    documento?: string | null;
    codigoPostal?: string | null;
  } {
    const erros: ErroDeCampo[] = [];
    const saida: ReturnType<ClientesService["normalizarRegional"]> = {};

    // Telefone: aceita BR ou PT; sem código internacional assume o país da empresa
    if (input.telefone !== undefined) {
      const resultado = CountryFactory.normalizarTelefone(input.telefone, ctx.pais);
      if (resultado.ok) saida.telefone = resultado.valor;
      else erros.push({ campo: "telefone", mensagem: resultado.mensagem });
    }

    // Documento opcional (CPF/CNPJ no BR, NIF em PT)
    if (input.documento === null) {
      saida.documento = null;
      saida.tipoDocumento = null;
    } else if (input.documento !== undefined) {
      const tipo = input.tipoDocumento ?? ctx.strategy.inferirTipoDocumento(input.documento);
      if (!tipo) {
        erros.push({
          campo: "documento",
          mensagem: `Documento não reconhecido (aceitos: ${ctx.strategy.tiposDocumentoPessoa.join(", ")})`,
        });
      } else if (!ctx.strategy.tiposDocumentoPessoa.includes(tipo)) {
        erros.push({
          campo: "tipoDocumento",
          mensagem: `${tipo} não é aceito em ${ctx.strategy.nomePais} (aceitos: ${ctx.strategy.tiposDocumentoPessoa.join(", ")})`,
        });
      } else {
        const resultado = ctx.strategy.normalizarDocumento(tipo, input.documento);
        if (resultado.ok) {
          saida.documento = resultado.valor;
          saida.tipoDocumento = tipo;
        } else {
          erros.push({ campo: "documento", mensagem: resultado.mensagem });
        }
      }
    } else if (input.tipoDocumento) {
      erros.push({ campo: "documento", mensagem: "Informe o documento junto com tipoDocumento" });
    }

    // Código postal (CEP / Código Postal PT)
    if (input.endereco?.codigoPostal === null) {
      saida.codigoPostal = null;
    } else if (input.endereco?.codigoPostal !== undefined) {
      const resultado = ctx.strategy.normalizarCodigoPostal(input.endereco.codigoPostal);
      if (resultado.ok) saida.codigoPostal = resultado.valor;
      else erros.push({ campo: "endereco.codigoPostal", mensagem: resultado.mensagem });
    }

    if (erros.length > 0) {
      throw new ValidationError(erros);
    }
    return saida;
  }

  private jsonOuNull(valor: Record<string, unknown> | null | undefined) {
    if (valor === undefined) return undefined;
    if (valor === null) return Prisma.DbNull;
    return valor as Prisma.InputJsonObject;
  }

  private async assertTelefoneDisponivel(empresaId: string, telefone: string, ignorarId?: string): Promise<void> {
    const existente = await this.prisma.cliente.findUnique({
      where: { empresaId_telefone: { empresaId, telefone } },
      select: { id: true, nome: true },
    });
    if (existente && existente.id !== ignorarId) {
      throw new ConflictError(`Já existe um cliente com este telefone (${existente.nome})`, {
        clienteId: existente.id,
      });
    }
  }

  // ---------------------------------------------------------------------------
  // CRUD
  // ---------------------------------------------------------------------------

  async listar(empresaId: string, filtros: ClienteListQuery): Promise<Paginado<ClienteDTO>> {
    const ctx = await this.contexto(empresaId);
    const busca = filtros.busca?.trim();
    const digitosBusca = busca?.replace(/\D/g, "") ?? "";

    const where: Prisma.ClienteWhereInput = {
      empresaId,
      ...(filtros.ativo === "todos" ? {} : { ativo: filtros.ativo === "true" }),
      ...(busca
        ? {
            OR: [
              { nome: { contains: busca, mode: "insensitive" } },
              { email: { contains: busca, mode: "insensitive" } },
              ...(digitosBusca.length >= 3 ? [{ telefone: { contains: digitosBusca } }] : []),
              ...(digitosBusca.length >= 3 ? [{ documento: { contains: digitosBusca } }] : []),
            ],
          }
        : {}),
    };

    const orderBy: Prisma.ClienteOrderByWithRelationInput =
      filtros.ordenarPor === "ultimaVisitaEm"
        ? { ultimaVisitaEm: { sort: filtros.ordem, nulls: "last" } }
        : { [filtros.ordenarPor]: filtros.ordem };

    const [total, clientes] = await this.prisma.$transaction([
      this.prisma.cliente.count({ where }),
      this.prisma.cliente.findMany({ where, orderBy, ...skipTake(filtros) }),
    ]);

    return paginar(
      clientes.map((cliente) => this.toDTO(cliente, ctx)),
      total,
      filtros,
    );
  }

  async obter(empresaId: string, id: string): Promise<ClienteDTO> {
    const ctx = await this.contexto(empresaId);
    const cliente = await this.prisma.cliente.findUnique({
      where: { empresaId_id: { empresaId, id } },
    });
    if (!cliente) {
      throw new NotFoundError("Cliente não encontrado");
    }
    return this.toDTO(cliente, ctx);
  }

  async criar(empresaId: string, input: ClienteCreateInput): Promise<ClienteDTO> {
    const ctx = await this.contexto(empresaId);
    const regional = this.normalizarRegional(ctx, input);
    const telefone = regional.telefone as string;

    await this.assertTelefoneDisponivel(empresaId, telefone);

    const cliente = await this.prisma.cliente.create({
      data: {
        empresaId,
        nome: input.nome,
        telefone,
        email: input.email ?? null,
        dataNascimento: input.dataNascimento ? dataCivilParaDate(input.dataNascimento) : null,
        tipoDocumento: regional.tipoDocumento ?? null,
        documento: regional.documento ?? null,
        codigoPostal: regional.codigoPostal ?? null,
        logradouro: input.endereco?.logradouro ?? null,
        numero: input.endereco?.numero ?? null,
        complemento: input.endereco?.complemento ?? null,
        bairro: input.endereco?.bairro ?? null,
        cidade: input.endereco?.cidade ?? null,
        regiao: input.endereco?.regiao ?? null,
        observacoes: input.observacoes ?? null,
        fichaTecnica: this.jsonOuNull(input.fichaTecnica) ?? Prisma.DbNull,
        aceitaWhatsapp: input.aceitaWhatsapp ?? true,
        aceitaMarketing: input.aceitaMarketing ?? false,
      },
    });

    return this.toDTO(cliente, ctx);
  }

  async atualizar(empresaId: string, id: string, input: ClienteUpdateInput): Promise<ClienteDTO> {
    const ctx = await this.contexto(empresaId);

    const existente = await this.prisma.cliente.findUnique({
      where: { empresaId_id: { empresaId, id } },
      select: { id: true },
    });
    if (!existente) {
      throw new NotFoundError("Cliente não encontrado");
    }

    const regional = this.normalizarRegional(ctx, input);
    if (regional.telefone) {
      await this.assertTelefoneDisponivel(empresaId, regional.telefone, id);
    }

    const cliente = await this.prisma.cliente.update({
      where: { empresaId_id: { empresaId, id } },
      data: {
        nome: input.nome,
        telefone: regional.telefone,
        email: input.email,
        dataNascimento:
          input.dataNascimento === undefined
            ? undefined
            : input.dataNascimento === null
              ? null
              : dataCivilParaDate(input.dataNascimento),
        tipoDocumento: regional.tipoDocumento,
        documento: regional.documento,
        codigoPostal: regional.codigoPostal,
        logradouro: input.endereco?.logradouro,
        numero: input.endereco?.numero,
        complemento: input.endereco?.complemento,
        bairro: input.endereco?.bairro,
        cidade: input.endereco?.cidade,
        regiao: input.endereco?.regiao,
        observacoes: input.observacoes,
        fichaTecnica: this.jsonOuNull(input.fichaTecnica),
        aceitaWhatsapp: input.aceitaWhatsapp,
        aceitaMarketing: input.aceitaMarketing,
        ativo: input.ativo,
      },
    });

    return this.toDTO(cliente, ctx);
  }

  /**
   * Exclusão lógica (ativo = false): o cliente possui histórico de
   * agendamentos, vendas e cupons que não pode ser perdido.
   */
  async inativar(empresaId: string, id: string): Promise<void> {
    const { count } = await this.prisma.cliente.updateMany({
      where: { empresaId, id },
      data: { ativo: false },
    });
    if (count === 0) {
      throw new NotFoundError("Cliente não encontrado");
    }
  }

  // ---------------------------------------------------------------------------
  // Aniversariantes
  // ---------------------------------------------------------------------------

  /**
   * Aniversariantes do período, calculado no fuso horário da empresa:
   * - hoje:   apenas a data de hoje
   * - semana: hoje + os próximos 6 dias
   * - mes:    todos os dias do mês corrente
   * Nascidos em 29/02 fazem aniversário em 28/02 nos anos não bissextos.
   */
  async aniversariantes(empresaId: string, periodo: PeriodoAniversario): Promise<AniversariantesResponse> {
    const ctx = await this.contexto(empresaId);
    const hoje = hojeNoFuso(ctx.fusoHorario);

    let datas: DataCivil[];
    switch (periodo) {
      case "hoje":
        datas = [hoje];
        break;
      case "semana":
        datas = Array.from({ length: 7 }, (_, i) => somarDias(hoje, i));
        break;
      case "mes":
        datas = Array.from({ length: diasNoMes(hoje.ano, hoje.mes) }, (_, i) => ({
          ano: hoje.ano,
          mes: hoje.mes,
          dia: i + 1,
        }));
        break;
    }

    // Mapa MMDD do nascimento → data do aniversário dentro do período
    const alvo = new Map<number, DataCivil>();
    for (const data of datas) {
      alvo.set(data.mes * 100 + data.dia, data);
      if (data.mes === 2 && data.dia === 28 && !isAnoBissexto(data.ano)) {
        alvo.set(229, data);
      }
    }
    const codigos = [...alvo.keys()];

    const linhas = await this.prisma.$queryRaw<Array<{ id: string }>>`
      SELECT id
      FROM clientes
      WHERE empresa_id = ${empresaId}::uuid
        AND ativo = true
        AND data_nascimento IS NOT NULL
        AND (EXTRACT(MONTH FROM data_nascimento)::int * 100 + EXTRACT(DAY FROM data_nascimento)::int) = ANY(${codigos}::int[])
    `;

    const clientes = linhas.length
      ? await this.prisma.cliente.findMany({
          where: { empresaId, id: { in: linhas.map((l) => l.id) } },
        })
      : [];

    const dados: AniversarianteDTO[] = [];
    for (const cliente of clientes) {
      if (!cliente.dataNascimento) continue;
      const nascimento = dataCivilDeDate(cliente.dataNascimento);
      const data = alvo.get(nascimento.mes * 100 + nascimento.dia);
      if (!data) continue;
      dados.push({
        cliente: this.toDTO(cliente, ctx),
        dataAniversario: formatarDataCivil(data),
        idade: data.ano - nascimento.ano,
        diasAte: diferencaEmDias(hoje, data),
      });
    }

    dados.sort((a, b) => a.diasAte - b.diasAte || a.cliente.nome.localeCompare(b.cliente.nome, ctx.strategy.locale));

    const primeira = datas[0] ?? hoje;
    const ultima = datas[datas.length - 1] ?? hoje;
    return {
      periodo,
      fusoHorario: ctx.fusoHorario,
      inicio: formatarDataCivil(primeira),
      fim: formatarDataCivil(ultima),
      total: dados.length,
      dados,
    };
  }

  // ---------------------------------------------------------------------------
  // Inativos
  // ---------------------------------------------------------------------------

  /**
   * Clientes ativos sem visita há `dias` ou mais. A última visita é a mais
   * recente entre `clientes.ultima_visita_em` (motor de fidelidade) e o último
   * agendamento CONCLUIDO do cliente.
   */
  async inativos(empresaId: string, filtros: InativosQuery): Promise<InativosResponse> {
    const ctx = await this.contexto(empresaId);
    const agora = new Date();
    const dataCorte = new Date(agora.getTime() - filtros.dias * MS_POR_DIA);

    const linhas = await this.prisma.$queryRaw<Array<{ id: string; ultima_visita: Date | null }>>`
      SELECT sub.id, sub.ultima_visita
      FROM (
        SELECT
          c.id,
          c.created_at,
          GREATEST(c.ultima_visita_em, ag.ultimo_concluido) AS ultima_visita
        FROM clientes c
        LEFT JOIN LATERAL (
          SELECT MAX(COALESCE(a.concluido_em, a.fim)) AS ultimo_concluido
          FROM agendamentos a
          WHERE a.empresa_id = c.empresa_id
            AND a.cliente_id = c.id
            AND a.status = 'CONCLUIDO'
        ) ag ON true
        WHERE c.empresa_id = ${empresaId}::uuid
          AND c.ativo = true
      ) sub
      WHERE sub.ultima_visita < ${dataCorte}
         OR (${filtros.incluirSemVisita}::boolean AND sub.ultima_visita IS NULL AND sub.created_at < ${dataCorte})
      ORDER BY sub.ultima_visita ASC NULLS FIRST
      LIMIT ${filtros.limite}
    `;

    const clientes = linhas.length
      ? await this.prisma.cliente.findMany({
          where: { empresaId, id: { in: linhas.map((l) => l.id) } },
        })
      : [];
    const porId = new Map(clientes.map((cliente) => [cliente.id, cliente]));

    const dados: ClienteInativoDTO[] = [];
    for (const linha of linhas) {
      const cliente = porId.get(linha.id);
      if (!cliente) continue;
      dados.push({
        cliente: this.toDTO(cliente, ctx),
        ultimaVisitaEm: linha.ultima_visita,
        diasSemVisita: linha.ultima_visita
          ? Math.floor((agora.getTime() - new Date(linha.ultima_visita).getTime()) / MS_POR_DIA)
          : null,
      });
    }

    return { dias: filtros.dias, dataCorte, total: dados.length, dados };
  }

  // ---------------------------------------------------------------------------
  // Histórico
  // ---------------------------------------------------------------------------

  async historico(empresaId: string, id: string, limite: number): Promise<HistoricoClienteResponse> {
    const ctx = await this.contexto(empresaId);

    const cliente = await this.prisma.cliente.findUnique({
      where: { empresaId_id: { empresaId, id } },
    });
    if (!cliente) {
      throw new NotFoundError("Cliente não encontrado");
    }

    await this.fidelidadeService.expirarCuponsVencidos(empresaId);

    const [regra, agendamentos, porStatus, vendas, totaisVendas, cupons] = await Promise.all([
      this.fidelidadeService.buscarRegraAtiva(empresaId),
      this.prisma.agendamento.findMany({
        where: { empresaId, clienteId: id },
        orderBy: { inicio: "desc" },
        take: limite,
        include: {
          servico: { select: { id: true, nome: true } },
          profissional: { select: { id: true, nome: true } },
        },
      }),
      this.prisma.agendamento.groupBy({
        by: ["status"],
        where: { empresaId, clienteId: id },
        _count: { _all: true },
      }),
      this.prisma.venda.findMany({
        where: { empresaId, clienteId: id },
        orderBy: { createdAt: "desc" },
        take: limite,
        include: {
          itens: {
            select: {
              id: true,
              tipo: true,
              descricao: true,
              quantidade: true,
              precoUnitarioCentavos: true,
              totalCentavos: true,
            },
          },
          cupom: { select: { codigo: true } },
        },
      }),
      this.prisma.venda.aggregate({
        where: { empresaId, clienteId: id, status: StatusVenda.CONCLUIDA },
        _sum: { totalCentavos: true },
        _count: { _all: true },
      }),
      this.prisma.cupom.findMany({
        where: { empresaId, clienteId: id },
        orderBy: [{ status: "asc" }, { createdAt: "desc" }],
        take: 50,
        include: {
          servico: { select: { id: true, nome: true, precoCentavos: true } },
          cliente: { select: { id: true, nome: true } },
        },
      }),
    ]);

    const totalGasto = totaisVendas._sum.totalCentavos ?? 0;
    const totalCompras = totaisVendas._count._all;

    return {
      perfil: this.toDTO(cliente, ctx),
      fichaTecnica: {
        observacoesTecnicas: cliente.observacoes,
        dados: cliente.fichaTecnica,
      },
      fidelidade: calcularProgresso(cliente, regra, ctx.strategy),
      resumo: {
        totalGastoCentavos: totalGasto,
        totalGastoFormatado: ctx.strategy.formatarMoeda(totalGasto),
        totalCompras,
        ticketMedioCentavos: totalCompras > 0 ? Math.round(totalGasto / totalCompras) : 0,
        agendamentosPorStatus: Object.fromEntries(porStatus.map((linha) => [linha.status, linha._count._all])),
      },
      ultimosAgendamentos: agendamentos.map((a) => ({
        id: a.id,
        inicio: a.inicio,
        fim: a.fim,
        status: a.status,
        precoCentavos: a.precoCentavos,
        servico: a.servico,
        profissional: a.profissional,
        observacoes: a.observacoes,
      })),
      compras: vendas.map((v) => ({
        id: v.id,
        numero: v.numero,
        status: v.status,
        totalCentavos: v.totalCentavos,
        descontoCentavos: v.descontoCentavos,
        metodoPagamento: v.metodoPagamento,
        cupomCodigo: v.cupom?.codigo ?? null,
        concluidaEm: v.concluidaEm,
        createdAt: v.createdAt,
        itens: v.itens,
      })),
      cupons: cupons.map((cupom) => toCupomDTO(cupom, ctx.strategy)),
    };
  }
}
