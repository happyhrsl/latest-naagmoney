// ============================================================================
// AdFreePanel.tsx — Store: 6 Ad-Free Time Passes + Referrals tab
// (web AdFree.tsx port — LIVE-DOM measured 2026-11-24 at 390x844, dark AND
// light: full panel card chrome (p-12, radius 16, slate-900/60 + slate-800/80
// border) on a full-bleed station, header with border-b divider + Info-icon
// subhead, badge row gap-4 radius-10 with 24px label struts, web `info`
// token truth (#47576D dark / #0369A1 light — the oklch comment lies) and
// `reward` truth (#B49200 dark / #047857 light), web radius scale
// (lg=10 · xl=14 · 2xl=16), pass cards with the exact 8/14/6/6 rhythm,
// "Buy · $X" CTA, smartphone app-billing notice, legal + tickets
// note boxes with the full "Redeem them…" sentence, referral tab surfaces.)
// ============================================================================
// Native flow: react-native-iap purchase → server verify-pass → entitlement.
// APP-WISE PURCHASE INFO ONLY (owner directive 2026-11-27): this app NEVER
// shows the website's Stripe "Buy with card" banner or card-checkout CTAs —
// Apple 3.1.1 + Google Play Payments prohibit app-to-web purchase link-outs.
// Every surface below speaks Google Play / App Store billing: IAP devices buy
// via "Buy · $X" (Play Billing / StoreKit); when IAP is unavailable (web
// preview, dev builds, store module missing) the smartphone notice renders
// and the CTA toast points at the in-app store checkout. PASS_LEGAL_TEXT is
// shown verbatim (locked spec).

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  Animated,
  Platform,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import * as Clipboard from 'expo-clipboard';
import { Text } from '@/components/AppText';
import { apiJson } from '@/lib/api';
import { PASS_PLANS, PASS_LEGAL_TEXT, webPassPurchaseEnabled, type PassPlan } from '@/lib/pass-catalog';
import { REFERRAL_REWARD, REFERRAL_MATCH_THRESHOLD } from '@/lib/game-config';
import { theme, Panel, MicroLabel, Loading, GlowBlob, toast, useStyles, getThemeMode } from '@/components/ui';
import { monoFamily } from '@/lib/fonts';
import { useAuth } from '@/state/AuthProvider';
import { haptic } from '@/lib/haptics';
import { playSfx } from '@/lib/audio';
import {
  ShieldCheckIcon,
  ShieldAlertIcon,
  CreditCardIcon,
  SmartphoneIcon,
  InfoIcon,
  UsersIcon,
  CoinsIcon,
  TicketIcon,
  CopyIcon,
  CheckIcon,
  CrownIcon,
  RefreshCwIcon,
} from '@/lib/icons';
import {
  fetchPassProducts,
  purchasePassAndVerify,
  restoreEntitlements,
  iapAvailable,
  initIap,
  IapError,
  type StoreProduct,
} from '@/lib/iap';

type AdFreeTab = 'passes' | 'refer';

// Web AdFree.tsx:62-70 — GET /api/store/verify-pass response.
interface PassStatus {
  passActive: boolean;
  adFreeUntil: string | null;
  tickets: number;
}

// Web AdFree.tsx:424-429 — GET /api/player/referral response.
interface ReferralData {
  referralCode: string;
  hasReferrer: boolean;
  referrerName: string | null;
  referrerCode: string | null;
  referrals: Array<{ id: string; referredName: string; status: string; matchesPlayed: number; createdAt: string }>;
}

