// Section 9 — In-Game HUD Explained
// Native port of venom-arena-client/src/components/modals/rules/Section09_HUD.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S } from './_helpers';

export function Section09_HUD() {
  return (
    <Section title="9. IN-GAME HUD EXPLAINED" accent="text-info">
      <InfoCard title="Top-Left: Exit, Connection & Status Stack" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Exit button (✕):</S> Top-left corner. Leaves the match (online: you forfeit your carried chips)
            </>,
            <>
              <S>Connection badge:</S> Next to it — <S>LIVE</S> (green) when connected, or the current status (e.g. CONNECTING / DISCONNECTED) in red
            </>,
            <>
              <S>Minimap:</S> Always-on circular radar below the exit button — shows you, other snakes and the arena edge
            </>,
            <>
              <S>Rank:</S> Under the minimap — "Rank X / Y" among all alive snakes
            </>,
            <>
              <S>Carried Chips (online only):</S> Under the rank — your carried chip total plus the breakdown ("Arena Entry + stars collected"). Hidden in offline practice
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Top-Right: Best Ever & Arena Leaderboard" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Best Ever:</S> Your all-time high score for quick reference
            </>,
            <>
              <S>Arena Leaderboard (top 10):</S> Toggle between <S>Chips</S> (default — carried chips) and <S>Score</S> (body length, 👑 crown for #1)
            </>,
            <>
              Your entry is <S>highlighted in green</S>
            </>,
            <>
              <S>Empty state:</S> "No chip holders yet" / "Waiting..."
            </>,
            <>In Score view, bots appear too; in Chips view only chip holders are listed (bots carry no chips)</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Bottom Edge: Score, Kills & Action Buttons" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Score:</S> Bottom-center card — your current body length/score
            </>,
            <>
              <S>Kills:</S> Bottom-right card — opponents you've eliminated
            </>,
            <>
              <S>BOOST button:</S> Bottom-left orange button (B / Left Click). Hold to boost — drains score, drops food
            </>,
            <>
              <S>EXTRACT button:</S> Bottom-left amber button (E / Right Click). Hold for 3s to bank your carried chips
            </>,
            <>
              <S>Keyboard:</S> WASD/Arrows steer, Space/Shift/B boost, hold E to extract
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="Overlays & Indicators" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Extraction ring:</S> White-to-green ring around your head while extracting (only you can see it)
            </>,
            <>
              <S>Death screen:</S> "ELIMINATED" card with your killer highlighted, plus View Profile / Add Friend / Add Rival actions and your banked/lost summary
            </>,
            <>
              <S>Spectating:</S> After death you can watch the arena while the death card floats over the action
            </>,
            <>
              <S>Disconnect grace:</S> If you drop, your snake stays alive for 12 seconds so you can reconnect
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
