// Section 16 — Agent Profile
// Native port of venom-arena-client/src/components/modals/rules/Section16_Profile.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P } from './_helpers';

export function Section16_Profile() {
  return (
    <Section title="16. AGENT PROFILE" accent="text-pink-400">
      <InfoCard title="📋 Overview" accent="text-pink-300">
        <P>
          The <S>Agent Profile</S> (accessed via the Profile tab in the lobby) is your personal command center. It has <S>two tabs</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Stats Tab</S> — Your identity, stats, cosmetics, shareable cards, security settings, and account management
            </>,
            <>
              <S>History Tab</S> — Your match history with filters (All, Extracted, Collided)
            </>,
          ]}
        />
        <P>
          <S>Settings</S> is separate from the profile — it opens from the <S>Settings button in the lobby header</S>, right next to Rules & Guide (3-dot menu on phones). See Section 0 for the full rundown.
        </P>
      </InfoCard>

      <InfoCard title="🆔 Identity Editor" accent="text-pink-300">
        <P>
          Click the <S>edit icon</S> on the Stats tab to open the identity editor:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Challenger Handle (Name):</S> Change your display name (30-day cooldown). Remaining cooldown is shown if active
            </>,
            <>
              <S>Faction Region (Country):</S> Choose from 197 countries (7-day cooldown). Your flag updates everywhere instantly
            </>,
            <>
              <S>Avatar:</S> Choose from preset emblems, or reset to your equipped skin's default emoji. Sign-in provider pictures (e.g. Google) are used automatically when present. No cooldown
            </>,
            <>
              <S>Social Links:</S> Add your Instagram, YouTube, and Twitch handles. Shown on your profile
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🎮 Cosmetics Loadout" accent="text-amber-300">
        <P>Your active cosmetic items are displayed on the Stats tab:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Skin</S> — Your snake's appearance (season-pass skins, premium designs, or your own Genetic Lab creations)
            </>,
            <>
              <S>Face cosmetics</S> — hats, eyes and mouths rendered on your snake's head (equipped locally, visible on your own snake)
            </>,
            <>All cosmetics are changeable anytime from the Shop & Lab (full details in Section 17)</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🪪 Profile Card & Milestone Card" accent="text-info">
        <P>Generate shareable cards from your Stats tab:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Profile Card:</S> Shows your name, tag, country flag, level, chips, K/D, cosmetics, and social links
            </>,
            <>
              <S>Milestone Card:</S> Shows your highest milestone badge and chip progress
            </>,
            <>
              Both cards can be <S>downloaded</S> as images, <S>copied to clipboard</S>, or <S>shared</S> via the Web Share API
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🔐 Security Settings" accent="text-info">
        <P>Available at the bottom of the Stats tab:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Change Password:</S> Registered accounts can update their password (enter current + new)
            </>,
            <>
              <S>Security PIN:</S> Set or change your 6-digit PIN. Required for password recovery
            </>,
            <>If you have a PIN, you must enter the current one before setting a new one</>,
            <>Guest accounts cannot use Security Settings (no password to recover)</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="📊 Stats Display" accent="text-emerald-300">
        <P>The Stats tab shows your key performance metrics:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Level & XP:</S> Current level and an XP bar showing progress within the current level (X / 200 XP — identical to the lobby header)
            </>,
            <>
              <S>Chips:</S> Banked wallet balance and current Arena Entry arena tier
            </>,
            <>
              <S>K/D Ratio:</S> Lifetime real-player kills (bot eliminations don't count), deaths, and kill/death ratio
            </>,
            <>
              <S>Win Stats:</S> Total runs, extractions, and extraction rate percentage
            </>,
            <>
              <S>Account Age:</S> Days since account creation
            </>,
            <>
              <S>Milestone Tier:</S> Current badge and next tier target
            </>,
            <>
              <S>Tag & Referral:</S> Copy your VM-XXXXXX tag and referral code
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📜 Match History Tab" accent="text-amber-300">
        <P>Switch to the History tab to review your matches:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Filter:</S> All matches, Extracted only, or Collided only
            </>,
            <>Shows arena type, score, chips won/lost, kills, duration, and timestamp</>,
            <>Uses client-side cache for offline viewing, synced with server data</>,
            <>Paginated — loads 25 matches at a time</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🚀 Guest Upgrade" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>Guest accounts see an <S>upgrade banner</S> at the top of the Stats tab</>,
            <>Click to add an email and password, converting to a registered account</>,
            <>All progress carries over: chips, stats, cosmetics, streaks, friends, and clan memberships</>,
            <>You keep your VM-XXXXXX tag after upgrading</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚠️ Danger Zone — Delete Account" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>At the bottom of the Stats tab: a <S>Delete Account</S> button</>,
            <>
              Requires <S>two confirmations</S> — a Delete Account dialog, then a final "Yes, Delete My Account" tap
            </>,
            <>Permanently removes: chips, stats, cosmetics, friends, match history, clan memberships</>,
            <>
              <S>This action is irreversible and cannot be recovered</S>
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🛡️ Leaderboard Identity Integrity" accent="text-amber-300">
        <P>Important note about how your identity appears on leaderboards:</P>
        <Bullets
          gap={2}
          items={[
            <>
              Leaderboards display your <S>current</S> Challenger Handle and Faction Region (live, not historical snapshots)
            </>,
            <>
              If you change your name or country, <S>all leaderboards update immediately</S> to show the new identity
            </>,
            <>
              Your <S>VM-XXXXXX tag is always shown alongside your name</S> — this is your permanent, unchangeable identity that links all your entries across time
            </>,
            <>
              The <S>cooldowns (30 days for name, 7 days for country)</S> limit how often identity can change, keeping leaderboards stable during ranking periods
            </>,
            <>
              Hall of Fame entries also display your <S>current</S> name — your permanent VM-tag keeps each record linked to you, and the chips you had at induction stay frozen forever
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
