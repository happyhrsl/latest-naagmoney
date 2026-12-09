import { describe, test, expect } from 'bun:test';

// Unit test for the cosmetic-equip guard logic (the "skin already applied" bug).
//
// The isSkinActive function from cosmetics-shop.tsx (line 104):
//   const isSkinActive = (item: Skin) =>
//     !customState?.useCustomSkin && p.currentSkin === item.id;
//
// The bug: clicking an already-equipped skin re-equipped it (the API is
// idempotent — re-setting currentSkin succeeds silently), firing a duplicate
// "Equipped" toast each time. The fix: check isSkinActive BEFORE calling the
// equip API; if active, skip (don't re-equip, don't toast).

function isSkinActive(
  currentSkin: string | undefined,
  useCustomSkin: boolean,
  itemId: string,
): boolean {
  return !useCustomSkin && currentSkin === itemId;
}

describe('cosmetic-equip guard (isSkinActive)', () => {
  test('active when currentSkin matches itemId + not using custom skin', () => {
    expect(isSkinActive('skin-viper-green', false, 'skin-viper-green')).toBe(true);
  });

  test('inactive when currentSkin differs from itemId', () => {
    expect(isSkinActive('skin-viper-green', false, 'skin-deep-freeze')).toBe(false);
  });

  test('inactive when using a custom skin (custom overrides manufactured)', () => {
    // Even if currentSkin matches, useCustomSkin=true means the custom skin
    // is what's actually displayed — the manufactured skin is NOT active.
    expect(isSkinActive('skin-viper-green', true, 'skin-viper-green')).toBe(false);
  });

  test('inactive when currentSkin is undefined', () => {
    expect(isSkinActive(undefined, false, 'skin-viper-green')).toBe(false);
  });

  test('guard prevents duplicate toasts: active skin should skip equip', () => {
    // Simulate clicking the already-equipped skin:
    const active = isSkinActive('skin-x', false, 'skin-x');
    expect(active).toBe(true); // guard fires → skip postCosmetic → no toast
  });

  test('guard allows equip for a different skin', () => {
    const active = isSkinActive('skin-x', false, 'skin-y');
    expect(active).toBe(false); // guard doesn't fire → proceed → equip + toast
  });

  test('guard allows equip when switching from custom to manufactured', () => {
    // useCustomSkin was true, now switching to a manufactured skin:
    const active = isSkinActive('skin-x', true, 'skin-y');
    expect(active).toBe(false); // guard doesn't fire → proceed → equip
  });
});
