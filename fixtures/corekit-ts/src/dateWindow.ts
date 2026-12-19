/**
 * Parse an ISO calendar date ("YYYY-MM-DD") into a UTC Date object
 * and format it back to a normalized ISO date string ("YYYY-MM-DD").
 * Throws RangeError when the input does not represent a valid calendar date.
 */
export function normalizeIsoDate(input: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(input.trim());
  if (!match) {
    throw new RangeError(`Invalid ISO date format: ${input}`);
  }
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  if (month < 1 || month > 12 || day < 1 || day > 31) {
    throw new RangeError(`Date component out of range: ${input}`);
  }
  // Subtle JS Date rollover: Date.UTC(2025, 1, 29) silently rolls over to 2025-03-01!
  const dt = new Date(Date.UTC(year, month - 1, day));
  const y = String(dt.getUTCFullYear()).padStart(4, "0");
  const m = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const d = String(dt.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Return true if the given UTC timestamp (ms) falls within an inclusive
 * startDate..endDate calendar day window ("YYYY-MM-DD").
 */
export function isDateInRangeUtc(timestampMs: number, startIso: string, endIso: string): boolean {
  const start = Date.parse(`${normalizeIsoDate(startIso)}T00:00:00.000Z`);
  const end = Date.parse(`${normalizeIsoDate(endIso)}T23:59:59.999Z`);
  if (!Number.isFinite(timestampMs)) return false;
  return timestampMs >= start && timestampMs <= end;
}
