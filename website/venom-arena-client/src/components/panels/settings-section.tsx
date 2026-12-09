'use client';

// VA-SETTINGS-SECTION: the Settings dialog content, hosted by
// src/components/modals/settings-modal.tsx. Entry button lives in the
// lobby (Welcome page) header, next to Rules & Guide (user-approved
// placement) — inside the 3-dot menu on phones.
//
// Items (user approved "all"): report/email support, music, sound,
// orientation (default portrait), haptics, performance mode, privacy
// policy + data-request links, about. Notifications / languages are
// shown as clearly-labelled roadmap chips — no fake controls.

import { useEffect, useState, type ReactNode } from 'react';
import {
  BookOpen,
  Bug,
  Gamepad2,
  Gauge,
  Info,
  Mail,
  Music,
  RefreshCw,
  RotateCw,
  Shield,
  ShieldCheck,
  Smartphone,
  Sun,
  Moon,
  Trash2,
  Volume2,
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import {
  getSettings,
  updateSettings,
  SUPPORT_EMAIL,
  APP_VERSION,
  type GameSettings,
  type ControlScheme,
} from '@/lib/settings';
import { haptic, hapticSupported, HAPTIC } from '@/lib/haptics';
import { isTouchDevice } from '@/lib/device';
import { notify, type ToastFn } from './_panel-primitives';
// AUDIT FIX 2026-09-14 (P2-CRYPTO-PRIVACY-OPTIONS, Part B): Google's EEA
// consent policy requires an in-app entry point for users to REVISE their UMP
// consent decision. The P0-ATT-UMP agent created src/lib/native-consent.ts
// with `resetConsentIfNeeded()` + the AdMob UMP flow, but explicitly left the
// Settings button unwired. This wires it: a "Privacy Options" button in the
// Legal & Data card that opens Google's UMP privacy-options form on native,
// hidden entirely on web (web uses Funding Choices via src/lib/web-ads.ts —
// the UMP form is native-only).
import { Capacitor } from '@capacitor/core';
import { AdMob } from '@capacitor-community/admob';
import { resetConsentIfNeeded } from '@/lib/native-consent';

function Card({ icon: Icon, iconClass, title, children }: {
  icon: typeof Mail;
  iconClass: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-900/30 overflow-hidden">
      <div className="p-3 lg:p-1.5 flex items-center gap-2 border-b border-slate-800/60">
        <Icon className={`w-3.5 h-3.5 lg:w-3 lg:h-3 ${iconClass}`} />
        <span className="text-xs lg:text-[11px] font-bold uppercase tracking-wider text-slate-300">{title}</span>
      </div>
      <div className="p-3 lg:p-1.5 space-y-2.5 lg:space-y-1.5">{children}</div>
    </div>
  );
}

function SettingRow({ label, hint, children }: {
  label: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">{label}</p>
        {hint && <p className="text-[11px] text-slate-500 leading-snug">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function reportIssueHref(): string {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown';
  const subject = encodeURIComponent('NaagMoney — Issue Report');
  const body = encodeURIComponent(
    `Describe the issue:\n\n\n---\nApp: NaagMoney ${APP_VERSION}\nPlatform: ${ua}\nTime: ${new Date().toISOString()}\n`,
  );
  return `mailto:${SUPPORT_EMAIL}?subject=${subject}&body=${body}`;
}

function SettingsSection({ onToast }: { onToast?: ToastFn }) {
  const [s, setS] = useState<GameSettings>(() => getSettings());
  const [copied, setCopied] = useState(false);
  const [privacyBusy, setPrivacyBusy] = useState(false);
  // Capacitor.getPlatform() is safe to call on web (returns 'web' — the
  // @capacitor/core package ships a web shim). We gate the Privacy Options
  // button on this so it's hidden on web (web uses Funding Choices for
  // consent — see src/lib/web-ads.ts) and shown on iOS/Android.
  const [isNative] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return Capacitor.getPlatform() !== 'web';
    } catch {
      return false;
    }
  });
  // Device detection: hide mobile-only settings (Touch Controls, Mobile,
  // Display/landscape) on desktop browsers. These are irrelevant on desktop
  // — the game uses keyboard + mouse, no touch input, no auto-rotate, no
  // haptics, no perf-mode (desktops don't have battery constraints).
  const [isTouch, setIsTouch] = useState(false);
  useEffect(() => {
    setIsTouch(isTouchDevice());
  }, []);
  const hapticsAvailable = hapticSupported();

  function patch(p: Partial<GameSettings>, msg?: string) {
    const next = updateSettings(p);
    setS({ ...next });
    if (msg) notify(msg, 'success', onToast);
  }

  function handleControlScheme(scheme: ControlScheme) {
    if (s.controlScheme === scheme) return;
    const label = scheme === 'classic' ? 'Classic (drag to steer)' :
                  'Joystick (virtual stick)';
    patch({ controlScheme: scheme }, `Controls: ${label}`);
    // Mark that the user has chosen locally — prevents the server→device pull
    // from overwriting their explicit choice on a later Settings open.
    try { localStorage.setItem('va.controlScheme.chosen', '1'); } catch { /* best-effort */ }
    notify(
      scheme === 'classic'
        ? 'Classic controls — drag anywhere to steer. Boost = button or double-tap.'
        : 'Joystick controls — left stick steers, right button boosts.',
      'info',
      onToast,
    );
    // Cloud-sync: best-effort POST to the server so the choice survives device
    // switches. Fire-and-forget — never blocks the UI; failures are silent
    // (the device-local setting is already applied + is the runtime truth).
    void fetch('/api/player/control-scheme', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scheme }),
    }).catch(() => { /* best-effort */ });
  }

  // Cloud-sync (server → device): pull the user's cloud-backed scheme ONCE on
  // first mount, but ONLY when the local value is still the default ('classic'
  // AND the localStorage flag marking "user has chosen locally" is absent).
  // This means: a new device pulls the user's saved preference; a device where
  // the user has already chosen keeps its local choice (local wins post-choice).
  useEffect(() => {
    const local = getSettings();
    const chosenLocally = localStorage.getItem('va.controlScheme.chosen') === '1';
    if (chosenLocally || local.controlScheme !== 'classic') return; // user already decided
    void fetch('/api/player/control-scheme')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const server = data?.controlScheme;
        if (server === 'joystick') {
          // Server has a non-default preference the local doesn't know about → pull it.
          updateSettings({ controlScheme: server });
          setS((prev) => ({ ...prev, controlScheme: server }));
          notify(`Loaded your saved control scheme: ${server}`, 'info', onToast);
        }
      })
      .catch(() => { /* best-effort */ });
    // Intentional one-time pull on mount — adding onToast to deps would re-run
    // the pull on every toast-callback change (which happens on every render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function copyEmail() {
    try {
      void navigator.clipboard.writeText(SUPPORT_EMAIL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
      notify('Support email copied', 'success', onToast);
    } catch {
      notify('Could not copy — long-press to select', 'error', onToast);
    }
  }

  // AUDIT FIX 2026-09-14 (P2-CRYPTO-PRIVACY-OPTIONS, Part B): open Google's
  // UMP privacy-options form so the user can REVISE their ad-consent choice
  // (required by Google's EEA consent policy). Native-only — the button is
  // hidden on web (web uses Funding Choices). Flow:
  //   1. resetConsentIfNeeded() — clears our cached `va_ump_resolved` localStorage
  //      flag + the UMP SDK's persisted state so the options form is fresh.
  //   2. AdMob.showPrivacyOptionsForm() — opens Google's rendered privacy
  //      options modal; the user revises their consent, UMP persists the
  //      new choice, and the next ad request reads it fresh.
  // Wrap in try/catch: if UMP isn't configured for the user's region (no
  // consent form required — e.g. US users have no GDPR/UMP flow) OR the form
  // can't be shown, surface a friendly toast instead of crashing.
  async function handlePrivacyOptions() {
    if (privacyBusy) return;
    setPrivacyBusy(true);
    try {
      await resetConsentIfNeeded();
      await AdMob.showPrivacyOptionsForm();
      notify('Privacy options updated — your next ad will respect the new choice.', 'success', onToast);
    } catch {
      notify('Privacy options not available in your region', 'info', onToast);
    } finally {
      setPrivacyBusy(false);
    }
  }

  return (
    <div className="space-y-4 lg:space-y-1.5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 border-b border-slate-900 pb-3 lg:pb-1.5">
        <h3 className="text-sm lg:text-[11px] font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
          <Smartphone className="w-4 h-4 lg:w-3 lg:h-3 text-info" /> Settings
        </h3>
        <span className="text-xs text-slate-500 font-mono">Saved on this device</span>
      </div>

      {/* HELP & SUPPORT */}
      <Card icon={Bug} iconClass="text-rose-400" title="Help & Support">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">Report an issue</p>
            <p className="text-[11px] text-slate-500">Email us for any issue — we reply personally.</p>
          </div>
          <a
            href={reportIssueHref()}
            className="shrink-0 px-3 lg:px-2 py-1.5 lg:py-1 text-[11px] font-bold bg-rose-500/10 border border-rose-500/30 text-rose-300 rounded-lg hover:bg-rose-500/20 transition flex items-center gap-1.5"
          >
            <Mail className="w-3 h-3" /> Email Us
          </a>
        </div>
        <button
          type="button"
          onClick={copyEmail}
          className="w-full text-left px-2.5 py-1.5 rounded-lg bg-slate-950/50 border border-slate-800/60 hover:border-slate-700 transition flex items-center justify-between gap-2"
          title="Copy support email"
        >
          <span className="text-[11px] text-slate-400 font-mono truncate">{SUPPORT_EMAIL}</span>
          <span className="text-[10px] font-bold uppercase text-slate-500 shrink-0">{copied ? 'Copied ✓' : 'Copy'}</span>
        </button>
      </Card>

      {/* APPEARANCE / THEME */}
      <Card icon={s.theme === 'light' ? Sun : Moon} iconClass={s.theme === 'light' ? 'text-[#f5a33e]' : 'text-amber-400'} title="Appearance">
        <SettingRow label="Theme Mode" hint="Switch between dark and light interface">
          <div className="flex items-center gap-1 bg-slate-950/60 p-1 rounded-lg border border-slate-800/80">
            <button
              type="button"
              onClick={() => patch({ theme: 'dark' }, 'Theme: Dark mode')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                s.theme !== 'light'
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/30 shadow-sm'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Moon className="w-3.5 h-3.5" /> Dark
            </button>
            <button
              type="button"
              onClick={() => patch({ theme: 'light' }, 'Theme: Light mode')}
              className={`flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition cursor-pointer ${
                s.theme === 'light'
                  ? 'bg-[#f5a33e]/20 text-[#b45309] border border-[#f5a33e]/50 shadow-sm font-bold'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" /> Light
            </button>
          </div>
        </SettingRow>
      </Card>

      {/* AUDIO */}
      <Card icon={Volume2} iconClass="text-emerald-400" title="Audio">
        <SettingRow label="Music" hint="Arena theme track">
          <Switch
            checked={s.music}
            onCheckedChange={(v) => patch({ music: v }, v ? 'Music on' : 'Music off')}
          />
        </SettingRow>
        <SettingRow label="Sound effects" hint="Clicks, chip pickup, cash-out, elimination">
          <Switch
            checked={s.sound}
            onCheckedChange={(v) => patch({ sound: v }, v ? 'Sound on' : 'Sound off')}
          />
        </SettingRow>
      </Card>

      {/* MOBILE-ONLY SETTINGS — hidden on desktop. These settings are
          irrelevant on desktop: the game uses keyboard + mouse (no touch
          controls), no haptics, no auto-rotate, no perf-mode (no battery).
          The isTouch check uses @/lib/device which checks pointer:fine,
          hover:hover, maxTouchPoints, + mobile UA (same detection the
          game input handler uses). */}
      {isTouch && (<>
      <Card icon={Smartphone} iconClass="text-info" title="Mobile">
        <SettingRow
          label="Performance mode"
          hint="Renders at lower resolution — smoother on low-end phones, saves battery"
        >
          <Switch
            checked={s.perfMode}
            onCheckedChange={(v) => patch({ perfMode: v }, v ? 'Performance mode on' : 'Performance mode off')}
          />
        </SettingRow>
        <SettingRow
          label="Vibration"
          hint={hapticsAvailable ? 'Haptic feedback on death and cash-out' : 'Not supported on this device'}
        >
          <Switch
            checked={s.haptics && hapticsAvailable}
            disabled={!hapticsAvailable}
            onCheckedChange={(v) => {
              patch({ haptics: v }, v ? 'Vibration on' : 'Vibration off');
              if (v) haptic(HAPTIC.tickOn);
            }}
          />
        </SettingRow>
      </Card>

      {/* CONTROLS — classic | joystick (Arrow removed: D-pad steering didn't work) */}
      <Card icon={Gamepad2} iconClass="text-emerald-400" title="Touch Controls">
        <div className="space-y-2">
          <p className="text-[11px] text-slate-500 leading-snug">
            Choose how you steer on touch devices. Desktop keyboard + mouse work in all schemes.
          </p>
          <div className="grid grid-cols-2 gap-1.5">
            {([
              { id: 'classic' as const, label: 'Classic', hint: 'Drag to steer' },
              { id: 'joystick' as const, label: 'Joystick', hint: 'Virtual stick' },
            ]).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleControlScheme(opt.id)}
                className={`flex flex-col items-center gap-0.5 py-2 px-1 rounded-lg border transition cursor-pointer ${
                  s.controlScheme === opt.id
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300'
                    : 'bg-slate-950/40 border-slate-800 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                }`}
              >
                <span className="text-[11px] font-bold">{opt.label}</span>
                <span className="text-[9px] opacity-70">{opt.hint}</span>
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-600 leading-snug pt-1">
            {s.controlScheme === 'classic' && 'Drag anywhere on the canvas to steer. Boost = the Boost button, double-tap-and-hold, or a second finger anywhere.'}
            {s.controlScheme === 'joystick' && 'A fixed virtual joystick steers; Boost = the Boost button or a second finger anywhere. Two-finger boost excludes action buttons.'}
          </p>
          {/* FIX #4: joystick side selector (only relevant in joystick mode) */}
          {s.controlScheme === 'joystick' && (
            <SettingRow
              label="Joystick side"
              hint="Left = right-handed (left thumb steers); Right = left-handed"
            >
              <div className="flex rounded-lg border border-slate-700/60 overflow-hidden shrink-0">
                {(['left', 'right'] as const).map((side) => (
                  <button
                    key={side}
                    type="button"
                    onClick={() => patch({ joystickSide: side }, `Joystick: ${side}`)}
                    className={`px-3 lg:px-2 py-1.5 lg:py-1 text-[11px] font-bold capitalize transition cursor-pointer ${
                      s.joystickSide === side
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-transparent text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {side}
                  </button>
                ))}
              </div>
            </SettingRow>
          )}
        </div>
      </Card>

      {/* DISPLAY — landscape-during-match + orientation-aware arena rotation */}
      <Card icon={RotateCw} iconClass="text-teal-400" title="Display">
        <SettingRow
          label="Landscape in matches"
          hint="Auto-rotates to landscape when you enter an arena (best for 2-thumb joystick play); restores your normal orientation on exit"
        >
          <Switch
            checked={s.landscapeInMatch}
            onCheckedChange={(v) => patch({ landscapeInMatch: v }, v ? 'Landscape in matches on' : 'Landscape in matches off')}
          />
        </SettingRow>
      </Card>

      </>)}

      {/* LEGAL & DATA */}
      <Card icon={ShieldCheck} iconClass="text-amber-400" title="Legal & Data">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">Privacy Policy</p>
            <p className="text-[11px] text-slate-500">What we collect and how it is protected</p>
          </div>
          <a
            href="/privacy"
            target="_blank"
            rel="noreferrer"
            className="shrink-0 px-3 lg:px-2 py-1.5 lg:py-1 text-[11px] font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-lg hover:bg-amber-500/20 transition"
          >
            Open
          </a>
        </div>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">Delete account & data</p>
            <p className="text-[11px] text-slate-500">Self-service in Profile → Delete Account, or email us</p>
          </div>
          <Trash2 className="w-3.5 h-3.5 text-slate-600 shrink-0 mt-1" />
        </div>
        <p className="text-[11px] text-slate-500">
          Data access or removal requests: <span className="text-slate-300 font-mono">{SUPPORT_EMAIL}</span>
        </p>
        {/* AUDIT FIX 2026-09-14 (P2-CRYPTO-PRIVACY-OPTIONS, Part B):
            "Privacy Options" button — opens Google's UMP privacy-options form
            so the user can revise their ad-consent choice (Google's EEA
            consent policy requires an in-app entry point for revising consent).
            Native-only — hidden on web (web uses Funding Choices via
            src/lib/web-ads.ts; the UMP form is native-only via
            @capacitor-community/admob). */}
        {isNative && (
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">Ad consent preferences</p>
              <p className="text-[11px] text-slate-500">
                Revisit your Google ad-consent choices (personalization, vendors)
              </p>
            </div>
            <button
              type="button"
              onClick={handlePrivacyOptions}
              disabled={privacyBusy}
              className="shrink-0 px-3 lg:px-2 py-1.5 lg:py-1 text-[11px] font-bold bg-slate-900/60 border border-slate-700/60 text-slate-200 rounded-lg hover:bg-slate-800/80 hover:border-slate-600 transition flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
              title="Open Google's privacy options form to revise your ad-consent choices"
            >
              <Shield className="w-3 h-3" />
              {privacyBusy ? 'Opening…' : 'Privacy Options'}
            </button>
          </div>
        )}
      </Card>

      {/* ABOUT */}
      <Card icon={Info} iconClass="text-info" title="About">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-200 tracking-tight">NaagMoney</p>
            <p className="text-[11px] text-slate-400 font-semibold tracking-wide">Harvest. Hunt. Playoff.</p>
            <p className="text-[10px] text-slate-500">A Global Championship Snake Arena</p>
          </div>
          <span className="text-[10px] font-mono text-slate-600 flex items-center gap-1 shrink-0">
            <RefreshCw className="w-3 h-3" /> Season resets Jan 1
          </span>
        </div>
        {/* Game Guides link — gives logged-in players (and AdSense human
            reviewers who log in to verify the site) an in-lobby path to the
            /blog content. Added 2026-11-26 as part of the AdSense
            "Low value content" fix (E-E-A-T + in-game navigation). */}
        <div className="flex items-center justify-between gap-3 mt-1">
          <div className="min-w-0 flex items-center gap-2">
            <BookOpen className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <div className="min-w-0">
              <p className="text-xs lg:text-[11px] text-slate-300 font-semibold">Game Guides & Strategy</p>
              <p className="text-[11px] text-slate-500">17 articles: beginner guide, pro tips, tiers, clans</p>
            </div>
          </div>
          <a
            href="/blog"
            target="_blank"
            rel="noreferrer"
            className="shrink-0 px-3 lg:px-2 py-1.5 lg:py-1 text-[11px] font-bold bg-amber-500/10 border border-amber-500/30 text-amber-300 rounded-lg hover:bg-amber-500/20 transition"
          >
            Open
          </a>
        </div>
      </Card>

      {/* ROADMAP — honest chips, no fake controls */}
      <div className="p-3 lg:p-1.5 rounded-xl border border-slate-900 bg-slate-900/10 flex items-center gap-2 flex-wrap">
        <Gauge className="w-3.5 h-3.5 text-slate-600" />
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">Coming soon:</span>
        {['Push notifications', 'More languages', 'Cloud settings sync'].map((x) => (
          <span key={x} className="px-2 py-0.5 rounded-full border border-slate-800 text-[10px] font-bold text-slate-500 bg-slate-950/40">
            {x}
          </span>
        ))}
      </div>

      <div className="flex items-center gap-1.5 text-[10px] text-slate-600 justify-center pb-1">
        <Music className="w-3 h-3" />
        Audio engine starts after your first tap (browser autoplay rules).
      </div>
    </div>
  );
}

export { SettingsSection };
