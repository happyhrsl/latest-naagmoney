'use client';

import { Loader2, RefreshCw } from 'lucide-react';
import { fmtChipsIndian as fmtChips } from '@/lib/format-chips';

interface HistoryEntry {
  id: string;
  type: string;
  reward: number;
  detail: string;
  createdAt: string;
}

interface HistoryTabProps {
  history: HistoryEntry[];
  historyLoading: boolean;
  /** P2-FETCH-ERRORS: surface fetch failures so an empty list is
   *  distinguishable from a failed fetch. */
  historyError?: string | null;
  onRetryHistory?: () => void;
}

export function HistoryTab({ history, historyLoading, historyError, onRetryHistory }: HistoryTabProps) {
  return (
    <div className="space-y-3 sm:space-y-4 lg:space-y-1">
      <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 sm:p-4 lg:p-1 text-[11px] text-slate-300 leading-relaxed">
        <strong>LAST 7 DAYS</strong><br />
        All your rewards from the past week — daily, hourly, streak milestones, promos, and video ads.
      </div>

      {/* P2-FETCH-ERRORS: inline error banner — only this tab is affected,
          the rest of the panel (daily streak, etc.) keeps working. */}
      {historyError && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-800/60 bg-slate-950/60 px-3 py-2">
          <span className="text-xs text-slate-500">{historyError}</span>
          <button
            type="button"
            onClick={onRetryHistory}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border border-slate-700 bg-slate-900 hover:border-slate-500/60 hover:text-slate-300 text-slate-400 text-[11px] font-bold transition"
          >
            <RefreshCw className="w-3 h-3" /> Retry
          </button>
        </div>
      )}

      {historyLoading ? (
        <div className="flex items-center justify-center py-8 sm:py-12"><Loader2 className="w-6 h-6 text-slate-500 animate-spin" /></div>
      ) : history.length === 0 ? (
        <div className="text-center py-8 sm:py-12 text-xs text-slate-500">No claim history in the last 7 days. Start claiming daily rewards!</div>
      ) : (
        <div className="rounded-2xl border border-slate-800/60 bg-slate-950/80 overflow-hidden">
          <div className="grid grid-cols-12 gap-2 px-2.5 py-2 sm:px-4 sm:py-2.5 lg:px-1.5 lg:py-1 border-b border-slate-800 bg-slate-950 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
            <div className="col-span-1">#</div>
            <div className="col-span-3">Type</div>
            <div className="col-span-4">Detail</div>
            <div className="col-span-2 text-right">Reward</div>
            <div className="col-span-2 text-right">Date</div>
          </div>
          <ol className="divide-y divide-slate-900 max-h-96 lg:max-h-48 overflow-y-auto va-scroll">
            {history.map((e, i) => {
              const typeIcon = e.type === 'daily' ? '📅' : e.type === 'hourly' ? '⏰' : e.type === 'streak_milestone' ? '🏆' : e.type === 'promo' ? '🎟️' : '📺';
              return (
                <li key={e.id} className="grid grid-cols-12 gap-2 items-center px-4 py-2.5 text-xs sm:text-sm lg:px-1.5 lg:py-1 lg:text-[11px] hover:bg-slate-900/40 transition-colors">
                  <div className="col-span-1 text-slate-500 font-mono text-xs lg:text-[11px]">{i + 1}</div>
                  <div className="col-span-3 flex items-center gap-1.5">
                    <span>{typeIcon}</span>
                    <span className="text-[11px] font-bold uppercase text-slate-300">{e.type.replace('_', ' ')}</span>
                  </div>
                  <div className="col-span-4 text-xs lg:text-[11px] text-slate-400">{e.detail}</div>
                  <div className="col-span-2 text-right font-mono font-bold text-emerald-400 text-xs lg:text-[11px]">+{fmtChips(e.reward)}c</div>
                  <div className="col-span-2 text-right text-[11px] font-mono text-slate-500">
                    {new Date(e.createdAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })}
                  </div>
                </li>
              );
            })}
          </ol>
        </div>
      )}
    </div>
  );
}
