import { WhatsappProvider as WhatsappProviderTipo } from "../../generated/prisma/enums.js";
import {
  lerCaminho,
  lerTexto,
  requisicaoJson,
  somenteDigitosTelefone,
  statusRetentavel,
  WhatsappProviderError,
  type MensagemSaida,
  type RespostaHttp,
  type ResultadoConexao,
  type ResultadoEnvio,
  type ResultadoQrCode,
  type WhatsappProvider,
} from "./whatsapp.provider.js";

export interface MetaCloudProviderConfig {
  /** Ex.: https://graph.facebook.com */
  graphBaseUrl: string;
  /** Ex.: v21.0 */
  graphVersao: string;
  phoneNumberId: string;
  accessToken: string;
}

/**
 * Códigos de erro da Graph API que valem nova tentativa (limites de taxa e
 * indisponibilidade temporária). Os demais 4xx são definitivos — ex.: 131047
 * (fora da janela de 24 h sem template), 131026 (destinatário indisponível),
 * 190 (token inválido).
 */
const CODIGOS_RETENTAVEIS = new Set([4, 17, 32, 613, 80007, 130429, 131000, 131016, 131048, 131056, 133004]);

/**
 * WhatsApp Business Platform — Cloud API da Meta.
 * Envio: POST /{versao}/{phone_number_id}/messages (Bearer token).
 * Não há QR Code: o número é registrado no painel da Meta.
 */
export class MetaCloudProvider implements WhatsappProvider {
  readonly tipo = WhatsappProviderTipo.META_CLOUD_API;
  private readonly baseUrl: string;

  constructor(private readonly config: MetaCloudProviderConfig) {
    this.baseUrl = `${config.graphBaseUrl.replace(/\/+$/, "")}/${config.graphVersao}`;
  }

  private headers(): Record<string, string> {
    return { authorization: `Bearer ${this.config.accessToken}` };
  }

  private erro(acao: string, resposta: RespostaHttp): WhatsappProviderError {
    const codigo = lerCaminho(resposta.corpo, ["error", "code"]);
    const mensagem = lerTexto(resposta.corpo, ["error", "message"]);
    const detalhe = lerTexto(resposta.corpo, ["error", "error_data", "details"]);
    const retentavel =
      statusRetentavel(resposta.status) || (typeof codigo === "number" && CODIGOS_RETENTAVEIS.has(codigo));
    return new WhatsappProviderError(
      `Meta Cloud API: falha ao ${acao} (HTTP ${resposta.status}${typeof codigo === "number" ? `, código ${codigo}` : ""}${
        mensagem ? `: ${mensagem}` : ""
      }${detalhe ? ` — ${detalhe}` : ""})`,
      { retentavel, statusHttp: resposta.status, detalhes: resposta.corpo },
    );
  }

  async enviarMensagem(mensagem: MensagemSaida): Promise<ResultadoEnvio> {
    const para = somenteDigitosTelefone(mensagem.para);
    const corpo = mensagem.template
      ? {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: para,
          type: "template",
          template: {
            name: mensagem.template.nome,
            language: { code: mensagem.template.idioma },
            components:
              mensagem.template.parametros.length > 0
                ? [
                    {
                      type: "body",
                      parameters: mensagem.template.parametros.map((texto) => ({ type: "text", text: texto })),
                    },
                  ]
                : [],
          },
        }
      : {
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: para,
          type: "text",
          text: { body: mensagem.texto, preview_url: true },
        };

    const resposta = await requisicaoJson(`${this.baseUrl}/${encodeURIComponent(this.config.phoneNumberId)}/messages`, {
      metodo: "POST",
      headers: this.headers(),
      corpo,
    });
    if (resposta.status < 200 || resposta.status >= 300) {
      throw this.erro("enviar a mensagem", resposta);
    }
    const id = lerTexto(resposta.corpo, ["messages", 0, "id"]);
    if (!id) {
      throw new WhatsappProviderError("Meta Cloud API não retornou o ID da mensagem", {
        retentavel: false,
        statusHttp: resposta.status,
        detalhes: resposta.corpo,
      });
    }
    return { providerMessageId: id };
  }

  async consultarConexao(): Promise<ResultadoConexao> {
    const campos = "display_phone_number,verified_name,quality_rating,code_verification_status";
    const resposta = await requisicaoJson(
      `${this.baseUrl}/${encodeURIComponent(this.config.phoneNumberId)}?fields=${campos}`,
      { metodo: "GET", headers: this.headers() },
    );
    if (resposta.status === 400 || resposta.status === 401 || resposta.status === 403 || resposta.status === 404) {
      return {
        estado: "DESCONECTADO",
        detalhes: {
          motivo: lerTexto(resposta.corpo, ["error", "message"]) ?? `HTTP ${resposta.status}`,
          codigo: lerCaminho(resposta.corpo, ["error", "code"]) ?? null,
        },
      };
    }
    if (resposta.status < 200 || resposta.status >= 300) {
      throw this.erro("consultar o número", resposta);
    }
    return {
      estado: "CONECTADO",
      detalhes: {
        numero: lerTexto(resposta.corpo, ["display_phone_number"]),
        nomeVerificado: lerTexto(resposta.corpo, ["verified_name"]),
        qualidade: lerTexto(resposta.corpo, ["quality_rating"]),
        verificacao: lerTexto(resposta.corpo, ["code_verification_status"]),
      },
    };
  }

  async gerarQrCode(): Promise<ResultadoQrCode> {
    throw new WhatsappProviderError(
      "A Meta Cloud API não usa QR Code: o número é registrado no painel do WhatsApp Business da Meta",
      { retentavel: false },
    );
  }
}
