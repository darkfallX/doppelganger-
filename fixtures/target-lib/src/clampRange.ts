/**
 * Clamp a numeric value cleanly within [min, max].
 */
export function clampRange(value: number, min: number, max: number): number {
  if (min > max) {
    throw new RangeError("min cannot exceed max");
  }
  if (value < min) return min;
  if (value > max) return max;
  return value;
}
