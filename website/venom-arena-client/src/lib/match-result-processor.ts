// ============================================================================
// GAME-02: shared match-result processor.
//
// Extracted from POST /api/match/result so both the live processing route and
// the reaper endpoint can run the SAME chip-credit transaction. The route
// keeps the timestamp-freshness + in-memory dedupe checks (defense in depth);
// the reaper bypasses those (pending rows may legitimately be older than the
// 5-min timestamp window by the time a sweep picks them up — but the content
// signature is the idempotency key, so a replay can never double-credit).
//
// contract:
//   processMatchResult(payload) → { ok: true, result } | { ok: false, error, status? }
//   computeMatchResultSignature(payload) → string
// ============================================================================

import { db } from '@/lib/db';
import { toProfile } from '@/lib/player-helpers';
import {
  getArenaById,
  levelFromXp,
  MILESTONE_TIERS,
  HALL_OF_FAME_TIERS,
  PASS_TIER_XP,
  PASS_DAILY_XP_CAP,
  PASS_XP_MULTIPLIER,
  REFERRAL_REWARD,
  REFERRAL_MATCH_THRESHOLD,
  championshipYear,
} from '@/lib/game-config';
import { utcToday, utcMonday } from '@/lib/date-utils';
import { isImpressiveMatch, publishMatchCard } from '@/lib/clips';
import type { PlayerProfile } from '@/lib/types';

const TRACKABLE_TIERS = ['bronze', 'silver', 'gold', 'platinum', 'diamond', 'omega'] as const;

// Thrown inside the credit transaction when the pending row was already
// claimed by another path — caught to return a benign duplicate outcome.
class AlreadyProcessedError extends Error {
  constructor() { super('pending row already processed'); this.name = 'AlreadyProcessedError'; }
}

// Map PlayerMilestone tier IDs -> HallOfFameEntry milestoneTierId
const MILESTONE_TO_HOF_TIER: Record<string, string> = {
  bronze:   't-1lakh',
  silver:   't-5lakh',
  gold:     't-10lakh',
  platinum: 't-25lakh',
  diamond:  't-50lakh',
  omega:    't-1crore',
};

// ---------------------------------------------------------------------------
// Match-result payload — the body shape the game server POSTs to
// /api/match/result. The `pending` route stores this verbatim as JSON.
// ---------------------------------------------------------------------------
export interface MatchResultPayload {
  userTag: string;
  arenaId: string;
  outcome: 'extract' | 'death';
  carriedChips: number;
  kills: number;
  durationSeconds: number;
  score?: number;
  bankedAmount?: number;
  starsCollected?: number;
  killerTag?: string;
  killerIsBot?: boolean;
  killerName?: string;
  ticketJoin?: boolean;
  timestamp?: number;
  matchId?: string;
  // pendingId is forwarded by the game server when a pending row was created
  // — the route uses it to locate + mark-done the matching PendingMatchResult.
  pendingId?: string;
}

interface ProcessedResult {
  profile: PlayerProfile;
  chipsEarned: number;
  chipsLost: number;
  // commission = what the server already deducted: carriedChips - bankedAmount
  commission: number;
  xpGained: number;
  newLevel: number;
  newBankedChips: number;
  passXpGained: number;
  newPassTier: number;
}

type ProcessMatchResultOutcome =
  | { ok: true; result: ProcessedResult }
  | { ok: false; error: string; status?: number; duplicate?: boolean };

// ---------------------------------------------------------------------------
// Content signature — identical to the computation previously inline in
// /api/match/result/route.ts. Extracts mint chips on extracts; deaths include
// the timestamp so two legitimately identical deaths within 10 min both count.
// Used by both /api/match/result/pending (for the unique key) and /api/match/
// result (for the in-memory dedupe set).
// ---------------------------------------------------------------------------
export function computeMatchResultSignature(payload: MatchResultPayload): string {
  const { userTag, outcome, carriedChips, kills, durationSeconds, score = 0, starsCollected = 0, bankedAmount = 0, timestamp = 0 } = payload;
  const contentKey = `${userTag}|${outcome}|${carriedChips}|${kills}|${durationSeconds}|${score}|${starsCollected}`;
  // Include timestamp for BOTH outcomes so repeated extracts with identical
  // stats (same player, same chips, same score) are not deduplicated. Each
  // join charges the Arena Entry, so each extraction must credit independently.
  return `${contentKey}|${bankedAmount}|${timestamp}`;
}

