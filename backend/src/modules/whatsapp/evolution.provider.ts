import { WhatsappProvider as WhatsappProviderTipo } from "../../generated/prisma/enums.js";
import {
  lerCaminho,
  lerTexto,
  requisicaoJson,
  somenteDigitosTelefone,
  statusRetentavel,
  WhatsappProviderError,
  type EstadoConexao,
  type MensagemSaida,
  type OpcoesQrCode,
  type RespostaHttp,
  type ResultadoConexao,
  type ResultadoEnvio,
  type ResultadoQrCode,
  type WhatsappProvider,
} from "./whatsapp.provider.js";

/** Header em que a Evolution envia o segredo do webhook configurado pelo Jirevale. */
export const HEADER_TOKEN_WEBHOOK = "x-jirevale-webhook-token";

/** Eventos da Evolution que o Jirevale consome. */
const EVENTOS_WEBHOOK = ["MESSAGES_UPSERT", "MESSAGES_UPDATE", "CONNECTION_UPDATE"] as const;

export interface EvolutionProviderConfig {
  baseUrl: string;
  instancia: string;
  /** Token da instância (nulo antes de a instância ser criada) */
  apiKey: string | null;
  /** Chave global do servidor Evolution — necessária para criar a instância */
  globalKey: string | null;
}

/**
 * Evolution API v2 (WhatsApp via Baileys, conexão por QR Code).
 * Endpoints: /instance/create, /instance/connect/{inst}, /instance/connectionState/{inst},
 * /webhook/set/{inst} e /message/sendText/{inst}. Autenticação pelo header `apikey`.
 */
export class EvolutionProvider implements WhatsappProvider {
  readonly tipo = WhatsappProviderTipo.EVOLUTION_API;
  private readonly baseUrl: string;

