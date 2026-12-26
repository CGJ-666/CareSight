import { ChevronLeft, ChevronRight } from 'lucide-react';

export const PAGE_SIZES = [10, 20] as const;
export type PageSize = (typeof PAGE_SIZES)[number];

export function Pagination({
  total,
  page,
  pageSize,
  onPageChange,
  onPageSizeChange,
  itemLabel = '条',
}: {
  total: number;
  page: number;
  pageSize: PageSize;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: PageSize) => void;
  itemLabel?: string;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const current = Math.min(Math.max(1, page), totalPages);
  const pages = Array.from({ length: totalPages }, (_, index) => index + 1);

  return (
    <nav className="pagination" aria-label="分页">
      <div className="pagination__info">
        <span>
          共 <strong>{total}</strong> {itemLabel}
        </span>
        <label className="pagination__size">
          <span>每页</span>
          <select
            className="pagination__select"
            value={pageSize}
            aria-label="每页展示条数"
            onChange={(event) => onPageSizeChange(Number(event.target.value) as PageSize)}
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
          <span>条</span>
        </label>
      </div>

      <div className="pagination__controls">
        <button
          type="button"
          className="pagination__btn"
          disabled={current <= 1}
          onClick={() => onPageChange(current - 1)}
          aria-label="上一页"
        >
          <ChevronLeft size={15} aria-hidden="true" />
        </button>
        {pages.map((number) => (
          <button
            key={number}
            type="button"
            className={`pagination__page ${number === current ? 'is-active' : ''}`}
            aria-current={number === current ? 'page' : undefined}
            aria-label={`第 ${number} 页`}
            onClick={() => onPageChange(number)}
          >
            {number}
          </button>
        ))}
        <button
          type="button"
          className="pagination__btn"
          disabled={current >= totalPages}
          onClick={() => onPageChange(current + 1)}
          aria-label="下一页"
        >
          <ChevronRight size={15} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