// ---------------------------------------------------------------------------
// Coerce a raw JSON body into a MatchResultPayload. Mirrors the parsing the
// old inline route did (clamps non-negatives, defaults optionals). Throws on
// missing required fields so callers can map to a 400.
// ---------------------------------------------------------------------------
export function parseMatchResultPayload(raw: Record<string, unknown>): MatchResultPayload {
  const userTag = String(raw.userTag || '');
  const arenaId = String(raw.arenaId || '');
  if (!userTag || !arenaId) {
    throw new Error('Missing userTag or arenaId.');
  }
  const outcome = raw.outcome === 'extract' ? 'extract' : 'death';
  const carriedChips = Math.max(0, Math.floor(Number(raw.carriedChips) || 0));
  const kills = Math.max(0, Math.floor(Number(raw.kills) || 0));
  const durationSeconds = Math.max(0, Math.floor(Number(raw.durationSeconds) || 0));
  const score = Math.max(0, Math.floor(Number(raw.score) || 0));
  const bankedAmount = Math.max(0, Math.floor(Number(raw.bankedAmount) || 0));
  const starsCollected = Math.max(0, Math.floor(Number(raw.starsCollected) || 0));
  const killerTag = raw.killerTag ? String(raw.killerTag) : undefined;
  const killerIsBot = raw.killerIsBot === undefined ? undefined : Boolean(raw.killerIsBot);
  const killerName = raw.killerName ? String(raw.killerName).slice(0, 40) : undefined;
  const ticketJoin = raw.ticketJoin === true;
  const timestamp = Number(raw.timestamp) || 0;
  const matchId = raw.matchId ? String(raw.matchId) : undefined;
  const pendingId = raw.pendingId ? String(raw.pendingId) : undefined;

  return {
    userTag,
    arenaId,
    outcome,
    carriedChips,
    kills,
    durationSeconds,
    score,
    bankedAmount,
    starsCollected,
    killerTag,
    killerIsBot,
    killerName,
    ticketJoin,
    timestamp,
    matchId,
    pendingId,
  };
}

// ---------------------------------------------------------------------------
// Challenge progress updater (runs inside the caller's Prisma transaction).
// Kept private to this module — only processMatchResult needs it.
// ---------------------------------------------------------------------------
async function updateChallengeProgress(
  tx: Parameters<Parameters<typeof db.$transaction>[0]>[0],
  playerId: string,
  params: {
    kills: number;
    outcome: 'extract' | 'death';
    carriedChips: number;
    score: number;
    starsCollected: number;
    durationSeconds: number;
  },
) {
  const today = utcToday();
  const monday = utcMonday();

  const activeChallenges = await tx.challenge.findMany({
    where: {
      playerId,
      completed: false,
      OR: [
        { type: 'daily', periodStart: today },
        { type: 'weekly', periodStart: monday },
      ],
    },
  });

  for (const challenge of activeChallenges) {
    let newCurrent = challenge.current;

    switch (challenge.category) {
      case 'kill':
        newCurrent += params.kills;
        break;
      case 'extract':
        if (params.outcome === 'extract') {
          newCurrent = Math.max(newCurrent, params.carriedChips);
        }
        break;
      case 'extract_streak':
        if (params.outcome === 'extract') {
          newCurrent += 1;
        }
        break;
      case 'score':
        if (params.score >= challenge.target) {
          newCurrent = challenge.target;
        }
        break;
      case 'arena_entry':
        newCurrent += 1;
        break;
      case 'star_collect':
        newCurrent += params.starsCollected;
        break;
      case 'survive':
        newCurrent = Math.max(newCurrent, params.durationSeconds);
        break;
    }

    const shouldComplete = newCurrent >= challenge.target;

    await tx.challenge.update({
      where: { id: challenge.id },
      data: {
        current: newCurrent,
        ...(shouldComplete ? { completed: true } : {}),
      },
    });
  }
}

