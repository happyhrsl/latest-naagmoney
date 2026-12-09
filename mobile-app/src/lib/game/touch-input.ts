// ============================================================================
// touch-input.ts — full-screen touch router (web input.ts architecture port)
// ============================================================================
// THE BUG THIS FIXES: the screens used ONE PanResponder on the fullscreen game
// view while BOOST/EXTRACT/EXIT were separate Pressable siblings. React
// Native's responder system is a single global lock — pressing a button
// mid-drag TRANSFERRED the lock (onPanResponderTerminate) and steering froze
// until the next finger-1 move. The website never had this problem because it
// routes per-touch DOM events with touch.identifier tracking (input.ts:97,
// 405-479) and its buttons capture the pointer themselves (TouchControls
// :185-196).
//
// THE PORT: ONE router owns every touch on the game screen. It is attached to
// the ROOT game view with onStartShouldSetPanResponderCapture +
// onMoveShouldSetPanResponderCapture: () => true, so no sibling can ever steal
// the responder lock. The on-screen buttons become pointerEvents='none' HUD
// views drawn at the SAME rects — this router hit-tests them BY RECT with
// press-and-hold semantics per touch identifier:
//
//   • steer anchor  = first touch start point; angle = atan2(dy, dx) with a
//     10px euclidean dead zone; touchend KEEPS the last angle (input.ts FIX #2
//     lastTouchAngle is never cleared).
//   • second finger = boost, EXCEPT over the minimap area (web input.ts:439
//     `ix < 140 && iy < 140`, insets-aware here).
//   • Boost / Extract buttons, minimap-zoom hit, leaderboard toggle: rect
//     hit-tests inside this router (press-and-hold per identifier for
//     Boost/Extract, mirroring the web's pointer capture semantics).
//   • Joystick mode: the joystick rect steers (fixed base, 40px clamp, 6px
//     dead zone, angle set ON START — web TouchControls VirtualJoystick);
//     ANY canvas finger = boost (web input.ts joystick branch).
//   • Blocked rects: touches are consumed — no steering, no boost. Since the
//     2026-12-03 LEADERBOARD BLOCK FIX the screens pass NO blocked rects
//     (the old leaderboard body block swallowed the landscape right side —
//     right joystick + right-half boost dead). Owner spec: boost works on
//     the ENTIRE screen except the minimap and the Boost/Extract buttons.
//
// WEB/DESKTOP LAYER (react-native-web build): hover steering from the cursor
// (angle from viewport center, 5px dead zone — input.ts:310-322), hold LEFT
// MOUSE = boost (input.ts:323, minimap excluded :383-388), keyboard boost
// Space/Shift/B + WASD/arrow steering (input.ts:255-267), E / right-mouse
// extract. The mouse layer is disabled on touch-capable devices exactly like
// the web (isTouchDevice gate, input.ts:275).
//
// This module also hosts the two web-viewport helpers the game screens need:
//   • swapPictureOnSurface() — imperative <SkiaPictureView> picture swap with
//     ZERO React re-renders (the web draws in one rAF with zero re-renders).
//   • installWebGameViewport() — injects `html,body{overscroll-behavior:none}`
//     (web globals.css:855-857) and caps the render DPR at 1× like the site's
//     renderDpr() (settings.ts:176-188).

import { PanResponder, Platform } from 'react-native';
import type {
  GestureResponderEvent,
  NativeTouchEvent,
  PanResponderInstance,
} from 'react-native';
import type { SkPicture } from '@shopify/react-native-skia';
import { getSettings } from '@/lib/settings';

export type ControlScheme = 'classic' | 'joystick';

export interface JoystickHandle {
  /** Imperative knob update for the visual joystick (router-driven). */
  setKnob(x: number, y: number, active: boolean): void;
}

// ─── Rect hit-testing ────────────────────────────────────────────────────────

export interface TouchRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

function rectContains(r: TouchRect, x: number, y: number): boolean {
  return x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;
}

export interface TouchRouterRects {
  /** BOOST button (visual HUD is pointerEvents='none' at the same rect). */
  boost: TouchRect | null;
  /** EXTRACT button (visual HUD is pointerEvents='none' at the same rect). */
  extract: TouchRect | null;
  /** Minimap zoom hit (44px, web hud.ts handleMinimapClick parity). */
  minimapZoom: TouchRect | null;
  /** Minimap panel area — swallows touches (canvas-drawn on the web). */
  minimapBlock: TouchRect | null;
  /** Leaderboard Score/Chips toggle halves (web OnlineSnakeGame:1707-1722). */
  boardToggleChips: TouchRect | null;
  boardToggleScore: TouchRect | null;
  /** Virtual joystick base (joystick mode only). */
  joystick: TouchRect | null;
  /** Consumed areas — absorb touches without action (leaderboard body). */
  blocked: TouchRect[];
}

