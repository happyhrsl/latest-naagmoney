# PWA ↔ App Parity Audit — Full Difference List
Audited: App `naagmoney-native` (build nm-native-20261123.16-ui-pwa-parity) vs website repo `NMVA/venom-arena-client` @ origin/main `0d7e33d` (local repo verified 0 commits behind GitHub).
Method: 5 exhaustive per-area diffs + manual theme/font/console sweep. Ground truth = website source files, line-referenced.

## ROOT CAUSES (why it was never 100% identical)
1. **Native light mode never re-skins panels.** Every panel file creates its styles via module-scope `StyleSheet.create` (e.g. ChampionshipsPanel.tsx:1914) which BAKES dark token values at import time, and none of the 13 panels subscribe to `useThemeVersion()` (only shell files do). On native, switching to Light re-skins only ui.tsx primitives + shell; panel interiors stay dark. On web the CSS-var bridge rescues exact-token values only.
2. **`LIGHT_TOKENS` drifted from the website's light CSS.** Web `globals.css` html.light remaps: text-slate-300→#1e293b, text-slate-400→#0f172a, text-slate-500→#1e293b, text-slate-600→#334155, border-slate-800→#fde68a, bg-slate-800→#f8fafc, text-white→#0f172a, text-red/rose→#b91c1c, amber/yellow/gold/orange→#b45309, emerald→#047857, pink→#be185d, text-info→#0369a1. App had slate300 #475569, slate400 #334155, slate500/info #64748B, slate600 #475569, border #FCD34D, radius 10 — all wrong.
3. **Hardcoded accent hexes that never flip in light mode** (web flips them via CSS): #FCD34D amber-300, #6EE7B7 emerald-300, #FDE047 yellow-300, #FDBA74/#FB923C orange, #FDA4AF/#FB7185/#FCA5A5/#F87171 rose/red, #F472B6 pink, #E2E8F0 slate-200, rgba(2,6,23,x) slate-950 surfaces, rgba(30,41,59,x) slate-800 borders — dozens of occurrences per panel.
4. **Fonts: web `font-black` (900) downgraded to Bold 700** — Geist 800/900 cuts exist in @expo-google-fonts/geist but were never loaded (fonts.ts:41-44).
5. **Console warnings**: 4 files use `useNativeDriver: true` unconditionally (ChampionshipsPanel:610-611, AdFreePanel:384-385, ClansPanel:79-80, Leaderboards:449-450) — web falls back to JS animations with the reported warning. The `[Violation] 'message' handler took 189ms` is RN-Devtools postMessage overhead during the initial render of a 2400-line panel — not fixable app-side beyond reducing re-render scope.

