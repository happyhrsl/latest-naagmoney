# PANEL SPEC — NaagMoney native app panels

Read this + `src/components/ui.tsx` before writing any panel.

## Conventions

- All panels are React function components in `/home/z/naagmoney-native/src/components/panels/<Name>.tsx`, named export matching the file name, plus `export default <Name>;`
- Import primitives ONLY from `@/components/ui` (Panel, MicroLabel, GoldButton, GhostButton, ChipBadge, SectionTitle, Loading, EmptyState, ScreenScroll, Row, Stat, theme).
- Theme colors ONLY via `theme.*` (never hardcode colors; exception: arena accentColor hex from data).
- Data fetching: `import { apiJson, apiFetch, ApiError } from '@/lib/api';` — apiJson throws ApiError on failure.
- Refresh the player after chip changes: `const { refresh } = useAuth(); void refresh();`
- Formatting chips: `import { chipShort, chipFull, formatChipsShort } from '@/lib/format-chips';`
- Haptics on purchases/claims: `import { haptic } from '@/lib/haptics';` — `haptic('cash')` for rewards, `haptic('tickOn')` for taps.
- SFX: `import { playSfx } from '@/lib/audio';` — playSfx('click') on button taps, playSfx('cash') on rewards.
- Loading states: `<Loading label="…" />`; empty: `<EmptyState title="…" hint="…" />`.
- Every fetch effect must guard against unmount (cancelled flag) and show errors inline (Text style={{color: theme.danger}}).
- NO expo-router, NO react-navigation — panels are rendered inside a ScrollView by HomeScreen.
- TypeScript strict. No `any` unless JSON payloads force it (use `Record<string, unknown>` casts or inline interfaces).

## Player context

`useAuth()` from `@/state/AuthProvider` gives `{ player, refresh }` — PlayerProfile has: id, userTag, name, bankedChips, totalEarned, totalLost, level, xp, lifetimeKills, lifetimeDeaths, lifetimeExtracts, bestStreak, biggestExtract, dailyStreak, lastDailyClaim, lastHourlyClaim, streakFreezes, referralCode, tickets, adFreeUntil, unlockedSkins, currentSkin, currentBackground, hasElitePass, passXp, clanTag, clanRank, role.

## REST API contracts (verified against venom-arena-client server routes — updated after the full parity audit)

### Leaderboards — `GET /api/leaderboard?type=chips&view=world_summit|global|national|regional&limit=<n>&offset=<n>&country=<cc>&region=<R>&milestone=<tierId>`
Response: `{ entries: [...], total }`. `milestone` omitted when filter = all. `GET /api/leaderboard/my-rank` → full rank summary incl. `milestones`, `nationalRank`, `regionalRank`, totals.

### Arena stats — `GET /api/arena-stats` → `Record<arenaId, { players: number, maxPlayers: number, regions: Record<region, number>, shards: Record<"tier-N:REGION:shard", { players, maxPlayers }> }>`
Polled every 5s by ArenaSelector (defensive parse — tolerate legacy array too). `GET /api/stats/live` → live global stats (render defensively).

### Arena tiers — client-side `ALL_ARENAS` / `ARENA_TIERS` / `PRACTICE_TIERS` from `@/lib/game-config`
ArenaTier: { id ('tier-1'…'tier-30' | 'practice-easy'…), name, buyIn, description, difficulty ('Beginner'|'Medium'|'High Stakes'|'Extreme'|'Legendary'), color, accentColor, borderAccent, botsCount, rewardMultiplier, isPractice? }.
`JADE_CORRIDOR_TIER_ID = 'tier-8'` (Virtual-Ticket arena). Region rooms: bare id (server derives region) — the client sends the bare tier id.

### Join flow — handled by GameScreen; panels call `onJoin(arenaId)` prop.

