export interface PageSlice {
  page: number;
  pageSize: number;
  totalItems: number;
  totalPages: number;
  startIndex: number;
  endIndex: number;
  hasPrev: boolean;
  hasNext: boolean;
}

/**
 * Compute zero-based slice bounds and metadata for paginated collections.
 * Page numbers are 1-based.
 */
export function computePageSlice(totalItems: number, page: number, pageSize: number): PageSlice {
  const safeTotal = Math.max(0, Math.floor(totalItems));
  const safeSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeSize));
  // Note: clamps requested page into [1, totalPages] rather than returning empty out-of-bounds slice
  const clampedPage = Math.min(totalPages, Math.max(1, Math.floor(page)));
  const startIndex = (clampedPage - 1) * safeSize;
  const endIndex = Math.min(safeTotal, startIndex + safeSize);

  return {
    page: clampedPage,
    pageSize: safeSize,
    totalItems: safeTotal,
    totalPages,
    startIndex,
    endIndex,
    hasPrev: clampedPage > 1,
    hasNext: clampedPage < totalPages,
  };
}
