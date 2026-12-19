/**
 * Parse a URL query string (with or without leading "?") into a record of string values.
 * Decodes "+" as spaces and handles percent-encoded UTF-8 sequences gracefully.
 */
export function parseQuery(raw: string): Record<string, string> {
  const cleaned = raw.startsWith("?") ? raw.slice(1) : raw;
  const out: Record<string, string> = {};
  if (!cleaned) return out;

  for (const pair of cleaned.split("&")) {
    if (!pair) continue;
    const eqIdx = pair.indexOf("=");
    const rawKey = eqIdx >= 0 ? pair.slice(0, eqIdx) : pair;
    const rawVal = eqIdx >= 0 ? pair.slice(eqIdx + 1) : "";
    const key = decodeSafe(rawKey.replace(/\+/g, " "));
    const val = decodeSafe(rawVal.replace(/\+/g, " "));
    if (key) {
      out[key] = val;
    }
  }
  return out;
}

/**
 * Serialize a flat string/number/boolean map into a deterministic sorted query string.
 */
export function stringifyQuery(params: Record<string, string | number | boolean | undefined>): string {
  return Object.keys(params)
    .filter((k) => params[k] !== undefined)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(String(params[k]))}`)
    .join("&");
}

function decodeSafe(input: string): string {
  try {
    return decodeURIComponent(input);
  } catch {
    return input;
  }
}
