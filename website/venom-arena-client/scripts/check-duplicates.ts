#!/usr/bin/env bun
/**
 * CI Guard: detect duplicate exported names across the codebase.
 *
 * Run: `bun run scripts/check-duplicates.ts`
 * Exit 0 = clean, exit 1 = duplicates found (fails CI).
 *
 * Catches the "same function name defined in two files" class of bugs
 * (e.g. getCosmeticById returning Skin in one file, FaceCosmetic in another).
 *
 * Known-OK exceptions (intentionally not flagged):
 *   - Next.js route handlers (GET/POST/PUT/DELETE/HEAD/OPTIONS) in src/app/api/<name>/route.ts
 *   - instrumentation register() (Next.js convention: server vs browser Sentry init)
 *   - The engine fork (src/lib/snake/engine.ts vs mini-services/game-server/index.ts)
 *     — these serve different runtimes; tracked separately in ENGINE-FORK-ANALYSIS
 */
import { readdirSync, readFileSync, statSync } from 'fs';
import { join, relative } from 'path';

const ROOT = process.cwd();
const KNOWN_FORK_PAIRS: [string, string][] = [
  ['src/lib/snake/engine.ts', 'mini-services/game-server/index.ts'],
];

// Names that are conventionally allowed to repeat (route handlers, Next.js hooks).
const ALLOWED_DUPLICATES = new Set([
  'GET', 'POST', 'PUT', 'DELETE', 'HEAD', 'OPTIONS', 'PATCH',
  'register', // instrumentation.ts server + instrumentation-client.ts browser (Next.js Sentry)
  'metadata', // Next.js metadata export (layout.tsx + page.tsx) — convention, one per route
  'dynamic', // Next.js dynamic export
  'revalidate', // Next.js revalidate export
]);

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.next' || entry === '.git' || entry === 'dist' || entry === 'build' || entry === '.next-prod-build') continue;
    const full = join(dir, entry);
    const s = statSync(full);
    if (s.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
  }
  return out;
}

const EXPORT_RE = /^export\s+(?:default\s+)?(?:async\s+)?(?:function|const|class|interface|type)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;

interface Def { name: string; file: string; line: number }
const defs: Def[] = [];
const forkFiles = new Set(KNOWN_FORK_PAIRS.flat());

for (const file of walk(ROOT)) {
  const rel = relative(ROOT, file);
  const src = readFileSync(file, 'utf8');
  let m: RegExpExecArray | null;
  while ((m = EXPORT_RE.exec(src)) !== null) {
    defs.push({ name: m[1], file: rel, line: src.slice(0, m.index).split('\n').length });
  }
}

// Group by name
const byName = new Map<string, Def[]>();
for (const d of defs) {
  if (ALLOWED_DUPLICATES.has(d.name)) continue;
  if (!byName.has(d.name)) byName.set(d.name, []);
  byName.get(d.name)!.push(d);
}

// Find true duplicates (same name in 2+ DIFFERENT files)
const dups: { name: string; defs: Def[] }[] = [];
for (const [name, ds] of byName) {
  const files = new Set(ds.map(d => d.file));
  if (files.size < 2) continue;
  // Skip the known engine fork pair (the 12 functions are intentionally forked — see ENGINE-FORK-ANALYSIS)
  const isKnownFork = ds.every(d => forkFiles.has(d.file));
  if (isKnownFork && KNOWN_FORK_PAIRS.some(([a, b]) => {
    const setA = ds.some(d => d.file.endsWith(a));
    const setB = ds.some(d => d.file.endsWith(b));
    return setA && setB && files.size === 2;
  })) continue;
  dups.push({ name, defs: ds });
}

dups.sort((a, b) => a.name.localeCompare(b.name));

console.log('\n━━━ Duplicate Export Audit ━━━');
if (dups.length === 0) {
  console.log('✅ No duplicate exported names found. (engine fork excluded — see ENGINE-FORK-ANALYSIS)');
  process.exit(0);
}
console.log(`❌ ${dups.length} duplicate exported name(s) found:\n`);
for (const { name, defs } of dups) {
  console.log(`  ${name}`);
  for (const d of defs) console.log(`    ${d.file}:${d.line}`);
}
console.log('\nFix: rename one, or consolidate to a shared import. (see scripts/check-duplicates.ts)');
process.exit(1);
