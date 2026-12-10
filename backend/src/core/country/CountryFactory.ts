import { Pais } from "../../generated/prisma/enums.js";
import { BrazilStrategy } from "./BrazilStrategy.js";
import type { CountryStrategy, ResultadoNormalizacao } from "./CountryStrategy.js";
import { PortugalStrategy } from "./PortugalStrategy.js";

/**
 * Ponto único de acesso às regras regionais.
 * As strategies são stateless, então mantemos uma instância por país.
 */
export class CountryFactory {
  private static readonly strategies: Readonly<Record<Pais, CountryStrategy>> = {
    [Pais.BR]: new BrazilStrategy(),
    [Pais.PT]: new PortugalStrategy(),
  };

  /** Retorna a strategy do país. Lança erro para países não suportados. */
  static get(pais: Pais): CountryStrategy {
    const strategy = CountryFactory.strategies[pais];
    if (!strategy) {
      throw new Error(`País não suportado: ${String(pais)}`);
    }
    return strategy;
  }

  static paisesSuportados(): Pais[] {
    return Object.keys(CountryFactory.strategies) as Pais[];
  }

  /**
   * Identifica o país pelo código internacional de um telefone escrito
   * em formato internacional ("+351...", "00351..."). `null` se não houver código.
   */
  static detectarPaisPorTelefone(valor: string): Pais | null {
    const bruto = valor.trim();
    const digitos = bruto.replace(/\D/g, "");
    const internacional = bruto.startsWith("+")
      ? digitos
      : digitos.startsWith("00")
        ? digitos.slice(2)
        : null;

    if (internacional === null) return null;

    // Ordena pelo maior código primeiro para evitar colisões de prefixo
    const candidatos = Object.values(CountryFactory.strategies).sort(
      (a, b) => b.codigoDiscagem.length - a.codigoDiscagem.length,
    );
    const encontrado = candidatos.find((s) => internacional.startsWith(s.codigoDiscagem.slice(1)));
    return encontrado?.pais ?? null;
  }

  /**
   * Normaliza um telefone para E.164 aceitando números de qualquer país suportado.
   * - Com código internacional (+55 / +351): usa a strategy do país detectado.
   * - Sem código internacional: interpreta como número nacional de `paisPadrao`.
   */
  static normalizarTelefone(
    valor: string,
    paisPadrao: Pais,
  ): ResultadoNormalizacao & { pais: Pais } {
    const bruto = valor.trim();
    const internacional = bruto.startsWith("+") || bruto.replace(/\D/g, "").startsWith("00");
    const paisDetectado = CountryFactory.detectarPaisPorTelefone(bruto);

    if (internacional && paisDetectado === null) {
      const codigos = Object.values(CountryFactory.strategies)
        .map((s) => s.codigoDiscagem)
        .join(" ou ");
      return { ok: false, mensagem: `Código de país não suportado (use ${codigos})`, pais: paisPadrao };
    }

    const pais = paisDetectado ?? paisPadrao;
    return { ...CountryFactory.get(pais).normalizarTelefone(bruto), pais };
  }
}
