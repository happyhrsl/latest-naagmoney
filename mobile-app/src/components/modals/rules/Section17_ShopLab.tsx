// Section 17 — Shop & Lab (Identity Workshop)
// Native port of venom-arena-client/src/components/modals/rules/Section17_ShopLab.tsx

import React from 'react';
import { Section, InfoCard, Bullets, S, P } from './_helpers';

export function Section17_ShopLab() {
  return (
    <Section title="17. SHOP & LAB — IDENTITY WORKSHOP" accent="text-info">
      <InfoCard title="🛍️ Shop & Lab Tab (Identity Workshop) — Overview" accent="text-info">
        <P>
          The <S>Shop & Lab</S> tab in the Lobby Station is your customization hub. It has <S>five views</S> (tabs at the top of the panel):
        </P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>My Inventory</S> — skins you already own (Cyber Pass claims + saved Genetic Lab designs)
            </>,
            <>
              <S>Backgrounds</S> — 8 free arena background themes
            </>,
            <>
              <S>Skin & Effect Gallery</S> — free preset skins + the Premium Shop (character-face skins)
            </>,
            <>
              <S>Genetic Pattern Lab</S> — design your own repeating body-segment skin
            </>,
            <>
              <S>Face Cosmetics</S> — eyes, mouths, headgear and more for your snake's head
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🐍 Skin Gallery — Free Presets" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              <S>73 preset skins, all free</S> — one click equips instantly, no chip cost, no ownership tracked
            </>,
            <>
              Filter chips: <S>All Items</S> (everything), <S>Ready Presets (Free!)</S>, <S>Premium Shop</S>, <S>Face Cosmetics</S>
            </>,
            <>Presets range from flag stripes (India, Germany, Brazil, Pride…) to animal, candy and cyber themes — each card shows a live wiggling preview</>,
            <>Purchased and pass skins you own also appear under the Premium Shop filter with an Equip button</>,
          ]}
        />
      </InfoCard>
      <InfoCard title="✨ Premium Shop — Character-Face Skins" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>12 exclusive character-face skins</S> (Panda Brawler, Lucky Frog, Boo Wraith, Turbo Tiger, Abyss Shark, Sly Fox, Circuit Bot, Nebula Grey, Shadow Shinobi, Reef Raider, Inferno Imp, Seraph Glow)
            </>,
            <>
              Prices: <S>2,000 – 4,500 banked chips</S> (shown on each card)
            </>,
            <>
              Buying deducts chips and <S>auto-equips</S> the skin in one step (server-validated, saved to your account)
            </>,
            <>If you can't afford a skin, the unlock is blocked and shows the chip cost needed</>,
            <>
              The full character head (face, ears, bandana…) <S>replaces your snake's head</S> and can't be reproduced in the Genetic Lab
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🧬 Genetic Pattern Lab" accent="text-info">
        <Bullets
          gap={2}
          items={[
            <>
              Build a stripe sequence from a <S>28-color palette</S> — up to <S>24 nodes</S>; click a node to remove it (first node is the crown/head side)
            </>,
            <>
              Pick <S>segment geometry</S> (10 styles: Smooth, Dragon, Armored, Crystal, Obsidian, Basilisk, Stellar, Fortress, Stingray, Phantom) and <S>taper physics</S> (4 styles)
            </>,
            <>
              Helpers: <S>Double</S> / <S>Mirror</S> the sequence (source sequence must be ≤ 12 nodes), <S>Mutate DNA</S> (random design), <S>Reset</S>
            </>,
            <>
              <S>Deploy</S> equips the design instantly (stored on this device only — other players see a default skin)
            </>,
            <>
              <S>Save to Inventory</S> persists the design to your account (max <S>5 slots</S>, named up to 30 chars) — usable on any device and <S>visible to other players in online arenas</S>
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🎒 My Inventory" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Pass & Premium Skins:</S> skins claimed from the Cyber Pass (free and elite tracks) — equip from here
            </>,
            <>
              <S>My Custom Designs:</S> your saved Genetic Lab creations (up to 5, shown with a live preview)
            </>,
            <>
              Custom slot counter (<S>x/5</S>) with a Save Current Lab Design shortcut
            </>,
            <>Deleting a custom design frees the slot; if it was equipped, the game falls back to your previous skin</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🖼️ Arena Backgrounds" accent="text-teal-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>8 free themes</S>: Classic Dark, Neon Synthwave, Venom Pit, Deep Ocean, Desert Pit, Blood Moon, Nebula, Championship Gold
            </>,
            <>
              Swatches use the <S>exact same painters as gameplay</S> — what you see is what you get
            </>,
            <>Themes tint the arena floor, the boundary ring and the minimap accent</>,
            <>
              Fully static — <S>zero performance cost</S>; one click to equip, applies in online and offline play
            </>,
          ]}
        />
      </InfoCard>
      <InfoCard title="🎭 Face Cosmetics" accent="text-pink-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>43 cosmetics, all free</S> across 7 slots: Eyes, Mouth, Headgear (ears/horns/crowns), Wings, Nose, Hats, Goggles
            </>,
            <>Each slot has its own sub-tab with rarity badges (Common → Legendary)</>,
            <>
              Click to equip, click again to <S>unequip</S> (toggle back to default)
            </>,
            <>
              Equipped on this device (browser storage), rendered on <S>your own snake</S> in both online and offline modes
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🛡️ Fair Play Note" accent="text-amber-300">
        <P>
          Cosmetics are <S>purely visual</S>. Every skin, background and face cosmetic has zero effect on gameplay — your hitbox, speed, boost and score are identical no matter what you equip.
        </P>
      </InfoCard>
    </Section>
  );
}