export function AdFreePanel() {
  const styles = useStyles(makeStyles);
  const { player, refresh } = useAuth();
  const [tab, setTab] = useState<AdFreeTab>('passes');
  const [passStatus, setPassStatus] = useState<PassStatus | null>(null);
  const [verifyError, setVerifyError] = useState<string | null>(null);
  const [products, setProducts] = useState<StoreProduct[] | null>(null);
  const [busy, setBusy] = useState(false);

  // Web parity: panel status = GET /api/store/verify-pass (web AdFree.tsx:72).
  const verifyPass = useCallback(async () => {
    if (!player) return;
    try {
      const d = await apiJson<PassStatus>('/api/store/verify-pass');
      setPassStatus({
        passActive: d?.passActive ?? false,
        adFreeUntil: d?.adFreeUntil ?? null,
        tickets: d?.tickets ?? 0,
      });
      setVerifyError(null);
    } catch {
      setVerifyError("Couldn't verify pass — Retry");
    }
  }, [player]);

  useEffect(() => {
    void verifyPass();
    if (iapAvailable()) {
      void initIap().then(() =>
        fetchPassProducts()
          .then(setProducts)
          .catch(() => setProducts(null)),
      );
    }
  }, [verifyPass]);

  // Web :97 — `const inApp = isNativeApp() && nativeBillingAvailable()`.
  const inApp = iapAvailable();
  // Single source of truth (pass-catalog.ts): Stripe web checkout is
  // intentionally disabled in this app → FALSE always. The old env-based
  // check (`EXPO_PUBLIC_STORE_WEB_ENABLED !== 'false'`) defaulted TRUE when
  // unset and leaked the WEBSITE's "Buy with card · Stripe" banner + CTAs
  // into the app whenever IAP was unavailable — website purchase info in a
  // native shell (store-review violation + owner-reported bug).
  const webPurchaseEnabled = webPassPurchaseEnabled();

  // Native buy flow (web :157-184) — buys directly from the CTA (no confirm
  // modal) and reports via toasts with the locked spec copy. Web :101-116:
  // a CTA tap with no checkout available fires the info notice — never a
  // dead disabled button.
  const buy = async (plan: PassPlan) => {
    if (!player) return;
    if (!inApp) {
      toast.info('Time Passes are purchased inside the NaagMoney Android/iOS app (Google Play / App Store billing).');
      return;
    }
    setBusy(true);
    playSfx('click');
    try {
      const result = await purchasePassAndVerify(plan, player.id);
      haptic('cash');
      playSfx('cash');
      toast.success(
        result.verify.alreadyCredited
          ? 'Pass already active on this account.'
          : `Time Pass activated! Ad-free for the pass duration + ${result.verify.ticketsGranted ?? plan.tickets} Virtual Tickets added.`,
      );
      await Promise.all([verifyPass(), refresh()]);
    } catch (e) {
      if (e instanceof IapError) {
        if (e.code !== 'PAYMENT_CANCELLED') toast.error(e.message);
      } else {
        toast.error('Network error. If you were charged, your pass activates automatically on next app start.');
      }
    } finally {
      setBusy(false);
    }
  };

  // Restore (web :263-287): GET /api/store/restore via restoreEntitlements(),
  // with the locked spec toast copy. The optimistic setPassStatus mirrors the
  // web's post-restore badge refresh before the server re-verify lands.
  const restore = async () => {
    setBusy(true);
    try {
      const data = await restoreEntitlements();
      const ent = data?.entitlements as
        | { hasActiveTimePass?: boolean; adFreeUntil?: string | null; tickets?: number }
        | undefined;
      if (ent?.hasActiveTimePass) {
        toast.success('Purchases restored — your Ad-Free Pass is active.');
      } else {
        toast.info('No active purchases to restore.');
      }
      setPassStatus((prev) =>
        prev
          ? {
              ...prev,
              passActive: ent?.hasActiveTimePass ?? false,
              adFreeUntil: ent?.adFreeUntil ?? null,
              tickets: ent?.tickets ?? prev.tickets,
            }
          : prev,
      );
      await Promise.all([verifyPass(), refresh()]);
    } catch {
      toast.error('Could not restore purchases. Try again later.');
    } finally {
      setBusy(false);
    }
  };

  const tickets = passStatus?.tickets ?? player?.tickets ?? 0;

  const tabs: Array<{ id: AdFreeTab; label: string; icon: React.ReactNode }> = [
    { id: 'passes', label: 'Ad-Free Passes', icon: <ShieldCheckIcon size={14} color={tab === 'passes' ? theme.emerald300 : theme.slate400} /> },
    { id: 'refer', label: 'Referrals', icon: <UsersIcon size={14} color={tab === 'refer' ? theme.emerald300 : theme.slate400} /> },
  ];

  return (
    <View style={styles.panelRoot}>
      {/* STN-05 decor (web :194): emerald glow blob, -top-12 -right-12 w-56 (224) */}
      <GlowBlob color="rgba(16,185,129,0.1)" size={224} style={{ top: -48, right: -48 }} />

      {/* Header (web :197-295): heading block + badge row over a border-b
          divider. Mobile: flex-col gap-2 mb-2 pb-2 → 8/8/8 + 1px slate-800
          line (LIVE-DOM: header 141px tall at 390w). */}
      <View style={styles.header}>
        <View style={{ gap: 4 }}>
          <View style={styles.headingRow}>
            <ShieldCheckIcon size={16} color={theme.emerald400} />
            <Text style={styles.panelHeading}>Go Ad-Free</Text>
          </View>
          {/* web :203-206 — the subhead is a flex row with a 12px Info icon */}
          <View style={styles.subheadRow}>
            <InfoIcon size={12} color={theme.mutedForeground} />
            <Text style={styles.panelSubhead}>
              One-time Time Passes remove every ad and bundle free Jade Corridor tickets. Or invite friends — you both earn chips. Ads never interrupt gameplay.
            </Text>
          </View>
        </View>

        {/* Badge row (web :209-294): gap-1 (4px) on mobile, pills px-1.5 py-0.5
            rounded-lg (10px). MicroLabel line box = 24px (CSS strut) → the
            pill measures 46.5px tall on the PWA. */}
        <View style={styles.badgeRow}>
          <View style={[styles.walletBadge, { borderColor: styles.awallet.borderColor, backgroundColor: styles.awallet.backgroundColor }]}>
            <CoinsIcon size={12} color={theme.amber400} />
            <View>
              <MicroLabel style={styles.badgeMicro}>Your Wallet</MicroLabel>
              <Text style={styles.walletValue}>{(player?.bankedChips ?? 0).toLocaleString('en-IN')}c</Text>
            </View>
          </View>
          {passStatus?.passActive ? (
            <View style={[styles.walletBadge, { borderColor: styles.apass.borderColor, backgroundColor: styles.apass.backgroundColor }]}>
              <ShieldCheckIcon size={12} color={theme.emerald400} />
              <View>
                <MicroLabel style={styles.badgeMicro}>Ad-Free Pass</MicroLabel>
                <Text style={[styles.walletValue, { color: theme.emerald300 }]}>
                  until {passStatus.adFreeUntil ? new Date(passStatus.adFreeUntil).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '—'}
                </Text>
              </View>
            </View>
          ) : null}
          {/* P2-FETCH-ERRORS parity: retry badge only when no pass data loaded */}
          {verifyError && !passStatus ? (
            <Pressable onPress={() => void verifyPass()} style={[styles.walletBadge, { borderColor: styles.aretry.borderColor, backgroundColor: styles.aretry.backgroundColor }]}>
              <ShieldAlertIcon size={12} color={theme.rose400} />
              <RefreshCwIcon size={12} color={theme.rose400} />
              <Text style={styles.retryText}>{verifyError}</Text>
            </Pressable>
          ) : null}
          <View style={[styles.walletBadge, { borderColor: styles.atickets.borderColor, backgroundColor: styles.atickets.backgroundColor }]}>
            <TicketIcon size={12} color={styles.rewardColorHex} />
            <View>
              <MicroLabel style={styles.badgeMicro}>Tickets</MicroLabel>
              <Text style={[styles.walletValue, { color: styles.rewardColorHex }]}>{tickets.toLocaleString('en-IN')}</Text>
            </View>
          </View>
          {/* Apple Guideline 3.1.1: Restore is the last pill in this row
              (web :263-293) — re-fetches the server entitlement on reinstall /
              device switch without re-charging the user. */}
          <Pressable
            onPress={() => void restore()}
            style={({ pressed }) => [styles.restorePill, pressed && { opacity: 0.8 }]}
          >
            <RefreshCwIcon size={10} color={theme.slate300} />
            <Text style={styles.restoreText}>Restore</Text>
          </Pressable>
        </View>
      </View>

      {/* Ticket explainer (web :298-301): px-2.5 py-1.5 rounded-lg, info/30
          border + info/10 bg, 10px leading-snug (13.75), reward Ticket icon */}
      <View style={styles.infoBox}>
        <TicketIcon size={12} color={styles.rewardColorHex} />
        <Text style={styles.infoText}>
          <Text style={styles.infoStrong}>What are Tickets?</Text> Each ticket = one free entry (no Arena Entry, no ad) to the{' '}
          <Text style={styles.infoStrong}>Jade Corridor</Text> online arena — a 1,000-chip arena. Bundled with every Time Pass. Redeem at the arena join screen (Join with Ticket).
        </Text>
      </View>

      {/* Tabs (web :187-190 + :304-319): gap-2 row, mb-2; buttons px-2.5 py-1
          rounded-lg (10px) 10px bold, icons 14 */}
      <View style={styles.tabRow}>
        {tabs.map((t) => (
          <Pressable
            key={t.id}
            onPress={() => {
              haptic('tickOn');
              setTab(t.id);
            }}
            style={[styles.tabBtn, tab === t.id ? styles.tabBtnActive : null]}
          >
            {t.icon}
            <Text style={[styles.tabLabel, tab === t.id ? { color: theme.emerald300 } : null]}>{t.label}</Text>
          </Pressable>
        ))}
      </View>

      {tab === 'refer' ? (
        <ReferralTab />
      ) : (
        <View style={{ gap: 8 }}>
          {/* Checkout notice banners (web :324-343) — the web branch renders
              exactly one of these when the user is NOT in the native app. */}
          {!inApp && !webPurchaseEnabled ? (
            <View style={styles.noticeInfo}>
              <SmartphoneIcon size={14} color={styles.infoColorHex} />
              <Text style={styles.noticeInfoText}>
                Time Passes are purchased via Google Play / App Store in-app billing inside the{' '}
                <Text style={styles.infoStrong}>NaagMoney mobile app</Text>. Sign in with the same account and your pass + tickets
                appear here instantly.
              </Text>
            </View>
          ) : null}
          {!inApp && webPurchaseEnabled ? (
            <View style={styles.noticeEmerald}>
              <CreditCardIcon size={14} color={theme.emerald300} />
              <Text style={styles.noticeEmeraldText}>
                <Text style={{ fontWeight: '700' }}>Buy with card</Text> — secure checkout via Stripe. Your ad-free pass and bundled
                Virtual Tickets activate on this account instantly after the checkout completes. Apple App
                Store + Google Play users keep using the in-app billing flow inside the native app.
              </Text>
            </View>
          ) : null}

          {/* Active-pass "time stacks" banner (web :345-354) */}
          {passStatus?.passActive ? (
            <View style={styles.activeBanner}>
              <ShieldCheckIcon size={14} color={theme.emerald400} />
              <Text style={styles.activeBannerText}>
                <Text style={{ fontWeight: '700' }}>Ad-Free Pass active</Text> — you see no ads anywhere until{' '}
                {passStatus.adFreeUntil ? new Date(passStatus.adFreeUntil).toLocaleString(undefined, { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—'}.
                Buying another pass <Text style={{ fontWeight: '700' }}>extends</Text> this date (time stacks) and adds its tickets immediately.
              </Text>
            </View>
          ) : null}

          {/* Pass cards (web :357-372 grid gap-2 + PassCard :555-620). Exact
              vertical rhythm measured live: title row 40 (16px title + 24px
              label strut) + mb 8 → hook (10/16.25, clamp 2) + mb 14 → price
              row 28 → +6 → pills 21 → +6 → CTA 29. Card = 190.3px tall. */}
          <View style={{ gap: 8 }}>
            {PASS_PLANS.map((plan) => {
              const product = products?.find((p) => p.plan.id === plan.id);
              const isBestSeller = plan.id === 'pass-3m';
              const priceUsd = product?.priceLocalized ?? `$${plan.priceUsd.toFixed(2)}`;
              // web :369 — `buyCta={!inApp && webPassPurchaseEnabled() ? 'Buy with card' : 'Buy'}`
              const buyCta = !inApp && webPurchaseEnabled ? 'Buy with card' : 'Buy';
              return (
                <Panel
                  key={plan.id}
                  style={[
                    styles.passCard,
                    isBestSeller ? styles.passCardBest : null,
                  ]}
                >
                  {isBestSeller ? (
                    <>
                      {/* Best-seller underlay (web :561 bg-gradient-to-b
                          from-pink-950/20 to-slate-950; light flips to the
                          white→pink-50→pink-100 135° card gradient). */}
                      <LinearGradient
                        colors={styles.bestGradColors}
                        start={{ x: 0, y: 0 }}
                        end={styles.bestGradEnd}
                        style={styles.bestGradient}
                        pointerEvents="none"
                      />
                      <BestSellerBadge />
                    </>
                  ) : null}
                  <View style={styles.passTitleRow}>
                    <Text style={[styles.shieldEmoji, isBestSeller ? { textShadowColor: 'rgba(236,72,153,0.6)' } : { textShadowColor: 'rgba(16,185,129,0.4)' }]}>
                      🛡️
                    </Text>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.passTitle} numberOfLines={1}>No Ads · {plan.label}</Text>
                      <MicroLabel style={styles.cardMicro}>One-time purchase</MicroLabel>
                    </View>
                  </View>
                  <Text style={styles.planHook} numberOfLines={2}>{plan.hook}</Text>
                  <View style={styles.priceRow}>
                    <ShieldCheckIcon size={14} color={theme.emerald400} />
                    <Text style={styles.passPrice}>{priceUsd}</Text>
                    <Text style={styles.oneTime}>one-time</Text>
                  </View>
                  <View style={styles.pillRow}>
                    <View style={styles.ticketPill}>
                      <TicketIcon size={10} color={styles.rewardColorHex} />
                      <Text style={styles.ticketPillText}>+{plan.tickets} Tickets</Text>
                    </View>
                    <View style={styles.noAdsPill}>
                      <CheckIcon size={10} color={theme.emerald300} />
                      <Text style={styles.noAdsPillText}>0 Ads</Text>
                    </View>
                  </View>
                  {/* Buy CTA (web :605-618): slate bar py-1.5 rounded-lg (10px),
                      10px bold uppercase tracking-wider, CreditCard 10px —
                      enabled like the web (busy-only), tap with no checkout
                      fires the web :111 info toast. */}
                  <Pressable
                    onPress={() => void buy(plan)}
                    disabled={busy}
                    style={({ pressed }) => [
                      styles.buyCta,
                      busy && styles.buyCtaDisabled,
                      pressed && { opacity: 0.85 },
                    ]}
                  >
                    {busy ? (
                      <ActivityIndicator size="small" color={styles.ctaTextColor} />
                    ) : (
                      <>
                        <CreditCardIcon size={10} color={styles.ctaTextColor} />
                        <Text style={styles.buyCtaText}>{buyCta} · {priceUsd}</Text>
                      </>
                    )}
                  </Pressable>
                </Panel>
              );
            })}
          </View>

          {/* Legal + tickets note (web :374-385) — verbatim PASS_LEGAL_TEXT in
              a rounded-xl (14px) box, then the info explainer with the full
              "Redeem them from the arena join screen (Join with Ticket)." */}
          <View style={styles.legalBox}>
            <ShieldAlertIcon size={14} color={theme.slate500} />
            <Text style={styles.legalText}>{PASS_LEGAL_TEXT}</Text>
          </View>
          <View style={styles.ticketsNoteBox}>
            <TicketIcon size={14} color={styles.rewardColorHex} />
            <Text style={styles.noteText}>
              <Text style={styles.noteStrong}>Virtual Tickets</Text> grant one completely free entry (no Arena Entry, no ad) to the{' '}
              <Text style={styles.noteStrong}>Jade Corridor</Text> online arena each — a 1,000-chip arena. Redeem them from the arena join screen (Join with Ticket).
            </Text>
          </View>
        </View>
      )}
    </View>
  );
}

// Web PassCard best-seller pill is `animate-pulse` (web :566) — a gentle
// opacity loop stands in for the CSS animation.
function BestSellerBadge() {
  const styles = useStyles(makeStyles);
  const pulse = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 0.6, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
        Animated.timing(pulse, { toValue: 1, duration: 900, useNativeDriver: Platform.OS !== 'web' }),
      ]),
    ).start();
    return () => pulse.stopAnimation();
  }, [pulse]);
  return (
    <Animated.View style={[styles.bestSellerBadge, { opacity: pulse }]} pointerEvents="none">
      <CrownIcon size={9} color="#0F172A" />
      <Text style={styles.bestSellerText}>Best Seller</Text>
    </Animated.View>
  );
}

