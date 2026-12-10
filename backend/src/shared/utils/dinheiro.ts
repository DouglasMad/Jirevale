/**
 * Aritmética monetária em centavos (inteiros). Nunca usa Float para guardar
 * dinheiro: as frações só existem dentro do cálculo e são arredondadas aqui.
 */

const BASE_BP = 10_000;

/**
 * Aplica um percentual em pontos-base (10000 = 100%) a um valor em centavos,
 * arredondando meio centavo para cima (half-up). Usado em comissões.
 * Operação 100% inteira: valor ≤ 1e8 × bp ≤ 1e4 = 1e12, dentro do Number seguro.
 */
export function aplicarBpArredondado(valorCentavos: number, bp: number): number {
  if (!Number.isSafeInteger(valorCentavos) || !Number.isSafeInteger(bp)) {
    throw new RangeError("Valores monetários devem ser inteiros");
  }
  const produto = valorCentavos * bp;
  if (!Number.isSafeInteger(produto)) {
    throw new RangeError("Valor monetário fora do limite seguro");
  }
  return Math.floor((produto + BASE_BP / 2) / BASE_BP);
}

/**
 * Aplica um percentual em pontos-base truncando a fração (a favor da loja).
 * Usado em descontos percentuais, igual ao cálculo de POST /cupons/validar.
 */
export function aplicarBpTruncado(valorCentavos: number, bp: number): number {
  if (!Number.isSafeInteger(valorCentavos) || !Number.isSafeInteger(bp)) {
    throw new RangeError("Valores monetários devem ser inteiros");
  }
  return Math.floor((valorCentavos * bp) / BASE_BP);
}

/**
 * Rateia `total` centavos entre itens proporcionalmente aos `pesos`, pelo
 * método do maior resto: a soma das parcelas é EXATAMENTE `total` e nenhuma
 * parcela excede o próprio peso quando total ≤ soma dos pesos.
 */
export function ratearProporcional(total: number, pesos: number[]): number[] {
  const somaPesos = pesos.reduce((acc, peso) => acc + peso, 0);
  if (total <= 0 || somaPesos <= 0) {
    return pesos.map(() => 0);
  }

  const parcelas = pesos.map((peso, indice) => {
    const exato = (total * peso) / somaPesos;
    const inteiro = Math.floor(exato);
    return { indice, inteiro, resto: exato - inteiro };
  });

  let restante = total - parcelas.reduce((acc, parcela) => acc + parcela.inteiro, 0);
  const porResto = [...parcelas].sort((a, b) => b.resto - a.resto || a.indice - b.indice);
  for (const parcela of porResto) {
    if (restante <= 0) break;
    parcela.inteiro += 1;
    restante -= 1;
  }

  return parcelas.sort((a, b) => a.indice - b.indice).map((parcela) => parcela.inteiro);
}
