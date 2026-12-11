import { env } from "../../config/env.js";
import type { WhatsappConfig } from "../../generated/prisma/client.js";
import { WhatsappProvider as WhatsappProviderTipo } from "../../generated/prisma/enums.js";
import { decifrarOpcional } from "../../shared/security/crypto.js";
import { EvolutionProvider } from "./evolution.provider.js";
import { MetaCloudProvider } from "./meta-cloud.provider.js";
import { WhatsappProviderError, type WhatsappProvider } from "./whatsapp.provider.js";

/** Base URL efetiva da Evolution: a da empresa ou a padrão do ambiente. */
export function evolutionBaseUrl(config: Pick<WhatsappConfig, "evolutionBaseUrl">): string | null {
  return config.evolutionBaseUrl ?? (env.EVOLUTION_API_BASE_URL || null);
}

/**
 * Cria o provider da empresa a partir da configuração gravada (credenciais
 * decifradas só aqui, em memória, no momento do uso).
 */
export function criarProvider(config: WhatsappConfig): WhatsappProvider {
  if (config.provider === WhatsappProviderTipo.EVOLUTION_API) {
    const baseUrl = evolutionBaseUrl(config);
    if (!baseUrl || !config.evolutionInstancia) {
      throw new WhatsappProviderError("Evolution API incompleta: informe a URL do servidor e o nome da instância", {
        retentavel: false,
      });
    }
    return new EvolutionProvider({
      baseUrl,
      instancia: config.evolutionInstancia,
      apiKey: decifrarOpcional(config.evolutionApiKeyCifrada),
      globalKey: env.EVOLUTION_API_GLOBAL_KEY || null,
    });
  }

  const accessToken = decifrarOpcional(config.metaAccessTokenCifrado);
  if (!config.metaPhoneNumberId || !accessToken) {
    throw new WhatsappProviderError("Meta Cloud API incompleta: informe o phone_number_id e o access token", {
      retentavel: false,
    });
  }
  return new MetaCloudProvider({
    graphBaseUrl: env.META_GRAPH_API_BASE_URL,
    graphVersao: env.META_GRAPH_API_VERSION,
    phoneNumberId: config.metaPhoneNumberId,
    accessToken,
  });
}