// ── Referrals tab (web AdFree.tsx:433-539 — full port) ─────────────────────
// Share a code → both players earn chips once the referred player completes
// REFERRAL_MATCH_THRESHOLD matches. Statuses: pending → claimed.

function ReferralTab() {
  const styles = useStyles(makeStyles);
  const { player } = useAuth();
  const [data, setData] = useState<ReferralData | null>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    apiJson<ReferralData>('/api/player/referral')
      .then((d) => {
        if (!cancelled) {
          setData(d);
          setLoading(false);
        }
      })
      .catch(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [player?.id]);

  const copyCode = async () => {
    if (!data?.referralCode) return;
    try {
      await Clipboard.setStringAsync(data.referralCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // web :442 — the copy failure is a visible error toast, not silence.
      toast.error('Could not copy — please copy the code manually.');
    }
  };

  if (loading) return <Loading label="LOADING REFERRALS…" />;

  // Guest empty state (web :463-478) — p-3 rounded-2xl card, 24px Users icon,
  // 14px title, 11px/17.875 centered body with bold colored spans.
  if (!player?.email) {
    return (
      <View style={styles.centerCard}>
        <UsersIcon size={24} color={theme.slate500} />
        <Text style={styles.guestTitle}>Referrals need a registered account</Text>
        <Text style={styles.guestBody}>
          Create your free account from <Text style={{ color: theme.slate200, fontWeight: '700' }}>Agent Profile → Account</Text> to unlock
          your referral code. Invite a friend and you <Text style={{ color: theme.emerald400, fontWeight: '700' }}>both</Text> earn{' '}
          <Text style={{ color: theme.emerald400, fontWeight: '700' }}>{REFERRAL_REWARD.toLocaleString('en-IN')} chips</Text> once they
          complete <Text style={{ color: theme.amber400, fontWeight: '700' }}>{REFERRAL_MATCH_THRESHOLD} matches</Text>.
        </Text>
      </View>
    );
  }

  return (
    <View style={{ gap: 12 }}>
      {/* How it works + your code (web :481-520) */}
      <View style={styles.refCard}>
        <View style={styles.refHeadRow}>
          {/* AF3 (web :468): heading Users icon = text-emerald-400, 16px */}
          <UsersIcon size={16} color={theme.emerald400} />
          <Text style={styles.refHead}>Invite Friends — Both Earn</Text>
        </View>
        <View style={{ gap: 6, marginBottom: 12 }}>
          <View style={styles.stepRow}>
            <Text style={styles.stepNum}>1.</Text>
            <Text style={styles.stepText}>Share your referral code — your friend enters it when they sign up.</Text>
          </View>
          <View style={styles.stepRow}>
            <Text style={styles.stepNum}>2.</Text>
            <Text style={styles.stepText}>They play <Text style={{ color: theme.amber400, fontWeight: '700' }}>{REFERRAL_MATCH_THRESHOLD} matches</Text>.</Text>
          </View>
          <View style={styles.stepRow}>
            <Text style={styles.stepNum}>3.</Text>
            <Text style={styles.stepText}>
              You <Text style={{ color: theme.emerald400, fontWeight: '700' }}>both</Text> get <Text style={{ color: theme.emerald400, fontWeight: '700' }}>{REFERRAL_REWARD.toLocaleString('en-IN')} chips</Text> automatically.
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <View style={styles.codeChip}>
            <Text style={styles.codeText}>{data?.referralCode ?? '———'}</Text>
          </View>
          <Pressable
            onPress={() => void copyCode()}
            disabled={!data?.referralCode}
            style={({ pressed }) => [styles.copyBtn, pressed && { opacity: 0.8 }, !data?.referralCode && { opacity: 0.5 }]}
          >
            {copied ? <CheckIcon size={14} color={theme.emerald400} /> : <CopyIcon size={14} color={theme.foreground} />}
            <Text style={styles.copyText}>{copied ? 'Copied!' : 'Copy Code'}</Text>
          </Pressable>
        </View>
        {data?.hasReferrer && data.referrerName ? (
          <Text style={styles.referrerNote}>
            Referred by <Text style={{ color: theme.slate300, fontWeight: '700' }}>{data.referrerName}</Text> ({data.referrerCode})
          </Text>
        ) : null}
      </View>

      {/* Referral status list (web :522-539) */}
      <View style={styles.refCard}>
        <View style={[styles.refHeadRow, { marginBottom: 12 }]}>
          <TicketIcon size={16} color={styles.rewardColorHex} />
          <Text style={styles.refHead}>Referral Status ({data?.referrals.length ?? 0})</Text>
        </View>
        {(data?.referrals.length ?? 0) > 0 ? (
          /* Scrollable list (web :511 max-h-56 overflow-y-auto) — the old
             plain View clipped rows beyond ~6 so they were unreachable. */
          <ScrollView
            style={styles.refListScroll}
            nestedScrollEnabled
            contentContainerStyle={styles.refList}
            showsVerticalScrollIndicator={false}
          >
            {data!.referrals.map((r) => (
              <View key={r.id} style={styles.refRow}>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.refName} numberOfLines={1}>{r.referredName}</Text>
                  <Text style={styles.refMatches}>{r.matchesPlayed}/{REFERRAL_MATCH_THRESHOLD} matches</Text>
                </View>
                <View
                  style={[
                    styles.refBadge,
                    r.status === 'claimed'
                      ? styles.refBadgeClaimed
                      : r.status === 'active'
                        ? styles.refBadgeActive
                        : styles.refBadgePending,
                  ]}
                >
                  <Text
                    style={[
                      styles.refBadgeText,
                      r.status === 'claimed'
                        ? { color: theme.emerald400 }
                        : r.status === 'active'
                          ? { color: theme.amber400 }
                          : { color: theme.slate400 },
                    ]}
                  >
                    {r.status === 'claimed' ? 'Claimed' : r.status === 'active' ? 'Active' : 'Pending'}
                  </Text>
                </View>
              </View>
            ))}
          </ScrollView>
        ) : (
          <View style={styles.refEmpty}>
            <CopyIcon size={20} color={theme.slate600} />
            <Text style={styles.refEmptyText}>No referrals yet. Share your code to start earning!</Text>
          </View>
        )}
      </View>
    </View>
  );
}

