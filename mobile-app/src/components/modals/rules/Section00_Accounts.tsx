// Section 0 — Accounts & Getting Started
// Native port of venom-arena-client/src/components/modals/rules/Section00_Accounts.tsx

import React from 'react';
import { Section, InfoCard, Bullets, ToneCard, S, P } from './_helpers';

export function Section00_Accounts() {
  return (
    <Section title="0. ACCOUNTS & GETTING STARTED" accent="text-emerald-400">
      <ToneCard tone="gold" title="Register (Recommended)">
        <Bullets
          items={[
            <>Choose a <S>display name</S> (up to 20 chars)</>,
            <>Enter a valid <S>email</S> + password (min 6 chars)</>,
            <>
              <S>Select your country</S> — it decides your regional server (see below)
            </>,
            <>Optional: a <S>6-digit Security PIN</S> (needed for password recovery)</>,
            <>Optional: a friend's <S>Referral Code</S> — you both earn 2,500 chips (see below)</>,
            <>Receive a unique <S>VM-XXXXXX</S> tag (your permanent ID)</>,
            <>
              Start with <S>150 starter chips</S> — verify your email for <S>+850 more</S> (1,000 total)
            </>,
            <>
              Your progress is <S>saved permanently</S>
            </>,
          ]}
        />
      </ToneCard>
      <ToneCard tone="bronze" title="Social Login">
        <Bullets
          items={[
            <>Sign in with <S>Google</S>, <S>Facebook</S>, or <S>Apple</S></>,
            <>No password needed — uses your existing account</>,
            <>
              Also starts with <S>150 starter chips</S> and a VM-XXXXXX tag
            </>,
            <>
              If your social email matches an existing account, it <S>links automatically</S>
            </>,
            <>
              Social accounts keep using social login — a password cannot be added from the app (need one? contact support). You can still set a <S>6-digit Security PIN</S> in Profile → Security Settings
            </>,
          ]}
        />
      </ToneCard>
      <ToneCard tone="amber" title="Guest Play">
        <Bullets
          items={[
            <>
              <S>No email needed</S> — pick your country and play
            </>,
            <>
              Also starts with <S>150 starter chips</S>
            </>,
            <>Gets a random VM-XXXXXX tag</>,
            <>
              Guest accounts can <S>upgrade to registered</S> later (in Profile panel)
            </>,
            <>All progress carries over when upgrading</>,
          ]}
        />
      </ToneCard>
      <InfoCard title="👥 Referral Program — Both Earn 2,500 Chips" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              Your referral code is shown in the <S>Profile header</S> and inside <S>Profile → Referral Program</S> — format <S>VIPER-XXXX</S>. It also appears on the <S>Ad-Free station’s Referrals tab</S> (Copy Code button). Copy it and share with friends
            </>,
            <>
              Your friend enters your code in the <S>“Referral Code (optional)”</S> field on the Register form — it can only be entered <S>during registration</S>, never added afterwards
            </>,
            <>
              When your friend finishes <S>5 matches</S>, you <S>BOTH automatically receive 2,500 chips</S> — credited to your banks right after their 5th match ends
            </>,
            <>
              Track your referred friends in <S>Profile → Referral Program</S> (or the <S>Ad-Free station’s Referrals tab</S>): see each friend's status (pending → claimed) and their match progress
            </>,
            <>No limit on how many friends you can refer — every friend who completes 5 matches pays out</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🌍 Your Country & Regional Server" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              Your country decides which <S>regional server</S> you play on — the nearest one, for the lowest latency
            </>,
            <>
              Regions: <S>Asia-Pacific, South Asia, Middle East & Africa, Europe, North America, South America, CIS & Central Asia, Oceania</S>
            </>,
            <>
              <S>Guests:</S> pick your country on the login screen — the Play as Guest button unlocks once a country is chosen
            </>,
            <>
              <S>Registered:</S> pick your country during registration — your region is shown right under the selector
            </>,
            <>
              Moved house? Change your Faction Region (Country) later in <S>Profile → Stats → edit</S> — once every <S>7 days</S> (see Identity Change Policy above)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="✉️ Email Verification — +850 Bonus Chips" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              New registered accounts start with <S>150 chips</S>
            </>,
            <>
              Verify your email from the <S>banner in Profile → Stats</S> and receive an instant <S>+850 chip bonus</S> — <S>1,000 chips total</S>
            </>,
            <>
              The bonus is <S>one-time per account</S> and is credited automatically the moment verification succeeds
            </>,
            <>
              Social-login accounts (Google/Facebook/Apple) are <S>verified automatically</S> — no banner, no extra step
            </>,
            <>Guests who upgrade to a registered account in Profile can verify afterwards to claim the bonus too</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Chip Economy Basics" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              Chips are <S>free in-game currency</S> — no real-world value
            </>,
            <>Start with 150 chips. Earn more by: extracting from arenas, daily login rewards, reward ads, or gifting from friends (+25 per friend)</>,
            <>Buy into arenas costs chips. If you die, you lose your carried chips. If you extract, you bank them!</>,
            <>
              Need more chips? Claim Daily Rewards, complete challenges — or watch Reward Ads in <S>Claims → Bonus</S> (mobile app, up to 600c/day)
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🎁 Daily Claims Hub — Free Chips Every Day" accent="text-emerald-300">
        <P>
          Open it from the <S>Claims</S> tab (mobile bottom bar) or the <S>Daily Free Claims</S> card on the Lobby HQ dashboard. <S>Five tabs inside:</S>
        </P>
        <Bullets
          items={[
            <>
              <S>Daily Streak:</S> One claim per day on a repeating 7-day cycle — <S>10 → 20 → 50 → 100 → 250 → 500 → 1,000 chips</S>. Rewards scale with your level multiplier (×1.0 up to ×4.0) and get a bonus multiplier (×1.5–×2) on special seasonal bonus days. Miss a calendar day and the streak resets to 0 (a Streak Freeze can protect exactly one missed day). This tab also holds the <S>Streak Milestones</S> card — Day 30 = <S>5,000c</S> (Iron Veteran 🛡️), Day 60 = <S>15,000c</S> (Steel Sentinel ⚔️), Day 90 = <S>50,000c</S> (Diamond Immortal 👑), credited automatically — and the <S>Streak Freeze</S> card: buy for <S>500c</S> each, hold up to <S>3</S>; a freeze is consumed automatically if you miss exactly one day, longer gaps still reset the streak
            </>,
            <>
              <S>Hourly:</S> One micro-claim every hour — a random <S>10–150 chips</S> base, scaled by your level multiplier and seasonal bonuses
            </>,
            <>
              <S>Calendar:</S> A month-view calendar of your past daily claims (UTC days — rewards reset at 00:00 UTC / 05:30 AM IST)
            </>,
            <>
              <S>Bonus:</S> Redeem <S>Promo Codes</S> (distributed via official channels only) and, in the mobile app, watch <S>user-initiated reward ads</S> — up to 12 per day × 50c each
            </>,
            <>
              <S>History:</S> All your claims from the last 7 days — daily, hourly, streak milestones, promo codes, and video ads — with amounts and dates
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📈 Player Levels & XP" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              Every online match grants XP: <S>(score × 5 + kills × 50) × arena reward multiplier</S> — you earn XP whether you extract or die (practice arenas grant 0 XP)
            </>,
            <>
              Each <S>challenge claim</S> adds <S>+25 XP</S> on top of its chip reward
            </>,
            <>
              Level N requires <S>(N − 1) × 200 total XP</S> — a steady 200 XP between every level, forever
            </>,
            <>Your level is shown in the header badge and on the Lobby HQ dashboard, with an XP progress bar</>,
            <>
              Levels drive your <S>challenge tier</S> (Novice → Elite) and <S>reward multiplier</S> — see Section 10
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🔑 Password Recovery (Forgot Password)" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              On the Login page, click <S>"Forgot Password?"</S>
            </>,
            <>
              Enter your <S>registered email</S> and your <S>6-digit Security PIN</S>
            </>,
            <>Set a new password (min 6 chars) and confirm it</>,
            <>Your password is updated instantly — no email verification needed</>,
            <>
              <S>Important:</S> If you didn't set a Security PIN during registration, password recovery is not available. Contact support or set a PIN in Profile → Security Settings before you forget your password!
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🔒 Managing Your Security PIN" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              Your PIN is set during <S>registration</S> (optional but recommended)
            </>,
            <>
              Change or set your PIN anytime in <S>Profile → Security Settings</S>
            </>,
            <>If you already have a PIN, you must enter your current PIN before setting a new one</>,
            <>
              The PIN is your <S>only recovery method</S> — memorize it or store it securely
            </>,
            <>Guest accounts cannot set a PIN (they have no password to recover)</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚙️ Settings Button (Lobby Header)" accent="text-slate-300">
        <P>
          The <S>Settings</S> button sits in the Welcome page top bar, right next to <S>Rules & Guide</S> (inside the 3-dot menu on phones). It covers:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Help & Support:</S> report an issue by email — the report auto-attaches your app version and device info; one tap copies the support address
            </>,
            <>
              <S>Audio:</S> music and sound-effect toggles
            </>,
            <>
              <S>Mobile:</S> orientation lock (portrait/landscape), performance mode (lower render resolution — smoother on low-end phones, saves battery), vibration (if the device supports haptics)
            </>,
            <>
              <S>Legal & Data:</S> privacy policy, data access/removal requests, and delete-account guidance (self-service deletion lives in Profile → Delete Account)
            </>,
            <>
              <S>About:</S> app version, operator entity, season reset date
            </>,
            <>
              Settings are <S>saved on this device</S> (not synced to your account); the audio engine starts after your first tap per browser autoplay rules
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🛡️ Identity Change Policy (Leaderboard Integrity)" accent="text-amber-300">
        <P>
          To prevent leaderboard and championship abuse, identity changes are <S>rate-limited</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Challenger Handle (Name):</S> Can only be changed once every <S>30 days</S>
            </>,
            <>
              <S>Faction Region (Country):</S> Can only be changed once every <S>7 days</S>
            </>,
            <>
              Your <S>VM-XXXXXX tag is permanent</S> and can never be changed — it is your true identity
            </>,
            <>
              Avatar, socials, and cosmetics can be changed <S>anytime</S> (no cooldown)
            </>,
            <>If you try to change during a cooldown, the save will be blocked with remaining time shown</>,
          ]}
        />
        <P note tone="text-amber-300">
          ⚠️ Leaderboards show your <S>current</S> name and country (live, not historical). Your VM-XXXXXX tag remains constant across all leaderboards. See Section 16 (Agent Profile) for full details.
        </P>
      </InfoCard>
    </Section>
  );
}
