/**
 * Format a byte count into a human-readable IEC/SI string.
 * Supports decimal (1000) or binary (1024) base with configurable precision (default 1).
 */
export function formatBytes(bytes: number, binary = false, decimals = 1): string {
  if (!Number.isFinite(bytes)) return "0 B";
  const sign = bytes < 0 ? "-" : "";
  const abs = Math.abs(bytes);
  const step = binary ? 1024 : 1000;
  const units = binary
    ? ["B", "KiB", "MiB", "GiB", "TiB"]
    : ["B", "KB", "MB", "GB", "TB"];

  if (abs < step) {
    return `${sign}${Math.trunc(abs)} B`;
  }

  const p = Math.max(0, Math.min(4, Math.trunc(decimals)));
  let idx = 0;
  let value = abs;
  while (value >= step && idx < units.length - 1) {
    value /= step;
    idx++;
  }

  return `${sign}${value.toFixed(p)} ${units[idx]}`;
}
