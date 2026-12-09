'use client';

// Device Detection Framework for NaagMoney
// Accurately differentiates desktop browser environments from mobile touch surfaces.

import { useEffect, useState } from 'react';

/**
 * Evaluates whether the current environment is a desktop browser.
 * Uses CSS Media Queries Level 4 (pointer & hover) + Touch Points + User Agent.
 */
export function isDesktopBrowser(): boolean {
  if (typeof window === 'undefined') return true; // SSR safe default

  try {
    // 1. Native mobile app check (Capacitor)
    const isCapacitorNative =
      'Capacitor' in window &&
      (window as unknown as { Capacitor?: { isNativePlatform?: () => boolean } }).Capacitor?.isNativePlatform?.();
    if (isCapacitorNative) return false;

    // 2. Mobile User Agent check
    const ua = navigator.userAgent || '';
    const isMobileUA = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua);
    if (isMobileUA) return false;

    // 3. Media Query Level 4: pointer: fine (mouse/precision cursor) + hover: hover
    const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? false;
    const canHover = window.matchMedia?.('(hover: hover)').matches ?? false;
    if (hasFinePointer && canHover) return true;

    // 4. Zero touch points confirms desktop hardware
    if (typeof navigator.maxTouchPoints === 'number' && navigator.maxTouchPoints === 0) {
      return true;
    }

    // 5. Desktop viewport fallback
    return window.innerWidth >= 1024;
  } catch {
    return true;
  }
}

/**
 * Evaluates whether the current environment is a mobile touch device.
 */
export function isTouchDevice(): boolean {
  return !isDesktopBrowser();
}

/**
 * React hook that dynamically tracks device type and updates if
 * viewport or input modalities change (e.g. rotating device, devtools toggle).
 */
export function useDevice(): { isDesktop: boolean; isTouch: boolean } {
  const [deviceState, setDeviceState] = useState<{ isDesktop: boolean; isTouch: boolean }>(() => {
    const desktop = isDesktopBrowser();
    return { isDesktop: desktop, isTouch: !desktop };
  });

  useEffect(() => {
    const update = () => {
      const desktop = isDesktopBrowser();
      setDeviceState((prev) => {
        if (prev.isDesktop === desktop && prev.isTouch === !desktop) return prev;
        return { isDesktop: desktop, isTouch: !desktop };
      });
    };

    update();

    const mqlPointer = window.matchMedia?.('(pointer: fine)');
    const mqlHover = window.matchMedia?.('(hover: hover)');

    if (mqlPointer?.addEventListener) {
      mqlPointer.addEventListener('change', update);
    }
    if (mqlHover?.addEventListener) {
      mqlHover.addEventListener('change', update);
    }
    window.addEventListener('resize', update);

    return () => {
      if (mqlPointer?.removeEventListener) {
        mqlPointer.removeEventListener('change', update);
      }
      if (mqlHover?.removeEventListener) {
        mqlHover.removeEventListener('change', update);
      }
      window.removeEventListener('resize', update);
    };
  }, []);

  return deviceState;
}
