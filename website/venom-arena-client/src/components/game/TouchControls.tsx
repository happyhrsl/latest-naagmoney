'use client';

// VA-TOUCH-CONTROLS: shared mobile control overlay for both game views
// (OnlineSnakeGame + GameCanvas). Renders the scheme-specific UI based on the
// user's `controlScheme` setting (classic | joystick), matching the genre's
// two standard modes.
//
// Layout (genre parity):
//   • classic  — Boost + Extract at bottom-LEFT (touch-to-steer is on the canvas)
//   • joystick — VirtualJoystick at bottom-LEFT, Boost + Extract beside it
//
// Desktop: Boost/Extract buttons are still useful (clickable with mouse).
// The canvas-level mouse + keyboard steering works in both schemes.
//
// All tap targets are ≥44px (Apple HIG / Material touch-target minimum).

import { useCallback, useRef, useState, type MutableRefObject, type TouchEvent as ReactTouchEvent, type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { Zap, CircleDot } from 'lucide-react';
import type { InputHandler } from './input';
import { getSettings } from '@/lib/settings';
import { useDevice } from '@/lib/device';

interface TouchControlsProps {
  scheme: 'classic' | 'joystick';
  inputRef: MutableRefObject<InputHandler | null>;
  /** External boost ref (online) — kept for the existing online boost wiring.
   *  Pass null for offline (the InputHandler.externalBoost field is the source
   *  of truth in both cases). */
  externalBoostRef?: MutableRefObject<boolean> | null;
  isDead: boolean;
}

// ─── Virtual Joystick (joystick mode) ───────────────────────────────────────

const JOYSTICK_BASE_RADIUS = 40;   // px — the fixed outer ring (small for mobile)
const JOYSTICK_KNOB_RADIUS = 16;  // px — the draggable knob
const JOYSTICK_DEAD_ZONE = 6;      // px — ignore micro-drift

function VirtualJoystick({ inputRef }: { inputRef: TouchControlsProps['inputRef'] }) {
  const baseRef = useRef<HTMLDivElement>(null);
  const [knob, setKnob] = useState({ x: 0, y: 0 });
  const [active, setActive] = useState(false);
  const touchIdRef = useRef<number | null>(null);

  const updateKnob = useCallback((clientX: number, clientY: number) => {
    const el = baseRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.sqrt(dx * dx + dy * dy);
    // Clamp the knob to the base ring (in VIEWPORT space — the drag distance
    // is physical, independent of rotation).
    if (dist > JOYSTICK_BASE_RADIUS) {
      const s = JOYSTICK_BASE_RADIUS / dist;
      dx *= s;
      dy *= s;
    }
    // FIX JOYSTICK-ROTATION (2026-12-03): "joystick up moves the snake LEFT"
    // in CSS-rotated landscape-in-match. The joystick div lives INSIDE the
    // game container, which the landscape-rotation fallback transforms with
    // rotate(90deg). The raw (dx, dy) here is in VIEWPORT space, but the
    // knob's translate() renders in the container's ROTATED local frame and
    // InputHandler consumes the angle in the canvas's INTERNAL frame. The
    // unconverted angle made joystick-up = canvas-left (and the knob drift
    // the wrong way visually). toInternal() maps viewport deltas as
    // (x_int, y_int) = (dy_v, -dx_v) — the SAME mapping converts the knob's
    // local translate so the knob visually follows the finger. In portrait
    // (not rotated) the mapping is identity, so nothing changes there.
    const rotated = inputRef.current?.rotated ?? false;
    if (rotated) {
      const tx = dy;
      const ty = -dx;
      dx = tx;
      dy = ty;
    }
    setKnob({ x: dx, y: dy });
    if (dist < JOYSTICK_DEAD_ZONE) {
      inputRef.current?.setVirtualJoystick(null, 0);
      return;
    }
    const angle = Math.atan2(dy, dx);
    const mag = Math.min(1, dist / JOYSTICK_BASE_RADIUS);
    inputRef.current?.setVirtualJoystick(angle, mag);
  }, [inputRef]);

  const handleStart = useCallback((clientX: number, clientY: number, id: number) => {
    const el = baseRef.current;
    if (!el) return;
    touchIdRef.current = id;
    setActive(true);
    updateKnob(clientX, clientY);
  }, [updateKnob]);

  const handleEnd = useCallback(() => {
    touchIdRef.current = null;
    setActive(false);
    setKnob({ x: 0, y: 0 });
    inputRef.current?.setVirtualJoystick(null, 0);
  }, [inputRef]);

  // Touch handlers on the base element.
  const onTouchStart = (e: ReactTouchEvent) => {
    e.preventDefault();
    if (touchIdRef.current !== null) return;
    const t = e.changedTouches[0];
    if (!t) return;
    handleStart(t.clientX, t.clientY, t.identifier);
  };
  const onTouchMove = (e: ReactTouchEvent) => {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      const t = e.changedTouches[i];
      if (t.identifier === touchIdRef.current) {
        updateKnob(t.clientX, t.clientY);
        break;
      }
    }
  };
  const onTouchEnd = (e: ReactTouchEvent) => {
    e.preventDefault();
    for (let i = 0; i < e.changedTouches.length; i++) {
      if (e.changedTouches[i].identifier === touchIdRef.current) {
        handleEnd();
        break;
      }
    }
  };

  // Mouse fallback (desktop testing of the joystick mode).
  const mouseActive = useRef(false);
  const onMouseDown = (e: ReactMouseEvent) => {
    e.preventDefault();
    mouseActive.current = true;
    handleStart(e.clientX, e.clientY, -1);
  };
  const onMouseMove = (e: ReactMouseEvent) => {
    if (!mouseActive.current) return;
    updateKnob(e.clientX, e.clientY);
  };
  const onMouseUp = () => {
    if (!mouseActive.current) return;
    mouseActive.current = false;
    handleEnd();
  };

  return (
    <div
      ref={baseRef}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
      onTouchCancel={onTouchEnd}
      onMouseDown={onMouseDown}
      onMouseMove={onMouseMove}
      onMouseUp={onMouseUp}
      onMouseLeave={onMouseUp}
      className="pointer-events-auto touch-none select-none"
      style={{
        width: JOYSTICK_BASE_RADIUS * 2,
        height: JOYSTICK_BASE_RADIUS * 2,
        borderRadius: '50%',
        background: 'radial-gradient(circle, rgba(0,0,0,0.35) 60%, rgba(0,0,0,0.55) 100%)',
        border: '2px solid rgba(255,255,255,0.18)',
        boxShadow: active ? '0 0 24px rgba(34,211,238,0.35)' : '0 4px 20px rgba(0,0,0,0.4)',
        transition: 'box-shadow 0.15s',
      }}
    >
      {/* Knob */}
      <div
        className="absolute"
        style={{
          left: '50%',
          top: '50%',
          width: JOYSTICK_KNOB_RADIUS * 2,
          height: JOYSTICK_KNOB_RADIUS * 2,
          marginLeft: -JOYSTICK_KNOB_RADIUS,
          marginTop: -JOYSTICK_KNOB_RADIUS,
          transform: `translate(${knob.x}px, ${knob.y}px)`,
          borderRadius: '50%',
          background: active
            ? 'radial-gradient(circle, #22d3ee 0%, #0891b2 100%)'
            : 'radial-gradient(circle, rgba(255,255,255,0.85) 0%, rgba(200,200,200,0.7) 100%)',
          border: '2px solid rgba(255,255,255,0.4)',
          boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
          transition: active ? 'none' : 'transform 0.12s ease-out, background 0.12s',
        }}
      />
    </div>
  );
}

