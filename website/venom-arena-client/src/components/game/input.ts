// ============================================================================
// Input Handler — Tracks mouse, keyboard, and touch input for snake control.
//
// THREE mobile control schemes (genre-standard, user-selectable in
// Settings, persisted in localStorage via src/lib/settings.ts):
//
//   • 'classic'  — drag anywhere on the canvas to steer (finger → heading).
//                  Boost = dedicated on-screen Boost button OR
//                  second finger on the canvas OR keyboard Space/B/Shift.
//                  (the genre's default mobile mode.)
//
//   • 'joystick' — a fixed-base virtual joystick (lower-left, DOM-rendered by
//                  <VirtualJoystick>) sets the heading. Boost is a dedicated
//                  button on the right, decoupled from the joystick. Canvas
//                  touch is ignored in this mode.
//
//   • 'arrow'    — a 4-direction D-pad (lower-left, DOM-rendered by <DPad>)
//                  sets the heading. Boost is a dedicated button on the right.
//                  Canvas touch is ignored in this mode.
//
// Desktop keyboard + mouse work in ALL three schemes — keyboard overrides
// touch/mouse, mouse follows keyboard (classic .io style: angle from viewport
// center to cursor, click-hold = boost).
//
// WHAT WAS REMOVED (for genre parity):
//   ✗ Double-tap-and-hold boost (tap-twice-within-300ms-and-hold = boost).
//     Removed per user request — the on-screen Boost button + two-finger
//     boost are enough; the double-tap gesture caused accidental boosts.
//   ✗ Drag-distance boost (drag finger >50px from origin = boost). Not part
//     of the genre standard either.
//
// KEPT (active in classic mode):
//   ✓ On-screen Boost button (Pointer Events, bottom-left DOM button).
//   ✓ Two-finger boost (second finger anywhere on canvas, except minimap).
//   ✓ Keyboard Space / B / Shift.
//
// The INPUT protocol sent to the game server is unchanged (angle + boost),
// so the server is device-agnostic and needs no modifications.
// ============================================================================

import type { InputState } from '@/lib/snake/types';
import { unlockAudio } from '@/lib/audio';
import type { ControlScheme } from '@/lib/settings';
import { isDesktopBrowser, isTouchDevice } from '@/lib/device';
import { minimapOrigin, MINIMAP_SIZE } from './hud';

/** Check if a canvas-relative click position is inside the minimap area
 *  (top-left corner). Used by onMouseDown to ignore clicks on the minimap
 *  so they don't trigger boost. */
function isOnMinimap(x: number, y: number): boolean {
  const mm = minimapOrigin();
  return x >= mm.x && x <= mm.x + MINIMAP_SIZE && y >= mm.y && y <= mm.y + MINIMAP_SIZE;
}

/** Touch joystick info for the classic-mode floating-joystick canvas viz. */
interface TouchJoystickInfo {
  active: boolean;
  ox: number; oy: number;   // drag origin (canvas-space)
  cx: number; cy: number;   // current finger position (canvas-space)
  boost: boolean;           // boost active (second finger on canvas)?
}

/**
 * Creates and manages input state for the game.
 * Call attach() to bind event listeners, detach() to unbind.
 */
export class InputHandler {
  private state: InputState = {
    targetAngle: 0,
    boosting: false,
  };

  /** Current mobile control scheme. Defaults to 'classic'. Set by the game
   *  component from getSettings() and updated live if the user changes it. */
  controlScheme: ControlScheme = 'classic';

  /** When true, the game container is CSS-rotated 90° (landscape-in-match on a
   *  portrait viewport). Touch/mouse coordinates are translated through the
   *  rotation so the game's internal coordinate system stays landscape. Set
   *  by the game component via setRotated(). */
  rotated = false;

  private canvas: HTMLCanvasElement;
  private keys: Set<string> = new Set();
  private mouseDown = false;
  private rightMouseDown = false;
  private mouseClientX = 0;
  private mouseClientY = 0;
  private hasMouseMoved = false;

  // Classic-mode touch state (single-finger drag-to-steer + two-finger boost)
  private touchActive = false;
  private touchStartX = 0;
  private touchStartY = 0;
  private touchX = 0;
  private touchY = 0;
  private touchId: number | null = null;
  private touchBoostId: number | null = null; // FIX #5: second finger on canvas = boost
  private lastTouchAngle: number | null = null; // FIX #2: persist last drag angle after finger lift

