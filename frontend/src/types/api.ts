/**
 * Tipos dos contratos da API do Jirevale (espelham os DTOs do /backend).
 * Datas/instantes chegam como string ISO 8601; datas civis como "AAAA-MM-DD".
 * Valores monetários são sempre inteiros em centavos.
 */

// =============================================================================
// Enums
// =============================================================================

export type Pais = "BR" | "PT";
export type Moeda = "BRL" | "EUR";
export type Idioma = "pt-BR" | "pt-PT";
export type Papel = "ADMIN_GERAL" | "DONO" | "GERENTE" | "PROFISSIONAL" | "ATENDENTE";
export type TipoDocumento = "CPF" | "CNPJ" | "NIF";

export type MetodoPagamento =
  | "PIX"
  | "BOLETO"
  | "MBWAY"
  | "MULTIBANCO"
  | "CARTAO_CREDITO"
  | "CARTAO_DEBITO"
  | "DINHEIRO"
  | "TRANSFERENCIA";

export type MetodoCaixa = MetodoPagamento | "NAO_INFORMADO";

export type StatusAgendamento = "PENDENTE" | "CONFIRMADO" | "EM_ATENDIMENTO" | "CONCLUIDO" | "CANCELADO" | "FALTOU";
export type OrigemAgendamento = "PAINEL" | "LINK_PUBLICO" | "WHATSAPP";
export type TipoMovimentacaoEstoque = "ENTRADA" | "SAIDA" | "AJUSTE" | "PERDA";
export type StatusVenda = "ABERTA" | "CONCLUIDA" | "CANCELADA";
export type TipoItemVenda = "PRODUTO" | "SERVICO";
export type TipoLancamento = "RECEITA" | "DESPESA";
export type StatusLancamento = "PENDENTE" | "PAGO" | "CANCELADO";
export type OrigemLancamento = "MANUAL" | "VENDA" | "COMISSAO" | "ESTORNO" | "AGENDAMENTO";
export type TipoRecompensa = "BRINDE" | "DESCONTO_PERCENTUAL" | "DESCONTO_VALOR" | "SERVICO_GRATIS";
export type OrigemCupom = "FIDELIDADE" | "MANUAL" | "CAMPANHA";
export type StatusCupom = "ATIVO" | "UTILIZADO" | "EXPIRADO" | "CANCELADO";
export type WhatsappProviderTipo = "EVOLUTION_API" | "META_CLOUD_API";
export type TipoMensagemWhatsapp =
  | "CONFIRMACAO_AGENDAMENTO"
  | "LEMBRETE_AGENDAMENTO"
  | "CANCELAMENTO_AGENDAMENTO"
  | "ANIVERSARIO"
  | "CUPOM_GANHO"
  | "REATIVACAO"
  | "PESQUISA_SATISFACAO"
  | "MANUAL";
export type TipoTemplateEditavel = "LEMBRETE_AGENDAMENTO" | "ANIVERSARIO" | "CUPOM_GANHO" | "REATIVACAO";
export type StatusMensagemWhatsapp = "PENDENTE" | "ENVIADO" | "ENTREGUE" | "LIDO" | "FALHOU";
export type EstadoConexao = "CONECTADO" | "CONECTANDO" | "DESCONECTADO" | "DESCONHECIDO";
export type Agrupamento = "dia" | "semana" | "mes";
export type PeriodoAniversario = "hoje" | "semana" | "mes";

// =============================================================================
// Comuns
// =============================================================================

export interface Paginado<T> {
  dados: T[];
  paginacao: { pagina: number; porPagina: number; total: number; totalPaginas: number };
}

export interface ErroDeCampo {
  campo: string;
  mensagem: string;
}

export interface ErrorResponse {
  statusCode: number;
  error: string;
  message: string;
  details?: unknown;
}

export interface Endereco {
  codigoPostal: string | null;
  logradouro: string | null;
  numero: string | null;
  complemento: string | null;
  bairro: string | null;
  cidade: string | null;
  regiao: string | null;
}

// =============================================================================
// Autenticação
// =============================================================================