### Daily rewards — daily state derives from the profile (`lastDailyClaim` / `dailyStreak`, UTC math) — `GET /api/player/daily` is POST-ONLY.
`POST /api/player/daily` → `{ reward, streak, freezeUsed, seasonalBonus{multiplier,label}, streakMilestone{milestone,reward,title,emoji}, levelMultiplier }`. DAILY_REWARDS = [10,20,50,100,250,500,1000].
Hourly: `GET /api/player/hourly` → `{ canClaim, timeLeftMs }`; `POST /api/player/hourly` → `{ reward, levelMultiplier, seasonalBonus }` (10–150c base × level multiplier).
Streak freeze: `POST /api/player/streak/freeze` (500c, max 3). Calendar: `GET /api/player/claims/calendar` → `{ claimedDates: string[] }` (UTC month grid). History: `GET /api/player/claims/history` → `{ entries[], total }`. Promo: `POST /api/player/promo-reward` { code } → `{ reward, label }`.
Challenges live on the DASHBOARD (web parity): `GET /api/player/challenges` → `{ challenges: Mission[], streak, streakMultiplier, tier }`; claim `POST /api/player/challenges` { challengeId } → `{ reward, xpGained, passXpGained, bonusReward, streakMultiplier, newBankedChips }`.

### Store (Ad-Free Time Passes) — `@/lib/pass-catalog` PASS_PLANS: 6 plans { id 'pass-5d'…'pass-1y', productId 'venom.pass.5d'…, label, durationDays, priceUsd, tickets, hook }, PASS_LEGAL_TEXT constant.
- `GET /api/store/verify-pass` (no body) → `{ passActive, adFreeUntil, tickets }`
- `GET /api/store/restore` → `{ entitlements: { adFreeUntil, hasActiveTimePass, hasElitePass, bankedChips, tickets } }`
- Native purchase: `import { purchasePassAndVerify, fetchPassProducts, iapAvailable } from '@/lib/iap';`
- Ad gate: `GET /api/ads/gate` → `{ passActive, adFreeUntil, windowActive, adUnlockUntil, windowMs, needsAd, tickets, ticketArenaId, mockAds, webAds }`
- PASS_LEGAL_TEXT must be shown verbatim at purchase confirmation.

### Cosmetics/Shop — `GET /api/player` returns full profile incl. unlockedSkins + currentSkin; catalog is client-side: 73 PRESET_SKINS (free) + ALL_COSMETICS (premium) + PASS_FREE/ELITE_COSMETICS (pass, claim-only) from `@/lib/game-config` + `@/lib/game/preset-skins`. DEFAULT_SKINS (10 atlas skins) are engine-internal — NOT offered in the shop gallery (web parity); shown in inventory only when owned.
- Buy/equip premium: `POST /api/player/cosmetic` { action: 'buy'|'equip', skinId } (owned → equip, else buy; server equips atomically for skin-type items — no separate current-skin call after buy).
- Free equip: `POST /api/player/current-skin` { skinId }.
- Backgrounds: `POST /api/player/background` { backgroundId } (58 bg-* themes).
- Custom skins (Genetic Lab): `GET/POST/DELETE /api/player/custom-skins`; POST body is the web shape { name, colors, bodyStyle, taperStyle, glow, id? }. Local state key 'venom_custom_skin_state' via `@/lib/game/custom-skins`.
- Profile updates: `PUT /api/player` { name?, country?, avatar? (≤8 chars else omitted) }.

### Match history — `GET /api/player/match-history?limit=25&offset=0[&status=EXTRACTED|COLLIDED]` → `{ entries, total }`; entries: `{ type, arenaId, arenaName, isOnline, status: 'EXTRACTED'|'COLLIDED', chipsEarned, chipsLost, kills, snakeLength, durationSec, createdAt }`. Ledger ops (referral/daily/gift/clan) also appear as typed entries.

### Clans (Syndicates) — full surface in ClansPanel/clan/*: list, members, chat, activity, challenges (claim via canManage), stats, war (+declare {tag,targetTag,wager}, WAR_KILL_TARGET 50, WAR_MIN_WAGER 1000), shop {tag,itemId} (Leader-only: expansion 15,000c / XP windfall 8,000c / war shield 5,000c), deposit/withdraw/payout, role {targetTag, action:'promote'|'demote'}, kick, transfer, invite, settings {tag, name?(≥3 chars), description, emblem}, disband, leave (NO body), join {tag} (= join REQUEST), join-requests GET/DELETE + respond {requestId, action}, invites + respond {inviteId, action}. Invites badge = invites count + incoming join-requests (Leaders/Co-Leaders).

