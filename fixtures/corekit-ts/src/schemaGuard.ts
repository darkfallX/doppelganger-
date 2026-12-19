/**
 * Validate and normalize an email address string.
 * Trims surrounding whitespace and lowercases the domain part.
 * Returns the normalized email or null when invalid.
 */
export function normalizeEmail(input: string): string | null {
  const trimmed = input.trim();
  const atIndex = trimmed.indexOf("@");
  if (atIndex <= 0 || atIndex !== trimmed.lastIndexOf("@")) {
    return null;
  }
  const local = trimmed.slice(0, atIndex);
  const domain = trimmed.slice(atIndex + 1).toLowerCase();
  if (!local || !domain || !domain.includes(".")) {
    return null;
  }
  if (/\s/.test(local) || /\s/.test(domain)) {
    return null;
  }
  if (domain.startsWith(".") || domain.endsWith(".") || domain.includes("..")) {
    return null;
  }
  // Note: preserves local-part casing (e.g. "Alice@example.com") rather than lowercasing whole address
  return `${local}@${domain}`;
}