export interface TouchRouterActions {
  onUnlockAudio: () => void;
  onMinimapZoomTap: () => void;
  onLeaderboardToggle: (mode: 'chips' | 'score') => void;
  /** Joystick knob visuals: clamped px offset from the base center. */
  onJoystickKnob: (x: number, y: number, active: boolean) => void;
}

export interface TouchRouterConfig {
  scheme: ControlScheme;
  windowSize: { width: number; height: number };
  rects: TouchRouterRects;
  actions: TouchRouterActions;
  /** PAGE-origin of the game view (view-local → page translation). Rects
   *  and windowSize are VIEW-LOCAL (measured via onLayout), but incoming
   *  touches/mouse events report PAGE/client coordinates. Fullscreen the
   *  two coincide (origin 0,0); inside the web desktop phone-frame the game
   *  view is OFFSET (centered column), so without this translation every
   *  rect hit-test (Boost/Extract/minimap/leaderboard/joystick) lands
   *  frameOffset pixels away from where the user sees the controls. */
  getViewOrigin?: () => { x: number; y: number };
}

// ─── Constants (web input.ts + TouchControls.tsx parity) ────────────────────

/** Classic drag dead zone (web input.ts:291 `dist > 10`). */
const STEER_DEAD_ZONE = 10;
/** Mouse hover dead zone (web input.ts:319 `dist > 5`). */
const MOUSE_DEAD_ZONE = 5;
/** Boost-finger minimap exclusion margin (web input.ts:439 `ix<140 && iy<140`). */
const MINIMAP_EXCLUSION = 140;
/** Virtual joystick geometry (web TouchControls.tsx:35-37). */
export const JOYSTICK_BASE_RADIUS = 40;
export const JOYSTICK_KNOB_RADIUS = 16;
export const JOYSTICK_DEAD_ZONE = 6;
/** FIX JOYSTICK-GRAB (2026-12-03): the joystick hit area is the base rect
 *  ENLARGED by this margin on every side. The old hit area was EXACTLY the
 *  80x80 visual — a thumb pressing the ring edge (or rolling off and
 *  re-touching to change direction) landed 1-2px outside the rect and the
 *  router classified it as a CANVAS touch = BOOST ("the snake directly
 *  starts boosting when I use the joystick") or a DEAD touch (no steering
 *  update, "steering is not aligned"). Genre-standard joysticks grab in a
 *  generous slop zone around the base. */
export const JOYSTICK_GRAB_MARGIN = 28;
/** FIX BOOST-PULSE (2026-12-03): minimum boost window armed by every boost
 *  EVENT (canvas boost finger, Boost button press). The game loop polls the
 *  router once per frame; a quick TAP that lands AND lifts between two frames
 *  was invisible to the poller and swallowed. A 150ms pulse guarantees every
 *  registered tap reaches at least one send loop. */
const BOOST_PULSE_MS = 150;
/** Keyboard boost keys (web input.ts:260-267). */
const KB_BOOST_KEYS = [' ', 'space', 'shift', 'shiftleft', 'shiftright', 'b', 'keyb'];
/** Keyboard extract keys (web input.ts isExtracting). */
const KB_EXTRACT_KEYS = ['e', 'keye'];
const KB_STEER_UP = ['w', 'keyw', 'arrowup'];
const KB_STEER_DOWN = ['s', 'keys', 'arrowdown'];
const KB_STEER_LEFT = ['a', 'keya', 'arrowleft'];
const KB_STEER_RIGHT = ['d', 'keyd', 'arrowright'];
const PREVENT_KEYS = ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'space', 'b', 'keyb'];
/** Synthetic touch identifier for the mouse-driven Extract hold (web). */
const MOUSE_IDENTIFIER = -1;

/** Chrome-tap de-dup window. WEB: 700ms — a browser-synthesized mousedown
 *  arrives 250-350ms after the touchstart on engines without
 *  sourceCapabilities, so the wider window is what prevents a toggle flip
 *  flipping TWICE (net zero). NATIVE: 150ms is plenty (PanResponder is the
 *  only event source — no synthetic mouse events exist) and the old 700ms
 *  window was swallowing rapid Chips↔Score taps + the first steering touch
 *  after a chrome tap ("unable to switch the leaderboard" field report). */
const CHROME_TAP_DEDUPE_MS = Platform.OS === 'web' ? 700 : 150;

// ─── The router ──────────────────────────────────────────────────────────────

export class TouchRouter {
  /** Mutate this object (scheme/rects/windowSize) as often as every render —
   *  the PanResponder callbacks read it at EVENT time. */
  readonly config: TouchRouterConfig;
  /** When false the root's capture handlers decline (overlays/modals own
   *  their Pressables again). */
  captureEnabled = true;
  /** Chrome-tap de-dup (minimap zoom / leaderboard toggles) — last fire ms. */
  private lastChromeTapAt = 0;

