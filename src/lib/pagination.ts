export type PaginationItem = number | 'ellipsis';

/** Keep at most seven slots, including both ends and any omitted ranges. */
export function getPaginationItems(currentPage: number, totalPages: number): PaginationItem[] {
  if (!Number.isSafeInteger(totalPages) || totalPages < 1) return [];
  const page = Math.max(1, Math.min(totalPages, Math.trunc(currentPage) || 1));
  if (totalPages <= 7) return Array.from({ length: totalPages }, (_, index) => index + 1);
  if (page <= 4) return [1, 2, 3, 4, 5, 'ellipsis', totalPages];
  if (page >= totalPages - 3)
    return [
      1,
      'ellipsis',
      totalPages - 4,
      totalPages - 3,
      totalPages - 2,
      totalPages - 1,
      totalPages,
    ];
  return [1, 'ellipsis', page - 1, page, page + 1, 'ellipsis', totalPages];
}
