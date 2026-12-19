/**
 * Convert an arbitrary string into a lowercase URL-safe ASCII slug.
 * Collapses repeated non-alphanumeric separators into a single hyphen and trims leading/trailing hyphens.
 * If maxLength is provided (> 0), truncates cleanly without leaving a trailing hyphen.
 */
export function slugify(input: string, maxLength?: number): string {
  const normalized = input
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (maxLength !== undefined && maxLength > 0 && normalized.length > maxLength) {
    return normalized.slice(0, maxLength).replace(/-+$/g, "");
  }

  return normalized;
}
