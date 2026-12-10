/** Slugs que conflitam com rotas do produto e não podem ser usados por empresas. */
export const SLUGS_RESERVADOS: ReadonlySet<string> = new Set([
  "admin",
  "agendar",
  "api",
  "app",
  "auth",
  "dashboard",
  "jirevale",
  "login",
  "logout",
  "painel",
  "registro",
  "suporte",
  "www",
]);

const TAMANHO_MAXIMO_BASE = 60;

/**
 * Converte um texto em slug URL-safe: minúsculas, sem acentos,
 * apenas [a-z0-9] separados por hífen. Ex.: "Barbearia São João" → "barbearia-sao-joao".
 */
export function slugify(texto: string): string {
  const slug = texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " e ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, TAMANHO_MAXIMO_BASE)
    .replace(/-+$/g, "");

  return slug.length >= 3 ? slug : `empresa-${slug}`.replace(/-+$/g, "");
}

/**
 * Escolhe o primeiro slug livre: `base`, `base-2`, `base-3`, ...
 * @param base slug já normalizado
 * @param emUso slugs existentes que começam com `base`
 */
export function escolherSlugDisponivel(base: string, emUso: ReadonlySet<string>): string {
  if (!emUso.has(base) && !SLUGS_RESERVADOS.has(base)) {
    return base;
  }
  let sufixo = 2;
  while (emUso.has(`${base}-${sufixo}`)) {
    sufixo++;
  }
  return `${base}-${sufixo}`;
}
