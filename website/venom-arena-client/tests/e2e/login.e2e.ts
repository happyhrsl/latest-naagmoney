import { test, expect } from '@playwright/test';

// E2E test — exercises the full browser flow:
// 1. Open the login page.
// 2. Login as admin.
// 3. Verify the dashboard renders (VENOM ARENA heading + bento gates).
//
// Requires the dev server running: bash start-dev-daemon.sh
// Run: bunx playwright test

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'admin@venomarena.local';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'VenomAdmin2026!';

test('admin login → dashboard renders', async ({ page }) => {
  // 1. Open login page
  await page.goto(BASE);
  await expect(page).toHaveTitle(/Venom Arena/i);

  // 2. Login as admin
  await page.getByRole('textbox', { name: /email/i }).fill(ADMIN_EMAIL);
  await page.getByRole('textbox', { name: /password/i }).fill(ADMIN_PASSWORD);
  await page.getByRole('button', { name: 'Login' }).click();

  // 3. Dashboard renders — VENOM ARENA heading + a bento gate visible
  await expect(page.getByRole('heading', { name: /VENOM ARENA/i })).toBeVisible({ timeout: 15000 });
  await expect(page.getByText(/BATTLE GATE|CUSTOMIZE LAB|MY RECORD/i).first()).toBeVisible();
});