### Friends/rivals/social — `GET /api/friends/list` → `{ friends, pendingSent, pendingReceived, blocked }`
- Requests: `POST /api/friends/request` { userTag } (send) / `DELETE /api/friends/request?userTag=` (cancel) / `POST /api/friends/accept` { userTag } / `POST /api/friends/remove` { userTag } / `POST /api/friends/gift` { userTag, amount: 25 } / `POST /api/friends/block` { userTag } / `DELETE /api/friends/block?userTag=` (unblock).
- Follow: `GET /api/player/follow?type=followers|following[&tag=]`; `POST /api/player/follow` { tag } (toggle).
- Rivals: `GET /api/rivals[?check=]`; `POST /api/rivals` { tag, name?, action: 'add'|'remove' } (NO DELETE handler on the server).
- Recent: `GET /api/players/recent?limit=5`. Countries: `GET /api/players/countries`. Search: `GET /api/players/search?query=&country=&limit=&offset=`.
- Gift history: `GET /api/friends/history?type=all|sent|received&limit=30`.
- Public profile: `GET /api/player/public-profile?tag=VM-XXXX`.
- Social counts: `GET /api/player/social-counts` → `{ friendsCount, followersCount, followingCount, rivalsCount }`.
- Referral: `GET /api/player/referral` → `{ referralCode, hasReferrer, referrerName, referrerCode, referrals[] }` (REFERRAL_REWARD 2500c after REFERRAL_MATCH_THRESHOLD 5 matches).
- Control scheme sync: `GET/POST /api/player/control-scheme` ({ scheme }) + local marker 'va.controlScheme.chosen'.
- Tournament guardrails: `GET /api/player/tournament-stats` → `{ matchesPlayed, matchesMax }`. Milestones: `GET /api/player/milestones`.

### Season Pass — profile fields: hasElitePass, passXp, passXpToday, passXpDate, passClaimedFree, passClaimedElite.
- `POST /api/season-pass/claim` { tier, track: 'free'|'elite' } → `{ cosmetic?, chipReward }`; `POST /api/season-pass/claim-all` **{ track: 'free'|'elite' }** (body REQUIRED — server 400 without it); `POST /api/season-pass/unlock-elite` (ELITE_PASS_COST 100,000c from `@/lib/game-config`).
- 20 tiers via `PASS_TIER_XP` cumulative thresholds; rewards from PASS_FREE_COSMETICS/PASS_FREE_CHIP_REWARDS + PASS_ELITE_COSMETICS/PASS_ELITE_CHIP_REWARDS. Daily cap 1,500 Pass XP (`Earn 50% of match XP as Pass XP (max 1,500/day).`).

### Championships — `GET /api/championship/standings?scope=global|regional|national[|clanView=true][&region=&country=&rankFilter=&search=&limit=&offset=]` → `{ entries, total, hasRealData, playerStatus, myClanStatus }` (lowercase scope — server compares exactly). `GET /api/championship/register` → `{ registered, gamesPlayed }` (status on mount); `POST /api/championship/register`; `GET /api/championship/archives`.

### Hall of Fame — `GET /api/hof/inductees?type=championship|milestone&year=&search=&milestoneTier=&limit=&offset=` → `{ entries, total }`; entry fields: playerName, playerTag, chipsAtInduction, inductedAt, hofBadge, milestoneTierId, championshipRank, championshipYear, title, level, country, clanTag. `GET /api/hof/my-entries` → `{ totalEntries, currentChips, milestoneEntries[], championshipEntries[], nextMilestone }`. `GET /api/hof/stats` → totals + milestoneCounts + milestoneFirstAchievers + championshipYears. (No POST /api/hof/induct — that endpoint does not exist.)

