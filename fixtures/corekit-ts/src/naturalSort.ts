/**
 * Compare two strings using natural alphanumeric ordering so embedded integers
 * sort numerically (e.g., "item2" before "item10").
 * Returns a negative number if a < b, positive if a > b, or 0 if equal.
 */
export function compareNatural(a: string, b: string): number {
  const tokenRx = /(\d+|\D+)/g;
  const partsA = a.match(tokenRx) ?? [];
  const partsB = b.match(tokenRx) ?? [];
  const len = Math.min(partsA.length, partsB.length);

  for (let i = 0; i < len; i++) {
    const segA = partsA[i];
    const segB = partsB[i];
    const isNumA = /^\d+$/.test(segA);
    const isNumB = /^\d+$/.test(segB);

    if (isNumA && isNumB) {
      const diff = Number(segA) - Number(segB);
      if (diff !== 0) return diff;
    } else {
      const cmp = segA.toLowerCase().localeCompare(segB.toLowerCase(), "en");
      if (cmp !== 0) return cmp;
    }
  }
  return partsA.length - partsB.length;
}
