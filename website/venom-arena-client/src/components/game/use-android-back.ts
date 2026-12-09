'use client';

// VA-ANDROID-BACK: on native Android, intercept the hardware Back button so it
// exits the arena (calls onExit) instead of killing the app. On web/iOS this
// hook is a no-op (iOS has no hardware back; web uses the in-app Exit button).
//
// The Capacitor import + listener setup is lazy + gated by
// Capacitor.isNativePlatform() so the web bundle never loads @capacitor/app.

import { useEffect } from 'react';
import { Capacitor } from '@capacitor/core';

export function useAndroidBackExit(onExit: (() => void) | undefined): void {
  useEffect(() => {
    if (!onExit) return;
    if (!Capacitor.isNativePlatform()) return;
    let removeFn: (() => void) | null = null;
    let cancelled = false;
    void import('@capacitor/app').then(({ App }) => {
      if (cancelled) return; // component unmounted before the dynamic import resolved
      const sub = App.addListener('backButton', () => onExit());
      sub.then((l) => { removeFn = l.remove.bind(l); });
    }).catch(() => { /* plugin not available — no-op */ });
    return () => {
      cancelled = true;
      if (removeFn) removeFn();
    };
  }, [onExit]);
}