  // Steering touch (web touchActive/touchId/touchStartX-Y)
  private steerId: number | null = null;
  private steerStartX = 0;
  private steerStartY = 0;
  private steerX = 0;
  private steerY = 0;
  /** Persists after the steering finger lifts (web lastTouchAngle, FIX #2). */
  private lastTouchAngle: number | null = null;

  // Boost/extract holds — per-identifier press-and-hold semantics
  private canvasBoostIds = new Set<number>();
  private buttonBoostIds = new Set<number>();
  private extractIds = new Set<number>();
  /** FIX BOOST-PULSE: event-driven minimum boost window (Date.now() based). */
  private boostPulseUntil = 0;
  private armBoostPulse(): void {
    this.boostPulseUntil = Math.max(this.boostPulseUntil, Date.now() + BOOST_PULSE_MS);
  }
  /** FIX BOOST-PULSE: OR into the boost merge at the call site. */
  boostPulse(): boolean {
    return Date.now() < this.boostPulseUntil;
  }

  // Joystick (web VirtualJoystick via the router)
  private joystickId: number | null = null;
  private virtualAngle: number | null = null;

  // Desktop/web layer (web InputHandler mouse+keyboard)
  private keys = new Set<string>();
  private mouseDown = false;
  private rightMouseDown = false;
  private mouseX = 0;
  private mouseY = 0;
  private hasMouseMoved = false;
  /** True when a modal/overlay is open — desktop input is ignored. */
  private webBlocked = false;
  private readonly touchCapable: boolean;
  private readonly pan: PanResponderInstance;