### Clips — `GET /api/clips?sort=newest|oldest|upvotes&limit=&offset=&type=match-card|user-clip&platform=youtube|youtube-shorts|instagram&search=&player=&pending=true` → `{ clips, total }`. `POST /api/clips` { title, description, platform: 'YouTube'|'YouTube Shorts'|'Instagram', url, chipsExtracted, kills, arenaName, tags }. `POST /api/clips/vote` { clipId, vote: 'like'|'dislike' } → `{ ok, upvotes, downvotes, myVote }`. Featured: `GET /api/clips/featured` → `{ clip | null }`.

### Admin (role==='admin' only; hide the panel + MoreMenu row for everyone else) — FULL WEB PARITY
Native AdminPanel.tsx mirrors the web admin-panel.tsx tab list 1:1 — 19 web tabs (same ids/labels) plus a native-only **config** tab (web hosts the game-config editor at the separate `/admin` route; native embeds it). Default tab: `overview`. Tab bar is horizontally scrollable.

Tabs → endpoints:
- **overview** — static quick-actions + info cards (navigates to clips/players/guide/config).
- **monitor** — `GET /api/admin/monitor` (web/gameServer/database/regions/activeArenas/totalArenas), silent **5s** auto-poll, cleared on tab change/unmount.
- **revenue · analytics (Player Stats) · economy-health · pass · ads · cheat (Cheat Log) · championship · clan-stats · arena-util (Arenas) · errors · moderation** — all render structured sections from `GET /api/admin/dashboard` with a **15s** auto-poll (web analytics-tabs.tsx section titles, metric cards, bars, top-10/20 lists, compact number formatting — not a KV dump). Failed fetch shows an error card + Retry (never an eternal spinner).
- **clips** — `GET /api/clips/admin?status=pending|approved|rejected|all&limit=&offset=` → `{ clips, counts, total }`; status filter chips with live counts; bulk Approve All / Reject All.
  - `POST /api/clips/admin` body `{ clipId, action: 'approve' | 'reject' | 'feature' | 'unfeature' }` (single; reject goes through a confirm step).
  - `PUT /api/clips/admin` body `{ clipIds: string[], action: 'approve' | 'reject' }` (bulk, pending list only — confirm step).
- **players** — unchanged: `GET /api/admin/search-players?q=&banned=&limit=&offset=`, Gmail-style pagination footer, dossier via PlayerInspectorModal. Row quick actions POST byte-exact web bodies: `POST /api/admin/modify-chips` `{ userTag, amount }` (amount negative for remove — no `reason` field, no 2B clamp; server clamps), `POST /api/admin/ban` `{ userTag, banned }` (no `reason` field). `POST /api/admin/verify-email` `{ userTag }` and `GET /api/admin/players/:userTag` live in the dossier.
- **clans** — `GET /api/admin/clans?limit=&offset=&search=` → `{ clans, total }` (`json.clans ?? json`), 300ms debounced search, Gmail pagination, detail panel (XP progress via `floor(500 * level^1.6)`), members list. All actions `POST /api/admin/clans` with body `{ action, ...body }`:
  - `{ action: 'disband', tag }` (confirm)
  - `{ action: 'edit', tag, name?, description, emblem? }` (name only when ≥3 chars; description always sent; emblem only when non-empty)
  - `{ action: 'setLevel', tag, level }` / `{ action: 'setXp', tag, xp }` / `{ action: 'setChips', tag, bankedChips }` / `{ action: 'setTotalDep', tag, totalDeposited }` (sequential, non-empty fields only)
  - `{ action: 'members', tag }` → `{ members }`
  - `{ action: 'kick', tag, targetTag }` (confirm)
  - `{ action: 'promote', tag, targetTag, rank }` — rank toggles `'Co-Leader' ↔ 'Viper'` (Leader rows exempt)
