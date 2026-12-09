'use client';

import { SubHeading, Bullet, InfoBox } from './_helpers';

/**
 * Admin Guide — Monitoring & Analytics Sections
 * Documents all 11 new admin tabs added 2026-09-14.
 */

export function SectionMonitoring() {
  return (
    <div className="space-y-4">
      <SubHeading>Live Monitoring & Analytics</SubHeading>
      <Bullet>The admin panel now has 11 monitoring/analytics tabs (in addition to the existing Clips, Players, Clans, Store, Economy, and Audit tabs). All analytics tabs auto-refresh every 15 seconds.</Bullet>

      <InfoBox>
        <SubHeading>Monitor (Live Infrastructure)</SubHeading>
        <Bullet>Web Server — status, uptime, RSS memory, API response time</Bullet>
        <Bullet>Game Server — status, active arena count, total players, tick rate (60Hz)</Bullet>
        <Bullet>Database — status, total players, pending match results, matches today</Bullet>
        <Bullet>Regional Servers — all 8 regions probed (APAC, SA, MEA, NA, SA_AM, EU, CIS, OC) with online/offline badges</Bullet>
        <Bullet>Active Arena Instances — scrollable list of live arenas with player-fill bars</Bullet>
        <Bullet>Player Activity — new players (24h), extractions (24h), deaths (24h), active arena ratio</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Revenue (Financial Dashboard)</SubHeading>
        <Bullet>IAP Revenue — Time Pass sales (today/week/month/all-time), converted to USD</Bullet>
        <Bullet>Ad Revenue — estimated from ad views × CPM (default $3/1000 views, per-platform overrides via AD_CPM_* env vars)</Bullet>
        <Bullet>Ad Revenue by Platform — split rows for Android / iOS (AdMob) vs Desktop Web (AdSense), plus a Mobile-vs-Desktop total</Bullet>
        <Bullet>Infrastructure Cost — hardcoded monthly VPS cost ($20/mo)</Bullet>
        <Bullet>Profit/Loss — monthly revenue minus infra cost</Bullet>
        <Bullet>ARPU — average revenue per user (all-time)</Bullet>
        <Bullet>ARPDAU — average revenue per daily active user (today)</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Players (Analytics)</SubHeading>
        <Bullet>DAU — unique players who played a match today</Bullet>
        <Bullet>MAU — unique players who played in the last 30 days</Bullet>
        <Bullet>New Today — new registrations in the last 24h</Bullet>
        <Bullet>New This Week — new registrations in the last 7 days</Bullet>
        <Bullet>Churned — players inactive for 7+ days</Bullet>
        <Bullet>Stickiness — DAU/MAU ratio (higher = more engaged)</Bullet>
        <Bullet>Geographic Distribution — top 10 countries by player count</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Economy (Chip Health)</SubHeading>
        <Bullet>Chips in Circulation — total banked chips across all players</Bullet>
        <Bullet>Faucet (24h) — chips created today from: hourly claims, ad rewards (50/ad), match extractions</Bullet>
        <Bullet>Sink (24h) — chips destroyed today from: match deaths (Arena Entry losses)</Bullet>
        <Bullet>Net Inflation/Deflation — faucet minus sink. Positive = inflation risk</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Pass (Season Pass Analytics)</SubHeading>
        <Bullet>Elite Pass Holders — count of players who purchased the elite track</Bullet>
        <Bullet>Tier Claim Distribution — how many players claimed each of the 40 pass tier rewards, shown as progress bars</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Ads (Ad Performance)</SubHeading>
        <Bullet>Views — ad views today/week/month/all-time</Bullet>
        <Bullet>Completion Rate — % of ad sessions where the player earned the reward</Bullet>
        <Bullet>Est. Revenue — views × per-platform CPM / 1000 (blended across surfaces)</Bullet>
        <Bullet>Views by Platform — Android / iOS / Desktop Web bars with per-surface completion rate and revenue</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Cheat Log (Cheat Detection)</SubHeading>
        <Bullet>Banned Players — count of currently banned accounts</Bullet>
        <Bullet>Banned List — top 20 banned players with userTag, name, email</Bullet>
        <Bullet>Anti-Cheat Status — shows "Active" (server-side: speed hack, teleport, score acceleration detection)</Bullet>
        <Bullet>The game server auto-kicks players with 10+ anti-cheat violations</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Championship (Annual Championship Tracking)</SubHeading>
        <Bullet>Registrations — count of players registered for the current year's championship</Bullet>
        <Bullet>Days Remaining — days until December 31 (championship deadline)</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Clan Stats (Clan Analytics)</SubHeading>
        <Bullet>Total Clans — count of all clans</Bullet>
        <Bullet>Active Wars — count of clan wars with status='active'</Bullet>
        <Bullet>Completed Wars — count of clan wars with status='completed'</Bullet>
        <Bullet>Total Escrow — sum of all players' clanDeposited chips (held in clan war wagers)</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Arenas (Arena Utilization)</SubHeading>
        <Bullet>Popular Arenas — top 10 arenas by match count in the last 7 days</Bullet>
        <Bullet>Each shows: arena ID, match count, average duration (seconds)</Bullet>
        <Bullet>Total Tiers — total arena tiers available (30)</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Errors (System Health)</SubHeading>
        <Bullet>Web Server — online/offline status</Bullet>
        <Bullet>Game Server — online/offline (probes :3001/health)</Bullet>
        <Bullet>Links to detailed monitoring: Monitor tab, Sentry (if SENTRY_DSN set), /api/health (DB table check)</Bullet>
      </InfoBox>

      <InfoBox>
        <SubHeading>Moderation (Content Moderation Queue)</SubHeading>
        <Bullet>Pending Clips — count of clips awaiting admin review</Bullet>
        <Bullet>Featured Clips — count of clips currently featured</Bullet>
        <Bullet>Banned Players — count of banned accounts (see Cheat Log tab for the list)</Bullet>
        <Bullet>If pending clips exist, a warning directs you to the Clips tab</Bullet>
      </InfoBox>
    </div>
  );
}