  constructor(private readonly config: EvolutionProviderConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, "");
  }

  private chave(preferirGlobal = false): string {
    const chave = preferirGlobal ? (this.config.globalKey ?? this.config.apiKey) : (this.config.apiKey ?? this.config.globalKey);
    if (!chave) {
      throw new WhatsappProviderError("Evolution API sem chave configurada (apiKey da instância ou chave global)", {
        retentavel: false,
      });
    }
    return chave;
  }

  private url(caminho: string): string {
    return `${this.baseUrl}${caminho}`;
  }

  private instanciaUrl(prefixo: string): string {
    return this.url(`${prefixo}/${encodeURIComponent(this.config.instancia)}`);
  }

  private erro(acao: string, resposta: RespostaHttp): WhatsappProviderError {
    const mensagemProvider =
      lerTexto(resposta.corpo, ["response", "message", 0]) ??
      lerTexto(resposta.corpo, ["message"]) ??
      lerTexto(resposta.corpo, ["error"]) ??
      (Array.isArray(lerCaminho(resposta.corpo, ["response", "message"]))
        ? JSON.stringify(lerCaminho(resposta.corpo, ["response", "message"]))
        : null);
    return new WhatsappProviderError(
      `Evolution API: falha ao ${acao} (HTTP ${resposta.status}${mensagemProvider ? `: ${mensagemProvider}` : ""})`,
      { retentavel: statusRetentavel(resposta.status), statusHttp: resposta.status, detalhes: resposta.corpo },
    );
  }

  private static mapearEstado(estadoBruto: string | null): EstadoConexao {
    switch (estadoBruto) {
      case "open":
        return "CONECTADO";
      case "connecting":
        return "CONECTANDO";
      case "close":
      case "closed":
        return "DESCONECTADO";
      default:
        return "DESCONHECIDO";
    }
  }

  async enviarMensagem(mensagem: MensagemSaida): Promise<ResultadoEnvio> {
    const resposta = await requisicaoJson(this.instanciaUrl("/message/sendText"), {
      metodo: "POST",
      headers: { apikey: this.chave() },
      corpo: { number: somenteDigitosTelefone(mensagem.para), text: mensagem.texto },
    });
    if (resposta.status < 200 || resposta.status >= 300) {
      throw this.erro("enviar a mensagem", resposta);
    }
    const id = lerTexto(resposta.corpo, ["key", "id"]) ?? lerTexto(resposta.corpo, ["messageId"]);
    if (!id) {
      throw new WhatsappProviderError("Evolution API não retornou o ID da mensagem", {
        retentavel: false,
        statusHttp: resposta.status,
        detalhes: resposta.corpo,
      });
    }
    return { providerMessageId: id };
  }

  async consultarConexao(): Promise<ResultadoConexao> {
    const resposta = await requisicaoJson(this.instanciaUrl("/instance/connectionState"), {
      metodo: "GET",
      headers: { apikey: this.chave() },
    });
    if (resposta.status === 404) {
      return { estado: "DESCONECTADO", detalhes: { instancia: this.config.instancia, instanciaCriada: false } };
    }
    if (resposta.status < 200 || resposta.status >= 300) {
      throw this.erro("consultar a conexão", resposta);
    }
    const estadoBruto = lerTexto(resposta.corpo, ["instance", "state"]) ?? lerTexto(resposta.corpo, ["state"]);
    return {
      estado: EvolutionProvider.mapearEstado(estadoBruto),
      detalhes: { instancia: this.config.instancia, instanciaCriada: true, estadoProvider: estadoBruto },
    };
  }

  /**
   * Garante a instância (cria com a chave global se não existir), aponta o
   * webhook para o Jirevale e devolve o QR Code de pareamento.
   */
  async gerarQrCode(opcoes: OpcoesQrCode): Promise<ResultadoQrCode> {
    let novaApiKey: string | null = null;
    const webhook = {
      enabled: true,
      url: opcoes.webhookUrl,
      headers: { [HEADER_TOKEN_WEBHOOK]: opcoes.webhookToken },
      byEvents: false,
      base64: false,
      events: [...EVENTOS_WEBHOOK],
    };

    const conexao = await this.consultarConexao();
    if (conexao.detalhes["instanciaCriada"] === false) {
      const criacao = await requisicaoJson(this.url("/instance/create"), {
        metodo: "POST",
        headers: { apikey: this.chave(true) },
        corpo: {
          instanceName: this.config.instancia,
          integration: "WHATSAPP-BAILEYS",
          qrcode: true,
          webhook,
        },
      });
      if (criacao.status < 200 || criacao.status >= 300) {
        throw this.erro("criar a instância", criacao);
      }
      novaApiKey = lerTexto(criacao.corpo, ["hash", "apikey"]) ?? lerTexto(criacao.corpo, ["hash"]);
      if (novaApiKey) {
        this.config.apiKey = novaApiKey;
      }
    } else {
      const configuracao = await requisicaoJson(this.instanciaUrl("/webhook/set"), {
        metodo: "POST",
        headers: { apikey: this.chave() },
        corpo: { webhook },
      });
      if (configuracao.status < 200 || configuracao.status >= 300) {
        throw this.erro("configurar o webhook", configuracao);
      }
      if (conexao.estado === "CONECTADO") {
        return { estado: "CONECTADO", qrCodeBase64: null, codigo: null, pairingCode: null, novaApiKey: null };
      }
    }

    const resposta = await requisicaoJson(this.instanciaUrl("/instance/connect"), {
      metodo: "GET",
      headers: { apikey: this.chave() },
    });
    if (resposta.status < 200 || resposta.status >= 300) {
      throw this.erro("gerar o QR Code", resposta);
    }
    const estadoBruto = lerTexto(resposta.corpo, ["instance", "state"]);
    const base64 = lerTexto(resposta.corpo, ["base64"]) ?? lerTexto(resposta.corpo, ["qrcode", "base64"]);
    return {
      estado: estadoBruto ? EvolutionProvider.mapearEstado(estadoBruto) : "CONECTANDO",
      qrCodeBase64: base64,
      codigo: lerTexto(resposta.corpo, ["code"]) ?? lerTexto(resposta.corpo, ["qrcode", "code"]),
      pairingCode: lerTexto(resposta.corpo, ["pairingCode"]),
      novaApiKey,
    };
  }
}