- **economy (Transactions)** — status `GET /api/admin/economy` → `{ walletReset{lastResetYear,currentIstYear,resetDue,resetEnabled}, activePasses, totalTickets, plans }`; views `GET /api/admin/economy?view=orders|ledger|cosmetics&limit=50&offset=&userTag=&store=&sku=&itemType=&reason=` (store/sku for orders, itemType for cosmetics, reason for ledger) + `view=player&userTag=` dossier. Cosmetics rows carry a global `byType` lifetime breakdown. Pagination 25/50/100/250.
  - `POST /api/admin/economy` bodies (all audit-logged server-side; ok → `{ ok: true, note? }`):
    - `{ action: 'grant_pass', userTag, sku }`
    - `{ action: 'revoke_pass', userTag }` (confirm step)
    - `{ action: 'set_tickets', userTag, delta }` (non-zero integer)
    - `{ action: 'clear_ad_unlock', userTag }`
    - `{ action: 'cyber_grant_elite', userTag }`
    - `{ action: 'cyber_set_xp', userTag, xp }`
    - `{ action: 'cyber_unclaim', userTag, tier, track: 'free'|'elite' }` (confirm step)
    - `{ action: 'claims_set_streak', userTag, streak }`
    - `{ action: 'claims_set_last_daily', userTag, date }` (`YYYY-MM-DD` | `today` | `clear`)
    - `{ action: 'claims_set_freezes', userTag, count }`
    - `{ action: 'force_wallet_reset' }` — double-gated: disabled unless `walletReset.resetEnabled` (server `ADMIN_FORCE_WALLET_RESET=1`) AND a type-`RESET` confirm modal.
- **audit** — `GET /api/admin/audit-logs?limit=50&offset=&action=` → `{ logs, total }`; action filter chips (ban/unban/modify_chips/clan_disband/clan_kick/clan_set_chips/config_update/clip_approve/clip_reject/hof_induct), details rendered `k=v · …` (80-char cap per value), Gmail pagination.
- **guide** — static 10-section ops manual ported verbatim from web guide-tab.tsx + guide/*: Access & Authentication, Player Management, Content Moderation, Economy Overview (incl. PASS_PLANS matrix rendered live from `@/lib/pass-catalog`), Clan Governance, Championships, Configuration, Security Protocols, Incident Response, Monitoring & Analytics. Collapsible; no server requests.
- **config** (native-only; web `/admin` route) — `GET /api/admin/config` → `GameConfigItem[]` `{ id, key, value, label, category, order, type, updatedAt }`, rendered as an editable monospace JSON map (key → value). SAVE diffs against the loaded snapshot, validates types (`number|boolean|string`) and unknown keys, then `PUT /api/admin/config` body `{ updates: [{ key, value }] }` (only changed entries) behind a confirm. SEED DEFAULTS = `POST /api/admin/config/seed` (no body) behind a confirm, then re-fetch.

Every destructive admin action (chip remove, ban/unban, clip reject + bulk, clan disband/kick, revoke pass, cyber unclaim, force wallet reset, config save/seed) goes through a confirm Modal — never Alert.alert. Long lists (clips, clans, members, banned list, guide, config reference) are capped with `maxHeight` + `ScrollView`.

### HomeScreen admin visibility (web parity)
- `MORE_TABS` renders the **Admin row only when `player?.role === 'admin'`** (the MORE-tab highlight check and the MoreMenu sheet both use the filtered list — web hides it in both places).
- Persisted-tab guard: if `va_main_tab === 'admin'` but the loaded session's role isn't admin, HomeScreen falls back to `'dashboard'` (and re-persists). Admins keep the row and their persisted tab.

### Live/misc — `GET /api/stats/live`, `GET /api/ready`, `GET /api/health` (used by DashboardPanel).

## Panel component props

- `ArenaSelector({ onJoin: (arenaId: string) => void })`
- `DashboardPanel({ onNavigate: (tab: TabId) => void })` — hero CTA (PLAY NOW → arena tab), chips card, live stats, quick links.
- All other panels: no props.
- TabId type lives in `@/screens/HomeScreen` — do NOT import it into panels (pass-through only).

## Style reference (match the warm dark gold aesthetic)

- Section headers: `<SectionTitle sub="…">TITLE</SectionTitle>` (uppercase tracking).
- Chip values always goldBright. Buy-in badges use arena.accentColor.
- Difficulty color mapping: Beginner→theme.success, Medium→theme.warning, High Stakes→theme.goldBright, Extreme→theme.danger, Legendary→'#fbbf24'.
- Cards: `<Panel>` with gap 8; rows use `Row`.
- Keep each panel under ~400 lines; defensive `.catch` on every fetch.
