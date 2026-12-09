#!/usr/bin/env node
// ============================================================================
// inject-sw-version.mjs — build-time service-worker cache key injection.
//
// public/sw.js is NOT processed by the bundler (it's a static file), so its
// cache version must be rewritten on disk before `next build` copies it into
// the output. Wired as the `prebuild` npm/bun lifecycle script, so every
// production build stamps the current app version automatically — returning
// players get a fresh shell after every deploy with zero manual steps
// (RELEASE-CHECKLIST Phase E's "bump SW VERSION" is now automatic).
//
// Override the cache key per build via: NEXT_PUBLIC_SW_VERSION=v0.2.1-<git-sha>
// Idempotent: safe to run repeatedly; matches both the placeholder form and
// any previously injected form.
// ============================================================================

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const swPath = join(root, 'public', 'sw.js');

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const version = process.env.NEXT_PUBLIC_SW_VERSION || `v${pkg.version || '0.0.0'}-${Date.now()}`;

let sw = readFileSync(swPath, 'utf8');
const injected = `const VERSION = 'venom-shell-${version}';`;

const pattern = /^const VERSION = .*;$/m;
if (!pattern.test(sw)) {
  console.error(`[inject-sw-version] ERROR: VERSION line not found in public/sw.js — refactor guard`);
  process.exit(1);
}

if (sw.includes(injected)) {
  console.log(`[inject-sw-version] already stamped: venom-shell-${version}`);
  process.exit(0);
}

sw = sw.replace(pattern, injected);
writeFileSync(swPath, sw);
console.log(`[inject-sw-version] stamped public/sw.js -> venom-shell-${version}`);
