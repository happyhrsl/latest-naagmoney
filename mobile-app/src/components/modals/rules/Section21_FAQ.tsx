// Section 21 — FAQ
// Native port of venom-arena-client/src/components/modals/rules/Section21_FAQ.tsx
// All 88 Q&A pairs are transcribed verbatim from the web source (HTML entities
// such as &amp;/&quot;/&apos; decoded to their literal characters).

import React from 'react';
import { View } from 'react-native';
import { Section, FaqItem } from './_helpers';

const FAQ: Array<{ q: string; a: string }> = [
  {
    q: 'Do I lose my banked chips if I crash?',
    a: 'No! Your banked chips are 100% safe. You only lose the Arena Entry chips carried in that specific match.',
  },
  {
    q: 'How does the referral program work?',
    a: 'Every player gets a referral code (VIPER-XXXX format) — find it in Profile → Tag & Referral. Share it with a friend; they enter it in the Referral Code field while registering (it can only be entered during registration). Once your friend completes 5 matches, you BOTH automatically receive 2,500 chips. Track your referred friends and their progress in Profile → Referrals.',
  },
  {
    q: 'How do I get the email verification bonus?',
    a: 'Register with email and password, then verify your email from the banner in Profile → Stats. Verification credits +850 chips instantly (150 starter + 850 bonus = 1,000 total). The bonus is one-time per account. Social-login accounts are verified automatically, and guests who upgrade can verify afterwards too.',
  },
  {
    q: 'Why do I need to select my country?',
    a: 'Your country decides which regional server you play on — the nearest one, for the lowest latency. Guests pick it on the login screen; registered players pick it during registration. You can change it later in Profile → Stats → edit, once every 7 days (Faction Region cooldown).',
  },
  {
    q: 'Why do I see an ad before joining an online arena?',
    a: 'Online arena joins require one short rewarded ad, which unlocks 10 minutes of unlimited entries (each entry still pays its own Arena Entry). Ads appear ONLY on this join screen — never during gameplay. Time Pass holders never see any ads.',
  },
  {
    q: 'What is a Time Pass and what are Virtual Tickets?',
    a: 'A Time Pass (bought in the mobile app via Google Play / App Store billing) removes ALL ads for its duration — 5 days to 1 year — and bundles Virtual Tickets upfront. Each Virtual Ticket is one completely free entry (no Arena Entry, no ad) to the Jade Corridor arena. Time stacks when you buy again. All pass and ticket purchases are final and non-refundable.',
  },
  {
    q: 'What happens to my chips on January 1?',
    a: 'Every wallet resets to zero for the New Year Championship — a fresh, equal start for everyone. Your level, stats, cosmetics, Ad-Free Time Passes and Virtual Tickets are completely untouched. Earn fresh chips through gameplay, claims and reward ads.',
  },
  {
    q: 'If I buy a Time Pass in December, do I lose the leftover days after January 1?',
    a: 'No. Time Pass time is real purchased time — it stacks and carries straight across the January 1 wallet reset. A 1-Year pass bought on December 18 stays ad-free until December 18 of the next year, and its Virtual Tickets are never removed. Only banked chips reset for the fresh championship season.',
  },
  {
    q: 'What is the graduated commission?',
    a: 'If ≤3 real players are in the arena, extraction is FREE (0%). If ≥4 real players, 20% commission applies (you keep 80%).',
  },
  {
    q: 'Why did my extraction restart from 0%?',
    a: "Any steering (changing direction) while extracting resets the 3-second progress to 0%. Forward gliding is natural and allowed — just don't turn!",
  },
  {
    q: 'What is the green ring near extracting players?',
    a: "When YOU are extracting, a white-to-green progress ring appears near your snake head. It's private — only you can see your own extraction ring.",
  },
  {
    q: "Can I Play Again if I don't have enough chips?",
    a: "No. Play Again checks your banked chip balance before letting you rejoin. If you don't have enough chips for the Arena Entry, you'll see an error and need to earn more chips first.",
  },
  {
    q: 'Can I extract at any time?',
    a: 'Yes! No minimum chip threshold and no zone restriction. Extract from anywhere on the map.',
  },
  {
    q: 'What happens to bots at score 100?',
    a: "Nothing special — that's a myth. Bots have no self-destruct: they always steer AWAY from the wall while harvesting and fighting. The breathing boundary can still catch a distracted bot, and a bot that dies at the wall vanishes cleanly (no food, no stars).",
  },
  {
    q: "Why does my practice arena have fewer bots than my friend's?",
    a: 'Practice bot crowds auto-scale to your device so the game stays smooth: full-power desktops get up to 500 bots, mid-range devices ~450, and phones/weak hardware ~350. The Play panel shows the exact count your device will simulate. Online arenas are unaffected — the server always runs the full 500.',
  },
  {
    q: 'Is the practice map infinite?',
    a: "No — that's outdated. Every practice arena is a bounded circle that breathes just like online: Easy 29,000px radius, Medium 20,000px, Hard 14,000px. Touching the edge is instant death there too, so watch the boundary during warmups.",
  },
  {
    q: 'Is this gambling?',
    a: 'No. Chips are free in-game soft currency with no real-world value. The Arena Entry is a gameplay risk mechanic, not a wager.',
  },
  {
    q: 'How does anti-cheat work?',
    a: 'Server is authoritative. All chip creation, food eating, collisions, extraction computed server-side. Client only sends steering input.',
  },
  {
    q: 'Do challenge missions carry over?',
    a: 'No. Daily missions reset every day at UTC midnight. Weekly missions reset every Monday at UTC midnight. Complete and claim before the period ends!',
  },
  {
    q: 'Can I claim a mission reward twice?',
    a: 'No. Each mission can only be claimed once per period. The server prevents double-claiming — even if you refresh or use a different browser.',
  },
  {
    q: 'Do I earn XP when I die?',
    a: 'Yes — XP (score ×5 + kills ×50, scaled by the arena multiplier) is awarded whether you extract or die. What you lose on death are your carried chips: they drop as stars for others. Extract safely to bank chips!',
  },
  {
    q: 'How do rewarded ads work?',
    a: 'Inside the mobile app, the Claims → Bonus tab offers Reward Ads: watch a real rewarded video and 50 chips are credited to your wallet automatically after Google verifies the watch server-side. Max 12 ads per day (600 free chips).',
  },
  {
    q: 'What are the milestone badges (Rookie, Bronze, Silver, Gold, Platinum, Diamond, Omega)?',
    a: "Milestone badges represent your lifetime achievement level. They are automatically assigned based on your total banked chips: Rookie (0-99K), Bronze (100K+), Silver (500K+), Gold (1M+), Platinum (2.5M+), Diamond (5M+), Omega (10M+). Your badge upgrades instantly when you cross a threshold, and can downgrade if your banked chips drop below the requirement. Each time you reach a new tier, it's recorded in your Milestone History with the exact timestamp.",
  },
  {
    q: 'Can I lose my milestone badge?',
    a: 'Yes. Your badge is calculated from your current banked chip balance in real-time. If you buy into an arena with a high Arena Entry and die (losing those chips), your banked balance may drop below your tier threshold, causing a downgrade. Only extracted chips count!',
  },
  {
    q: 'How does tie-breaking work on the leaderboard?',
    a: 'When two players have the same banked chips, the system checks: (1) Higher level wins. (2) If still tied, the player who joined the game earlier wins (veteran advantage). You\'ll see a visible badge on tied rows — "⚔ Lower Lv" if they lost on level, or "🕐 Joined Later" if they lost on join date. This applies on every tab.',
  },
  {
    q: 'What is the Milestone History section?',
    a: "It's part of the Find Me rank summary card on the leaderboard. Each milestone you've reached displays the badge, chips you had when you achieved it, and the exact date/time (UTC). Only tiers you have actually reached are listed — milestones are recorded automatically the moment your banked chips cross a tier threshold.",
  },
  {
    q: 'How does Find Me work?',
    a: "Each leaderboard tab has its own Find Me button. Click it and the system checks if you're on the current visible list. If yes, it scrolls to your row and highlights it. If not (e.g., you're viewing a different country or tier), a Rank Summary Card appears showing your Global Rank, National Rank, Regional Rank, banked chips, level, clan tag, current milestone badge, and milestone history. On the Summit tab, Find Me shows your National (your country) rank instead of Summit rank. The card can be closed with the ✕ button — switching tabs hides it, and Find Me brings it back.",
  },
  {
    q: 'How do I reset my password if I forgot it?',
    a: 'Go to the Login page → click "Forgot Password?" → enter your registered email + 6-digit Security PIN → set a new password. This works instantly — no email verification needed. Important: you must have set a Security PIN during registration or in Profile → Security Settings. Without a PIN, password recovery is not available.',
  },
  {
    q: 'How do I change or set my Security PIN?',
    a: "Go to Profile → Agent Profile → Security Settings card. If you already have a PIN, enter your current PIN first, then set a new one. If you don't have a PIN yet, you can set one without entering a current PIN. Your PIN is required for password recovery — don't forget it!",
  },
  {
    q: 'How does social login (Google, Facebook, Apple) work?',
    a: "Click the provider button on the login page. You'll be redirected to sign in with your social account. After authorization, a NaagMoney account is automatically created (or linked if your social email matches an existing account). You get 150 starter chips and a VM-XXXXXX tag just like regular registration. No separate password needed.",
  },
  {
    q: 'Can I link a password to my social login account?',
    a: 'Yes! Go to Profile → Agent Profile → Security Settings. You can change your Security PIN there. If you need a full password (for email login), contact support. Your social login always works regardless.',
  },
  {
    q: 'How does championship registration work?',
    a: "Click Register on the Championships tab — one click, free entry, open to guests and registered players alike. It is NOT automatic: until you register, your online matches don't count toward the standings. Once registered, your VM-XXXXXX tag, match count, and standings are tracked server-side for the year.",
  },
  {
    q: 'What happens when the championship year ends?',
    a: 'On January 1st, the final ranking (registered players, most banked chips at year close) is locked: #1 gets 5M chips + crown title, #2–10 get 2.5M each, #11–50 get 1M each, #51–100 get 250K each — and all top-100 finishers are permanently inducted into the Hall of Fame. The year is archived in the Past Championship Archives section on the Championships tab. A new championship year begins immediately with a fresh registration and match counter.',
  },
  {
    q: 'How do clan rankings work in the championship?',
    a: "The CLAN tab sums the banked chips of all REGISTERED clan members into a clan total and ranks clans by it. Each clan row shows the member count, total chips, average chips per member, and the clan's top member. Only registered members contribute — register early so your clan gets full credit!",
  },
  {
    q: 'What is the Hall of Fame?',
    a: "The Hall of Fame is NaagMoney's permanent record of legendary players. There are two induction paths: (1) Milestone Induction — reach lifetime chip thresholds (1 Lakh to 1 Crore). (2) Championship Induction — finish in the top 100 of an Annual Championship. Once inducted, your record is permanent and can never be removed.",
  },
  {
    q: 'How do I get into the Hall of Fame?',
    a: "For milestones: simply play and bank chips. When your total banked chips cross a milestone threshold (100K, 500K, 1M, 2.5M, 5M, 10M), you're automatically inducted if it's your first time reaching that tier. For championships: finish in the top 100 of any Annual Championship year. Inductions are automatic.",
  },
  {
    q: 'What are the HOF badges?',
    a: 'Milestone badges: 🥉 Bronze Elite (100K+), 🥈 Silver Commander (500K+), 🥇 Gold Apex Vanguard (1M+), 💎 Platinum Sovereign (2.5M+), 🔮 Diamond Warlord (5M+), 👑 Omega Immortal God (10M+). Championship badges: 👑 Crown (#1), 🥈 Silver (#2-10), 🥉 Bronze (#11-50), 🛡️ Contender (#51-100). Your highest badge is displayed in the player inspector; on the leaderboard, inducted players are marked with a small golden HOF icon next to their name.',
  },
  {
    q: 'Can I be inducted into both milestone and championship HOF?',
    a: 'Absolutely! They are separate tracks. A player can hold multiple milestone inductions (one per tier) plus championship inductions (one per year). All appear in your HOF profile on the Hall of Fame tab.',
  },
  {
    q: 'Are HOF records permanent?',
    a: 'Yes. HOF entries are immutable once created. Even if your banked chips drop below a milestone threshold later, your HOF induction for that tier remains. Championship entries are finalized when the year ends and locked forever.',
  },
  {
    q: 'How do I create a syndicate?',
    a: 'Go to the Syndicates tab → click "Form Syndicate" → enter a Name (3+ chars), Tag (3-5 uppercase letters/numbers), Description, and pick an Emblem (6 preset options). You become the Leader automatically. You must not already be in a clan.',
  },
  {
    q: 'How do I join a syndicate, and how do invites work?',
    a: "Three ways in: (1) Request — Browse — Syndicates → Browse Clans → Request to Join. This sends a join request that the syndicate's Leader or Co-Leader must accept or reject (membership is NOT instant; you'll see a REQUESTED badge on the clan card and can tap it to cancel). (2) Invite — any member of a syndicate (not just the Leader) clicks Invite Player on their Member Roster and enters your VM tag; you'll see a rose badge on the Syndicates dashboard tile, and the invite (with Accept / Decline) appears at the top of the My Clan tab — accepting joins instantly. (3) Form your own — founding a syndicate makes you its Leader. You can only join while clanless and if the syndicate has space; joining any way automatically declines your other pending invites and join requests.",
  },
  {
    q: 'Can I be in multiple syndicates?',
    a: 'No. You can only be a member of one syndicate at a time. To join another, you must leave your current syndicate first.',
  },
  {
    q: 'What happens to my deposited chips if I leave a syndicate?',
    a: "You can now withdraw chips you deposited (up to what you put in) while you're still in the clan. However, if you leave, your unwithdrawn deposits are forfeited — they stay in the Treasury and cannot be recovered. Think carefully before leaving.",
  },
  {
    q: 'What happens if the Leader leaves?',
    a: "If the Leader leaves, the oldest Co-Leader is automatically promoted to Leader. If there are no Co-Leaders, the oldest member becomes Leader. If you're the last member, the syndicate is automatically disbanded.",
  },
  {
    q: 'How do weekly challenges work?',
    a: 'Four challenges are generated every Monday UTC: Treasury Target, Recruitment Drive, Syndicate Comms, and Deposit Streak. All scale with your clan level. Deposit Streak counts each deposit transaction (any member, any amount). When a challenge is complete, any Leader or Co-Leader can click Claim to add the reward chips to the Treasury and grant clan XP. Unclaimed challenges reset on the next Monday.',
  },
  {
    q: 'How does clan XP work?',
    a: 'Clan XP is earned two ways: (1) Deposits grant 5% of the deposited amount as XP. (2) Claiming a challenge grants 10% of the reward as XP. The XP needed to level up is Level × 1,000 (e.g. Level 2 needs 2,000 total XP, Level 3 needs 3,000 total XP). Leveling up is logged in the Activity Log.',
  },
  {
    q: 'What can a Co-Leader do?',
    a: 'Co-Leaders can: claim weekly challenges, kick Viper-ranked members, and participate in all clan activities. They cannot: edit clan settings, disband the clan, promote/demote other members, or kick other Co-Leaders. Max 2 Co-Leaders per clan.',
  },
  {
    q: 'Can the Leader transfer leadership?',
    a: 'Yes. The Leader can transfer leadership to any Co-Leader via the crown icon on the member roster. The current Leader becomes a Co-Leader, and the selected Co-Leader becomes the new Leader. This is irreversible for that session.',
  },
  {
    q: 'What happens when a syndicate is disbanded?',
    a: 'All members are removed from the clan, all activity logs and challenge records are deleted, and the Treasury chips are lost. Disbanding is permanent and can only be done by the Leader.',
  },
  {
    q: 'What is the Agent Profile?',
    a: 'The Agent Profile (Profile tab in lobby) is your personal command center with two tabs. The Stats tab shows your identity, level, chips, K/D, cosmetics loadout, shareable profile/milestone cards, security settings, and account management. The History tab shows your match history with filters for All, Extracted, or Collided matches. Settings is NOT in the profile — open it from the Settings button in the lobby header (next to Rules & Guide; inside the 3-dot menu on phones) for help & support, audio, mobile options (orientation, performance, vibration), legal & data, and app info.',
  },
  {
    q: 'How do I edit my name, country, avatar, or social links?',
    a: 'On the Stats tab of Agent Profile, click the edit icon (registered accounts). You can change: (1) Challenger Handle (30-day cooldown), (2) Faction Region / Country (7-day cooldown), (3) Avatar (pick a preset emblem or reset to your skin default — no cooldown), (4) Social links — Instagram, YouTube, Twitch (no cooldown). Click Save to apply all changes at once. If a cooldown is active, the save is blocked and remaining time is shown.',
  },
  {
    q: 'What are Profile Cards and Milestone Cards?',
    a: 'On the Stats tab, you can generate shareable image cards. The Profile Card shows your name, tag, country flag, level, chips, K/D, cosmetics, and social links. The Milestone Card shows your highest milestone badge and chip progress. Both can be downloaded as images, copied to clipboard, or shared via the Web Share API.',
  },
  {
    q: 'How do I change my password or Security PIN?',
    a: 'Scroll to the Security Settings card on the Stats tab. Registered accounts can change their password (enter current + new). You can also set or change your 6-digit Security PIN — this is required for password recovery. If you already have a PIN, enter the current one first. Guest accounts cannot use Security Settings.',
  },
  {
    q: 'How do I upgrade from Guest to Registered?',
    a: 'Guest accounts see an upgrade banner at the top of the Stats tab. Click it to add an email and password. All progress carries over — chips, stats, cosmetics, streaks, friends, and clan memberships. You keep your VM-XXXXXX tag.',
  },
  {
    q: 'Can I delete my account?',
    a: 'Yes. At the bottom of the Stats tab is a Danger Zone section with a Delete Account button. A Delete Account dialog appears first, then a final "Yes, Delete My Account" confirmation tap. This permanently removes all chips, stats, cosmetics, friends, match history, and clan memberships. This action is irreversible.',
  },
  {
    q: 'Can I change my display name?',
    a: 'Yes, but with a 30-day cooldown. Your Challenger Handle can only be changed once every 30 days. Go to Profile → Agent Profile (Stats tab) → click the edit icon. Your VM-XXXXXX tag is permanent and can never be changed — it is your true identity on all leaderboards and records.',
  },
  {
    q: 'Can I change my country/region?',
    a: 'Yes, with a 7-day cooldown. Your Faction Region can only be changed once every 7 days. Go to Profile → Agent Profile (Stats tab) → click the edit icon. The change takes effect immediately on leaderboards and championship standings. Your VM-XXXXXX tag remains the same.',
  },
  {
    q: 'Why is there a cooldown on name and country changes?',
    a: 'Without cooldowns, players on the leaderboard could change their name or country to impersonate others, confuse rivals, or exploit regional/national leaderboards. The cooldown limits how often identity can change. Note: leaderboards always show your CURRENT name and country (not historical snapshots), so the cooldown keeps entries stable during ranking periods. Your permanent VM-XXXXXX tag ensures identity continuity across all leaderboards.',
  },
  {
    q: 'If I change my name on the leaderboard, does my old name disappear?',
    a: 'Yes. Leaderboards display your current Challenger Handle in real-time — they do not store historical name snapshots. However, your permanent VM-XXXXXX tag is always shown alongside your name, so players can always identify you regardless of name changes. Hall of Fame entries also display your current name — your permanent VM-tag keeps each record linked to you, and the chips you had at induction stay frozen forever.',
  },
  {
    q: 'How do I add a friend?',
    a: 'Three ways: (1) Enter their VM-XXXXXX tag in the Add Friend bar at the top of the Social panel (uppercase or lowercase both work). (2) Go to Search Players tab, find them, and click Connect. (3) When killed by a real player, click "Add Friend" on the game-over screen. You can also click any player on the leaderboards or championship standings to open their profile and send the request from there. They must accept your request to become friends.',
  },
  {
    q: 'Where do I accept or reject a friend request?',
    a: "Open the Social panel (Friends & Search) → My Friends tab → Incoming Requests at the top, then click Accept or Decline. A red counter badge on the My Friends tab — and on the dashboard's Friends & Global Player Search tile — tells you when requests are waiting, so you never miss one. Your own outgoing requests are listed just below with a Pending badge.",
  },
  {
    q: 'What is the difference between Friends and Followers?',
    a: 'Friends require mutual acceptance — you send a request, they accept. Followers are one-way — anyone can follow you without your approval, and you can follow anyone without theirs. Following does NOT make someone your friend.',
  },
  {
    q: 'How does gifting work?',
    a: 'On the Friends tab, click "Gift +25c" on any accepted friend\'s card. 25 chips are deducted from you and credited to them instantly (atomic transaction). There\'s a 30-second cooldown per friend. You can only gift accepted friends — not pending requests or yourself.',
  },
  {
    q: 'What happens when I block someone?',
    a: 'They are removed from your friends list, cannot send you friend requests, and are hidden from your Search Players results. To undo, go to the expandable "Blocked Players" section on the Friends tab and click Unblock. This allows requests again but does NOT re-add them as a friend.',
  },
  {
    q: 'How do Rivals work?',
    a: 'Rivals are cosmetic tracking — no gameplay effect. Add a rival from the game-over kill screen ("Add Rival" button) or the Player Inspector. The Rivals tab shows your W/L record and win rate % against each rival. You can remove rivals or send them a friend request from the Rivals tab.',
  },
  {
    q: 'How does player search work?',
    a: 'The Search Players tab lets you find anyone by name or tag (300ms auto-debounce). You can also filter by country using the dropdown. Results show 20 players per page with a Load More button. Each result displays a relation badge (You / Connected / Sent / Accept / Connect) and key stats. Blocked players never appear in results.',
  },
  {
    q: 'What is the Highlights tab?',
    a: "The Highlights tab is the community showcase. It displays Match Cards (auto-published when a match is impressive enough) and Video Clips (player-submitted YouTube, YouTube Shorts, or Instagram links). The feed also shows a Live Stats Ticker with today's platform activity.",
  },
  {
    q: 'How do I get a Match Card on the Highlights feed?',
    a: 'Match Cards are auto-published when your match meets ANY threshold: Extraction with 5,000+ chips earned, Extraction with 3+ kills, OR Death with 5+ kills. No manual action needed — if your match is impressive enough, it appears automatically and instantly (no review required).',
  },
  {
    q: 'How do I submit a video clip?',
    a: 'Click the Share Clip button on the Highlights tab. Choose your platform (YouTube, YouTube Shorts, or Instagram — auto-detected from the URL), paste the video URL, add a title (5-120 chars) and optional description (300 chars max). Your clip enters "Pending" status and must be approved by an admin before it\'s visible to others. YouTube thumbnails are auto-extracted.',
  },
  {
    q: 'How is the "Top Play" spotlight chosen?',
    a: "Three-tier priority: (1) Admin-featured clip — if an admin has pinned one. (2) Today's best Match Card — highest chips extracted, then kills as tiebreaker. (3) Highest upvoted approved clip of all time. The spotlight updates on page refresh.",
  },
  {
    q: 'Can I undo an upvote?',
    a: 'Yes! Voting is a toggle: click 👍 Like again to remove your like, or click 👎 Dislike to switch your vote. One vote per player per clip is enforced at the database level, but you can change or remove it anytime.',
  },
  {
    q: 'Why is my submitted clip not showing up?',
    a: 'Video clips require admin review before becoming visible. Check the Highlights tab with "My Clips" toggled on — if your clip shows "Pending review" status, it\'s still waiting for review (target: 24 hours). If it shows "Rejected", it didn\'t meet community guidelines. Match Cards are auto-approved and appear instantly.',
  },
  {
    q: 'How do I withdraw chips from the clan treasury?',
    a: 'Enter the amount in the same deposit input field on the clan Overview tab and click the red "Withdraw" button. You can only withdraw up to what you personally deposited (your deposited amount is tracked individually). The treasury must have enough chips. If you leave the clan, your unwithdrawn deposits are forfeited.',
  },
  {
    q: 'How does the payout system work?',
    a: "Leader or Co-Leader enters an amount in the treasury input and clicks the green payout icon (Coins button) on a member's row. Those chips are deducted from the treasury and added directly to the member's personal bank. Use this to reward active members or distribute winnings.",
  },
  {
    q: 'What does the Clan Shop sell?',
    a: 'Three items: (1) Member Expansion (15,000c) — adds 5 member slots, repeatable. (2) XP Windfall (8,000c) — instant Level × 500 XP, repeatable. (3) War Shield (5,000c) — 7-day peace mode, no other clan can declare war on you. Can be purchased again 7 days after purchase (once the shield expires). Only the Leader can purchase, using treasury chips. The Shop appears on the Overview tab.',
  },
  {
    q: 'How do Clan Wars work?',
    a: "No separate arenas — members play normal matches. Step by step: (1) Leader declares war on a target clan and enters a wager (min 1,000c). (2) Both clans' treasuries are deducted the wager immediately — held in escrow. (3) Every member of BOTH clans plays their normal matches. After each match, the real-player kills (bot eliminations don't count) are automatically added to their clan's war score. (4) Check the Wars tab to see live score bars. (5) First clan to reach 50 total kills wins the entire pot (wager × 2). Only one active war per clan. War Shield (5,000c from shop) blocks declarations against your clan for 7 days.",
  },
  {
    q: 'Can I create multiple clans?',
    a: 'You can only be in one syndicate at a time. If you leave or disband your current clan, you can create a new one. There is no lifetime limit on how many clans you can create across your account.',
  },
  {
    q: 'What is the Cyber Pass?',
    a: 'The Cyber Pass (Season Pass) is a 20-tier progression reward system. You earn Pass XP by playing online matches (50% of your match XP, capped at 1,500/day) and tiers unlock automatically as your Pass XP accumulates — Tier 1 needs 0, Tier 20 needs 55,000 total Pass XP. Every tier contains an exclusive snake skin on BOTH tracks; 7 tiers per track also add a chip bonus on top (free: 200c–3,000c, elite: 500c–10,000c). The premium track needs the Elite Cyber Pass (100,000c one-time purchase).',
  },
  {
    q: 'How do I earn XP for the Cyber Pass?',
    a: "You earn XP from EVERY online match outcome — extraction or death. Match XP = (score × 5 + kills × 50) × the arena's reward multiplier, and 50% of it becomes Pass XP (capped at 1,500 Pass XP per day, resetting at midnight UTC). Daily challenge claims also add +25 Pass XP each — they share the same 1,500/day cap. Dying still earns XP — what you lose on death is your carried chips, never your XP.",
  },
  {
    q: 'Do Cyber Pass rewards carry over between seasons?',
    a: 'Currently there is only one season (Genesis). Claimed cosmetics are permanently added to your inventory and will not be removed, even if future seasons are introduced. Elite status is also permanent.',
  },
  {
    q: 'Can I claim pass rewards retroactively if I already have the Pass XP?',
    a: "Yes! Pass tiers are based on your total Pass XP, and progress never expires mid-season. If your Pass XP already meets a tier's requirement, it's already unlocked — just go to the Pass tab and click Claim (or Claim All). The server validates your Pass XP, so every tier up to your current progress is claimable right now.",
  },
  {
    q: 'Is the Elite Cyber Pass worth it?',
    a: "The Elite track contains 20 premium-exclusive skins (with bigger chip bonuses) that are NEVER sold in the Shop — they are only available through the pass. At 100,000c, it's a one-time purchase (no subscription). If you play regularly and plan to climb into the higher pass tiers, the elite skins alone are worth far more than the cosmetic shop prices.",
  },
  {
    q: 'Where do claimed pass cosmetics go?',
    a: 'Claimed cosmetics are added to your `unlockedSkins` inventory (server-persisted). To equip them, go to the Shop & Lab tab in Lobby Station (see Section 17). They appear alongside shop-purchased cosmetics and can be equipped as your active snake skin.',
  },
  {
    q: 'Will other players see my custom Genetic Lab skin?',
    a: "Only if you SAVE it to your inventory (max 5 slots). Saved designs are stored on your account and broadcast to everyone in online arenas — and they work on any device you sign in from. A design you only DEPLOY (without saving) lives in this browser only: you see it, but other players see a default skin, and it won't appear if you sign in elsewhere.",
  },
  {
    q: 'Do skins, backgrounds or face cosmetics affect gameplay?',
    a: 'No — every cosmetic in NaagMoney is purely visual. Your hitbox, speed, boost and score are identical no matter what skin, segment shape or background you equip. Arena backgrounds are fully static images with zero performance cost. Cosmetics change how you look, never how you play.',
  },
  {
    q: 'Are all face cosmetics free?',
    a: 'Yes — all 43 face cosmetics (Eyes, Mouth, Headgear, Wings, Nose, Hats, Goggles) cost nothing: click to equip, click again to unequip. They are stored on your device and rendered on your own snake in online and offline play. The only things that cost chips in the Shop & Lab are the 12 Premium character-face skins (2,000–4,500 chips).',
  },
  {
    q: 'How do player levels work?',
    a: "Every online match grants XP: (score × 5 + kills × 50) × the arena's reward multiplier — win or lose, extract or die. Each daily/weekly challenge claim adds +25 XP. Level N requires (N − 1) × 200 total XP, so every level costs a steady 200 XP. Your level sets your challenge tier (Novice 1–5, Operative 6–15, Veteran 16–30, Elite 31+) and its reward multiplier (×1.0/×1.5/×2.5/×4.0). It is shown in the header badge and on the Lobby HQ dashboard.",
  },
  {
    q: 'What is the difference between my Login Streak and Challenge Streak?',
    a: "They are two independent streaks. The LOGIN STREAK (Claims tab, also shown as 'Streak' on the dashboard) counts consecutive daily reward claims — it follows the 7-day reward cycle and can be protected with Streak Freezes. The CHALLENGE STREAK (Tactical Challenges header) counts consecutive days where you claimed ALL 3 daily challenges — it multiplies challenge rewards (×1.5 at 3 days, ×2.0 at 7 days, ×3.0 at 14 days) and cannot be protected by freezes. Missing either one resets only that streak, never both.",
  },
];

export function Section21_FAQ() {
  return (
    <Section title="21. FAQ" accent="text-info">
      <View style={{ gap: 10 }}>
        {FAQ.map((item, i) => (
          <FaqItem key={i} q={item.q} a={item.a} />
        ))}
      </View>
    </Section>
  );
}
