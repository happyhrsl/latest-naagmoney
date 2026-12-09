'use client';

import { Shield, Search, Plus, Award, Loader2, Check } from 'lucide-react';
import { MicroLabel, PanelSkeleton } from '../_panel-primitives';
import type { ClanInfo, Tab } from './_types';
import { EMBLEM_OPTIONS } from './_types';
import { HowSyndicatesWork } from './clan-how-it-works';

interface ClanBrowseProps {
  tab: Tab;
  clans: ClanInfo[];
  clansLoading: boolean;
  filteredClans: ClanInfo[];
  search: string;
  playerClanTag: string | null;
  myJoinRequestTags: string[];
  actionBusy: string;
  formState: { name: string; tag: string; motto: string; emblem: string; description: string };
  formBusy: boolean;
  onSearchChange: (v: string) => void;
  onSetTab: (tab: Tab) => void;
  onJoinClan: (tag: string, name: string) => void;
  onCancelJoinRequest: (clanTag: string, clanName: string) => void;
  onFormStateChange: (updater: (f: { name: string; tag: string; motto: string; emblem: string; description: string }) => { name: string; tag: string; motto: string; emblem: string; description: string }) => void;
  onFormSubmit: () => void;
}

export function ClanBrowse({
  tab, clans, clansLoading, filteredClans, search,
  playerClanTag, myJoinRequestTags, actionBusy, formState, formBusy,
  onSearchChange, onSetTab, onJoinClan, onCancelJoinRequest, onFormStateChange, onFormSubmit,
}: ClanBrowseProps) {
  if (tab === 'browse') {
    return (
      <div className="space-y-3 sm:space-y-4">
        {/* T50: explain the join flow before users tap anything */}
        <HowSyndicatesWork />
        <div className="relative">
          <Search className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3 text-slate-500 absolute left-2.5 sm:left-3 top-1/2 -translate-y-1/2" />
          <input type="text" value={search} onChange={(e) => onSearchChange(e.target.value)} placeholder="Search clans by name or tag..." className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 sm:pl-9 lg:pl-8 pr-2.5 sm:pr-3 lg:pr-1.5 py-1.5 sm:py-2 lg:py-1 text-[11px] sm:text-xs lg:text-[11px] text-white placeholder:text-slate-600 focus:outline-none focus:border-gold/50" />
        </div>
        {clansLoading ? <PanelSkeleton count={6} height="h-52" /> : (
          <>
            {clans.length === 0 ? (
              <div className="p-5 sm:p-8 lg:p-3 rounded-2xl border border-slate-800 bg-slate-950/60 text-center max-w-md mx-auto">
                <Shield className="w-8 h-8 sm:w-12 sm:h-12 lg:w-5 lg:h-5 text-slate-600 mx-auto mb-3 lg:mb-0.5" /><h3 className="text-sm sm:text-base font-bold text-white">No Clans Found</h3>
                <p className="text-[11px] sm:text-xs text-slate-400 mt-2 mb-4">No syndicates yet. Be the first!</p>
                <button type="button" onClick={() => onSetTab('form')} className="px-2.5 py-1.5 sm:px-3 sm:py-2 rounded-lg bg-primary hover:bg-gold-bright text-primary-foreground text-[11px] sm:text-xs font-bold transition">Form the First Syndicate</button>
              </div>
            ) : filteredClans.length === 0 ? (
              <div className="p-5 sm:p-8 lg:p-3 rounded-2xl border border-slate-800 bg-slate-950/60 text-center max-w-md mx-auto">
                <Search className="w-8 h-8 sm:w-12 sm:h-12 lg:w-5 lg:h-5 text-slate-600 mx-auto mb-3 lg:mb-0.5" /><h3 className="text-sm sm:text-base font-bold text-white">No Matches</h3>
                <p className="text-[11px] sm:text-xs text-slate-400 mt-2 mb-4">No syndicate matches &quot;{search}&quot;. Try another name or tag.</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 sm:gap-4 lg:gap-1">
                {filteredClans.map((clan) => {
                  const isJoined = playerClanTag === clan.tag;
                  const isFull = clan.memberCount >= (clan.maxMembers || 30);
                  const isRequested = myJoinRequestTags.includes(clan.tag);
                  const joinDisabled = isJoined || isFull || (!!playerClanTag && !isJoined) || actionBusy === `join-${clan.tag}`;
                  return (
                    <div key={clan.tag} className={`p-2.5 sm:p-4 lg:p-1.5 rounded-2xl border bg-slate-950/70 shadow-md flex flex-col gap-2 sm:gap-3 lg:gap-1 ${isRequested ? 'border-amber-500/40' : 'border-slate-800'}`}>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2 sm:gap-2.5 lg:gap-1 min-w-0">
                          <span className="text-xl sm:text-3xl lg:text-[11px]" aria-hidden>{clan.emblem}</span>
                          <div className="min-w-0">
                            <h4 className="text-xs sm:text-sm lg:text-[11px] font-bold text-white">{clan.name}</h4>
                            <span className="text-[10px] lg:text-[11px] font-mono text-bronze bg-bronze/10 border border-bronze/30 px-1.5 lg:px-1 py-0.5 rounded">[{clan.tag}]</span>
                          </div>
                        </div>
                        {isRequested && <span className="text-[9px] lg:text-[11px] font-bold px-1.5 py-0.5 rounded-full border bg-amber-500/10 border-amber-500/40 text-amber-300 shrink-0">REQUESTED</span>}
                      </div>
                      {clan.description && <p className="text-[11px] text-slate-400 italic">&quot;{clan.description}&quot;</p>}
                      <div className="grid grid-cols-3 gap-1.5 sm:gap-2 lg:gap-0.5 text-[10px] font-mono">
                        <div className="p-1.5 sm:p-2 lg:p-1 bg-slate-900/60 rounded border border-slate-800 text-center"><MicroLabel>LEVEL</MicroLabel><div className="text-amber-400 mt-0.5">{clan.level}</div></div>
                        <div className="p-1.5 sm:p-2 lg:p-1 bg-slate-900/60 rounded border border-slate-800 text-center"><MicroLabel>MEMBERS</MicroLabel><div className="text-white mt-0.5">{clan.memberCount}/{clan.maxMembers || 30}</div></div>
                        <div className="p-1.5 sm:p-2 lg:p-1 bg-slate-900/60 rounded border border-slate-800 text-center"><MicroLabel>TREASURY</MicroLabel><div className="text-emerald-400 mt-0.5">{clan.bankedChips >= 1_000_000 ? `${(clan.bankedChips / 1_000_000).toFixed(1)}M` : clan.bankedChips.toLocaleString()}</div></div>
                      </div>
                      {isJoined ? (
                        <button type="button" disabled className="w-full py-1.5 sm:py-2 lg:py-1 rounded-lg text-[11px] sm:text-xs lg:text-[11px] font-bold bg-slate-900 text-slate-500 border border-slate-800 cursor-default flex items-center justify-center gap-1.5">
                          Already a Member
                        </button>
                      ) : isFull && !isRequested ? (
                        <button type="button" disabled className="w-full py-1.5 sm:py-2 lg:py-1 rounded-lg text-[11px] sm:text-xs lg:text-[11px] font-bold bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed flex items-center justify-center gap-1.5">
                          Clan Full
                        </button>
                      ) : isRequested ? (
                        <button type="button" title="Click to cancel your join request" onClick={() => onCancelJoinRequest(clan.tag, clan.name)} disabled={actionBusy === `join-${clan.tag}`} className="w-full py-1.5 sm:py-2 lg:py-1 rounded-lg text-[11px] sm:text-xs lg:text-[11px] font-bold transition flex items-center justify-center gap-1.5 bg-amber-500/10 hover:bg-rose-500/10 text-amber-300 hover:text-rose-300 border border-amber-500/40 hover:border-rose-500/40 disabled:opacity-50">
                          {actionBusy === `join-${clan.tag}` ? <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3 animate-spin" /> : <Check className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3" />} Requested — Tap to Cancel
                        </button>
                      ) : (
                        <button type="button" title="The Leader or Co-Leader must approve your request" onClick={() => onJoinClan(clan.tag, clan.name)} disabled={joinDisabled} className={`w-full py-1.5 sm:py-2 lg:py-1 rounded-lg text-[11px] sm:text-xs lg:text-[11px] font-bold transition flex items-center justify-center gap-1.5 ${joinDisabled ? 'bg-slate-900 text-slate-500 border border-slate-800 cursor-not-allowed' : 'bg-primary hover:bg-gold-bright text-primary-foreground'}`}>
                          {actionBusy === `join-${clan.tag}` ? <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3 animate-spin" /> : null}Request to Join
                        </button>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  // tab === 'form'
  return (
    <div className="max-w-xl mx-auto p-3 sm:p-5 lg:p-2 rounded-2xl border border-slate-800 bg-slate-950/60 shadow-md">
      <h3 className="text-sm sm:text-base lg:text-[11px] font-black text-white flex items-center gap-2 mb-3 sm:mb-4 lg:mb-1"><Plus className="w-4 h-4 sm:w-5 sm:h-5 lg:w-3 lg:h-3 text-info" /> Form a New Viper Syndicate Clan</h3>
      <div className="space-y-3">
        <div><label className="text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500 block mb-1 lg:mb-0">Syndicate Name</label><input type="text" value={formState.name} onChange={(e) => onFormStateChange((f) => ({ ...f, name: e.target.value }))} placeholder="e.g. Omega Extractions" className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 sm:px-3 lg:px-1.5 py-1.5 sm:py-2 lg:py-0.5 text-[11px] sm:text-xs lg:text-[11px] text-white focus:outline-none focus:border-gold/50" /></div>
        <div><label className="text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500 block mb-1 lg:mb-0">Clan Tag (3-5 Chars)</label><input type="text" value={formState.tag} onChange={(e) => onFormStateChange((f) => ({ ...f, tag: e.target.value.toUpperCase() }))} placeholder="e.g. OMG" maxLength={5} className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 sm:px-3 lg:px-1.5 py-1.5 sm:py-2 lg:py-0.5 text-[11px] sm:text-xs lg:text-[11px] text-white font-mono focus:outline-none focus:border-gold/50" /></div>
        <div><label className="text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500 block mb-1 lg:mb-0">Description</label><input type="text" value={formState.motto} onChange={(e) => onFormStateChange((f) => ({ ...f, motto: e.target.value }))} placeholder="e.g. Extraction above all else." className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 sm:px-3 lg:px-1.5 py-1.5 sm:py-2 lg:py-0.5 text-[11px] sm:text-xs lg:text-[11px] text-white focus:outline-none focus:border-gold/50" /></div>
        <div><label className="text-[10px] lg:text-[11px] font-mono uppercase tracking-widest text-slate-500 block mb-1 lg:mb-0">Emblem Logo</label><select value={formState.emblem} onChange={(e) => onFormStateChange((f) => ({ ...f, emblem: e.target.value }))} className="w-full bg-slate-950 border border-slate-800 rounded-lg px-2.5 sm:px-3 lg:px-1.5 py-1.5 sm:py-2 lg:py-0.5 text-[11px] sm:text-xs lg:text-[11px] text-white focus:outline-none focus:border-gold/50">{EMBLEM_OPTIONS.map((o) => (<option key={o.value} value={o.value}>{o.label}</option>))}</select></div>
        <div className="pt-3 lg:pt-1 border-t border-slate-800 flex items-center justify-between">
          <div className="text-[11px] font-mono">Formation: <span className="text-emerald-300 font-bold">Free</span></div>
          <button type="button" onClick={() => onFormSubmit()} disabled={formBusy} className="px-3 sm:px-4 lg:px-2 py-2 sm:py-2.5 lg:py-1 rounded-lg bg-primary hover:bg-gold-bright text-primary-foreground text-[11px] sm:text-xs lg:text-[11px] font-bold transition flex items-center gap-1.5 disabled:opacity-50">
            {formBusy ? <Loader2 className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3 animate-spin" /> : <Award className="w-3 h-3 sm:w-3.5 sm:h-3.5 lg:w-3 lg:h-3" />} Form Syndicate
          </button>
        </div>
      </div>
    </div>
  );
}