## A. CHAMPIONSHIP TAB (user-reported)
- A1 hero order REVERSED: app renders title "2026 ANNUAL…" first then the 3 badges; web renders badges OFFICIAL 1-YEAR TOURNAMENT / DB-BACKED REGISTRATION / JAN 1 HALL OF FAME PAYOUT FIRST, title below (championships.tsx:380-389).
- A2 countdown header: app stacks label over payout date; web is one row justify-between with Timer icon (12px amber-300) before label.
- A3 badge icons 12px vs web 10px; title letterSpacing +0.5 vs web tracking-tight (−0.45); badge/label letterSpacing 2 vs web 1; hero glow blob (amber-500/10 top-right) missing; hero rhythm 6/12px not uniform 8px.
- A4 season block renders before register-check completes; web hides PlayerStatusCard until `regChecked`.
- A5 "PLAYER AHEAD" label + missing third line — web: "▲ POSITION" + "Nobody ahead of you".
- A6 status icons 12px vs web 14/14/16 (Trophy/Swords/Gift/Users).
- A7 summary card missing amber gradient chrome (border-amber-500/20, from-amber-950/15→to-slate-950/60).
- A8 JOIN CTA missing Trophy icon + "REGISTERING…" label not in web + registered state should be gray bg-slate-800/text-slate-500.
- A9 limit track missing border-slate-800; tiers heading 12px/700 vs web 14px/900.
- A10 standings toolbar: web = ONE slate-950 strip with tabs + search on same row; search ✕ INSIDE input; NATIONAL tab uses Flag icon not 🚩; scope icons 14px.
- A11 Find-Me card shows "+…c" (web: no plus) and GAMES PLAYED value white (web slate-300).
- A12 loading "standings…" 24px/11px vs web 32px/12px; empty state styled white-bold vs web slate-500 with Users icon (clan view).
- A13 row chevron: web = ChevronDown rotating 180° when expanded; app = static ChevronRight. "Games:" value should be mono slate-300. Profile pill = Eye icon 10px + "Profile" not "👁 Profile".
- A14 clan row shows "[TAG] Clan Name" collapsed — web mobile shows "[TAG]" only; clan count 10px vs 11px; myClan meta 11px vs 12px; separator dot slate-400 vs slate-600.
- A15 podium cells missing per-place gradients (slate-200/5, amber-950/30, orange-950/15 → slate-900) + corner glow blobs + Award icon in HOF pill.
- A16 pagination rendered OUTSIDE board shell — web keeps it inside (border-t); missing horizontal padding 16px; page-size pills vs web select dropdown; Prev/Next text visible on mobile — web hides labels (chevron icons only).
- A17 archives show "LOADING ARCHIVES…"+spinner — web renders nothing until fetch resolves; History icon 14 vs 16; header pad 12 vs 16; row gap 10 vs 12.
- A18 registration error copy: raw e.message fallback vs web "Registration failed (server error ${res.status})."
- A19 no signed-out branch (web: NotSignedIn card); MicroLabel weight 700 vs web 400 mono.