function makeStyles() {
  // Light-mode parity: useStyles bumps a version counter on every theme flip,
  // so this re-evaluates exactly when dark↔light changes.
  const light = getThemeMode() === 'light';
  // Web `--info` renders #47576D in dark (oklch(0.451 0.041 257.4) — the
  // "#64748B" comment in globals.css does not match its own value) and
  // html.light .text-info → #0369a1 / .bg-info/10 → #f0f9ff + border #7dd3fc.
  const infoColor = light ? '#0369A1' : '#47576D';
  const infoBorder = light ? '#7DD3FC' : 'rgba(71,87,109,0.3)';
  const infoBg = light ? '#F0F9FF' : 'rgba(71,87,109,0.1)';
  // Web `--reward` renders #B49200 in dark (oklch(0.672 0.145 93.2)); light
  // token flip → #047857 (already the app token).
  const rewardColor = light ? theme.reward : '#B49200';
  const rewardBorder = light ? 'rgba(4,120,87,0.3)' : 'rgba(180,146,0,0.3)';
  const rewardBg = light ? 'rgba(4,120,87,0.1)' : 'rgba(180,146,0,0.1)';
  // emerald-500/10 + /30 pills & banners — light rules collapse alpha to the
  // solid tint (#ECFDF5) with the emerald-300 border (#6EE7B7).
  const emeraldBg10 = light ? '#ECFDF5' : 'rgba(16,185,129,0.1)';
  const emeraldBg15 = light ? '#ECFDF5' : 'rgba(16,185,129,0.15)';
  const emeraldBorder30 = light ? '#6EE7B7' : 'rgba(16,185,129,0.3)';
  const emeraldBorder40 = light ? '#6EE7B7' : 'rgba(16,185,129,0.4)';
  // slate-950 / slate-900 translucent surfaces — light rules re-skin them to
  // warm ivory / white with amber borders (globals.css :186-232).
  const slate950Solid = light ? '#FEF8EE' : '#020617';
  const slate950Tint60 = light ? '#FEF8EE' : 'rgba(2,6,23,0.6)';
  const slate950Tint90 = light ? '#FEF8EE' : 'rgba(2,6,23,0.9)';
  const slate950Tint40 = light ? '#FEF8EE' : 'rgba(2,6,23,0.4)';
  const slate800Border = light ? theme.border : '#1E293B';
  const slate800A80 = light ? theme.border : 'rgba(30,41,59,0.8)';
  // The light html flips bold on body text it recolors (globals.css :384-388
  // add font-weight 700) — every slate-300/400/500 text style flips here.
  const LB = light ? '700' : '400';
  const sheet = StyleSheet.create({
  // ── Panel root card (web :193 p-3 rounded-2xl border-slate-800/80
  //    bg-slate-900/60 shadow-md overflow-hidden) ──
  panelRoot: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: slate800A80,
    backgroundColor: theme.card, // dark rgba(15,23,42,0.6) / light #FFFFFF
    padding: 12,
    overflow: 'hidden',
    boxShadow: light
      ? '0 2px 6px -1px rgba(180,83,9,0.08), 0 1px 3px rgba(180,83,9,0.05)'
      : '0 4px 6px -1px rgba(0,0,0,0.1), 0 2px 4px -2px rgba(0,0,0,0.1)',
  },
  // ── Header (web :197): gap-2 mb-2 pb-2 border-b border-slate-800 ──
  header: {
    gap: 8,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: slate800Border,
  },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  // web h2 text-base font-black tracking-tight — lh 24, ls -0.4 (LIVE-DOM)
  panelHeading: { color: theme.foreground, fontSize: 16, fontWeight: '900', letterSpacing: -0.4, lineHeight: 24 },
  subheadRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // web :203 text-[11px] text-slate-400 (light: #0f172a w700)
  panelSubhead: { color: theme.mutedForeground, fontSize: 11, lineHeight: 16.5, fontWeight: LB, flex: 1 },
  // web :209 badge row gap-1 (4px mobile)
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 4, flexWrap: 'wrap' },
  walletBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderWidth: 1,
    borderRadius: 10, // web rounded-lg = --radius 0.625rem
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  // Amber/emerald/retry/rose pill surfaces — light re-skins (globals :494-536)
  awallet: { borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.3)', backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.1)' },
  apass: { borderColor: emeraldBorder30, backgroundColor: emeraldBg10 },
  aretry: { borderColor: light ? '#FCA5A5' : 'rgba(244,63,94,0.3)', backgroundColor: light ? '#FEF2F2' : 'rgba(244,63,94,0.1)' },
  atickets: { borderColor: rewardBorder, backgroundColor: rewardBg },
  // CSS strut: the 10px label sits in a 24px line box → pill measures 46.5px
  badgeMicro: { lineHeight: 24 },
  walletValue: {
    color: theme.amber300,
    fontWeight: '700',
    fontSize: 11,
    lineHeight: 16.5,
    fontFamily: monoFamily('700'),
    fontVariant: ['tabular-nums'],
  },
  retryText: { color: theme.rose300, fontSize: 11, fontWeight: '700', lineHeight: 16.5 },
  // web :288 Restore pill — 10px icon (w-2.5), 10px/600 label (light w700)
  restorePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderColor: 'rgba(71,85,105,0.4)',
    backgroundColor: 'rgba(51,65,85,0.4)',
  },
  restoreText: { color: theme.slate300, fontSize: 10, fontWeight: light ? '700' : '600', lineHeight: 15 },
  // ── Ticket explainer (web :298): px-2.5 py-1.5 rounded-lg info tint ──
  infoBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    marginBottom: 8,
    borderWidth: 1,
    borderColor: infoBorder,
    backgroundColor: infoBg,
    borderRadius: 10,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  // 10px leading-snug (13.75) — LIVE-DOM lh
  infoText: { color: infoColor, fontSize: 10, lineHeight: 13.75, fontWeight: LB, flex: 1 },
  infoStrong: { color: infoColor, fontWeight: '700' },
  // ── Tabs (web :304-319) ──
  tabRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginBottom: 8 },
  tabBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 10, // web rounded-lg
    borderWidth: 1,
    backgroundColor: light ? '#FEF8EE' : 'rgba(2,6,23,0.6)',
    borderColor: slate800Border,
  },
  tabBtnActive: {
    backgroundColor: emeraldBg15,
    borderColor: emeraldBorder40,
  },
  tabLabel: { color: theme.slate400, fontSize: 10, fontWeight: '700', lineHeight: 15 },
  // ── Checkout notice banners (web :324-343): p-2 rounded-xl (14px) ──
  noticeInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: infoBorder,
    backgroundColor: infoBg,
    borderRadius: 14,
    padding: 8,
  },
  noticeInfoText: { color: infoColor, fontSize: 11, lineHeight: 17.875, fontWeight: LB, flex: 1 },
  noticeEmerald: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: emeraldBorder30,
    backgroundColor: emeraldBg10,
    borderRadius: 14,
    padding: 8,
  },
  // text-emerald-200 → light [class*="text-emerald-"] #047857 w700
  noticeEmeraldText: { color: light ? '#047857' : '#A7F3D0', fontSize: 11, lineHeight: 17.875, fontWeight: LB, flex: 1 },
  // ── Active-pass banner (web :346): p-2 rounded-xl emerald-500/40 +
  //    emerald-950/20 (light → #ecfdf5/#6ee7b7) ──
  activeBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: emeraldBorder40,
    backgroundColor: light ? '#ECFDF5' : 'rgba(2,44,34,0.2)',
    borderRadius: 14,
    padding: 8,
  },
  activeBannerText: { color: light ? '#047857' : '#A7F3D0', fontSize: 11, lineHeight: 17.875, fontWeight: LB, flex: 1 },
  // ── Pass card (web :558 p-2.5 rounded-2xl bg-slate-950/90) ──
  passCard: {
    gap: 0, // explicit margins below reproduce the web rhythm exactly
    borderRadius: 16,
    borderColor: slate800A80,
    backgroundColor: slate950Tint90,
  },
  // Best seller (web :561): border-pink-500/50 + shadow-lg shadow-pink-950/20;
  // light: border #f472b6 + white→pink-50→pink-100 135° gradient (globals
  // :324-331) + pink shadow.
  passCardBest: {
    borderColor: light ? '#F472B6' : 'rgba(236,72,153,0.5)',
    shadowColor: light ? '#EC4899' : '#881337',
    shadowOpacity: light ? 0.15 : 0.2,
    shadowRadius: light ? 7 : 8,
    shadowOffset: { width: 0, height: 4 },
    elevation: 4,
  },
  bestGradient: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, borderRadius: 16 },
  // web :566 top-2.5 right-2.5 px-2.5 py-0.5 (10/10/10/2)
  bestSellerBadge: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#EC4899',
    borderRadius: 999,
    paddingHorizontal: 10,
    paddingVertical: 2,
  },
  bestSellerText: { color: '#020617', fontSize: 9, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 12 },
  // web :572 flex items-center gap-2 mb-2 → title block 40px (16 + 24 strut)
  passTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  shieldEmoji: { fontSize: 20, lineHeight: 20, textShadowRadius: 8, textShadowOffset: { width: 0, height: 0 } },
  // web :582 text-xs font-bold tracking-tight — 12/16/-.3 (LIVE-DOM)
  passTitle: { color: theme.foreground, fontWeight: '700', fontSize: 12, lineHeight: 16, letterSpacing: -0.3 },
  // web :583 MicroLabel text-slate-500 — sits in a 24px strut line box
  cardMicro: { color: theme.slate500, lineHeight: 24 },
  // web :586 text-[10px] leading-relaxed mb-2 line-clamp-2 — hook → price
  // gap is 8 (hook mb) + 6 (price block my) = 14
  planHook: { color: theme.mutedForeground, fontSize: 10, lineHeight: 16.25, fontWeight: LB, marginBottom: 14 },
  priceRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginBottom: 6 },
  // web :592 text-lg font-extrabold font-mono text-emerald-400 — 18/28
  passPrice: {
    color: theme.emerald400,
    fontWeight: '800',
    fontSize: 18,
    lineHeight: 28,
    fontFamily: monoFamily('800'),
    fontVariant: ['tabular-nums'],
  },
  oneTime: { color: theme.slate500, fontSize: 10, fontWeight: LB },
  pillRow: { flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap', marginBottom: 6 },
  ticketPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: rewardBg,
    borderColor: rewardBorder,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  ticketPillText: { color: rewardColor, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 15 },
  noAdsPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: emeraldBg10,
    borderColor: emeraldBorder30,
    borderWidth: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  noAdsPillText: { color: theme.emerald300, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 15 },
  // web :609 w-full py-1.5 rounded-lg (10px) — 29px tall with border
  buyCta: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingVertical: 6,
    backgroundColor: light ? '#059669' : '#0F172A',
    borderWidth: 1,
    borderColor: light ? '#047857' : '#1E293B',
    borderRadius: 10,
  },
  // AF2 (web :609): label text-slate-200 idle (light: white on emerald-600
  // per html.light button.group-hover:bg-emerald-600, globals :522-531)
  buyCtaText: { color: light ? '#FFFFFF' : theme.slate200, fontSize: 10, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5, lineHeight: 15 },
  buyCtaDisabled: { opacity: 0.5 },
  // ── Legal box (web :374): mt-2 p-2 rounded-xl bg-slate-950/60 ──
  legalBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: slate800Border,
    backgroundColor: slate950Tint60,
    borderRadius: 14,
    padding: 8,
  },
  legalText: { color: theme.mutedForeground, fontSize: 10, lineHeight: 16.25, fontWeight: LB, flex: 1 },
  // ── Tickets note (web :379): rounded-xl info tint + reward Ticket icon ──
  ticketsNoteBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    borderWidth: 1,
    borderColor: infoBorder,
    backgroundColor: infoBg,
    borderRadius: 14,
    padding: 8,
  },
  noteText: { color: infoColor, fontSize: 10, lineHeight: 16.25, fontWeight: LB, flex: 1 },
  noteStrong: { color: infoColor, fontWeight: '700' },
  // ── Referrals (web :463-539) ──
  // web :450 p-3 rounded-2xl bg-slate-950/60 text-center — icon mb-2 (8),
  // title mb-1 (4); card measures 135.6 tall
  centerCard: {
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: slate950Tint60,
    padding: 12,
  },
  guestTitle: { color: theme.foreground, fontWeight: '700', fontSize: 14, lineHeight: 20, textAlign: 'center', marginBottom: 4 },
  guestBody: { color: theme.mutedForeground, fontSize: 11, lineHeight: 17.875, fontWeight: LB, textAlign: 'center' },
  refCard: {
    borderRadius: 16,
    borderWidth: 1,
    borderColor: theme.border,
    backgroundColor: slate950Tint60,
    padding: 12,
  },
  refHeadRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 8 },
  refHead: { color: theme.foreground, fontWeight: '700', fontSize: 14, lineHeight: 20 },
  stepRow: { flexDirection: 'row', gap: 6, alignItems: 'flex-start' },
  stepNum: { color: theme.emerald400, fontWeight: '700', fontSize: 11, lineHeight: 17.875 },
  stepText: { color: theme.mutedForeground, fontSize: 11, lineHeight: 17.875, fontWeight: LB, flex: 1 },
  // web :485 px-3 py-1.5 rounded-lg emerald tint — mono 14/21 ls 0.7
  codeChip: {
    backgroundColor: emeraldBg10,
    borderColor: emeraldBorder30,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  codeText: {
    color: theme.emerald300,
    fontWeight: '700',
    fontSize: 14,
    lineHeight: 21,
    fontFamily: monoFamily('700'),
    letterSpacing: 0.7,
  },
  // web :492 px-3 py-1.5 rounded-lg bg-slate-900 border-slate-800
  copyBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: theme.slate900, // dark #0F172A / light #FFFFFF
    borderWidth: 1,
    borderColor: theme.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  copyText: { color: theme.slate200, fontSize: 12, fontWeight: '700', lineHeight: 18 },
  referrerNote: { color: theme.slate500, fontSize: 11, lineHeight: 17.875, fontWeight: LB, marginTop: 12 },
  refListScroll: { maxHeight: 224 },
  refList: { gap: 6 },
  // web :513 px-3 py-2 rounded-lg bg-slate-950/40 border-slate-900/40
  refRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: slate950Tint40,
    borderWidth: 1,
    borderColor: light ? theme.border : 'rgba(15,23,42,0.4)',
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  refName: { color: theme.slate200, fontWeight: '700', fontSize: 12, lineHeight: 18 },
  refMatches: {
    color: theme.slate500,
    fontSize: 10,
    lineHeight: 15,
    fontFamily: monoFamily('400'),
    fontVariant: ['tabular-nums'],
  },
  refBadge: { borderRadius: 999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2, marginLeft: 8 },
  refBadgeClaimed: { backgroundColor: emeraldBg10, borderColor: emeraldBorder30 },
  refBadgeActive: { backgroundColor: light ? '#FEF3C7' : 'rgba(245,158,11,0.1)', borderColor: light ? '#FCD34D' : 'rgba(245,158,11,0.3)' },
  refBadgePending: { backgroundColor: light ? '#F8FAFC' : '#1E293B', borderColor: light ? '#CBD5E1' : '#334155' },
  refBadgeText: {
    fontSize: 10,
    lineHeight: 15,
    fontWeight: '700',
    fontFamily: monoFamily('700'),
  },
  // web :531 text-center py-6 — icon 20 slate-600, text 11 slate-500
  refEmpty: { alignItems: 'center', paddingVertical: 24, gap: 8 },
  refEmptyText: { color: theme.slate500, fontSize: 11, lineHeight: 17.875, fontWeight: LB, textAlign: 'center' },
  });
  // Non-style constants the JSX needs (icon colors, gradient stops) — kept
  // OUT of StyleSheet.create so TS sees them as plain strings.
  return Object.assign(sheet, {
    rewardColorHex: rewardColor,
    infoColorHex: infoColor,
    bestGradColors: light
      ? (['#FFFFFF', '#FDF2F8', '#FCE7F3'] as [string, string, string])
      : (['rgba(80,7,36,0.2)', 'rgba(2,6,23,1)'] as [string, string]),
    bestGradEnd: light ? { x: 1, y: 1 } : { x: 0, y: 1 },
    ctaTextColor: light ? '#FFFFFF' : theme.slate200,
  });
}

export default AdFreePanel;