  constructor(config: TouchRouterConfig) {
    this.config = config;
    this.touchCapable =
      Platform.OS !== 'web' ||
      (typeof window !== 'undefined' &&
        ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0));
    this.pan = PanResponder.create({
      onStartShouldSetPanResponderCapture: () => this.captureEnabled,
      onMoveShouldSetPanResponderCapture: () => this.captureEnabled,
      // Bubbling fallbacks: when capture is declined (overlay up) the router
      // still accepts touches that no child wanted (bare canvas drags).
      onStartShouldSetPanResponder: () => this.captureEnabled,
      onMoveShouldSetPanResponder: () => this.captureEnabled,
      onPanResponderGrant: (e) => this.onStart(e),
      // Additional fingers landing while already responder.
      onPanResponderStart: (e) => this.onStart(e),
      onPanResponderMove: (e) => this.onMove(e),
      // Release AND terminate both funnel here (idempotent — Set deletes).
      onPanResponderRelease: (e) => this.onEnd(e),
      onPanResponderTerminate: (e) => this.onEnd(e),
      onPanResponderEnd: (e) => this.onEnd(e),
    });
  }

  panHandlers(): PanResponderInstance['panHandlers'] {
    return this.pan.panHandlers;
  }

  /** Overlay/modal gate for the desktop (web) input layer. */
  setWebInputBlocked(b: boolean): void {
    if (b && !this.webBlocked) {
      // Entering a modal: clear every held desktop input so nothing latches.
      this.keys.clear();
      this.mouseDown = false;
      this.rightMouseDown = false;
    }
    this.webBlocked = b;
  }

  /** Death / disconnect guard — clear every hold so nothing latches into
   *  overlays (same role as the old stuck-hold guard refs). */
  /** Classic drag-to-steer visualization state (page coords). Web draws an
   *  origin ring r14, a line to the finger and a finger dot r12 (cyan +
   *  'BOOST' label while boosting) — OnlineSnakeGame.tsx:1439-1473 and
   *  GameCanvas.tsx:617-650. active = the steering finger is down. */
  getSteerViz(): {
    active: boolean;
    startX: number;
    startY: number;
    x: number;
    y: number;
    boosting: boolean;
  } {
    const active = this.steerId !== null;
    return {
      active,
      startX: this.steerStartX,
      startY: this.steerStartY,
      x: this.steerX,
      y: this.steerY,
      boosting: this.canvasBoostIds.size > 0,
    };
  }

  resetHolds(): void {
    this.canvasBoostIds.clear();
    this.buttonBoostIds.clear();
    this.extractIds.clear();
    this.joystickId = null;
    this.virtualAngle = null;
    this.config.actions.onJoystickKnob(0, 0, false);
    this.keys.clear();
    this.mouseDown = false;
    this.rightMouseDown = false;
  }

  // ── Per-frame reads (OR-merge at the call site) ────────────────────────────

  /** Second finger anywhere on the canvas (except minimap) = boost. */
  touchBoost(): boolean {
    return this.canvasBoostIds.size > 0;
  }

  /** BOOST button held. */
  buttonBoost(): boolean {
    return this.buttonBoostIds.size > 0;
  }

  /** Mouse hold (desktop). */
  mouseBoost(): boolean {
    return !this.webBlocked && this.mouseDown;
  }

  /** Keyboard boost: Space / Shift / B (web input.ts:260-267). */
  keyboardBoost(): boolean {
    if (this.webBlocked) return false;
    for (const k of KB_BOOST_KEYS) if (this.keys.has(k)) return true;
    return false;
  }

  /** EXTRACT button held. */
  extractHeld(): boolean {
    return this.extractIds.size > 0;
  }

  /** Keyboard/right-mouse extract (web isExtracting). */
  keyboardExtract(): boolean {
    if (this.webBlocked) return false;
    for (const k of KB_EXTRACT_KEYS) if (this.keys.has(k)) return true;
    return this.rightMouseDown;
  }

  /** Joystick steering angle (joystick mode; null = released → keep last). */
  joystickAngle(): number | null {
    return this.virtualAngle;
  }

  /** Composite steering angle — web InputHandler.updateAngle() priority:
   *  keyboard > touch (lastTouchAngle) > mouse hover. Returns null when the
   *  caller should keep its previous angle. */
  steerAngle(): number | null {
    // 1. Keyboard overrides touch/mouse in all schemes (web input.ts:269-273).
    if (!this.webBlocked) {
      let kx = 0;
      let ky = 0;
      for (const k of this.keys) {
        if (KB_STEER_UP.indexOf(k) !== -1) ky -= 1;
        else if (KB_STEER_DOWN.indexOf(k) !== -1) ky += 1;
        else if (KB_STEER_LEFT.indexOf(k) !== -1) kx -= 1;
        else if (KB_STEER_RIGHT.indexOf(k) !== -1) kx += 1;
      }
      if (kx !== 0 || ky !== 0) return Math.atan2(ky, kx);
    }

    // 2. Touch controls (only on touch-capable runtimes). When no joystick
    //    angle or touch angle exists, the web FALLS THROUGH to the mouse
    //    branch (input.ts:277-305 has no early return on a bare touch
    //    device) — a touchscreen laptop steers by hover until the first
    //    touch, exactly like the site.
    if (this.touchCapable) {
      if (this.cfg.scheme === 'joystick' && this.virtualAngle !== null) {
        return this.virtualAngle;
      }
      if (this.lastTouchAngle !== null) return this.lastTouchAngle;
      // fall through to mouse hover (web parity)
    }

    // 3. Desktop mouse hover: angle from viewport center to cursor
    //    (web input.ts:310-322, 5px dead zone).
    if (this.webBlocked || !this.hasMouseMoved) return null;
    const dx = this.mouseX - this.cfg.windowSize.width / 2;
    const dy = this.mouseY - this.cfg.windowSize.height / 2;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist <= MOUSE_DEAD_ZONE) return null;
    return Math.atan2(dy, dx);
  }

  private get cfg(): TouchRouterConfig {
    return this.config;
  }

  // ── PanResponder callbacks ────────────────────────────────────────────────

  private touchesOf(e: GestureResponderEvent): NativeTouchEvent[] {
    const ne = e.nativeEvent as GestureResponderEvent['nativeEvent'] & {
      changedTouches?: NativeTouchEvent[];
      touches?: NativeTouchEvent[];
    };
    return ne.changedTouches ?? ne.touches ?? [ne as unknown as NativeTouchEvent];
  }

  private allTouches(e: GestureResponderEvent): NativeTouchEvent[] {
    const ne = e.nativeEvent as GestureResponderEvent['nativeEvent'] & {
      touches?: NativeTouchEvent[];
    };
    return ne.touches ?? this.touchesOf(e);
  }

  private hitBlocked(x: number, y: number): boolean {
    for (const r of this.cfg.rects.blocked) {
      if (rectContains(r, x, y)) return true;
    }
    return false;
  }

  private onMinimapExclusion(x: number, y: number): boolean {
    // Web hardcode (input.ts:439): ix < 140 && iy < 140 — widened by the
    // native safe-area insets so the notch shift can't poke a hole in it.
    const insetX = Platform.OS === 'web' ? 0 : this.minimapInsetX();
    const insetY = Platform.OS === 'web' ? 0 : this.minimapInsetY();
    return x < MINIMAP_EXCLUSION + insetX && y < MINIMAP_EXCLUSION + insetY;
  }

  private minimapInsetX(): number {
    const r = this.cfg.rects.minimapBlock;
    return r ? Math.max(0, r.x - 12) : 0;
  }

  private minimapInsetY(): number {
    const r = this.cfg.rects.minimapBlock;
    return r ? Math.max(0, r.y - 12) : 0;
  }

  private onStart = (e: GestureResponderEvent): void => {
    this.cfg.actions.onUnlockAudio();
    // Minimap zoom + leaderboard toggles fire in EVERY state — the web's
    // canvas click handler runs handleMinimapClick first, unconditionally
    // (OnlineSnakeGame.tsx onCanvasClick → hud.ts handleMinimapClick), even
    // during the elimination banner / death modal. Only steering / boost /
    // extract are gated by captureEnabled below.
    // De-dup: on web a single mouse click can reach BOTH this responder
    // handler (RN-web synthesizes a touch) and the window mousedown below —
    // a 700ms window collapses the double-fire into one cycle (the reverse
    // direction of the mousedown-side dedupe; matched window length).
    // Native uses 150ms so rapid Chips↔Score switching works (see
    // CHROME_TAP_DEDUPE_MS above).
    const nowMsChrome = Date.now();
    if (nowMsChrome - this.lastChromeTapAt < CHROME_TAP_DEDUPE_MS) return;
    const chrome = this.cfg;
    const o = this.cfg.getViewOrigin?.() ?? { x: 0, y: 0 };
    const changedPre = this.touchesOf(e);
    for (let i = 0; i < changedPre.length; i++) {
      const t = changedPre[i]!;
      const x = t.pageX - o.x;
      const y = t.pageY - o.y;
      if (chrome.rects.minimapZoom && rectContains(chrome.rects.minimapZoom, x, y)) {
        this.lastChromeTapAt = nowMsChrome;
        chrome.actions.onMinimapZoomTap();
        return;
      }
      if (chrome.rects.boardToggleChips && rectContains(chrome.rects.boardToggleChips, x, y)) {
        this.lastChromeTapAt = nowMsChrome;
        chrome.actions.onLeaderboardToggle('chips');
        return;
      }
      if (chrome.rects.boardToggleScore && rectContains(chrome.rects.boardToggleScore, x, y)) {
        this.lastChromeTapAt = nowMsChrome;
        chrome.actions.onLeaderboardToggle('score');
        return;
      }
    }
    if (!this.captureEnabled) return;
    const { rects, actions, scheme } = this.cfg;
    const changed = this.touchesOf(e);
    const oStart = this.cfg.getViewOrigin?.() ?? { x: 0, y: 0 };
    for (let i = 0; i < changed.length; i++) {
      const t = changed[i]!;
      const x = t.pageX - oStart.x;
      const y = t.pageY - oStart.y;
      const id = t.identifier;

      // 1. Rect buttons first (the web's DOM buttons consume their touches
      //    with stopPropagation + pointer capture — same priority here).
      if (rects.minimapZoom && rectContains(rects.minimapZoom, x, y)) {
        actions.onMinimapZoomTap();
        continue;
      }
      if (rects.boardToggleChips && rectContains(rects.boardToggleChips, x, y)) {
        actions.onLeaderboardToggle('chips');
        continue;
      }
      if (rects.boardToggleScore && rectContains(rects.boardToggleScore, x, y)) {
        actions.onLeaderboardToggle('score');
        continue;
      }
      if (rects.boost && rectContains(rects.boost, x, y)) {
        this.buttonBoostIds.add(id);
        this.armBoostPulse(); // FIX BOOST-PULSE
        continue;
      }
      if (rects.extract && rectContains(rects.extract, x, y)) {
        this.extractIds.add(id);
        continue;
      }
      if (this.hitBlocked(x, y)) continue; // consumed — no steer, no boost

      // 2. Joystick mode: the joystick base steers (grabbed with a generous
      //    slop margin — FIX JOYSTICK-GRAB), ANY canvas finger = boost
      //    (web input.ts joystick branch) — EXCEPT over the minimap (the same
      //    ON_MINIMAP check guards both schemes on the web, input.ts:437-443)
      //    and EXCEPT the grab zone itself (a near-miss on the base must
      //    STEER, never boost — the old exact-rect test turned every ring-edge
      //    thumb press into an accidental boost).
      if (scheme === 'joystick') {
        const base = rects.joystick;
        const grabRect = base
          ? { x: base.x - JOYSTICK_GRAB_MARGIN, y: base.y - JOYSTICK_GRAB_MARGIN, w: base.w + JOYSTICK_GRAB_MARGIN * 2, h: base.h + JOYSTICK_GRAB_MARGIN * 2 }
          : null;
        if (grabRect && rectContains(grabRect, x, y) && this.joystickId === null) {
          this.joystickId = id;
          this.updateJoystick(x, y);
        } else if (this.canvasBoostIds.size === 0 && !this.onMinimapExclusion(x, y)
          && !(grabRect && rectContains(grabRect, x, y) && this.joystickId !== null)) {
          // A second touch INSIDE the grab zone while the joystick is already
          // held is a thumb-rolling artifact of the steering hand — ignore it
          // (no boost) instead of boosting.
          this.canvasBoostIds.add(id);
          this.armBoostPulse(); // FIX BOOST-PULSE
        }
        continue;
      }

      // 3. Classic: first finger steers (anchor = touch START point — the
      //    web's onTouchStart sets touchId/touchStart on the first canvas
      //    finger and `continue`s, single-event multi-touch still scans the
      //    REST of the batch for boost below);
      //    second finger = boost, EXCEPT over the minimap area.
      if (this.steerId === null) {
        this.steerId = id;
        this.steerStartX = x;
        this.steerStartY = y;
        this.steerX = x;
        this.steerY = y;
        continue; // the steering finger is never the boost finger (web parity)
      }
      if (t.identifier !== this.steerId && this.canvasBoostIds.size === 0) {
        if (!this.onMinimapExclusion(x, y)) {
          this.canvasBoostIds.add(id);
          this.armBoostPulse(); // FIX BOOST-PULSE
        }
      }
    }
  };

  private onMove = (e: GestureResponderEvent): void => {
    if (!this.captureEnabled) return;
    const changed = this.touchesOf(e);
    const classic = this.cfg.scheme === 'classic';
    const oMove = this.cfg.getViewOrigin?.() ?? { x: 0, y: 0 };
    for (let i = 0; i < changed.length; i++) {
      const t = changed[i]!;
      const x = t.pageX - oMove.x;
      const y = t.pageY - oMove.y;
      if (this.joystickId !== null && t.identifier === this.joystickId) {
        this.updateJoystick(x, y);
        continue;
      }
      if (classic && this.steerId !== null && t.identifier === this.steerId) {
        this.steerX = x;
        this.steerY = y;
        const dx = x - this.steerStartX;
        const dy = y - this.steerStartY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > STEER_DEAD_ZONE) {
          this.lastTouchAngle = Math.atan2(dy, dx);
        }
      }
    }
  };

  private onEnd = (e: GestureResponderEvent): void => {
    const changed = this.touchesOf(e);
    for (let i = 0; i < changed.length; i++) {
      const id = changed[i]!.identifier;
      this.buttonBoostIds.delete(id);
      this.extractIds.delete(id);
      this.canvasBoostIds.delete(id);
      if (id === this.joystickId) {
        this.joystickId = null;
        this.virtualAngle = null; // web: setVirtualJoystick(null, 0) — last heading persists
        this.cfg.actions.onJoystickKnob(0, 0, false);
      }
      if (id === this.steerId) {
        this.steerId = null;
        // NOTE: lastTouchAngle is NOT cleared — the snake keeps the last drag
        // direction after the finger lifts (web input.ts FIX #2).
      }
    }
  };

  /** Web VirtualJoystick.updateKnob parity: clamp to the base ring, 6px dead
   *  zone, angle set ON START and updated on move. */
  private updateJoystick(x: number, y: number): void {
    const rect = this.cfg.rects.joystick;
    if (!rect) return;
    const cx = rect.x + JOYSTICK_BASE_RADIUS;
    const cy = rect.y + JOYSTICK_BASE_RADIUS;
    let dx = x - cx;
    let dy = y - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > JOYSTICK_BASE_RADIUS) {
      const s = JOYSTICK_BASE_RADIUS / dist;
      dx *= s;
      dy *= s;
    }
    this.cfg.actions.onJoystickKnob(dx, dy, true);
    if (dist < JOYSTICK_DEAD_ZONE) {
      this.virtualAngle = null; // dead zone — keep the last angle
      return;
    }
    this.virtualAngle = Math.atan2(dy, dx);
  }

  // ── Web/desktop event layer (web InputHandler desktop parity) ─────────────

  /** Attach window keyboard + mouse listeners (web only). Returns a detach
   *  function for the effect cleanup. */
  attachWebInput(): () => void {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {};
    const onKeyDown = (ev: KeyboardEvent): void => {
      const key = ev.key.toLowerCase();
      this.keys.add(key);
      if (ev.code) this.keys.add(ev.code.toLowerCase());
      if (PREVENT_KEYS.indexOf(key) !== -1 || PREVENT_KEYS.indexOf((ev.code || '').toLowerCase()) !== -1) {
        ev.preventDefault();
      }
    };
    const onKeyUp = (ev: KeyboardEvent): void => {
      this.keys.delete(ev.key.toLowerCase());
      if (ev.code) this.keys.delete(ev.code.toLowerCase());
    };
    const onBlur = (): void => {
      // Clear held inputs when the window loses focus (web onBlur).
      this.keys.clear();
      this.mouseDown = false;
      this.rightMouseDown = false;
      this.canvasBoostIds.clear();
      this.buttonBoostIds.clear();
      this.extractIds.clear();
      this.joystickId = null;
      this.virtualAngle = null;
      this.cfg.actions.onJoystickKnob(0, 0, false);
    };
    const onMouseMove = (ev: MouseEvent): void => {
      if (this.webBlocked) return;
      const o = this.cfg.getViewOrigin?.() ?? { x: 0, y: 0 };
      this.mouseX = ev.clientX - o.x;
      this.mouseY = ev.clientY - o.y;
      this.hasMouseMoved = true;
    };
    const onMouseDown = (ev: MouseEvent): void => {
      // MOBILE WEB DOUBLE-FIRE FIX (user report: "i need to long press on
      // minimap zoom to change the minimap view"). A short tap fires the
      // responder's touchstart (zoom cycles once) AND a browser-synthesized
      // mousedown ~250-350ms AFTER touchstart — outside the old 200ms dedupe
      // window — so the zoom cycled TWO levels per tap (CLOSE→FULL, WIDE
      // never visible) and the board toggles flipped twice (net zero). A
      // long-press suppressed the synthetic mouse chain, which is why only
      // long-press worked. Two-layer fix:
      //   1) Drop mouse events the browser derived from a touch
      //      (sourceCapabilities.firesTouchEvents — Chrome/Safari/Edge).
      //   2) Widen the timestamp dedupe to 700ms for engines without the API
      //      (web keeps 700ms — native drops to 150ms, see
      //      CHROME_TAP_DEDUPE_MS).
      const anyCap = (ev as MouseEvent & { sourceCapabilities?: { firesTouchEvents?: boolean } })
        .sourceCapabilities;
      if (anyCap && anyCap.firesTouchEvents) return;
      const nowMsChrome = Date.now();
      if (nowMsChrome - this.lastChromeTapAt < CHROME_TAP_DEDUPE_MS) return;
      // Desktop phone-frame: rect coords are VIEW-LOCAL — translate the
      // window-level client coords by the game view's page origin first.
      const oM = this.cfg.getViewOrigin?.() ?? { x: 0, y: 0 };
      const mx = ev.clientX - oM.x;
      const my = ev.clientY - oM.y;
      // Chrome taps (minimap zoom, leaderboard toggles) stay live in every
      // state — the web handles them before any death/modal gate. De-duped
      // against the responder path with the same 700ms window.
      const zoomPre = this.cfg.rects.minimapZoom;
      if (zoomPre && rectContains(zoomPre, mx, my)) {
        this.lastChromeTapAt = nowMsChrome;
        this.cfg.actions.onMinimapZoomTap();
        return;
      }
      const togglesPre = [this.cfg.rects.boardToggleChips, this.cfg.rects.boardToggleScore];
      for (const t of togglesPre) {
        if (t && rectContains(t, mx, my)) {
          this.lastChromeTapAt = nowMsChrome;
          this.cfg.actions.onLeaderboardToggle(t === this.cfg.rects.boardToggleChips ? 'chips' : 'score');
          return;
        }
      }
      if (this.webBlocked) return;
      this.cfg.actions.onUnlockAudio();
      // Minimap zoom button (rect hit-test — the canvas draws the visual).
      const zoom = this.cfg.rects.minimapZoom;
      if (zoom && rectContains(zoom, mx, my)) {
        this.cfg.actions.onMinimapZoomTap();
        return;
      }
      // Clicks on the minimap area never trigger boost (web input.ts:383-388).
      const block = this.cfg.rects.minimapBlock;
      if (block && rectContains(block, mx, my)) return;
      const toggles = [this.cfg.rects.boardToggleChips, this.cfg.rects.boardToggleScore];
      for (const t of toggles) {
        if (t && rectContains(t, mx, my)) return; // consumed
      }
      // The on-screen Boost/Extract buttons are consumed by the router
      // (web: pointer capture on the DOM buttons). Hold-mouse on Extract =
      // extract hold (synthetic identifier -1); on Boost = boost.
      const extractRect = this.cfg.rects.extract;
      if (extractRect && rectContains(extractRect, mx, my)) {
        if (ev.button === 0) this.extractIds.add(MOUSE_IDENTIFIER);
        return;
      }
      if (ev.button === 0) {
        this.mouseDown = true;
      } else if (ev.button === 2) {
        this.rightMouseDown = true; // web right-mouse extract
      }
    };
    const onMouseUp = (ev: MouseEvent): void => {
      if (ev.button === 0) {
        this.mouseDown = false;
        this.extractIds.delete(MOUSE_IDENTIFIER);
      } else if (ev.button === 2) {
        this.rightMouseDown = false;
      }
    };
    const onContextMenu = (ev: Event): void => ev.preventDefault();

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('contextmenu', onContextMenu);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('contextmenu', onContextMenu);
    };
  }
}

