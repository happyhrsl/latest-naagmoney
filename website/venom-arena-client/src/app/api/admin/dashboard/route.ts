import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { requireAdmin } from '@/lib/api-helpers';
import { ARENA_TIERS, PASS_FREE_COSMETICS, PASS_ELITE_COSMETICS, gameServerBaseUrl } from '@/lib/game-config';

/**
 * GET /api/admin/dashboard
 *
 * Comprehensive admin dashboard — returns ALL metrics in one call:
 *   1. Revenue (IAP + ads + infra cost + profit + ARPU)
 *   2. Player Analytics (DAU/MAU/retention/churn/geo)
 *   3. Economy Health (chip circulation + faucet vs sink)
 *   4. Season Pass (tier distribution + claim rates + elite)
 *   5. Ad Performance (views + completion + revenue)
 *   6. Cheat Detection (banned players + anti-cheat config)
 *   7. Championship (registrations + standings + days left)
 *   8. Clan Analytics (active clans + wars + escrow)
 *   9. Arena Utilization (popular tiers + match duration)
 *  10. Error Monitor (health + DB errors)
 *  11. Content Moderation (pending clips + banned count)
 */
// ── 30s TTL response cache (ADMIN-DASH-CACHE) ──────────────────────────────
// The full aggregation below is expensive (full-table groupBys/counts over
// AdRewardSession, PassOrder, Player, MatchHistory, Clip …). Measured in
// production 2026-11-22: 12-19s per request. The admin UI and the native
// admin panel both poll this endpoint (15s interval while an analytics tab
// is open), so without a cache every poll queues behind the previous one —
// latency snowballs and tabs sit on "Loading..." (54 stacked requests
// observed in one session). A short TTL caps DB load to at most one
// aggregation per 30s window; concurrent requests share one in-flight
// promise instead of stampeding. Auth is still verified per-request; only
// the DATA is cached. Freshness of ≤30s is fine for admin monitoring.
const DASH_TTL_MS = 30_000;
let dashCache: { at: number; payload: Record<string, unknown> } | null = null;
let dashInFlight: Promise<Record<string, unknown>> | null = null;