// ─── Boost button (shared) ───────────────────────────────────────────────────

function BoostButton({
  inputRef, externalBoostRef, isDead,
}: {
  inputRef: TouchControlsProps['inputRef'];
  externalBoostRef: TouchControlsProps['externalBoostRef'];
  isDead: boolean;
}) {
  const press = (e: ReactPointerEvent) => {
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    if (externalBoostRef) externalBoostRef.current = true;
    inputRef.current?.setExternalBoost(true);
  };
  const release = (e: ReactPointerEvent) => {
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    if (externalBoostRef) externalBoostRef.current = false;
    inputRef.current?.setExternalBoost(false);
  };
  return (
    <button
      onPointerDown={press}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      disabled={isDead}
      aria-label="Boost"
      className={`pointer-events-auto flex flex-col items-center justify-center gap-0 rounded-lg border font-bold text-[10px] leading-none transition-all duration-200 select-none touch-manipulation
        ${isDead
          ? 'bg-white/5 border-white/10 text-white/20 cursor-not-allowed'
          : 'bg-orange-500/15 border-orange-500/30 text-orange-400 hover:bg-orange-500/25 hover:border-orange-500/50 active:scale-95'
        }`}
      style={{ width: 52, height: 52 }}
    >
      <Zap className="w-4 h-4" />
      <span>Boost</span>
    </button>
  );
}