// ─── Imperative Skia picture surface ─────────────────────────────────────────

interface PictureSurfaceLike {
  /** react-native-skia web handle (functional SkiaPictureView). */
  setPicture?: (picture: SkPicture) => void;
  /** react-native-skia native class instance. */
  nativeId?: number;
  redraw?: () => void;
}

interface SkiaViewApiLike {
  setJsiProperty?: (nativeId: number, name: string, value: unknown) => void;
  requestRedraw?: (nativeId: number) => void;
}

/**
 * Swap the picture rendered by a <SkiaPictureView> WITHOUT any React render:
 *   • web — the imperative handle's setPicture() (drawn in a microtask).
 *   • native — SkiaViewApi.setJsiProperty(nativeId, 'picture', …) +
 *     requestRedraw(), the exact calls SkiaPictureView.componentDidUpdate
 *     makes internally.
 * Returns false when the surface isn't attached or no API exists (caller
 * disposes the picture to avoid a leak).
 */
export function swapPictureOnSurface(
  surface: unknown,
  picture: SkPicture | null,
): boolean {
  if (!surface || !picture) return false;
  const s = surface as PictureSurfaceLike;
  if (typeof s.setPicture === 'function') {
    s.setPicture(picture);
    return true;
  }
  if (typeof s.nativeId === 'number') {
    const api = (globalThis as { SkiaViewApi?: SkiaViewApiLike }).SkiaViewApi;
    if (api && typeof api.setJsiProperty === 'function') {
      api.setJsiProperty(s.nativeId, 'picture', picture);
      if (typeof api.requestRedraw === 'function') api.requestRedraw(s.nativeId);
      return true;
    }
  }
  return false;
}

