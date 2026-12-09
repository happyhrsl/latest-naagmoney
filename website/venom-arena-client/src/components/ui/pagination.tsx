'use client';

import { useState, useEffect } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/**
 * Reusable Gmail-style pagination component.
 *
 * Features:
 * - Prev / Next arrow buttons (disabled at boundaries)
 * - "Page X of Y" indicator
 * - Jump-to-page input (type any page number, press Enter or click Go)
 * - Page size selector (25/50/100/250 per page)
 * - "Showing X–Y of Z" item range
 *
 * Usage:
 * <Pagination
 *   page={page}
 *   pageSize={pageSize}
 *   total={total}
 *   onPageChange={setPage}
 *   onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
 * />
 */
interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
  pageSizeOptions?: number[];
  className?: string;
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = [25, 50, 100, 250],
  className = '',
}: PaginationProps) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startItem = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, total);

  // Local input state so the user can type freely before committing
  const [pageInput, setPageInput] = useState(String(safePage));
  useEffect(() => {
    setPageInput(String(safePage));
  }, [safePage]);

  function commitPageInput() {
    const n = parseInt(pageInput, 10);
    if (Number.isFinite(n) && n >= 1 && n <= totalPages) {
      onPageChange(n);
    } else {
      // Reset to current page on invalid input
      setPageInput(String(safePage));
    }
  }

  return (
    <div className={`flex flex-wrap items-center gap-3 justify-between px-4 py-2.5 border-t border-slate-800/60 bg-slate-950/40 ${className}`}>
      {/* Left: item range + page size selector */}
      <div className="flex items-center gap-3 text-[10px] lg:text-[11px] text-slate-400">
        <span className="font-mono whitespace-nowrap">
          {total === 0 ? 'No items' : `Showing ${startItem.toLocaleString()}–${endItem.toLocaleString()} of ${total.toLocaleString()}`}
        </span>
        <span className="text-slate-700">|</span>
        <label className="flex items-center gap-1.5 whitespace-nowrap">
          <span className="font-bold uppercase tracking-wider text-slate-500">Per page</span>
          <select
            value={pageSize}
            onChange={(e) => onPageSizeChange(Number(e.target.value))}
            className="bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] lg:text-[11px] text-white focus:outline-none focus:border-emerald-500/50 cursor-pointer"
          >
            {pageSizeOptions.map((opt) => (
              <option key={opt} value={opt}>{opt}</option>
            ))}
          </select>
        </label>
      </div>

      {/* Right: prev / page input / next */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => onPageChange(safePage - 1)}
          disabled={safePage <= 1}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[10px] lg:text-[11px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition"
          aria-label="Previous page"
        >
          <ChevronLeft className="w-3 h-3" />
          <span className="hidden sm:inline">Prev</span>
        </button>

        <span className="text-[10px] lg:text-[11px] text-slate-400 whitespace-nowrap flex items-center gap-1.5">
          <span className="font-bold uppercase tracking-wider text-slate-500">Page</span>
          <input
            type="text"
            value={pageInput}
            onChange={(e) => setPageInput(e.target.value.replace(/[^0-9]/g, ''))}
            onBlur={commitPageInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.currentTarget.blur();
              }
            }}
            className="w-10 bg-slate-900 border border-slate-700 rounded px-1.5 py-0.5 text-[10px] lg:text-[11px] text-white text-center font-mono focus:outline-none focus:border-emerald-500/50"
            aria-label="Jump to page"
          />
          <span className="font-bold uppercase tracking-wider text-slate-500">of</span>
          <span className="font-mono text-white">{totalPages.toLocaleString()}</span>
        </span>

        <button
          type="button"
          onClick={() => onPageChange(safePage + 1)}
          disabled={safePage >= totalPages}
          className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-slate-700 text-[10px] lg:text-[11px] font-bold text-slate-300 hover:bg-slate-800 hover:text-white disabled:opacity-30 disabled:cursor-not-allowed disabled:hover:bg-transparent transition"
          aria-label="Next page"
        >
          <span className="hidden sm:inline">Next</span>
          <ChevronRight className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
}
