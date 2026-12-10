import type { FastifyReply, FastifyRequest } from "fastify";
import { UnauthorizedError } from "../../shared/errors/AppError.js";
import { getEmpresaId } from "../../shared/middlewares/authenticate.js";
import { idParamSchema } from "../../shared/utils/pagination.js";
import {
  comissoesPagarSchema,
  comissoesQuerySchema,
  fechamentoCaixaQuerySchema,
  lancamentoCreateSchema,
  lancamentoListQuerySchema,
  lancamentoPagarSchema,
  lancamentoUpdateSchema,
} from "./financeiro.schema.js";
import type { FinanceiroService } from "./financeiro.service.js";

/** Camada HTTP do financeiro. O tenant vem SEMPRE do token (getEmpresaId). */
export class FinanceiroController {
  constructor(private readonly financeiroService: FinanceiroService) {}

  listar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const filtros = lancamentoListQuerySchema.parse(request.query);
    return reply.send(await this.financeiroService.listar(empresaId, filtros));
  };

  obter = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    return reply.send(await this.financeiroService.obter(empresaId, id));
  };

  criar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = lancamentoCreateSchema.parse(request.body);
    return reply.status(201).send(await this.financeiroService.criar(empresaId, input));
  };

  atualizar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = lancamentoUpdateSchema.parse(request.body);
    return reply.send(await this.financeiroService.atualizar(empresaId, id, input));
  };

  /** 204 quando o lançamento é excluído; 200 com o lançamento quando é cancelado. */
  remover = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const resultado = await this.financeiroService.remover(empresaId, id);
    if (resultado.acao === "REMOVIDO") {
      return reply.status(204).send();
    }
    return reply.send({
      cancelado: true,
      mensagem: "Lançamento cancelado (mantido no histórico)",
      lancamento: resultado.lancamento,
      itensComissaoReabertos: resultado.itensComissaoReabertos,
      descontosComissaoReabertos: resultado.descontosComissaoReabertos,
    });
  };

  pagar = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const { id } = idParamSchema.parse(request.params);
    const input = lancamentoPagarSchema.parse(request.body ?? {});
    return reply.send(await this.financeiroService.pagar(empresaId, id, input));
  };

  fechamentoCaixa = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const query = fechamentoCaixaQuerySchema.parse(request.query);
    return reply.send(await this.financeiroService.fechamentoCaixa(empresaId, query));
  };

  /** PROFISSIONAL recebe apenas a própria comissão (aplicado no serviço). */
  comissoes = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    if (!request.auth) {
      throw new UnauthorizedError();
    }
    const filtros = comissoesQuerySchema.parse(request.query);
    return reply.send(
      await this.financeiroService.comissoes(empresaId, { usuarioId: request.auth.usuarioId, papel: request.auth.role }, filtros),
    );
  };

  pagarComissoes = async (request: FastifyRequest, reply: FastifyReply): Promise<FastifyReply> => {
    const empresaId = getEmpresaId(request);
    const input = comissoesPagarSchema.parse(request.body);
    return reply.status(201).send(await this.financeiroService.pagarComissoes(empresaId, input));
  };
}
