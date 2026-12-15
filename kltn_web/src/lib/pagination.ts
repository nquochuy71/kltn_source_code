export const PAGE_SIZES = [10, 25, 50, 100] as const;
export const DEFAULT_PAGE_SIZE = 10;

export type PageParams = { page: number; size: number; skip: number };

export function parsePage(
  sp: Record<string, string | undefined>,
  defaultSize: number = DEFAULT_PAGE_SIZE,
): PageParams {
  const sizeNum = Number(sp.size);
  const size = (PAGE_SIZES as readonly number[]).includes(sizeNum) ? sizeNum : defaultSize;
  const page = Math.max(1, Math.min(1000000, Math.floor(Number(sp.page)) || 1));
  return { page, size, skip: (page - 1) * size };
}

export function pageCount(total: number, size: number): number {
  return Math.max(1, Math.ceil(total / size));
}