function ExtractButton({
  inputRef, isDead,
}: {
  inputRef: TouchControlsProps['inputRef'];
  isDead: boolean;
}) {
  const press = (e: ReactPointerEvent) => {
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    inputRef.current?.setExternalExtract(true);
  };
  const release = (e: ReactPointerEvent) => {
    e.stopPropagation();
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    inputRef.current?.setExternalExtract(false);
  };
  return (
    <button
      onPointerDown={press}
      onPointerUp={release}
      onPointerLeave={release}
      onPointerCancel={release}
      disabled={isDead}
      aria-label="Extract"
      className={`pointer-events-auto flex flex-col items-center justify-center gap-0 rounded-lg border font-bold text-[10px] leading-none transition-all duration-200 select-none touch-manipulation
        ${isDead
          ? 'bg-white/5 border-white/10 text-white/20 cursor-not-allowed'
          : 'bg-amber-500/15 border-amber-500/30 text-amber-400 hover:bg-amber-500/25 hover:border-amber-500/50 active:scale-95'
        }`}
      style={{ width: 52, height: 52 }}
    >
      <CircleDot className="w-4 h-4" />
      <span>Extract</span>
    </button>
  );
}

// ─── Main overlay ────────────────────────────────────────────────────────────

// Layout: the Boost/Extract buttons are ALWAYS bottom-left (keeps the right
// side clear for the leaderboard). The virtual joystick (joystick mode) sits
// either bottom-left (to the right of the buttons, joystickSide='left') or
// bottom-RIGHT (joystickSide='right' — for left-handed play). Both positions
// keep the controls off the right side where the leaderboard lives.

export function TouchControls({
  scheme, inputRef, externalBoostRef, isDead,
}: TouchControlsProps) {
  const { isDesktop } = useDevice();
  // Do NOT return null on desktop — the Boost/Extract buttons are useful on
  // ALL platforms (clickable with mouse on desktop). Only the VirtualJoystick
  // is touch-only (gated below with !isDesktop).
  // The previous `if (isDesktop) return null;` hid the ENTIRE component,
  // including Boost/Extract — that was the bug (buttons disappeared on desktop).

  // FIX #4: read the joystick-side preference (left = default, right = left-handed).
  // Read once at mount — changing it in Settings applies on the next arena entry.
  const joystickSide = typeof window !== 'undefined'
    ? (getSettings().joystickSide === 'right' ? 'right' : 'left')
    : 'left';
  const BTN_W = 52;
  // When the joystick is on the left, it sits to the RIGHT of the buttons.
  // When it's on the right, it's positioned from the right edge.
  const LEFT_JOYSTICK_OFFSET = `calc(0.75rem + ${BTN_W}px + 0.5rem + env(safe-area-inset-left))`;

  return (
    <>
      {/* Action buttons — ALWAYS bottom-left (keeps the right side clear for
          the leaderboard). Stacked vertically: Boost above Extract.
          FIX #1: extra bottom offset (calc(2rem + env(safe-area-inset-bottom)))
          so the buttons clear the Android gesture-nav bar on real phones. */}
      <div
        className="absolute z-20 flex flex-col gap-2 pointer-events-none left-[calc(0.75rem+env(safe-area-inset-left))]"
        style={{ bottom: 'calc(2rem + env(safe-area-inset-bottom))' }}
      >
        <BoostButton inputRef={inputRef} externalBoostRef={externalBoostRef} isDead={isDead} />
        <ExtractButton inputRef={inputRef} isDead={isDead} />
      </div>

      {/* Joystick (joystick mode) — bottom-left (right of buttons) or bottom-right.
          FIX #2: when on the right, position it HIGHER (bottom: 5rem) so it
          doesn't overlap the kills info (canvas-rendered at bottom-right). */}
      {scheme === 'joystick' && !isDesktop && (
        <div
          className="touch-controls-only absolute z-20"
          style={joystickSide === 'right'
            ? { right: 'calc(0.75rem + env(safe-area-inset-right))', bottom: 'calc(5rem + env(safe-area-inset-bottom))' }
            : { left: LEFT_JOYSTICK_OFFSET, bottom: 'calc(2rem + env(safe-area-inset-bottom))' }
          }
        >
          <VirtualJoystick inputRef={inputRef} />
        </div>
      )}
    </>
  );
}
