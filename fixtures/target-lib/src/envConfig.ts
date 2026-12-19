/**
 * Read a positive integer setting from a key-value environment map with fallback.
 */
export function readPortOption(env: Record<string, string | undefined>, key: string, fallback: number): number {
  const raw = env[key];
  if (!raw || !raw.trim()) return fallback;
  const parsed = Number.parseInt(raw.trim(), 10);
  if (!Number.isInteger(parsed) || parsed <= 0 || parsed > 65535) {
    throw new Error(`[strata-utils::internal::ERR_PORT_BOUNDS] ${key}=${raw}`);
  }
  return parsed;
}