## B. THEME / COLOR / FONT (user-reported, both modes)
- B1 LIGHT_TOKENS drift (see root cause 2) + radius 10 vs 16.
- B2 missing accent tokens with light values: amber300, emerald300, yellow300, orange300/400, rose300/400, red300/400, pink400, slate200/100 → all hardcoded usages must route through tokens so light mode flips (web values: amber/yellow/orange→#b45309, emerald→#047857, rose/red→#b91c1c, pink→#be185d, slate-200→#0f172a).
- B3 font-black 900 → mapped to 700 (fonts.ts) — hero/stat titles thinner than web.
- B4 PanelHeader title color baked at import (#FFFFFF) — unreadable in native light (web text-white → #0f172a).
- B5 leaderboard/HOF/dashboard/profile/shop/season/rewards/clips/arena/clans/social hardcoded dark hexes + rgba slate-950/800 surfaces that stay dark in light mode (full per-file line list in section D/E/F).

## C. CONSOLE WARNINGS (user-reported)
- C1 `useNativeDriver` web warning — fix with `Platform.OS !== 'web'` in the 4 files listed above (all other files already correct).
- C2 `[Violation] 'message' handler took 189ms` — RN devtools bridge overhead; mitigated by the useStyles memoization (styles rebuilt only on theme change).

## D. DASHBOARD / LEADERBOARDS / HALL OF FAME
- D1 Dashboard CTA: Swords icon before label (web page.tsx:945); Streak/Extracts/Best light-mode colors (#D97706/#059669/#D97706); Sparkles fallback in header when multiplier<=1; "+N XP" space; dark surfaces + gold CTA fills tokenized.
- D2 Leaderboards: per-tab spinner colors; 🏅→Award icon; ⚡→Zap icon; ⟳→RefreshCw 12px; ℹ️→Info icon 16px; empty state = Inbox icon + slate-500 (not white bold); Radio #FDA4AF; tab strip gap 4; national YOU weight 700; Last sync 11px; hardcoded hexes tokenized.
- D3 HOF: medal map WRONG ({2:'🥇',3:'🥈'} → web {2:'🥈',3:'🥉'}); milestone row tag removal; champions expanded clan suffix removal; ✨/🏆 → lucide icons; title fallback 'Milestone'; glow yellow-500/10; next-grad ends bronze; needed = reward token; per-tab spinner colors; empty slate-500/11px; row padding per-tab; inspect #7A5F3A/700; count ungrouped; bold "induction order"; signed-out shows header block (web: NotSignedIn only). 2026-11-25 FULL WEB-EXACT AUDIT (build .22, 390×844 dark AND light, live-measured): panel is 390px full-bleed top-flush (HomeScreen 'halloffame' joins panelContentFullBleed); Geist Mono real ExtraBold/Black cuts loaded (mono 800/900 mapped to GeistMono_800ExtraBold/900Black — web variable-font weights; stat/summary/chips values were Bold-700); milestones intro merged into ONE flowing Text (web body has no forced break — intro was 111.4px vs web 93.5px); page-size pills → single select-look box 53×21 (bg slate-900/border slate-700/r4/sans 10/15 + chevron, minWidth 53 = widest option, overlay menu opens upward) matching the web native <select>; light mode: emerald summary card catch-all now applies (#ECFDF5/#6EE7B7 — inline dark tint was overriding it), badge line #B45309+fw700, target glyph #0F172A, champions intro #FFFBEB/#FCD34D (bg-amber-950 flips; yellow-950 has NO light rule — milestones keeps tint), empty copy + Year:/Filter: labels bold #1E293B.

## E. PROFILE / SOCIAL / CLANS
- E1 Profile: "Logout"→"Sign Out" (+alert copy); championship card value/subLabel swap ("X / Y this year"); age = bare number (no " days"); save toast "Handshake secure! … 🔒"; IG/YouTube/Twitch chip borders; Friends/Followers/Following/Rivals title-case; lightbox separator "· #{tag}"; profile-card modal title/sub + "Copy"; Milestone Card header; tickets tone = reward token; email-verify copy trim + "Verify"; native-only SECURITY panel + OPERATOR PROFILE/LIFETIME RECORD/MATCH HISTORY headers removed (web has none); history empty title removed (web 2-line copy); stat cards missing per-card icons; stat value 14px/sub 11px.
- E2 Social: invite title #FCD34D→#E8C547; search flag chip slate-800/60 slate-700/60; clan badge bronze tone; Connected/Accept/You pill colors emerald/info/slate-800; placeholder #64748B; follow buttons sentence-case (Following/Follow Back/Unfollow/Pending/Cancel/Block + Check icon not ✓); GhostButton needs textColor prop (Gift/Block/Cancel amber-300/rose-300/emerald-300/bronze); "tap to expand/hide"→"click to expand"; gifts filter uppercase; +Friend bronze; W/R pills emerald-400/rose-400; rival tag no "Lvl"; invite toast "…Paste it anywhere."; search uses Load-more (web pagination — flagged, keep documented).
- E3 Clans: ⚙️/↩ emoji prefixes dropped (Settings/Leave); "💰 DEPOSIT"/"↩ Withdraw"→"Deposit"/"Withdraw"; quick deposit emerald-400/80; member action glyphs colored (Crown amber-300, promote bronze, demote rose-300, kick rose-400, payout emerald-300); "🏆 CLAIM"/"⚔️ DECLARE WAR"→"Claim"/"Declare War"; activity/challenges extra empty hints dropped; wars "🔒 Leader only" title dropped (web single line).

## F. SHOP / SEASON PASS / REWARDS / AD-FREE / CLIPS / ARENA
- F1 Shop: deploy CTA gold unless deployed (emerald→teal only when deployed); deploy-vs-save explainer paragraph; SkinCard active accent = EMERALD (badge/border), only PresetCard gold; equipped state emerald; inventory Equip slate-800/#CBD5E1 + Equipped #059669/white; "Legacy Default Skins" group dropped; SAVE TO INVENTORY tint #0F172A/emerald-800/40/#34D399; Save-Skin dialog CTA emerald-600; slot count emerald/900 on number only; step1 "crown node" copy + gold second sentence; step3 description line; ✨/👑 → Sparkles/Crown icons; preview segments 18.
- F2 Season Pass: tier Zap #F472B6 (pink); free Claim buttons #059669; 🔒→Lock icon; Claim-All hidden when track has 0 unclaimed.
- F3 Rewards: Flame icon quirk on hourly/calendar/history tabs; ready sparkle emerald-400; day icon tinted per state; history copy ", promos, and video ads"; Refer & Earn Users icon gold. 2026-11-25 full live audit (390x844 dark AND light): app-wide gold/economy tokens corrected to the oklch LIVE values (primary/gold #AB8000±1, gold-bright/reward/chips #BB9100, gold-dark #7B5900, bronze #614420, bronze-dark #392815, primary-fg #050506, info-semantics #43576C dark / #0369A1+#F0F9FF+#7DD3FC light, slate-300 #E2E8F0 — the old hexes came from stale CSS comments); web radius scale applied (xl=14, lg=10, sm=6); header 55px dark/57px light; claims panel full-bleed 390; tab strip wraps naturally (History row 2); CTAs web-exact (radius 14, pv 8, icons 16/20, tracking 0.55, no 44px floor, disabled = slate-800/500 recolor); milestones rhythm 4/2/4 + stretch row; TODAY pill/check badge sizes; hourly info surfaces per .text-info remaps; calendar stat cards p-12 + 18/28 mono values, day boxes radius 6, grid gap 4/2; bonus input h30/r10, Redeem r10/pv6; history empty = single 12px slate-500 line; MicroLabel lh 15; sonner toasts replace inline claim messages; GradientCTA icon paint-order fix (position:relative wrapper — icons were invisible under the absolute gradient); blob z -1.
- F4 Ad-Free: best-seller underlay from-pink-950/20 (rgba(80,7,36,0.2)); Buy CTA text #E2E8F0; Users icon emerald-400.
- F5 Clips: "✅ What to share:" emerald-400 (not amber); guidelines border/bg 0.2/0.05; clan tag boxed red chip; Highlights 48px gradient flame tile; Beat-this gradient red→amber + slate-500 body; charcount idle #475569 low #F87171; review Clock icon amber; vcard title 700; empty 🎬→Film slate-700.
- F6 Arena: active filter bg #1E293B; "Choose" #94A3B8; region rows drop flag emoji; "Or pick another regional server" divider label; no live count on Auto row; shard Buy-In stacked with full toLocaleString; shard name #CBD5E1; accent dot white/20 border + glow.

## G. SHELL / MODALS / AUTH / RULES
- G1 Header: icons #94A3B8→token; Sign Out red→token; ad-free badge emerald-500 tints (#10B981); right gap 2; dots border tokenized; menu danger bg red-950/40 token; logo 32px tile border gold-dark/30 + shadow; chips 12px ≥768px.
- G2 More-menu: tile colors tokenized (light deepens); sheet bottom = tab bar height (56) not +insets.
- G3 Settings: icon tile + "SETTINGS" + subtitle; left/right casing; 4 extra legal rows removed (web: Privacy + Delete only); LOG OUT row removed; theme seg/privacy/roadmap/copy-row light tokens + radius 8.
- G4 Rules: footer CTA emerald-600 (not gold); Section10 emerald tints; S13 note amber-400/80; helpers slate tints tokenized; hero gradient flips in light (white→#fffdfa→#fef3c7).
- G5 JoinGate: dark hardcoded set → theme tokens (light: white card, #fde68a border, dark text, gold buttons).
- G6 Dossier/Inspector: '✨…👑' emoji → Sparkles/Crown glyphs; slate-950 surfaces tokenized for light.
- G7 Auth: age-gate copy "Please confirm your age and accept the Terms to continue."; country copy "Please select your country — it decides your regional server."; guest gated until country+age; checkbox neutral fill; confirm-password eye toggle; banned screen rebuilt (dark card, skull tile, mailto link); forgot-password hint + "Check Your Email" success card; social buttons bg #0C0C0E; takeover order [Take over, Cancel]; Shield glyph not 🛡; hints #64748B; loading "Loading arena…".
- G8 Arena-choice modal (ARENA BUFFER ZONE) missing entirely — port for 450+ buffer-zone arenas per web arena-choice-modal.tsx.

## VERIFIED CLEAN
Tab bar order/labels/icons/colors, HUD geometry+copy, death/extract/connection overlays, rules section TEXT (all 22 sections incl. FAQ 88/88), pass catalogs/58 themes, share/toast copy, tab strips, IntroScreen skip pill, BloomBackdrop light blooms.
