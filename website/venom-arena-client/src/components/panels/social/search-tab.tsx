'use client';

import { Search, Loader2, ArrowUpDown, Check, Clock, UserPlus, ExternalLink } from 'lucide-react';
import { countryFlag } from '@/lib/game-config';
import type { SearchPlayer, CountryOption } from './_types';
import { Pagination } from '@/components/ui/pagination';

interface SearchTabProps {
  searchQuery: string;
  searchCountry: string;
  countries: CountryOption[];
  searchResults: SearchPlayer[];
  searchTotal: number;
  searchLoading: boolean;
  playerUserTag: string;
  onSearchQueryChange: (v: string) => void;
  onSearchCountryChange: (v: string) => void;
  onSendFriend: (p: SearchPlayer) => void;
  onInspect: (tag: string, name: string, country: string, level: number, chips: number, clanTag: string | null) => void;
  onLoadMore: () => void;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  onPageSizeChange: (size: number) => void;
}

export function SearchTab({
  searchQuery, searchCountry, countries, searchResults, searchTotal,
  searchLoading, playerUserTag,
  onSearchQueryChange, onSearchCountryChange, onSendFriend, onInspect, onLoadMore,
  page, pageSize, onPageChange, onPageSizeChange,
}: SearchTabProps) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]">
          <Search className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => onSearchQueryChange(e.target.value)}
            placeholder="Search by Name or Tag..."
            className="w-full bg-white dark:bg-slate-950 border border-amber-500/40 dark:border-slate-800 rounded-xl pl-9 pr-3 py-2 text-xs text-slate-950 dark:text-white placeholder:text-slate-500 focus:outline-none focus:border-amber-500 shadow-sm"
          />
        </div>
        <select
          value={searchCountry}
          onChange={(e) => onSearchCountryChange(e.target.value)}
          className="bg-white dark:bg-slate-950 border border-amber-500/40 dark:border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-950 dark:text-white font-mono focus:outline-none focus:border-amber-500 shadow-sm"
        >
          <option value="ALL">🌐 All Countries</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>{countryFlag(c.code)} {c.name} ({c.count})</option>
          ))}
        </select>
      </div>

      <div className="rounded-2xl border border-amber-500/30 dark:border-slate-800/60 bg-white dark:bg-slate-950/80 overflow-hidden shadow-sm">
        {searchLoading && searchResults.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-12 text-sm text-slate-700 dark:text-slate-400 font-bold">
            <Loader2 className="w-4 h-4 animate-spin text-amber-600" /> Searching players…
          </div>
        ) : (
          <ol className="divide-y divide-amber-100 dark:divide-slate-900 max-h-[55vh] overflow-y-auto va-scroll">
            {searchResults.length === 0 ? (
              <li className="p-6 text-center text-xs text-slate-700 dark:text-slate-500 font-medium">
                {searchQuery.trim() || searchCountry !== 'ALL' ? 'No players match your search.' : 'Type a name or tag to search players.'}
              </li>
            ) : (
              searchResults.map((p) => {
                const isSelf = p.userTag === playerUserTag;
                const rel = p.relation || 'none';
                return (
                  <li key={p.userTag} className="px-4 py-3 text-sm flex items-center justify-between gap-3 hover:bg-amber-50/60 dark:hover:bg-slate-900/40 transition-colors">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-lg flex items-center justify-center text-base shrink-0 bg-amber-100/50 dark:bg-slate-800/60 border border-amber-300/60 dark:border-slate-700/60" aria-hidden>
                        {countryFlag(p.country)}
                      </div>
                      <div className="min-w-0">
                        <div className="font-bold text-slate-950 dark:text-white truncate flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={(e) => { e.stopPropagation(); onInspect(p.userTag, p.name, p.country, p.level, p.bankedChips, p.clanTag); }}
                            className="hover:text-amber-600 dark:hover:text-gold transition-colors flex items-center gap-1"
                            title="Inspect profile"
                          >
                            {p.name}
                            <ExternalLink className="w-2.5 h-2.5 text-slate-500 hover:text-amber-600 dark:hover:text-gold" />
                          </button>
                          {p.online && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />}
                          <span className="text-[10px] font-mono text-slate-600 dark:text-slate-400 font-semibold">#{p.userTag}</span>
                          {p.clanTag && <span className="text-[9px] font-bold text-amber-800 dark:text-bronze bg-amber-100 dark:bg-bronze/10 border border-amber-300 dark:border-bronze/30 px-1.5 py-0 rounded-full">[{p.clanTag}]</span>}
                        </div>
                        <div className="text-[10px] font-mono font-bold text-slate-700 dark:text-slate-400">
                          🪙 {(p.bankedChips / 1000).toFixed(1)}k · Lvl {p.level}
                        </div>
                      </div>
                    </div>
                    {isSelf ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-800 dark:text-slate-400 bg-slate-200 dark:bg-slate-800 px-2 py-1 rounded-full">You</span>
                    ) : rel === 'friend' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 dark:text-emerald-400 bg-emerald-100 dark:bg-emerald-500/10 border border-emerald-300 dark:border-emerald-500/30 px-2 py-1 rounded-full">
                        <Check className="w-3 h-3 text-emerald-700 dark:text-emerald-400" /> Connected
                      </span>
                    ) : rel === 'pending_sent' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-900 dark:text-amber-400 bg-amber-100 dark:bg-amber-500/10 border border-amber-300 dark:border-amber-500/30 px-2 py-1 rounded-full">
                        <Clock className="w-3 h-3 text-amber-700 dark:text-amber-400" /> Sent
                      </span>
                    ) : rel === 'pending_received' ? (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-900 dark:text-info bg-sky-100 dark:bg-info/10 border border-sky-300 dark:border-info/30 px-2 py-1 rounded-full">
                        <UserPlus className="w-3 h-3 text-sky-700 dark:text-info" /> Accept
                      </span>
                    ) : (
                      <button type="button" onClick={() => onSendFriend(p)} className="px-3 py-1.5 rounded-lg text-[10px] font-bold bg-amber-500 hover:bg-amber-600 text-slate-950 dark:bg-bronze/20 dark:border-bronze/40 dark:text-bronze border border-amber-600/40 transition flex items-center gap-1 shadow-sm">
                        <UserPlus className="w-3 h-3 stroke-[2.5]" /> Connect
                      </button>
                    )}
                  </li>
                );
              })
            )}
          </ol>
        )}
        <Pagination
          page={page}
          pageSize={pageSize}
          total={searchTotal}
          onPageChange={onPageChange}
          onPageSizeChange={onPageSizeChange}
        />
      </div>
    </div>
  );
}
