'use client';

import { Flame, Sparkles, X, Users } from 'lucide-react';

/**
 * ArenaChoiceModal — Dynamic Arena Scaling UI.
 *
 * Shown when the player tries to join an arena that's in the buffer zone
 * (450+ real players). Gives the player a choice:
 *   1. "Join Active Crowded Arena (High Intensity)" — proceed with the
 *      current arena (450-500 players, maximum chaos, high reward density).
 *   2. "Join Fresh New Arena Table" — redirect to the least-crowded
 *      regional server of the same tier (more room to grow, easier start).
 *
 * The server-side methods (isInBufferZone(), shouldScaleArena(),
 * aliveRealCount()) on the Arena class in game-server/index.ts are the
 * foundation. The client uses the /api/arena-stats endpoint (which proxies
 * the game server's /stats) to check the real player count BEFORE showing
 * this modal.
 */

interface ArenaChoiceModalProps {
  arenaName: string;
  playerCount: number;
  maxPlayers: number;
  freshRegionName: string;
  freshPlayerCount: number;
  onChooseCrowded: () => void;
  onChooseFresh: () => void;
  onClose: () => void;
}

export function ArenaChoiceModal({
  arenaName,
  playerCount,
  maxPlayers,
  freshRegionName,
  freshPlayerCount,
  onChooseCrowded,
  onChooseFresh,
  onClose,
}: ArenaChoiceModalProps) {
  return (
    <div
      className="fixed inset-0 z-[9999] flex items-center justify-center bg-black/80 backdrop-blur-sm px-4"
      onClick={onClose}
    >
      <div
        className="relative w-[360px] max-w-[92vw] bg-[#111118] border border-amber-500/20 rounded-2xl p-5 shadow-2xl shadow-amber-500/5"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Close */}
        <button
          onClick={onClose}
          className="absolute top-3 right-3 text-white/30 hover:text-white/70 transition-colors"
          aria-label="Close"
        >
          <X className="w-4 h-4" />
        </button>

        {/* Title */}
        <div className="flex items-center gap-2 mb-1">
          <Users className="w-4 h-4 text-amber-400" />
          <h2 className="text-sm font-bold text-amber-400 tracking-wide">ARENA BUFFER ZONE</h2>
        </div>
        <p className="text-[11px] text-slate-400 mb-5 leading-relaxed">
          <span className="text-amber-400/80 font-semibold">{arenaName}</span> has{' '}
          <span className="font-bold text-amber-400">{playerCount.toLocaleString()}</span> real
          players — it&apos;s in the high-intensity buffer zone ({playerCount}/{maxPlayers}).
          Choose your experience:
        </p>

        {/* Choice 1: Crowded */}
        <button
          onClick={onChooseCrowded}
          className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 hover:bg-amber-500/20 hover:border-amber-500/50 transition-all text-left mb-2.5 group"
        >
          <div className="w-10 h-10 rounded-full bg-amber-500/15 flex items-center justify-center shrink-0 group-hover:bg-amber-500/25 transition-colors">
            <Flame className="w-5 h-5 text-amber-400" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-amber-400">Join Active Crowded Arena</div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              High intensity · {playerCount.toLocaleString()}/{maxPlayers} players · maximum chaos ·
              high reward density
            </div>
          </div>
        </button>

        {/* Choice 2: Fresh */}
        <button
          onClick={onChooseFresh}
          className="w-full flex items-center gap-3 p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 hover:border-emerald-500/50 transition-all text-left group"
        >
          <div className="w-10 h-10 rounded-full bg-emerald-500/15 flex items-center justify-center shrink-0 group-hover:bg-emerald-500/25 transition-colors">
            <Sparkles className="w-5 h-5 text-emerald-400" />
          </div>
          <div className="flex-1 min-w-0">
            <div className="text-sm font-bold text-emerald-400">Join Fresh New Arena Table</div>
            <div className="text-[10px] text-slate-400 mt-0.5">
              Less crowded · {freshRegionName} server · {freshPlayerCount.toLocaleString()} players ·
              more room to grow · easier start
            </div>
          </div>
        </button>

        {/* Footer */}
        <p className="text-[10px] text-slate-500 mt-4 text-center">
          New arena tables spawn automatically at 450 real players. Player 501 is rejected with
          &quot;Arena is full&quot;.
        </p>
      </div>
    </div>
  );
}