export interface Tokens {
  accessToken: string;
  refreshToken: string;
  tokenType: "Bearer";
  expiresIn: number;
  refreshExpiresIn: number;
}

export interface Usuario {
  id: string;
  empresaId: string | null;
  nome: string;
  email: string;
  papel: Papel;
  telefone: string | null;
  atendeClientes: boolean;
  comissaoServicoBp: number;
  comissaoProdutoBp: number;
  corAgenda: string | null;
  ultimoLoginEm: string | null;
  createdAt: string;
}

/** Membro da equipe (GET /equipe) */
export interface Membro {
  id: string;
  nome: string;
  email: string;
  papel: Papel;
  telefone: string | null;
  telefoneFormatado: string | null;
  atendeClientes: boolean;
  comissaoServicoBp: number;
  comissaoProdutoBp: number;
  corAgenda: string | null;
  ativo: boolean;
  ultimoLoginEm: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Empresa {
  id: string;
  razaoSocial: string;
  nomeFantasia: string;
  slug: string;
  linkAgendamento: string;
  pais: Pais;
  moeda: Moeda;
  idioma: Idioma;
  fusoHorario: string;
  tipoDocumento: TipoDocumento;
  documento: string;
  documentoFormatado: string;
  email: string | null;
  telefone: string | null;
  telefoneFormatado: string | null;
  endereco: Endereco;
  configuracoes: {
    horarioFuncionamento: unknown;
    intervaloSlotMinutos: number;
    antecedenciaMinimaMinutos: number;
    agendamentoOnlineAtivo: boolean;
    confirmacaoAutomatica: boolean;
    diasInatividadeCliente: number;
  };
  regional: {
    metodosPagamento: MetodoPagamento[];
    tiposDocumentoPessoa: TipoDocumento[];
    codigoDiscagem: string;
    fusosHorariosPermitidos: string[];
  };
  logoUrl: string | null;
  ativo: boolean;
  createdAt: string;
}

export interface AuthResponse {
  usuario: Usuario;
  empresa: Empresa | null;
  tokens: Tokens;
}

export interface MeResponse {
  usuario: Usuario;
  empresa: Empresa | null;
}

export interface RegisterEmpresaInput {
  empresa: {
    razaoSocial: string;
    nomeFantasia: string;
    pais: Pais;
    tipoDocumento?: TipoDocumento;
    documento: string;
    email?: string;
    telefone?: string;
    fusoHorario?: string;
    endereco?: {
      codigoPostal: string;
      logradouro?: string;
      numero?: string;
      complemento?: string;
      bairro?: string;
      cidade?: string;
      regiao?: string;
    };
  };
  dono: { nome: string; email: string; senha: string; telefone?: string };
}

// =============================================================================
// Serviços e profissionais
// =============================================================================

export interface Servico {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  duracaoMinutos: number;
  precoCentavos: number;
  precoFormatado: string;
  comissaoBp: number | null;
  disponivelOnline: boolean;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ProfissionalResumo {
  id: string;
  nome: string;
  corAgenda: string | null;
}

export interface ServicoResumo {
  id: string;
  nome: string;
  duracaoMinutos: number;
  precoCentavos: number;
  precoFormatado: string;
}

export interface Slot {
  inicio: string;
  fim: string;
  /** HH:mm no fuso da empresa */
  horario: string;
}

export interface AgendaProfissional {
  profissional: ProfissionalResumo;
  trabalhaNoDia: boolean;
  janelas: Array<{ inicio: string; fim: string }>;
  slots: Slot[];
}

export interface DisponibilidadeDiaResponse {
  data: string;
  fusoHorario: string;
  servico: ServicoResumo;
  profissionais: AgendaProfissional[];
  qualquerProfissional: Array<Slot & { profissionaisDisponiveis: ProfissionalResumo[] }>;
}

// =============================================================================
// Agendamentos
// =============================================================================

export interface Agendamento {
  id: string;
  inicio: string;
  fim: string;
  dataLocal: string;
  horaInicio: string;
  horaFim: string;
  status: StatusAgendamento;
  origem: OrigemAgendamento;
  precoCentavos: number;
  precoFormatado: string;
  duracaoMinutos: number;
  observacoes: string | null;
  cliente: { id: string; nome: string; telefone: string; telefoneFormatado: string };
  profissional: { id: string; nome: string; corAgenda: string | null };
  servico: { id: string; nome: string };
  confirmadoEm: string | null;
  iniciadoEm: string | null;
  concluidoEm: string | null;
  canceladoEm: string | null;
  motivoCancelamento: string | null;
  fidelidadeContabilizada: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AlteracaoStatusResponse {
  agendamento: Agendamento;
  statusAnterior: StatusAgendamento;
  fidelidade: ResultadoRegistroVisita | null;
  lancamento: { id: string; status: StatusLancamento; valorFormatado: string } | null;
  lancamentoCriado: boolean;
}

// =============================================================================
// Clientes
// =============================================================================

export interface Cliente {
  id: string;
  nome: string;
  telefone: string;
  telefoneFormatado: string;
  email: string | null;
  dataNascimento: string | null;
  tipoDocumento: TipoDocumento | null;
  documento: string | null;
  documentoFormatado: string | null;
  endereco: Endereco;
  observacoes: string | null;
  fichaTecnica: Record<string, unknown> | null;
  aceitaWhatsapp: boolean;
  aceitaMarketing: boolean;
  fidelidade: { visitasCicloAtual: number; totalVisitasAcumuladas: number; ultimaVisitaEm: string | null };
  ultimaNotaNps: number | null;
  ultimoNpsEm: string | null;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClienteInput {
  nome?: string;
  telefone?: string;
  email?: string | null;
  dataNascimento?: string | null;
  tipoDocumento?: TipoDocumento | null;
  documento?: string | null;
  endereco?: Partial<Endereco>;
  observacoes?: string | null;
  fichaTecnica?: Record<string, unknown> | null;
  aceitaWhatsapp?: boolean;
  aceitaMarketing?: boolean;
  ativo?: boolean;
}

export interface AniversariantesResponse {
  periodo: PeriodoAniversario;
  fusoHorario: string;
  inicio: string;
  fim: string;
  total: number;
  dados: Array<{ cliente: Cliente; dataAniversario: string; idade: number; diasAte: number }>;
}

export interface InativosResponse {
  dias: number;
  dataCorte: string;
  total: number;
  dados: Array<{ cliente: Cliente; ultimaVisitaEm: string | null; diasSemVisita: number | null }>;
}

export interface ProgressoFidelidade {
  regraAtiva: { id: string; nome: string; descricaoRecompensa: string } | null;
  visitasCicloAtual: number;
  visitasNecessarias: number | null;
  visitasRestantes: number | null;
  percentual: number | null;
  totalVisitasAcumuladas: number;
  ultimaVisitaEm: string | null;
}

export interface HistoricoCliente {
  perfil: Cliente;
  fichaTecnica: { observacoesTecnicas: string | null; dados: Record<string, unknown> | null };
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
    inicio: string;
    fim: string;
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
    concluidaEm: string | null;
    createdAt: string;
    itens: Array<{
      id: string;
      tipo: string;
      descricao: string;
      quantidade: number;
      precoUnitarioCentavos: number;
      totalCentavos: number;
    }>;
  }>;
  cupons: Cupom[];
}

// =============================================================================
// Fidelidade e cupons
// =============================================================================

export interface RegraFidelidade {
  id: string;
  nome: string;
  ativo: boolean;
  visitasNecessarias: number;
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  servicoId: string | null;
  servico: { id: string; nome: string } | null;
  descricaoBrinde: string | null;
  validadeCupomDias: number;
  descricaoRecompensa: string;
  createdAt: string;
  updatedAt: string;
}

export interface RegraFidelidadeInput {
  nome: string;
  ativo: boolean;
  visitasNecessarias: number;
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  servicoId: string | null;
  descricaoBrinde: string | null;
  validadeCupomDias: number;
}

export interface Cupom {
  id: string;
  codigo: string;
  origem: OrigemCupom;
  status: StatusCupom;
  tipoRecompensa: TipoRecompensa;
  descontoBp: number | null;
  descontoValorCentavos: number | null;
  servico: { id: string; nome: string } | null;
  descricaoBrinde: string | null;
  valorMinimoCentavos: number | null;
  descricaoRecompensa: string;
  cliente: { id: string; nome: string } | null;
  regraFidelidadeId: string | null;
  agendamentoOrigemId: string | null;
  validoDe: string;
  validoAte: string | null;
  utilizadoEm: string | null;
  createdAt: string;
}

export interface ResultadoValidacaoCupom {
  valido: boolean;
  motivo: string | null;
  mensagem: string;
  cupom: Cupom | null;
  descontoCalculadoCentavos: number | null;
}

export interface ResultadoRegistroVisita {
  cupomGerado: Cupom | null;
  progressoAtual: ProgressoFidelidade;
  notificacaoWhatsappLogId: string | null;
}

// =============================================================================
// Estoque
// =============================================================================

export interface Produto {
  id: string;
  nome: string;
  descricao: string | null;
  categoria: string | null;
  sku: string | null;
  codigoBarras: string | null;
  unidade: string;
  precoVendaCentavos: number;
  precoVendaFormatado: string;
  precoCustoCentavos: number;
  precoCustoFormatado: string;
  margemBp: number | null;
  comissaoBp: number | null;
  estoqueAtual: number;
  estoqueMinimo: number;
  estoqueBaixo: boolean;
  ativo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Movimentacao {
  id: string;
  tipo: TipoMovimentacaoEstoque;
  quantidade: number;
  estoqueAnterior: number;
  estoquePosterior: number;
  custoUnitarioCentavos: number | null;
  motivo: string | null;
  usuario: { id: string; nome: string } | null;
  venda: { id: string; numero: number } | null;
  createdAt: string;
}

export type ResultadoRemocao<K extends string, T> = { removido: true } | ({ removido: false; desativado: true } & Record<K, T>);

// =============================================================================
// Vendas (PDV)
// =============================================================================

export type ItemVendaInput =
  | {
      tipo: "PRODUTO";
      produtoId: string;
      quantidade: number;
      descontoCentavos?: number;
      profissionalId?: string;
      brindeDoCupom?: boolean;
    }
  | {
      tipo: "SERVICO";
      servicoId: string;
      quantidade?: number;
      descontoCentavos?: number;
      profissionalId?: string;
      agendamentoId?: string;
    };

export interface PagamentoInput {
  metodo: MetodoPagamento;
  valorCentavos: number;
  pendente?: boolean;
  dataVencimento?: string;
}

export interface VendaInput {
  clienteId?: string;
  cupomCodigo?: string;
  itens: ItemVendaInput[];
  pagamentos: PagamentoInput[];
  observacoes?: string;
}

export interface Venda {
  id: string;
  numero: number;
  status: StatusVenda;
  cliente: { id: string; nome: string; telefone: string } | null;
  operador: { id: string; nome: string };
  cupom: { id: string; codigo: string; tipoRecompensa: TipoRecompensa; descricaoRecompensa: string } | null;
  subtotalCentavos: number;
  descontoCentavos: number;
  totalCentavos: number;
  subtotalFormatado: string;
  descontoFormatado: string;
  totalFormatado: string;
  comissaoTotalCentavos: number;
  metodoPagamento: MetodoPagamento | null;
  pagamentos: Array<{
    lancamentoId: string;
    metodo: MetodoPagamento | null;
    valorCentavos: number;
    valorFormatado: string;
    status: StatusLancamento;
    dataVencimento: string;
    dataPagamento: string | null;
  }>;
  itens: Array<{
    id: string;
    tipo: TipoItemVenda;
    produtoId: string | null;
    servicoId: string | null;
    descricao: string;
    quantidade: number;
    precoUnitarioCentavos: number;
    descontoCentavos: number;
    totalCentavos: number;
    totalFormatado: string;
    comissaoBp: number;
    comissaoCentavos: number;
    profissional: { id: string; nome: string } | null;
  }>;
  observacoes: string | null;
  concluidaEm: string | null;
  canceladaEm: string | null;
  motivoCancelamento: string | null;
  createdAt: string;
}

export interface VendaCriadaResponse {
  venda: Venda;
  cupomAplicado: { codigo: string; tipoRecompensa: TipoRecompensa; descontoCentavos: number; descontoFormatado: string } | null;
  fidelidade: ResultadoRegistroVisita | null;
  lancamentosAgendamentoSubstituidos: number;
}

export interface ComissoesResumoResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  totais: { vendidoCentavos: number; comissaoCentavos: number; vendidoFormatado: string; comissaoFormatado: string };
  profissionais: Array<{
    profissional: { id: string; nome: string; papel: Papel; ativo: boolean };
    servicos: { quantidade: number; itens: number; vendidoCentavos: number; comissaoCentavos: number };
    produtos: { quantidade: number; itens: number; vendidoCentavos: number; comissaoCentavos: number };
    totalVendidoCentavos: number;
    totalComissaoCentavos: number;
    totalVendidoFormatado: string;
    totalComissaoFormatado: string;
  }>;
}

// =============================================================================
// Financeiro
// =============================================================================

export interface Lancamento {
  id: string;
  tipo: TipoLancamento;
  status: StatusLancamento;
  origem: OrigemLancamento;
  descricao: string;
  categoria: string | null;
  valorCentavos: number;
  valorFormatado: string;
  metodoPagamento: MetodoPagamento | null;
  dataVencimento: string;
  dataPagamento: string | null;
  vencido: boolean;
  venda: { id: string; numero: number; status: StatusVenda } | null;
  profissional: { id: string; nome: string } | null;
  agendamento: { id: string; inicio: string; status: string } | null;
  observacoes: string | null;
  camposEditaveis: string[];
  createdAt: string;
  updatedAt: string;
}

interface TotaisStatus {
  pagoCentavos: number;
  pendenteCentavos: number;
  canceladoCentavos: number;
  quantidade: number;
}

export interface LancamentoListResponse extends Paginado<Lancamento> {
  totais: {
    receitas: TotaisStatus;
    despesas: TotaisStatus;
    saldoRealizadoCentavos: number;
    saldoPrevistoCentavos: number;
    saldoRealizadoFormatado: string;
    saldoPrevistoFormatado: string;
  };
}

export interface LancamentoInput {
  tipo: TipoLancamento;
  descricao: string;
  categoria?: string;
  valorCentavos: number;
  metodoPagamento?: MetodoPagamento;
  dataVencimento?: string;
  pago: boolean;
  observacoes?: string;
}

export type RemocaoLancamentoResponse =
  | { acao: "REMOVIDO" }
  | { acao: "CANCELADO"; lancamento: Lancamento; itensComissaoReabertos: number; descontosComissaoReabertos: number };

export interface FechamentoCaixaResponse {
  data: string;
  fusoHorario: string;
  moeda: string;
  diaEmAndamento: boolean;
  intervalo: { inicio: string; fim: string };
  metodos: Array<{
    metodo: MetodoCaixa;
    permitidoNoPais: boolean;
    entradasCentavos: number;
    saidasCentavos: number;
    saldoCentavos: number;
    qtdEntradas: number;
    qtdSaidas: number;
    entradasFormatado: string;
    saidasFormatado: string;
    saldoFormatado: string;
  }>;
  porOrigem: {
    entradas: Array<{ origem: OrigemLancamento; valorCentavos: number; quantidade: number }>;
    saidas: Array<{ origem: OrigemLancamento; valorCentavos: number; quantidade: number }>;
  };
  totais: {
    entradasCentavos: number;
    saidasCentavos: number;
    saldoLiquidoCentavos: number;
    qtdLancamentos: number;
    entradasFormatado: string;
    saidasFormatado: string;
    saldoLiquidoFormatado: string;
  };
  vendas: { concluidas: number; totalConcluidasCentavos: number; canceladas: number };
  pendentesNoDia: { aReceberCentavos: number; aPagarCentavos: number; qtdAReceber: number; qtdAPagar: number };
}

export interface ComissaoProfissional {
  profissional: { id: string; nome: string; papel: Papel; ativo: boolean };
  servicos: { itens: number; quantidade: number; vendidoCentavos: number; comissaoCentavos: number };
  produtos: { itens: number; quantidade: number; vendidoCentavos: number; comissaoCentavos: number };
  comissaoApuradaCentavos: number;
  comissaoPagaCentavos: number;
  comissaoPendenteCentavos: number;
  descontosVendasCanceladasCentavos: number;
  saldoAPagarCentavos: number;
  comissaoApuradaFormatado: string;
  comissaoPagaFormatado: string;
  comissaoPendenteFormatado: string;
  descontosVendasCanceladasFormatado: string;
  saldoAPagarFormatado: string;
  pagamentosNoPeriodo: Array<{
    lancamentoId: string;
    descricao: string;
    valorCentavos: number;
    metodoPagamento: MetodoPagamento | null;
    dataPagamento: string | null;
  }>;
}

export interface ComissoesResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  totais: {
    apuradaCentavos: number;
    pagaCentavos: number;
    pendenteCentavos: number;
    descontosCentavos: number;
    saldoAPagarCentavos: number;
    apuradaFormatado: string;
    pagaFormatado: string;
    pendenteFormatado: string;
    saldoAPagarFormatado: string;
  };
  profissionais: ComissaoProfissional[];
}

export interface ComissoesPagasResponse {
  lancamento: Lancamento;
  profissional: { id: string; nome: string };
  itensPagos: number;
  vendas: number[];
  comissaoBrutaCentavos: number;
  descontosCentavos: number;
  valorPagoCentavos: number;
  valorPagoFormatado: string;
}

// =============================================================================
// Dashboard
// =============================================================================

export interface Indicador {
  valor: number;
  anterior: number;
  variacaoPercentual: number | null;
  formatado?: string;
  anteriorFormatado?: string;
}

export type NomeIndicador =
  | "faturamentoBrutoCentavos"
  | "descontosCentavos"
  | "faturamentoLiquidoCentavos"
  | "cmvCentavos"
  | "lucroBrutoCentavos"
  | "comissoesCentavos"
  | "despesasCentavos"
  | "outrasReceitasCentavos"
  | "lucroLiquidoCentavos"
  | "ticketMedioCentavos"
  | "qtdVendas"
  | "qtdAtendimentos";

export interface ResumoDashboard {
  periodo: { dataInicio: string; dataFim: string; dias: number; fusoHorario: string };
  periodoAnterior: { dataInicio: string; dataFim: string };
  moeda: Moeda;
  indicadores: Record<NomeIndicador, Indicador>;
  margemLiquidaPercentual: number;
  margemLiquidaPercentualAnterior: number;
  composicao: { vendasPdvCentavos: number; atendimentosSemPdvCentavos: number };
}

export interface PontoEvolucao {
  chave: string;
  inicio: string;
  fim: string;
  rotulo: string;
  qtdVendas: number;
  qtdAtendimentos: number;
  faturamentoBrutoCentavos: number;
  descontosCentavos: number;
  faturamentoLiquidoCentavos: number;
  ticketMedioCentavos: number;
  cmvCentavos: number;
  comissoesCentavos: number;
  despesasCentavos: number;
  outrasReceitasCentavos: number;
  lucroLiquidoCentavos: number;
  faturamentoLiquidoAcumuladoCentavos: number;
}

export interface EvolucaoVendasResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  agrupamento: Agrupamento;
  moeda: Moeda;
  serie: PontoEvolucao[];
  totais: { faturamentoLiquidoFormatado: string; lucroLiquidoFormatado: string };
}

export interface ItemRanking {
  posicao: number;
  id: string;
  nome: string;
  quantidade: number;
  faturamentoCentavos: number;
  faturamentoFormatado: string;
  participacaoPercentual: number;
}

export interface RankingsResponse {
  periodo: { dataInicio: string; dataFim: string; fusoHorario: string };
  moeda: Moeda;
  criterio: "faturamento" | "quantidade";
  topProdutos: Array<ItemRanking & { sku: string | null; custoCentavos: number; margemCentavos: number }>;
  topServicos: Array<ItemRanking & { viaPdv: number; viaAgendamento: number }>;
  metodosPagamento: Array<{
    metodo: MetodoCaixa;
    permitidoNoPais: boolean;
    quantidade: number;
    totalCentavos: number;
    recebidoCentavos: number;
    aReceberCentavos: number;
    totalFormatado: string;
    participacaoPercentual: number;
  }>;
  clientes: {
    atendidos: number;
    recorrentes: number;
    novos: number;
    comMaisDeUmaVisitaNoPeriodo: number;
    taxaRetornoPercentual: number;
    taxaRecompraNoPeriodoPercentual: number;
  };
}

// =============================================================================
// WhatsApp
// =============================================================================

export interface MetaTemplateConfig {
  nome: string;
  idioma: string;
}

export interface WhatsappConfig {
  configurado: boolean;
  provider: WhatsappProviderTipo | null;
  ativo: boolean;
  numeroRemetente: string | null;
  evolution: {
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
  updatedAt: string | null;
}

export interface WhatsappConfigInput {
  provider?: "EVOLUTION" | "META_CLOUD";
  ativo?: boolean;
  numeroRemetente?: string | null;
  evolution?: { baseUrl?: string | null; instancia?: string; apiKey?: string | null };
  meta?: {
    phoneNumberId?: string | null;
    businessAccountId?: string | null;
    accessToken?: string | null;
    templates?: Partial<Record<TipoMensagemWhatsapp, MetaTemplateConfig>> | null;
  };
  automacoes?: Partial<WhatsappConfig["automacoes"]>;
}

export interface ConexaoWhatsapp {
  provider: WhatsappProviderTipo;
  ativo: boolean;
  estado: EstadoConexao;
  detalhes: Record<string, unknown>;
  verificadoEm: string;
}

export interface QrCodeWhatsapp {
  provider: WhatsappProviderTipo;
  estado: EstadoConexao;
  qrCodeBase64: string | null;
  codigo: string | null;
  pairingCode: string | null;
  instancia: string;
  geradoEm: string;
}

export interface TemplateWhatsapp {
  tipo: TipoTemplateEditavel;
  conteudo: string;
  personalizado: boolean;
  padrao: string;
  variaveis: string[];
  exemplo: string;
  metaTemplate: MetaTemplateConfig | null;
}

export interface WhatsappLog {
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
  enviadoEm: string | null;
  entregueEm: string | null;
  lidoEm: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WhatsappLogsResponse extends Paginado<WhatsappLog> {
  totaisPorStatus: Record<StatusMensagemWhatsapp, number>;
}

// =============================================================================
// Link público
// =============================================================================

export interface LojaPublica {
  empresa: {
    nomeFantasia: string;
    slug: string;
    pais: Pais;
    moeda: Moeda;
    idioma: Idioma;
    fusoHorario: string;
    telefone: string | null;
    telefoneFormatado: string | null;
    email: string | null;
    logoUrl: string | null;
    linkAgendamento: string;
    endereco: Endereco;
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
  profissionais: ProfissionalResumo[];
}

export interface AgendamentoPublicoInput {
  servicoId: string;
  profissionalId?: string;
  inicio: string;
  nome: string;
  telefone: string;
  email?: string;
  observacoes?: string;
  aceitaWhatsapp: boolean;
  aceitaMarketing: boolean;
}

export interface AgendamentoPublicoResponse {
  mensagem: string;
  agendamento: {
    id: string;
    status: StatusAgendamento;
    inicio: string;
    fim: string;
    dataLocal: string;
    horaInicio: string;
    horaFim: string;
    fusoHorario: string;
    servico: { id: string; nome: string; duracaoMinutos: number; precoCentavos: number; precoFormatado: string };
    profissional: { id: string; nome: string };
  };
  empresa: { nomeFantasia: string; slug: string };
}
