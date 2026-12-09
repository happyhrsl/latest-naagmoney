// ============================================================================
// now.ts — monotonic-ish clock for the offline engine (native adaptation)
// ============================================================================
// The web engine uses performance.now() everywhere (bot respawn delays,
// extraction debounce, spawn protection, profiling). Hermes exposes
// performance.now() on modern React Native, but we guard for it anyway so the
// ported engine runs on any runtime. Zero behavior change vs the web.

export function nowMs(): number {
  const p = (globalThis as any).performance;
  return p && typeof p.now === 'function' ? p.now() : Date.now();
}