// ---------------------------------------------------------------------------
// Core: process a single match result.
//
// Caller responsibilities:
//   - verifyInternalSecret (caller is always the game server / reaper)
//   - timestamp-freshness check (only the live route — reaper bypasses this)
//   - in-memory dedupe (only the live route — pendingId/DB row is durable)
//
// GAME-02 idempotency (atomic claim): when the payload carries a pendingId,
// the matching PendingMatchResult row is claimed (status pending → done)
// INSIDE the credit transaction. The claim + the chip credit commit or roll
// back together, so the historical "credit committed but mark-done failed →
// next sweep double-credits" window is structurally impossible:
//   - crash/rollback before commit → claim rolls back too → row stays
//     pending → reaper retries (correct)
//   - commit succeeded → row is done → any replay's claim matches 0 rows →
//     the duplicate returns { ok:false, duplicate:true } WITHOUT crediting
// ---------------------------------------------------------------------------
export async function processMatchResult(
  payload: MatchResultPayload,
): Promise<ProcessMatchResultOutcome> {
  const {
    userTag, arenaId, outcome, carriedChips, kills, durationSeconds, score = 0,
    bankedAmount: bankedAmountFromBody = 0, starsCollected = 0,
    killerTag, killerIsBot: bodyKillerIsBot, killerName: bodyKillerName,
    ticketJoin = false,
    matchId,
    pendingId,
  } = payload;

  // Strip region suffix: game server sends "tier-1:SA" but getArenaById
  // expects "tier-1" (the base tier ID without the region).
  const baseArenaId = arenaId.includes(':') ? arenaId.split(':')[0] : arenaId;
  const arena = getArenaById(baseArenaId);
  if (!arena) return { ok: false, error: 'Unknown arena.', status: 400 };

  const player = await db.player.findUnique({ where: { userTag } });
  if (!player) return { ok: false, error: 'Player not found.', status: 404 };

  // Validate bankedAmount <= carriedChips on extract (H-09)
  if (outcome === 'extract' && bankedAmountFromBody > carriedChips) {
    return { ok: false, error: 'bankedAmount cannot exceed carriedChips.', status: 400 };
  }

  const chipsEarned = outcome === 'extract' ? bankedAmountFromBody : 0;
  // Ticket deaths: the carried stake was never paid → nothing was lost.
  const chipsLost = outcome === 'death' && !ticketJoin ? carriedChips : 0;
  // XP formula: floor((score*0.5 + kills*10) * rewardMultiplier)
  // BALANCE FIX 2026-10-28: was score*5 + kills*50 (10x too fast — Level 57
  // in 4 matches, Pass XP cap in 2 matches). Now 10x slower: Level 50 takes
  // ~38 matches, Pass XP cap takes ~12 matches. Long-term progression.
  const xpGained = Math.floor((score * 0.5 + kills * 10) * arena.rewardMultiplier);

  // Pass XP: 50% of match XP, with daily cap
  const rawPassXp = Math.floor(xpGained * PASS_XP_MULTIPLIER);

  let updated;
  let passXpGained = 0;
  let newPassTier = 0;
  let matchEntryId: string | null = null;
  try {
    // PRODUCTION FIX 2026-10-16: increased the transaction timeout from
    // Prisma's default 5s to 30s. The match-settlement transaction runs
    // ~10+ queries (player update, matchSession update, transactionLedger,
    // matchHistory, playerMilestone, hallOfFameEntry, championshipRegistration,
    // referral, clanActivity). When the VPS is in Nuremberg and the DB is in
    // Supabase Tokyo (~250ms round-trip per query), the default 5s timeout
    // was being exceeded → "Transaction already closed" error → chips never
    // credited to the player's wallet. 30s gives comfortable headroom.
    updated = await db.$transaction(async (tx) => {
      // --- Atomic idempotency claim (GAME-02) — see doc comment above -----
      if (pendingId) {
        const claimed = await tx.pendingMatchResult.updateMany({
          where: { id: pendingId, status: 'pending' },
          data: { status: 'done', processedAt: new Date() },
        });
        if (claimed.count !== 1) {
          // The row is no longer pending: the live route (or a concurrent
          // reaper sweep) already claimed + credited this exact result.
          // Crediting again would double-credit — skip entirely.
          throw new AlreadyProcessedError();
        }
      }

      const p = await tx.player.findUnique({ where: { id: player.id } });
      if (!p) throw new Error('player missing');

      const newXp = p.xp + xpGained;
      const newLevel = Math.max(p.level, levelFromXp(newXp));

      const data: Record<string, unknown> = {
        xp: newXp,
        level: newLevel,
        lifetimeKills: { increment: kills },
      };

      // --- Season Pass XP (with daily cap) ---
      const today = new Date().toISOString().slice(0, 10); // YYYY-MM-DD
      const isSameDay = p.passXpDate === today;
      const xpToday = isSameDay ? (p.passXpToday ?? 0) : 0;
      const remaining = PASS_DAILY_XP_CAP - xpToday;
      if (rawPassXp > 0 && remaining > 0) {
        passXpGained = Math.min(rawPassXp, remaining);
        const newPassXp = (p.passXp ?? 0) + passXpGained;
        const newXpToday = xpToday + passXpGained;
        data.passXp = newPassXp;
        data.passXpToday = newXpToday;
        data.passXpDate = today;

        // Calculate new pass tier
        newPassTier = 0;
        for (let i = PASS_TIER_XP.length - 1; i >= 0; i--) {
          if (newPassXp >= PASS_TIER_XP[i]) { newPassTier = i + 1; break; }
        }
      } else {
        // Cap reached or practice mode — compute current tier from existing passXp
        const existingPassXp = p.passXp ?? 0;
        for (let i = PASS_TIER_XP.length - 1; i >= 0; i--) {
          if (existingPassXp >= PASS_TIER_XP[i]) { newPassTier = i + 1; break; }
        }
      }

      if (outcome === 'extract') {
        data.bankedChips = { increment: chipsEarned };
        data.totalEarned = { increment: chipsEarned };
        data.lifetimeExtracts = { increment: 1 };
        if (chipsEarned > p.biggestExtract) data.biggestExtract = chipsEarned;
      } else {
        // Death: chips carried are lost (already paid buyIn at join, no further deduction)
        data.totalLost = { increment: chipsLost };
        data.lifetimeDeaths = { increment: 1 };
      }

      if (kills > p.bestStreak) data.bestStreak = kills;

      const updatedPlayer = await tx.player.update({ where: { id: player.id }, data: data as any });

      // GAME-03: Settle authoritative server-side MatchSession
      if (matchId) {
        await tx.matchSession.updateMany({
          where: { id: matchId, matchState: 'ACTIVE' },
          data: {
            matchState: 'SETTLED',
            settlementType: outcome === 'extract' ? 'NORMAL_EXTRACTION' : 'NORMAL_DEATH',
            carriedChips,
            kills,
            durationSec: durationSeconds,
            settledAt: new Date(),
          },
        });
      } else {
        await tx.matchSession.updateMany({
          where: { userTag, matchState: 'ACTIVE' },
          data: {
            matchState: 'SETTLED',
            settlementType: outcome === 'extract' ? 'NORMAL_EXTRACTION' : 'NORMAL_DEATH',
            carriedChips,
            kills,
            durationSec: durationSeconds,
            settledAt: new Date(),
          },
        });
      }

      // Record in TransactionLedger on extract
      if (outcome === 'extract' && chipsEarned > 0) {
        await tx.transactionLedger.create({
          data: {
            playerId: player.id,
            type: 'PAYOUT',
            amount: chipsEarned,
            balanceAfter: updatedPlayer.bankedChips,
            reason: 'match_settlement',
            referenceId: matchId || null,
            metadata: JSON.stringify({ arenaId, kills, score, carriedChips }),
            // Defense-in-depth: schema-level clock_timestamp() default already
            // fixes the transaction_timestamp bug, but the explicit Date makes
            // the intent obvious + survives any future Prisma default change.
            createdAt: new Date(),
          },
        });
      }

      // --- Challenge progress tracking ---
      await updateChallengeProgress(tx, player.id, {
        kills,
        outcome,
        carriedChips,
        score,
        starsCollected,
        durationSeconds,
      });

      // --- Milestone tracking (first time reaching each tier) + HOF induction ---
      if (outcome === 'extract') {
        const newChips = p.bankedChips + (chipsEarned || 0);
        for (const tierId of TRACKABLE_TIERS) {
          const tier = MILESTONE_TIERS.find(t => t.id === tierId);
          if (tier && newChips >= tier.minChips) {
            const milestoneCreated = await tx.playerMilestone.upsert({
              where: { playerId_tierId: { playerId: player.id, tierId } },
              create: { playerId: player.id, tierId, chipsAtMilestone: newChips },
              update: {},
            });

            // Auto-induct into Hall of Fame on first-time tier achievement
            if (Date.now() - milestoneCreated.createdAt.getTime() < 2000) {
              const hofTierId = MILESTONE_TO_HOF_TIER[tierId];
              if (hofTierId) {
                const hofTier = HALL_OF_FAME_TIERS.find(t => t.id === hofTierId);
                try {
                  const existing = await tx.hallOfFameEntry.findFirst({
                    where: { playerId: player.id, inductionType: 'milestone', milestoneTierId: hofTierId, championshipYear: null },
                  });
                  if (!existing) {
                    await tx.hallOfFameEntry.create({
                      data: {
                        playerId: player.id,
                        inductionType: 'milestone',
                        milestoneTierId: hofTierId,
                        hofBadge: hofTier?.badge ?? tier.badge,
                        title: hofTier?.name ?? tier.name,
                        chipsAtInduction: newChips,
                        // Explicit timestamp — see schema-level fix for the
                        // transaction_timestamp bug rationale.
                        inductedAt: new Date(),
                      },
                    });
                  }
                } catch {
                  // HOF induction is best-effort — don't block match result
                }
              }
            }
          }
        }
      }

      // --- Match History recording ---
      let killerNameCol: string | null = null;
      let killerTagCol: string | null = null;
      let killerIsBotCol: boolean | null = null;
      if (outcome === 'death') {
        if (killerTag && bodyKillerIsBot === false) {
          const killerPlayer = await tx.player.findUnique({
            where: { userTag: killerTag },
            select: { name: true },
          });
          if (killerPlayer) {
            killerNameCol = killerPlayer.name;
            killerTagCol = killerTag;
            killerIsBotCol = false;
          }
        }
        if (killerNameCol === null && bodyKillerName) {
          killerNameCol = bodyKillerName;
          killerTagCol = null;
          killerIsBotCol = true;
        }
      }

      const historyEntry = await tx.matchHistory.create({
        data: {
          playerId: player.id,
          arenaId: baseArenaId,
          arenaName: arena.name,
          isOnline: arena.rewardMultiplier > 0,
          status: outcome === 'extract' ? 'EXTRACTED' : 'COLLIDED',
          chipsEarned,
          chipsLost,
          kills,
          snakeLength: score,
          durationSec: durationSeconds,
          killerName: killerNameCol,
          killerTag: killerTagCol,
          killerIsBot: killerIsBotCol,
          // Explicit createdAt — fixes the bug where @default(now()) inside
          // a db.$transaction returns transaction_timestamp (constant for
          // the entire tx), so multiple rows created in the same tx got
          // identical timestamps. The schema-level clock_timestamp() default
          // fixes this globally; the explicit Date is defense-in-depth.
          createdAt: new Date(),
        },
      });
      matchEntryId = historyEntry.id;

      // --- Auto-register + increment ChampionshipRegistration.gamesPlayed ---
      // All online matches count toward the championship (not just paid arenas).
      // Auto-registration: the row is created on the player's first online match
      // (no manual registration needed). The 10,000/year cap is respected by the
      // updateMany WHERE clause (gamesPlayed < 10000).
      // IST championship year (same calendar as the wallet flip / standings /
      // registration APIs) — the server's local clock must not decide which
      // championship year a match belongs to.
      const currentYear = championshipYear();
      await tx.championshipRegistration.upsert({
        where: { playerId_year: { playerId: player.id, year: currentYear } },
        create: { playerId: player.id, year: currentYear, gamesPlayed: 0 },
        update: {}, // no-op if already registered (the updateMany below increments)
      });
      await tx.championshipRegistration.updateMany({
        where: { playerId: player.id, year: currentYear, gamesPlayed: { lt: 10000 } },
        data: { gamesPlayed: { increment: 1 } },
      });

      // --- Referral progress (paid exactly once — status claim is race-safe) ---
      // ANTI-ABUSE FIX: referral reward only activates if the player has a
      // registered account (email !== null). Guests can play 5 matches but
      // the referral stays 'pending' until they register. This prevents
      // farming unlimited chips via throwaway guest accounts.
      if (arena.rewardMultiplier > 0) {
        const referral = await tx.referral.findUnique({ where: { referredId: player.id } });
        if (referral && referral.status === 'pending') {
          const newMatches = referral.matchesPlayed + 1;
          if (newMatches >= REFERRAL_MATCH_THRESHOLD && p.email) {
            // Player has email (registered) + reached threshold → activate!
            const claimed = await tx.referral.updateMany({
              where: { id: referral.id, status: 'pending' },
              data: { status: 'claimed', matchesPlayed: newMatches, reward: REFERRAL_REWARD },
            });
            if (claimed.count === 1) {
              // Credit the referred player
              const referredPlayer = await tx.player.update({
                where: { id: player.id },
                data: { bankedChips: { increment: REFERRAL_REWARD }, totalEarned: { increment: REFERRAL_REWARD } },
                select: { bankedChips: true },
              });
              // Credit the referrer
              const referrerPlayer = await tx.player.update({
                where: { id: referral.referrerId },
                data: { bankedChips: { increment: REFERRAL_REWARD }, totalEarned: { increment: REFERRAL_REWARD } },
                select: { bankedChips: true },
              });
              // TransactionLedger entries — so both players can see WHERE the
              // chips came from in their wallet history (not just match history).
              await tx.transactionLedger.create({
                data: {
                  playerId: player.id,
                  type: 'REFERRAL_REWARD',
                  amount: REFERRAL_REWARD,
                  balanceAfter: referredPlayer.bankedChips,
                  reason: 'referral_reward',
                  referenceId: referral.id,
                  metadata: JSON.stringify({ referrerId: referral.referrerId, matchesPlayed: newMatches }),
                  createdAt: new Date(),
                },
              });
              await tx.transactionLedger.create({
                data: {
                  playerId: referral.referrerId,
                  type: 'REFERRAL_REWARD',
                  amount: REFERRAL_REWARD,
                  balanceAfter: referrerPlayer.bankedChips,
                  reason: 'referral_reward',
                  referenceId: referral.id,
                  metadata: JSON.stringify({ referredId: player.id, matchesPlayed: newMatches }),
                  createdAt: new Date(),
                },
              });
            }
          } else {
            await tx.referral.update({ where: { id: referral.id }, data: { matchesPlayed: newMatches } });
          }
        }
      }

      // --- War scoring (if player is in a clan with an active war) ---
      if (p.clanTag && kills > 0) {
        const war = await tx.clanWar.findFirst({
          where: {
            OR: [
              { declarerTag: p.clanTag, status: 'active' },
              { targetTag: p.clanTag, status: 'active' },
            ],
          },
        });
        if (war) {
          const isDeclarer = war.declarerTag === p.clanTag;
          await tx.clanWar.update({
            where: { id: war.id },
            data: { [isDeclarer ? 'declarerScore' : 'targetScore']: { increment: kills } },
          });
          const updatedWar = await tx.clanWar.findUnique({ where: { id: war.id } });
          if (updatedWar && (updatedWar.declarerScore >= 50 || updatedWar.targetScore >= 50)) {
            const winnerTag = updatedWar.declarerScore >= updatedWar.targetScore ? updatedWar.declarerTag : updatedWar.targetTag;
            const pot = updatedWar.wager * 2;
            // SECOND-AUDIT #6: guarded end — only the path that flips the war
            // 'active'→'ended' pays the pot. Prevents a double payout if the
            // 72h expiry reaper (clan-war-expiry.ts) already ended + refunded
            // this war between our score read and this update.
            const ended = await tx.clanWar.updateMany({
              where: { id: war.id, status: 'active' },
              data: { status: 'ended', endedAt: new Date(), winnerTag },
            });
            if (ended.count === 1) {
              await tx.clan.update({
                where: { tag: winnerTag },
                data: { bankedChips: { increment: pot } },
              });
            }

            // SEC-04: auto-grant a 24-hour war shield to the LOSER so they
            // can't be war-spammed back-to-back while their treasury is
            // depleted. If the score is tied at the threshold (treated as a
            // draw by the winner-pick rule above, which prefers the
            // declarer), grant the shield to BOTH clans — neither clearly
            // won, and both deserve a breather. Take the MAX with any
            // existing shield so a 24h auto-grant never shortens an active
            // 7-day shop-purchased shield.
            const shieldUntil = new Date(Date.now() + 24 * 60 * 60 * 1000);
            const loserTag = updatedWar.declarerScore === updatedWar.targetScore
              ? null // draw → shield both
              : (winnerTag === updatedWar.declarerTag ? updatedWar.targetTag : updatedWar.declarerTag);
            const shieldTargets = loserTag ? [loserTag] : [updatedWar.declarerTag, updatedWar.targetTag];
            for (const shieldTag of shieldTargets) {
              const shieldedClan = await tx.clan.findUnique({
                where: { tag: shieldTag },
                select: { warShieldUntil: true },
              });
              const current = shieldedClan?.warShieldUntil ?? new Date(0);
              const next = shieldUntil > current ? shieldUntil : current;
              await tx.clan.update({
                where: { tag: shieldTag },
                data: { warShieldUntil: next },
              });
            }

            const detail = `War ended! [${winnerTag}] won ${pot.toLocaleString()}c pot (${updatedWar.declarerScore}-${updatedWar.targetScore})`;
            await tx.clanActivity.create({ data: { clanTag: updatedWar.declarerTag, type: 'war_end', actorTag: p.userTag, actorName: p.name, detail } });
            await tx.clanActivity.create({ data: { clanTag: updatedWar.targetTag, type: 'war_end', actorTag: p.userTag, actorName: p.name, detail } });
          }
        }
      }

      return updatedPlayer;
    }, {
      timeout: 30_000,      // 30 seconds (default is 5s — too short for cross-region VPS → Supabase Tokyo)
      maxWait: 35_000,      // max time to wait for a connection from the pool
    });
  } catch (err) {
    if (err instanceof AlreadyProcessedError) {
      return { ok: false, error: 'Duplicate match result (already processed).', status: 409, duplicate: true };
    }
    console.error('[match-result-processor] transaction error', err);
    return { ok: false, error: 'Database error processing match result.', status: 500 };
  }

  // --- Auto-publish impressive matches to the Highlights feed (Match Cards) ---
  // Best-effort: a clip failure must not fail an already-committed match.
  if (arena.rewardMultiplier > 0 && isImpressiveMatch(outcome === 'extract', chipsEarned, kills)) {
    await publishMatchCard({
      playerId: player.id,
      matchId: matchEntryId,
      arenaName: arena.name,
      isExtract: outcome === 'extract',
      chipsEarned,
      chipsLost,
      kills,
      snakeLength: score,
      durationSec: durationSeconds,
      isOnline: arena.rewardMultiplier > 0,
    });
  }

  return {
    ok: true,
    result: {
      profile: toProfile(updated),
      chipsEarned,
      chipsLost,
      commission: outcome === 'extract' ? (carriedChips - bankedAmountFromBody) : 0,
      xpGained,
      newLevel: updated.level,
      newBankedChips: updated.bankedChips,
      passXpGained,
      newPassTier,
    },
  };
}
