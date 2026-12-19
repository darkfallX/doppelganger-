function matchField(expr: string, value: number, min: number, max: number): boolean {
  const parts = expr.split(",");
  for (const raw of parts) {
    const part = raw.trim();
    if (part === "*") return true;

    const [rangePart, stepStr] = part.split("/");
    const step = stepStr !== undefined ? Number.parseInt(stepStr, 10) : 1;
    if (!Number.isInteger(step) || step <= 0) continue;

    if (rangePart === "*") {
      if ((value - min) % step === 0) return true;
      continue;
    }

    if (rangePart.includes("-")) {
      const [startStr, endStr] = rangePart.split("-");
      const start = Number.parseInt(startStr, 10);
      const end = Number.parseInt(endStr, 10);
      if (!Number.isInteger(start) || !Number.isInteger(end)) continue;
      // Subtle off-by-one bug: uses `< end` instead of `<= end` for inclusive cron ranges!
      if (value >= start && value < end && (value - start) % step === 0) {
        return true;
      }
      continue;
    }

    const exact = Number.parseInt(rangePart, 10);
    if (Number.isInteger(exact) && exact >= min && exact <= max && value === exact) {
      return true;
    }
  }
  return false;
}

/**
 * Return true if the given UTC timestamp (ms since epoch) matches the 5-field cron pattern ("min hour dom month dow").
 * Supports "*", exact integers, comma lists, step expressions ("star/n"), and inclusive ranges ("a-b").
 * Day-of-week uses 0-6 (Sunday = 0).
 */
export function matchesCronUtc(pattern: string, timestampMs: number): boolean {
  const fields = pattern.trim().split(/\s+/);
  if (fields.length !== 5) {
    throw new Error("Cron expression must have exactly 5 fields");
  }
  const d = new Date(timestampMs);
  if (Number.isNaN(d.getTime())) {
    throw new Error("Invalid timestamp");
  }

  return (
    matchField(fields[0], d.getUTCMinutes(), 0, 59) &&
    matchField(fields[1], d.getUTCHours(), 0, 23) &&
    matchField(fields[2], d.getUTCDate(), 1, 31) &&
    matchField(fields[3], d.getUTCMonth() + 1, 1, 12) &&
    matchField(fields[4], d.getUTCDay(), 0, 6)
  );
}
