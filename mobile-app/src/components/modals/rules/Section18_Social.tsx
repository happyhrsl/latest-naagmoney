// Section 18 — Friends, Search & Social
// Native port of venom-arena-client/src/components/modals/rules/Section18_Social.tsx

import React from 'react';
import { Section, InfoCard, Bullets, NumList, S, P } from './_helpers';

export function Section18_Social() {
  return (
    <Section title="18. FRIENDS, SEARCH & SOCIAL" accent="text-info">
      <InfoCard title="🤝 Overview — 6 Sub-Tabs" accent="text-info">
        <P>
          The Social panel is your hub for connecting with other players. It contains <S>6 sub-tabs</S>:
        </P>
        <NumList
          gap={2}
          items={[
            <>
              <S>My Friends</S> — Friend list, requests, blocking, gifting, and your recent matches
            </>,
            <>
              <S>Followers</S> — Players who follow you (one-way follow system)
            </>,
            <>
              <S>Following</S> — Players you follow
            </>,
            <>
              <S>Rivals</S> — Tracked nemesis list with W/L stats
            </>,
            <>
              <S>Search Players</S> — Find any player by name, tag, or country
            </>,
            <>
              <S>Gift History</S> — Log of all sent and received chip gifts
            </>,
          ]}
        />
        <P>
          An <S>Add Friend</S> input bar is always visible at the top of the panel — enter a player tag (e.g. VM-89BE44) to send a request directly.
        </P>
      </InfoCard>

      <InfoCard title="👥 My Friends Tab" accent="text-emerald-300">
        <Bullets
          gap={2}
          items={[
            <>
              <S>Incoming Requests:</S> Shown at top with Accept / Decline buttons and player details (name, tag, level) — this is where you approve or reject a friend request
            </>,
            <>
              <S>Request badge:</S> The <S>My Friends</S> tab shows a red counter whenever requests are waiting, and the <S>Friends & Global Player Search</S> tile on the dashboard shows the same red badge so you never miss one
            </>,
            <>
              <S>Outgoing Requests:</S> Listed below with a "Pending" badge
            </>,
            <>
              <S>Friend Cards:</S> Each card shows name (clickable to inspect), NAAGMONEY tag, clan tag, online/offline status, level, and two action buttons:
            </>,
          ]}
        />
        <Bullets
          gap={2}
          indent
          items={[
            <>
              <S>Gift +25c</S> — Sends 25 chips to the friend (30-second cooldown per friend)
            </>,
            <>
              <S>Block</S> — Removes from friends and blocks future requests
            </>,
          ]}
        />
        <P>
          <S>Your Recent Matches</S> appear at the bottom — last 5 matches showing arena, mode (Online/Practice), chips gained/lost, kills, and time ago.
        </P>
      </InfoCard>

      <InfoCard title="🔎 Search Players Tab" accent="text-info">
        <P>A powerful player directory with real-time search:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Search:</S> Type a name or tag — results auto-update after 300ms debounce
            </>,
            <>
              <S>Country Filter:</S> Dropdown lists all 197 countries with player counts. Select one to browse players from that nation
            </>,
            <>
              <S>Results per page:</S> 20 players, with a "Load More" button for pagination
            </>,
            <>
              <S>Sort order:</S> By banked chips (when searching by name/tag) or by last seen (when browsing by country only)
            </>,
            <>
              <S>Blocked players are excluded</S> from all search results
            </>,
            <>Each result shows: flag, name (clickable to inspect), online dot, tag, clan tag, chips, and level</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🏷️ Search Relation Badges" accent="text-amber-300">
        <P>Each search result shows a status badge based on your relationship with that player:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>"You"</S> — Your own profile (gray, non-interactive)
            </>,
            <>
              <S>"Connected"</S> — Already accepted friends (green, with ✓ icon)
            </>,
            <>
              <S>"Sent"</S> — You sent a pending request (amber, with clock icon)
            </>,
            <>
              <S>"Accept"</S> — They sent you a pending request (blue, with + icon)
            </>,
            <>
              <S>"Connect"</S> — No relationship yet (bronze button — click to send a friend request)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🎁 Gifting System" accent="text-amber-300">
        <Bullets
          gap={2}
          items={[
            <>
              Send <S>25 chips</S> to any accepted friend via the "Gift +25c" button
            </>,
            <>
              <S>30-second cooldown</S> per friend (UI-enforced, button shows "Cooldown…")
            </>,
            <>
              Gifts are <S>atomic transactions</S>: chips are deducted from you and credited to them instantly
            </>,
            <>
              You <S>cannot gift yourself</S> and can only gift <S>accepted friends</S> (not pending)
            </>,
            <>
              All gifts are tracked in the <S>Gift History</S> tab — filterable by All / Sent / Received
            </>,
            <>Each entry shows: direction (📤 Sent / 📥 Received), player name + tag, time ago, and amount</>,
          ]}
        />
      </InfoCard>

      <InfoCard title="🚫 Blocking" accent="text-rose-300">
        <Bullets
          gap={2}
          items={[
            <>
              Block any friend from their friend card — this <S>removes them from your friends list</S> and blocks them
            </>,
            <>
              Blocked players <S>cannot send you friend requests</S>
            </>,
            <>
              Blocked players are <S>hidden from Search Players results</S>
            </>,
            <>View and manage blocked players via the expandable "Blocked Players" section on the Friends tab</>,
            <>
              Click <S>Unblock</S> to allow them to send requests again (does NOT re-add as friend)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="👤 Followers & Following (One-Way Follow)" accent="text-info">
        <P>Separate from the mutual friend system — following is one-way:</P>
        <Bullets
          gap={2}
          items={[
            <>
              <S>Followers tab:</S> Shows everyone who follows you. Click "Follow Back" to follow them back (or "Following" badge if already following)
            </>,
            <>
              <S>Following tab:</S> Shows everyone you follow, with an "Unfollow" button
            </>,
            <>Follow can be done from: the Followers tab, player inspector modal, or Rivals tab</>,
            <>
              Following someone does <S>NOT</S> make them your friend — friend requests are separate
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="⚔️ Rivals" accent="text-orange-300">
        <Bullets
          gap={2}
          items={[
            <>
              Rivals are <S>cosmetic tracking</S> — no gameplay effect or bonus
            </>,
            <>
              Add a rival by clicking <S>"Add Rival"</S> on a game-over kill screen or from the Player Inspector
            </>,
            <>
              Each rival card shows: name (clickable to inspect), tag, <S>W/L record</S> (times they killed you vs. you killed them), and <S>win rate %</S>
            </>,
            <>
              Actions per rival: <S>+Friend</S> (send friend request) and <S>Remove</S> (remove from rivals list)
            </>,
          ]}
        />
      </InfoCard>

      <InfoCard title="💬 Ways to Connect with Players" accent="text-pink-300">
        <P>
          There are <S>4 ways</S> to interact with other players:
        </P>
        <NumList
          gap={2}
          items={[
            <>
              <S>Add Friend bar</S> — Enter a player's VM tag (VM-XXXXXX) at the top of the Social panel to send a direct request
            </>,
            <>
              <S>Search Players tab</S> — Find anyone by name/tag/country and click "Connect"
            </>,
            <>
              <S>Game-Over Kill Screen</S> — When killed by a real player, buttons appear: View Profile, Add Rival, Add Friend
            </>,
            <>
              <S>Player Inspector</S> — Click any player name (leaderboards, friends, search) to open their profile, then follow or send friend request
            </>,
          ]}
        />
      </InfoCard>
    </Section>
  );
}