// ─── Web viewport helpers (DPR cap + overscroll lock) ────────────────────────

/**
 * Web-only game viewport hardening, called in an effect by both game screens:
 *   1. Injects `html,body{overscroll-behavior:none;}` — kills pull-to-refresh
 *      and rubber-band page scrolling under the gestures (web globals.css:855).
 *   2. Caps window.devicePixelRatio for the Skia backing store exactly like
 *      the site's renderDpr() (web settings.ts:176-188): 1× on touch/small
 *      screens (a 2× backing store is 4× the fragment work → mobile Chrome
 *      drops to 30-45fps), else perfMode ? 1 : 2. The canvas style stays at
 *      logical pixels; only the backing-store density changes.
 * Returns a cleanup that removes both.
 */
export function installWebGameViewport(): () => void {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return () => {};

  // 1. overscroll-behavior lock
  const STYLE_ID = 'nmva-game-viewport';
  let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    styleEl.textContent = 'html,body{overscroll-behavior:none;}';
    document.head.appendChild(styleEl);
  }

  // 2. DPR cap (web settings.ts renderDpr parity)
  let restoreDpr: (() => void) | null = null;
  try {
    const raw = window.devicePixelRatio || 1;
    // Web renderDpr parity (settings.ts:176-188): mobile = touch-capable AND
    // a small screen (< 768 on the min dimension) — a desktop touchscreen
    // monitor keeps the 2× cap.
    const isMobile =
      ('ontouchstart' in window || (navigator.maxTouchPoints || 0) > 0) &&
      Math.min(window.innerWidth || 9999, window.innerHeight || 9999) < 768;
    const cap = isMobile ? 1 : getSettings().perfMode ? 1 : 2;
    if (cap < raw) {
      const desc = Object.getOwnPropertyDescriptor(window, 'devicePixelRatio');
      Object.defineProperty(window, 'devicePixelRatio', {
        get: () => cap,
        configurable: true,
      });
      restoreDpr = () => {
        try {
          delete (window as { devicePixelRatio?: number }).devicePixelRatio;
          if (desc) Object.defineProperty(window, 'devicePixelRatio', desc);
        } catch {
          /* already restored */
        }
      };
    }
  } catch {
    /* descriptor unavailable — leave DPR untouched */
  }

  return () => {
    document.getElementById(STYLE_ID)?.remove();
    restoreDpr?.();
  };
}

