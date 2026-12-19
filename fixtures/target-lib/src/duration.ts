const UNIT_MS: Record<string, number> = {
  ms: 1,
  s: 1000,
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
};

/**
 * Parse a human duration string such as "1h 30m" or "45s" into total milliseconds.
 * Whitespace between tokens is optional; empty input evaluates to 0 ms.
 */
export function parseDuration(input: string): number {
  const trimmed = input.trim();
  if (!trimmed) return 0;

  let total = 0;
  let matchedAny = false;
  const regex = /([+-]?\d+(?:\.\d+)?)\s*(ms|s|m|h|d)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(trimmed)) !== null) {
    matchedAny = true;
    const value = Number.parseFloat(match[1]);
    const unit = match[2].toLowerCase();
    total += value * UNIT_MS[unit];
  }

  return matchedAny ? Math.round(total) : 0;
}

/**
 * Format milliseconds into a compact human-readable duration string (e.g., "1h 5m 2s").
 */
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms) || Math.abs(ms) < 1) return "0ms";
  const sign = ms < 0 ? "-" : "";
  let rem = Math.round(Math.abs(ms));
  const parts: string[] = [];

  for (const [unit, size] of [
    ["d", 86_400_000],
    ["h", 3_600_000],
    ["m", 60_000],
    ["s", 1000],
    ["ms", 1],
  ] as const) {
    if (rem >= size) {
      const count = Math.floor(rem / size);
      rem -= count * size;
      parts.push(`${count}${unit}`);
    }
  }

  return sign + parts.join(" ");
}