async function computeDashboard(): Promise<Record<string, unknown>> {
  const now = new Date();
  const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const sevenDaysAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

  try {
    // ── 1. REVENUE ──────────────────────────────────────────────────────────
    // (Chip-pack IAP was retired 2026-09 — StoreOrder removed. Real-money
    // revenue now comes from Time Passes (PassOrder, USD micros) + ads.)

    // ── Ad platform split (desktop vs mobile) ─────────────────────────────
    // Every AdRewardSession row is tagged at nonce issuance with the ad
    // surface: android | ios | web | unknown (rows created before the tag
    // existed). Per-platform CPMs are env-overridable; rewarded eCPMs differ
    // sharply between AdMob (mobile) and AdSense H5 (desktop web).
    const cpmFromEnv = (key: string): number => {
      const v = parseFloat(process.env[key] ?? '');
      return Number.isFinite(v) && v > 0 ? v : 3.0;
    };
    const platformCpm: Record<string, number> = {
      android: cpmFromEnv('AD_CPM_ANDROID'),
      ios: cpmFromEnv('AD_CPM_IOS'),
      web: cpmFromEnv('AD_CPM_WEB'),
      unknown: cpmFromEnv('AD_CPM_UNKNOWN'),
    };
    const PLATFORM_KEYS = ['android', 'ios', 'web', 'unknown'] as const;
    const countByPlatform = (rows: Array<{ platform: string; _count: { id: number } }>) => {
      const out: Record<string, number> = { android: 0, ios: 0, web: 0, unknown: 0 };
      for (const r of rows) out[r.platform] = (out[r.platform] ?? 0) + r._count.id;
      return out;
    };
    const [adGroupsAll, adGroupsConsumed, adGroupsToday, adGroupsWeek, adGroupsMonth, passSums] = await Promise.all([
      db.adRewardSession.groupBy({ by: ['platform'], _count: { id: true } }).catch(() => []),
      db.adRewardSession.groupBy({ by: ['platform'], _count: { id: true }, where: { consumed: true } }).catch(() => []),
      db.adRewardSession.groupBy({ by: ['platform'], _count: { id: true }, where: { createdAt: { gte: oneDayAgo } } }).catch(() => []),
      db.adRewardSession.groupBy({ by: ['platform'], _count: { id: true }, where: { createdAt: { gte: sevenDaysAgo } } }).catch(() => []),
      db.adRewardSession.groupBy({ by: ['platform'], _count: { id: true }, where: { createdAt: { gte: thirtyDaysAgo } } }).catch(() => []),
      Promise.all([
        db.passOrder.aggregate({ _sum: { priceUsdMicros: true } }).catch(() => ({ _sum: { priceUsdMicros: 0 } })),
        db.passOrder.aggregate({ _sum: { priceUsdMicros: true }, where: { createdAt: { gte: oneDayAgo } } }).catch(() => ({ _sum: { priceUsdMicros: 0 } })),
        db.passOrder.aggregate({ _sum: { priceUsdMicros: true }, where: { createdAt: { gte: sevenDaysAgo } } }).catch(() => ({ _sum: { priceUsdMicros: 0 } })),
        db.passOrder.aggregate({ _sum: { priceUsdMicros: true }, where: { createdAt: { gte: thirtyDaysAgo } } }).catch(() => ({ _sum: { priceUsdMicros: 0 } })),
      ]),
    ]);
    const viewsByPlatform = {
      allTime: countByPlatform(adGroupsAll),
      today: countByPlatform(adGroupsToday),
      week: countByPlatform(adGroupsWeek),
      month: countByPlatform(adGroupsMonth),
    };
    const consumedByPlatform = countByPlatform(adGroupsConsumed);
    // adPlatform(key) → all-time + monthly views/revenue for the dashboard + UI rows
    const adsByPlatform = Object.fromEntries(
      PLATFORM_KEYS.map((p) => {
        const v = viewsByPlatform.allTime[p] ?? 0;
        const vMonth = viewsByPlatform.month[p] ?? 0;
        const cpm = platformCpm[p];
        return [p, {
          views: v,
          consumed: consumedByPlatform[p] ?? 0,
          completionRate: v > 0 ? ((consumedByPlatform[p] ?? 0) / v) * 100 : 0,
          cpm,
          revenue: { allTime: (v / 1000) * cpm, month: (vMonth / 1000) * cpm },
        }];
      }),
    );

    const adViewsToday = await db.adRewardSession.count({ where: { createdAt: { gte: oneDayAgo } } });
    const adViewsWeek = await db.adRewardSession.count({ where: { createdAt: { gte: sevenDaysAgo } } });
    const adViewsMonth = await db.adRewardSession.count({ where: { createdAt: { gte: thirtyDaysAgo } } });
    const adViewsAll = await db.adRewardSession.count();
    const totalPlayers = await db.player.count();
    const estimatedAdCpm = adViewsAll > 0 ? Math.round(((Object.values(adsByPlatform) as any[]).reduce((s, p: any) => s + p.revenue.allTime, 0) / (adViewsAll / 1000)) * 1000) / 1000 : 3.0; // blended
    const monthlyInfraCost = 20; // $20/month VPS

    // ── Time Pass revenue (USD, separate from chip-pack IAP) ───────────────
    const [passAll, passToday, passWeek, passMonth] = passSums;
    const microsToUsd = (micros: number | null | undefined) => (micros ?? 0) / 1_000_000;
    const passRevenueAll = microsToUsd(passAll._sum.priceUsdMicros);
    const passRevenueToday = microsToUsd(passToday._sum.priceUsdMicros);
    const passRevenueWeek = microsToUsd(passWeek._sum.priceUsdMicros);
    const passRevenueMonth = microsToUsd(passMonth._sum.priceUsdMicros);

    // Chip-pack IAP revenue is 0 forever (store retired); kept as fields so
    // the dashboard payload shape stays stable for the admin UI.
    const iapRevenueAll = 0;
    const iapRevenueWeek = 0;
    const iapRevenueMonth = 0;
    const iapRevenueToday = 0;
    const adRevenueAll = (Object.values(adsByPlatform) as any[]).reduce((s, p: any) => s + p.revenue.allTime, 0);
    const adRevenueMonth = (Object.values(adsByPlatform) as any[]).reduce((s, p: any) => s + p.revenue.month, 0);
    const totalRevenue = iapRevenueAll + passRevenueAll + adRevenueAll;
    const monthlyRevenue = iapRevenueMonth + passRevenueMonth + adRevenueMonth;
    const profit = monthlyRevenue - monthlyInfraCost;

    // ── 2. PLAYER ANALYTICS ─────────────────────────────────────────────────
    const dau = await db.matchHistory.findMany({
      where: { createdAt: { gte: oneDayAgo } },
      select: { playerId: true },
      distinct: ['playerId'],
    }).then(r => r.length).catch(() => 0);
    const mau = await db.matchHistory.findMany({
      where: { createdAt: { gte: thirtyDaysAgo } },
      select: { playerId: true },
      distinct: ['playerId'],
    }).then(r => r.length).catch(() => 0);
    const newPlayersToday = await db.player.count({ where: { createdAt: { gte: oneDayAgo } } });
    const newPlayersWeek = await db.player.count({ where: { createdAt: { gte: sevenDaysAgo } } });
    const churnedPlayers = await db.player.count({
      where: { lastSeenAt: { lt: sevenDaysAgo } },
    });
    const geoDistribution = await db.player.groupBy({
      by: ['country'],
      _count: { id: true },
      orderBy: { _count: { id: 'desc' } },
      take: 10,
    }).catch(() => []);

    // ── 3. ECONOMY HEALTH ───────────────────────────────────────────────────
    const totalChipsInCirculation = await db.player.aggregate({ _sum: { bankedChips: true } });
    const chipsCreatedToday = (await db.hourlyClaim.aggregate({ where: { createdAt: { gte: oneDayAgo } }, _sum: { reward: true } }))?._sum?.reward ?? 0;
    const chipsFromAds = adViewsToday * 50; // 50 chips per ad
    const chipsFromExtractions = (await db.matchHistory.aggregate({ where: { createdAt: { gte: oneDayAgo }, status: 'EXTRACTED' }, _sum: { chipsEarned: true } }))._sum.chipsEarned ?? 0;
    const chipsDestroyedToday = (await db.matchHistory.aggregate({ where: { createdAt: { gte: oneDayAgo }, status: 'COLLIDED' }, _sum: { chipsLost: true } }))._sum.chipsLost ?? 0;
    const totalFaucetToday = chipsCreatedToday + chipsFromAds + chipsFromExtractions;
    const totalSinkToday = chipsDestroyedToday;

    // ── 4. SEASON PASS ──────────────────────────────────────────────────────
    const elitePassHolders = await db.player.count({ where: { hasElitePass: true } });
    const passTierClaimed = await Promise.all(
      [...PASS_FREE_COSMETICS, ...PASS_ELITE_COSMETICS].map(async (skin) => {
        const claimed = await db.player.count({
          where: { OR: [{ passClaimedFree: { contains: skin.id } }, { passClaimedElite: { contains: skin.id } }] },
        }).catch(() => 0);
        return { tier: skin.id, name: skin.name, claimed };
      })
    ).catch(() => []);

    // ── 5. AD PERFORMANCE ──────────────────────────────────────────────────
    const adCompletionRate = adViewsAll > 0
      ? await db.adRewardSession.count({ where: { consumed: true } }).then(c => (c / adViewsAll) * 100).catch(() => 0)
      : 0;

    // ── 6. CHEAT DETECTION ──────────────────────────────────────────────────
    const bannedPlayers = await db.player.count({ where: { banned: true } });
    const bannedList = await db.player.findMany({
      where: { banned: true },
      select: { userTag: true, name: true, email: true },
      take: 20,
    }).catch(() => []);

    // ── 7. CHAMPIONSHIP ──────────────────────────────────────────────────────
    const championshipRegistrations = await db.championshipRegistration.count().catch(() => 0);
    const daysToYearEnd = Math.ceil((new Date(now.getFullYear(), 11, 31).getTime() - now.getTime()) / (24 * 60 * 60 * 1000));

    // ── 8. CLAN ANALYTICS ────────────────────────────────────────────────────
    const totalClans = await db.clan.count().catch(() => 0);
    const activeWars = await db.clanWar.count({ where: { status: 'active' } }).catch(() => 0);
    const completedWars = await db.clanWar.count({ where: { status: 'completed' } }).catch(() => 0);
    const totalEscrow = await db.player.aggregate({ _sum: { clanDeposited: true } }).catch(() => ({ _sum: { clanDeposited: 0 } }));

    // ── 9. ARENA UTILIZATION ────────────────────────────────────────────────
    let arenaUtil: Array<{ arenaId: string; matches: number; avgDuration: number }> = [];
    try {
      const arenaStats = await db.matchHistory.groupBy({
        by: ['arenaId'],
        where: { createdAt: { gte: sevenDaysAgo } },
        _count: { id: true },
        _avg: { durationSec: true },
        orderBy: { _count: { id: 'desc' } },
        take: 10,
      });
      arenaUtil = arenaStats.map(a => ({
        arenaId: a.arenaId,
        matches: a._count.id,
        avgDuration: Math.round(a._avg.durationSec ?? 0),
      }));
    } catch { /* table might not exist */ }

    // ── 10. ERROR MONITOR ───────────────────────────────────────────────────
    let gameServerOnline = false;
    try {
      const res = await fetch(`${gameServerBaseUrl()}/health`, { signal: AbortSignal.timeout(2000) });
      gameServerOnline = res.ok;
    } catch { /* offline */ }

    // ── 11. CONTENT MODERATION ──────────────────────────────────────────────
    const pendingClips = await db.clip.count({ where: { status: 'pending' } }).catch(() => 0);
    const featuredClips = await db.clip.count({ where: { featured: true } }).catch(() => 0);

    // ── BUILD RESPONSE ─────────────────────────────────────────────────────
    return {
      timestamp: now.toISOString(),
      revenue: {
        iap: { today: iapRevenueToday, week: iapRevenueWeek, month: iapRevenueMonth, allTime: iapRevenueAll },
        passes: { today: passRevenueToday, week: passRevenueWeek, month: passRevenueMonth, allTime: passRevenueAll },
        ads: { today: (adViewsToday / 1000) * estimatedAdCpm, week: (adViewsWeek / 1000) * estimatedAdCpm, month: adRevenueMonth, allTime: adRevenueAll, views: { today: adViewsToday, week: adViewsWeek, month: adViewsMonth, allTime: adViewsAll }, cpm: estimatedAdCpm, byPlatform: adsByPlatform },
        infra: { monthlyCost: monthlyInfraCost },
        totals: { revenue: totalRevenue, monthlyRevenue, profit, arpu: totalPlayers > 0 ? totalRevenue / totalPlayers : 0, arpDAU: dau > 0 ? (iapRevenueToday + passRevenueToday + (adViewsToday / 1000) * estimatedAdCpm) / dau : 0 },
      },
      analytics: {
        dau, mau, newPlayersToday, newPlayersWeek, churnedPlayers, totalPlayers,
        retention: { dauMauRatio: mau > 0 ? (dau / mau) * 100 : 0 },
        geoDistribution: geoDistribution.map(g => ({ country: g.country || 'Unknown', count: g._count.id })),
      },
      economy: {
        totalChipsInCirculation: totalChipsInCirculation._sum.bankedChips ?? 0,
        faucetToday: { hourly: chipsCreatedToday, ads: chipsFromAds, extractions: chipsFromExtractions, total: totalFaucetToday },
        sinkToday: { deaths: chipsDestroyedToday, total: totalSinkToday },
        inflationRate: totalFaucetToday - totalSinkToday,
      },
      pass: {
        eliteHolders: elitePassHolders,
        tiers: passTierClaimed,
      },
      ads: {
        views: { today: adViewsToday, week: adViewsWeek, month: adViewsMonth, allTime: adViewsAll },
        completionRate: adCompletionRate,
        estimatedRevenue: adRevenueAll,
        byPlatform: adsByPlatform,
      },
      cheat: {
        bannedCount: bannedPlayers,
        bannedList,
      },
      championship: {
        registrations: championshipRegistrations,
        daysRemaining: daysToYearEnd,
      },
      clans: {
        total: totalClans,
        activeWars,
        completedWars,
        totalEscrow: totalEscrow._sum.clanDeposited ?? 0,
      },
      arenas: {
        popular: arenaUtil,
        totalTiers: ARENA_TIERS.length,
      },
      errors: {
        gameServerOnline,
        webServerOnline: true,
      },
      moderation: {
        pendingClips,
        featuredClips,
        bannedPlayers,
      },
    };
  } catch (err) {
    // Re-throw — GET() owns the HTTP error mapping (and must not cache failures).
    throw err;
  }
}

export async function GET() {
  const { error } = await requireAdmin();
  if (error) return error;

  // Serve fresh cache instantly.
  if (dashCache && Date.now() - dashCache.at < DASH_TTL_MS) {
    return NextResponse.json(dashCache.payload);
  }

  // Stampede guard: concurrent misses share one in-flight computation.
  if (!dashInFlight) {
    dashInFlight = computeDashboard()
      .then((payload) => {
        dashCache = { at: Date.now(), payload };
        return payload;
      })
      .finally(() => {
        dashInFlight = null;
      });
  }

  try {
    const payload = await dashInFlight;
    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json({ error: 'Failed to fetch dashboard data', details: String(err) }, { status: 500 });
  }
}