/** Rect helper for the bottom-left Boost/Extract column (web TouchControls
 *  layout: 0.75rem left inset, 2rem bottom inset, 52px buttons, 8px gap,
 *  Boost stacked ABOVE Extract). */
export function actionButtonRects(
  windowH: number,
  insets: { left: number; bottom: number },
): { boost: TouchRect; extract: TouchRect } {
  const left = 12 + insets.left;
  const bottom = 32 + insets.bottom;
  return {
    boost: { x: left, y: windowH - bottom - 112, w: 52, h: 52 },
    extract: { x: left, y: windowH - bottom - 52, w: 52, h: 52 },
  };
}

/** Rect helper for the virtual joystick base (web TouchControls layout:
 *  left = 0.75rem + 52px button + 0.5rem gap, bottom = 2rem; or right =
 *  0.75rem lifted to 5rem for left-handed play). */
export function joystickRect(
  side: 'left' | 'right',
  windowW: number,
  windowH: number,
  insets: { left: number; right: number; bottom: number },
): TouchRect {
  if (side === 'left') {
    return { x: 72 + insets.left, y: windowH - 32 - insets.bottom - 80, w: 80, h: 80 };
  }
  return { x: windowW - 12 - insets.right - 80, y: windowH - 80 - insets.bottom - 80, w: 80, h: 80 };
}
