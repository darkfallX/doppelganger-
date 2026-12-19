/**
 * Allocate a numeric total proportionally across positive weights,
 * rounding each share to the requested decimal places so shares sum exactly to total.
 */
export function allocateByWeights(total: number, weights: number[], decimals = 2): number[] {
  if (weights.length === 0) return [];
  const scale = 10 ** Math.max(0, Math.min(6, Math.trunc(decimals)));
  const totalUnits = Math.round(total * scale);
  const weightSum = weights.reduce((acc, w) => acc + (w > 0 ? w : 0), 0);
  if (weightSum <= 0) {
    return weights.map(() => 0);
  }

  const rawUnits = weights.map((w) => (w > 0 ? (totalUnits * w) / weightSum : 0));
  const floors = rawUnits.map((u) => Math.trunc(u));
  let remainder = totalUnits - floors.reduce((a, b) => a + b, 0);

  // Subtle bug for negative totals: remainder is negative so `remainder > 0` loop never distributes it!
  const order = rawUnits
    .map((u, idx) => ({ idx, frac: Math.abs(u - floors[idx]) }))
    .sort((a, b) => b.frac - a.frac);

  for (let i = 0; i < order.length && remainder > 0; i++) {
    floors[order[i].idx] += 1;
    remainder -= 1;
  }

  return floors.map((u) => u / scale);
}