  // FIX BOOST-PULSE (2026-12-03): event-driven minimum boost hold. The input
  // state is POLLED once per rAF frame; on mobile in landscape (heavy canvas
  // + CSS rotation = dropped/stalled frames), a quick boost TAP can land and
  // lift entirely between two polls — the polled state never sees boosting
  // and the tap is swallowed ("it works sometimes, sometimes I need to tap
  // multiple times"). Every boost-arming EVENT (boost finger registered on
  // the canvas, Boost button press) now arms a 150ms pulse that ORs into the
  // polled state, so any registered tap is guaranteed to reach at least one
  // send loop — and the send loop transmits the rising edge immediately
  // (canBoost !== lastSentBoost). Held fingers keep boosting past the pulse
  // as before; the pulse only guarantees a MINIMUM window.
  private boostPulseUntil = 0;
  private armBoostPulse(): void {
    this.boostPulseUntil = Math.max(this.boostPulseUntil, performance.now() + 150);
  }

  // Joystick-mode state — set by the DOM <VirtualJoystick> component.
  // virtualAngle === null means "no steering input".
  private virtualAngle: number | null = null;
  private virtualMagnitude = 0;

  private canvasRect: DOMRect | null = null;
  private onDetached = false;

  // External button overrides (set by UI Boost/Extract buttons — work in all
  // schemes; these are the PRIMARY boost mechanism in joystick/arrow modes).
  externalBoost = false;
  externalExtract = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
  }

  /** Whether E key or right mouse is held (or external extract button) */
  isExtracting(): boolean {
    return this.keys.has('e') || this.keys.has('keye') || this.rightMouseDown || this.externalExtract;
  }

  /** Bind all event listeners */
  attach(): void {
    this.onDetached = false;
    this.canvasRect = this.canvas.getBoundingClientRect();

    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onBlur);
    window.addEventListener('mousemove', this.onMouseMove);
    this.canvas.addEventListener('mousedown', this.onMouseDown);
    window.addEventListener('mouseup', this.onMouseUp);
    this.canvas.addEventListener('touchstart', this.onTouchStart, { passive: false });
    this.canvas.addEventListener('touchmove', this.onTouchMove, { passive: false });
    this.canvas.addEventListener('touchend', this.onTouchEnd);
    this.canvas.addEventListener('touchcancel', this.onTouchEnd);
    this.canvas.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('contextmenu', this.onContextMenu);
  }

  /** Unbind all event listeners */
  detach(): void {
    this.onDetached = true;
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onBlur);
    window.removeEventListener('mousemove', this.onMouseMove);
    this.canvas.removeEventListener('mousedown', this.onMouseDown);
    window.removeEventListener('mouseup', this.onMouseUp);
    this.canvas.removeEventListener('touchstart', this.onTouchStart);
    this.canvas.removeEventListener('touchmove', this.onTouchMove);
    this.canvas.removeEventListener('touchend', this.onTouchEnd);
    this.canvas.removeEventListener('touchcancel', this.onTouchEnd);
    this.canvas.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('contextmenu', this.onContextMenu);
  }

  /** Get current input state */
  getState(): InputState {
    if (this.onDetached) return { ...this.state };
    this.updateAngle();
    return { ...this.state };
  }

  /** Get raw mouse position in canvas-internal coords (for cursor rendering).
   *  When the game is CSS-rotated, this is already translated through toInternal
   *  so the cursor draws at the right place in the landscape-internal bitmap. */
  getMousePos(): { x: number; y: number } | null {
    if (!this.hasMouseMoved || !this.canvasRect) return null;
    return this.toInternal(this.mouseClientX, this.mouseClientY);
  }

  /** Set boosting from an external source (e.g. UI button) */
  setExternalBoost(active: boolean): void {
    this.externalBoost = active;
    // FIX BOOST-PULSE: arm on the PRESS event (edge), so a quick tap that
    // ends between two rAF polls still registers.
    if (active) this.armBoostPulse();
  }

  /** Set extracting from an external source (e.g. UI button) */
  setExternalExtract(active: boolean): void {
    this.externalExtract = active;
  }

  /** Update canvas rect (call on resize) */
  updateRect(): void {
    this.canvasRect = this.canvas.getBoundingClientRect();
  }

  /** Set the control scheme (live-update; called when the user changes Settings). */
  setControlScheme(s: ControlScheme): void {
    if (this.controlScheme === s) return;
    // Reset touch state on scheme switch so a drag in progress doesn't leak.
    this.touchActive = false;
    this.touchId = null;
    this.touchBoostId = null;
    this.lastTouchAngle = null;
    this.virtualAngle = null;
    this.virtualMagnitude = 0;
    this.controlScheme = s;
  }

  /** Set whether the game container is CSS-rotated 90° (landscape-in-match on a
   *  portrait viewport). Touch/mouse coords are translated through the rotation. */
  setRotated(r: boolean): void {
    if (this.rotated === r) return;
    // Reset touch state on rotation toggle so a drag in progress doesn't leak
    // with the wrong coordinate frame.
    this.touchActive = false;
    this.touchId = null;
    this.rotated = r;
  }

  /** PUBLIC wrapper for toInternal — used by the minimap click handler in
   *  GameCanvas/OnlineSnakeGame to convert viewport-space click coords to
   *  canvas-internal coords (so the minimap zoom button works in landscape
   *  CSS-rotation mode). Without this, clicks on the minimap in landscape
   *  mode miss the button because the coordinates aren't rotated. */
  toInternalPublic(clientX: number, clientY: number): { x: number; y: number } {
    return this.toInternal(clientX, clientY);
  }

  /** Convert a viewport-space (clientX, clientY) point into the canvas's
   *  INTERNAL coordinate frame. When the game container is CSS-rotated 90° CW
   *  (this.rotated), the viewport's Y maps to the canvas's X and the viewport's
   *  X maps to the canvas's Y (flipped, because rotate(90deg) turns the canvas's
   *  +Y axis to point leftward in viewport space). */
  private toInternal(clientX: number, clientY: number): { x: number; y: number } {
    if (!this.canvasRect) return { x: 0, y: 0 };
    if (this.rotated) {
      // rotate(90deg) CW: canvas-internal X grows downward in viewport space,
      // canvas-internal Y grows leftward in viewport space.
      return {
        x: clientY - this.canvasRect.top,
        y: this.canvasRect.right - clientX,
      };
    }
    return {
      x: clientX - this.canvasRect.left,
      y: clientY - this.canvasRect.top,
    };
  }

  /** Drive the virtual joystick (joystick mode). angle=null = released. */
  setVirtualJoystick(angle: number | null, magnitude: number): void {
    this.virtualAngle = angle;
    this.virtualMagnitude = magnitude;
  }

  private updateAngle(): void {
    if (this.onDetached) return;

    // 1. Keyboard overrides touch/mouse in all schemes.
    let kx = 0;
    let ky = 0;
    if (this.keys.has('w') || this.keys.has('keyw') || this.keys.has('arrowup')) ky -= 1;
    if (this.keys.has('s') || this.keys.has('keys') || this.keys.has('arrowdown')) ky += 1;
    if (this.keys.has('a') || this.keys.has('keya') || this.keys.has('arrowleft')) kx -= 1;
    if (this.keys.has('d') || this.keys.has('keyd') || this.keys.has('arrowright')) kx += 1;

    const kbBoost =
      this.keys.has(' ') ||
      this.keys.has('space') ||
      this.keys.has('shift') ||
      this.keys.has('shiftleft') ||
      this.keys.has('shiftright') ||
      this.keys.has('b') ||
      this.keys.has('keyb');

    if (kx !== 0 || ky !== 0) {
      this.state.targetAngle = Math.atan2(ky, kx);
      this.state.boosting = kbBoost || this.mouseDown || this.externalBoost
        || performance.now() < this.boostPulseUntil;
      return;
    }

    const isTouch = isTouchDevice();
    const boostPulsing = performance.now() < this.boostPulseUntil;

    // 2. Mobile touch controls (only on touch devices)
    if (isTouch) {
      // ── Joystick mode ──
      if (this.controlScheme === 'joystick' && this.virtualAngle !== null) {
        this.state.targetAngle = this.virtualAngle;
        this.state.boosting = this.touchBoostId !== null || this.externalBoost || kbBoost || boostPulsing;
        return;
      }

      // ── Classic mode: touch-to-steer + two-finger boost ──
      if (this.touchActive && this.touchId !== null) {
        const dx = this.touchX - this.touchStartX;
        const dy = this.touchY - this.touchStartY;
        const dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > 10) {
          this.state.targetAngle = Math.atan2(dy, dx);
          this.lastTouchAngle = this.state.targetAngle;
        }
        this.state.boosting = this.touchBoostId !== null || this.externalBoost || kbBoost || boostPulsing;
        return;
      }

      // Retain last touch angle when finger lifted on touch device
      if (this.lastTouchAngle !== null) {
        this.state.targetAngle = this.lastTouchAngle;
        this.state.boosting = this.touchBoostId !== null || this.externalBoost || kbBoost || boostPulsing;
        return;
      }
    }

    // 3. Desktop mouse input (classic .io style):
    // Angle from viewport center to cursor. Works on desktop in all schemes.
    // When rotated, compute in canvas-internal space.
    if (this.canvasRect && this.hasMouseMoved) {
      const internalW = this.rotated ? this.canvasRect.height : this.canvasRect.width;
      const internalH = this.rotated ? this.canvasRect.width : this.canvasRect.height;
      const centerX = internalW / 2;
      const centerY = internalH / 2;
      const { x: mx, y: my } = this.toInternal(this.mouseClientX, this.mouseClientY);
      const dx = mx - centerX;
      const dy = my - centerY;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist > 5) {
        this.state.targetAngle = Math.atan2(dy, dx);
      }
    }
    this.state.boosting = this.mouseDown || this.externalBoost || kbBoost || boostPulsing;
  }

  // --- Event handlers (arrow functions for stable `this`) ---

  /** Clear held inputs when the window loses focus. */
  private onBlur = (): void => {
    this.keys.clear();
    this.mouseDown = false;
    this.rightMouseDown = false;
    this.touchActive = false;
    this.touchId = null;
    this.touchBoostId = null;
    this.lastTouchAngle = null;
    this.virtualAngle = null;
    this.virtualMagnitude = 0;
    this.state.boosting = false;
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    unlockAudio();
    const key = e.key.toLowerCase();
    this.keys.add(key);
    if (e.code) {
      this.keys.add(e.code.toLowerCase());
    }
    const code = e.code?.toLowerCase() || '';
    if (
      ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(key) ||
      ['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'space'].includes(code)
    ) {
      e.preventDefault();
    }
    if (key === 'b' || code === 'keyb') e.preventDefault();
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.key.toLowerCase());
    if (e.code) {
      this.keys.delete(e.code.toLowerCase());
    }
  };

  /** Track cursor position relative to viewport (classic .io style) */
  private onMouseMove = (e: MouseEvent): void => {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMouseMoved = true;
    if (!this.canvasRect || this.canvasRect.width === 0) {
      this.canvasRect = this.canvas.getBoundingClientRect();
    }
  };

  private onMouseDown = (e: MouseEvent): void => {
    this.mouseClientX = e.clientX;
    this.mouseClientY = e.clientY;
    this.hasMouseMoved = true;
    if (!this.canvasRect || this.canvasRect.width === 0) {
      this.canvasRect = this.canvas.getBoundingClientRect();
    }
    // Don't trigger boost when clicking the minimap area (top-left corner).
    if (e.button === 0 && this.canvasRect) {
      const x = e.clientX - this.canvasRect.left;
      const y = e.clientY - this.canvasRect.top;
      if (isOnMinimap(x, y)) return; // click on minimap → no boost
    }
    unlockAudio();
    if (e.button === 0) {
      this.mouseDown = true;
    } else if (e.button === 2) {
      this.rightMouseDown = true;
    }
  };

  private onMouseUp = (e: MouseEvent): void => {
    if (e.button === 0) {
      this.mouseDown = false;
    } else if (e.button === 2) {
      this.rightMouseDown = false;
    }
  };

  /** Touch handlers — active in BOTH classic + joystick modes.
   *  • Classic: first finger on canvas = steering; second finger = boost.
   *  • Joystick: the DOM <VirtualJoystick> handles steering; ANY finger on the
   *    canvas = boost (the joystick is a separate DOM element with its own
   *    touch handlers, so canvas touches don't include joystick drags).
   *  Action buttons (Boost/Extract/Exit/minimap/leaderboard) have their own
   *  pointer handlers + stopPropagation, so a finger on them never reaches
   *  these canvas touch handlers — they don't trigger the two-finger boost. */
  private onTouchStart = (e: TouchEvent): void => {
    unlockAudio();
    e.preventDefault();
    if (!this.canvasRect) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      // Classic mode: the first finger on the canvas is the steering finger.
      if (this.controlScheme === 'classic' && !this.touchActive && this.touchId === null) {
        this.touchId = t.identifier;
        this.touchActive = true;
        const { x, y } = this.toInternal(t.clientX, t.clientY);
        this.touchStartX = x;
        this.touchStartY = y;
        this.touchX = x;
        this.touchY = y;
        continue; // also check this touch for boost (single-event multi-touch)
      }
      // Second finger (classic) or any finger (joystick) on the canvas = boost.
      // FIX #1: skip touches on the minimap area (canvas-rendered, top-left
      // ~140px in internal coords) — the minimap is ON the canvas so its touches
      // reach this handler; touching it shouldn't boost. (Action buttons like
      // Boost/Extract/Exit are separate DOM elements with their own handlers,
      // so they never reach here.) Using toInternal() so this works in both
      // portrait + CSS-rotated landscape (the minimap is always at internal 0,0).
      if (this.touchBoostId === null && t.identifier !== this.touchId) {
        const { x: ix, y: iy } = this.toInternal(t.clientX, t.clientY);
        const ON_MINIMAP = ix < 140 && iy < 140;
        if (!ON_MINIMAP) {
          this.touchBoostId = t.identifier;
          this.armBoostPulse(); // FIX BOOST-PULSE: tap is now visible to the poller
        }
      }
    }
  };

  private onTouchMove = (e: TouchEvent): void => {
    // Only the classic-mode steering finger needs move tracking (the boost
    // finger is on/off, not directional). Joystick mode steering is handled
    // by the DOM <VirtualJoystick> component.
    if (this.controlScheme !== 'classic') return;
    e.preventDefault();
    if (!this.canvasRect) return;
    for (let i = 0; i < e.changedTouches.length; i++) {
      const touch = e.changedTouches[i];
      if (touch.identifier === this.touchId) {
        const { x, y } = this.toInternal(touch.clientX, touch.clientY);
        this.touchX = x;
        this.touchY = y;
        break;
      }
    }
  };

  private onTouchEnd = (e: TouchEvent): void => {
    // Active in both classic + joystick modes (to clear the boost finger).
    for (let i = 0; i < e.changedTouches.length; i++) {
      const identifier = e.changedTouches[i].identifier;
      if (identifier === this.touchBoostId) {
        this.touchBoostId = null;
      }
      if (identifier === this.touchId) {
        this.touchActive = false;
        this.touchId = null;
        // NOTE: lastTouchAngle is NOT cleared here — it persists so the snake
        // keeps the last drag direction after the finger lifts (FIX #2).
      }
    }
    // FIX TOUCHEND-ROBUSTNESS (2026-12-03): some mobile browsers (iOS Safari
    // with two+ fingers in landscape, heavy frame stalls) can deliver a
    // touchend whose changedTouches misses a lifted finger, or merge/cancel
    // events so a boost identifier LEAKS — the snake then boosts forever
    // until the next successful tap ("boost sticks"). Reconcile against the
    // REMAINING active touches: if the registered boost identifier is no
    // longer among e.touches, release it.
    if (this.touchBoostId !== null) {
      let stillDown = false;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === this.touchBoostId) { stillDown = true; break; }
      }
      if (!stillDown) this.touchBoostId = null;
    }
    if (this.touchId !== null) {
      let steerDown = false;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === this.touchId) { steerDown = true; break; }
      }
      if (!steerDown) {
        this.touchActive = false;
        this.touchId = null;
      }
    }
  };

  /** Classic-mode floating-joystick geometry for the canvas renderer.
   *  Returns null in joystick/arrow modes (those render their own DOM overlays). */
  getTouchJoystick(): TouchJoystickInfo | null {
    if (this.controlScheme !== 'classic') return null;
    if (!this.touchActive || this.touchId === null || !this.canvasRect) return null;
    return {
      active: true,
      ox: this.touchStartX, oy: this.touchStartY,
      cx: this.touchX, cy: this.touchY,
      boost: this.touchBoostId !== null,
    };
  }

  private onContextMenu = (e: Event): void => {
    e.preventDefault();
  };
}
