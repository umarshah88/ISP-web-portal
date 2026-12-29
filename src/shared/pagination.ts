export interface PaginationParams {
  page: number;
  limit: number;
  offset: number;
  explicit: boolean;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
  hasNext: boolean;
  hasPrev: boolean;
}

export function parsePaginationParams(
  rawPage: unknown,
  rawLimit: unknown,
  defaultLimit = 50,
  maxLimit = 200
): PaginationParams {
  const hasPage = rawPage !== undefined && rawPage !== null && String(rawPage).trim() !== '';
  const hasLimit = rawLimit !== undefined && rawLimit !== null && String(rawLimit).trim() !== '';
  const parsedPage = Number.parseInt(String(rawPage ?? '1'), 10);
  const parsedLimit = Number.parseInt(String(rawLimit ?? defaultLimit), 10);
  const page = Number.isFinite(parsedPage) && parsedPage > 0 ? parsedPage : 1;
  const limit = Number.isFinite(parsedLimit) && parsedLimit > 0
    ? Math.min(maxLimit, parsedLimit)
    : defaultLimit;
  return {
    page,
    limit,
    offset: (page - 1) * limit,
    explicit: hasPage || hasLimit,
  };
}

export function buildPaginationMeta(
  total: number,
  page: number,
  limit: number
): PaginationMeta {
  const safeTotal = Math.max(0, Math.floor(total));
  const safeLimit = Math.max(1, Math.floor(limit));
  const totalPages = Math.max(1, Math.ceil(safeTotal / safeLimit));
  const safePage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  return {
    page: safePage,
    limit: safeLimit,
    total: safeTotal,
    totalPages,
    hasNext: safePage < totalPages,
    hasPrev: safePage > 1,
  };
}

export function paginateArray<T>(
  items: T[],
  page: number,
  limit: number
): { items: T[]; pagination: PaginationMeta } {
  const pagination = buildPaginationMeta(items.length, page, limit);
  const start = (pagination.page - 1) * pagination.limit;
  return {
    items: items.slice(start, start + pagination.limit),
    pagination,
  };
}
