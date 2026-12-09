// Section 20 — Highlights (Clips & Match Cards)
// Native port of venom-arena-client/src/components/modals/rules/Section20_Highlights.tsx

import React from 'react';
import { Section, InfoCard, Bullets, NumList, S, P } from './_helpers';

export function Section20_Highlights() {
  return (
    <Section title="20. HIGHLIGHTS (CLIPS & MATCH CARDS)" accent="text-orange-400">
      <InfoCard title="🔥 What Are Highlights?" accent="text-orange-300">
        <P>
          The <S>Highlights</S> tab is the community showcase where great matches and player-submitted clips live. Two types of content appear:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S tone="text-emerald-300">Match Cards</S> — Stat cards auto-published by the server when a match is impressive enough. Instantly approved, always visible.
            </>,
            <>
              <S tone="text-amber-300">Video Clips</S> — Player-submitted YouTube / YouTube Shorts / Instagram links. Require admin review before going live.
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="⚡ Match Cards — Auto-Published" accent="text-emerald-300">
        <P>
          No manual action needed — when a match of yours is impressive enough, the server automatically publishes a <S>Match Card</S> to the feed (arena name, chips earned/lost, kills, snake length, duration, and your clan tag). Any of these triggers it:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              Extraction with <S>5,000+ chips banked</S>
            </>,
            <>
              Extraction with <S>3+ kills</S>
            </>,
            <>
              Death with <S>5+ kills</S>
            </>,
          ]}
        />
        <P note>
          Real-stakes arenas only — Practice arenas never generate cards. Match Cards are <S>auto-approved</S> — no waiting. Video clips require admin review.
        </P>
      </InfoCard>
      <InfoCard title="📹 Submitting Video Clips" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              Click <S>Share Clip</S> on the Highlights tab
            </>,
            <>
              Choose platform: <S>YouTube</S>, <S>YouTube Shorts</S>, or <S>Instagram</S> (auto-detected from the URL)
            </>,
            <>Paste the video URL — YouTube thumbnails are auto-extracted</>,
            <>Title: 5-120 characters. Description: up to 300 characters (shown on your clip card)</>,
            <>Profanity filter applies (English + Hindi)</>,
            <>
              Submitted clips enter <S>"Pending"</S> status — visible only to you (labelled <S>Pending review</S> in My Clips) until an admin approves or rejects them
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title='🏆 Featured "Top Play" Spotlight' accent="text-amber-300">
        <P>
          The <S>Top Play</S> spotlight at the top of the feed shows the single best clip, selected by a 3-tier priority system:
        </P>
        <NumList
          gap={2}
          items={[
            <>
              <S tone="text-amber-300">Admin-Featured</S> — An admin has manually pinned this clip as the Top Play
            </>,
            <>
              <S tone="text-emerald-300">Today's Best Match Card</S> — The match-card from today with the most chips extracted (then most kills as tiebreaker)
            </>,
            <>
              <S tone="text-slate-300">Highest Upvoted Ever</S> — The most upvoted approved clip of all time
            </>,
          ]}
        />
        <P note>Only approved clips are eligible. The spotlight updates when you refresh the page.</P>
      </InfoCard>
      <InfoCard title="👍 Voting (Like / Dislike)" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              Every clip has <S>👍 Like</S> and <S>👎 Dislike</S> buttons
            </>,
            <>
              <S>One vote per player per clip</S> — enforced at the database level
            </>,
            <>
              <S>You can change or remove your vote</S> — click the same button again to undo it, or click the other one to switch
            </>,
            <>Must be logged in to vote</>,
            <>Like counts feed the Top Play fallback (highest upvoted ever)</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="📊 Live Stats Ticker" accent="text-info">
        <P>
          A stats bar at the top of the Highlights panel shows <S>today's live activity</S>:
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Matches</S> played today
            </>,
            <>
              <S>Extractions</S> completed today
            </>,
            <>
              <S>Chips earned</S> by all players today
            </>,
            <>
              <S>Kills</S> across all matches today
            </>,
            <>
              <S>Best extract</S> — the biggest Match Card extraction of the day
            </>,
            <>
              <S>Total players</S> registered on the platform
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🔍 Feed Controls" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>My Clips</S> toggle — Show only your own clips, including pending and rejected ones, each labelled with its review status
            </>,
            <>
              <S>Type Filter</S> — All, Match Cards only, or Video Clips only
            </>,
            <>
              <S>Infinite scroll</S> — the feed loads 40 clips at a time as you scroll; each section's <S>View All</S> page paginates 20 per page with search and sorting (Newest / Oldest / Most Upvoted)
            </>,
            <>
              Click a player's name to <S>inspect their profile</S>
            </>,
            <>Video clip cards open the video on the original platform in a new tab</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🛡️ Content Rules & Moderation" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>Submitted clips are reviewed by admins before going public</>,
            <>
              Profanity, spam, and inappropriate content will be <S>rejected</S>
            </>,
            <>Rejected clips are hidden from the public feed but preserved for audit</>,
            <>Shared Match Cards bypass moderation (system-verified data)</>,
            <>
              Admins can <S>feature</S> any approved clip to pin it as the Top Play spotlight
            </>,
            <>
              Target review time: within <S>24 hours</S> of submission
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
