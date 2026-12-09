#!/usr/bin/env node
// ============================================================================
// apply-app-text.mjs — U1 codemod: route every <Text> through AppText
// ============================================================================
// Walks src/**/*.tsx and, for every file that renders <Text in JSX:
//   1. removes the `Text` binding from its `import { … } from 'react-native'`
//      statement (View/Animated/TextStyle/etc. stay untouched),
//   2. adds `import { Text } from '@/components/AppText';` right after it
//      (skipped when the file already imports AppText).
// Aliased Text bindings (`Text as X`, `X as Text`) are left alone and must be
// handled manually — the script reports them. Run once; idempotent.

import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'src');
const APP_TEXT_IMPORT = "import { Text } from '@/components/AppText';";

function walk(dir, acc = []) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, acc);
    else if (entry.endsWith('.tsx')) acc.push(full);
  }
  return acc;
}

// <Text followed by whitespace, `>` or `/` — real JSX usage, not a substring.
const JSX_TEXT_RE = /<Text(?=[\s/>])/;
const RN_IMPORT_RE = /import\s*\{([^}]*)\}\s*from\s*['"]react-native['"];?/g;

function isAliased(binding) {
  const parts = binding.split(/\s+as\s+/);
  if (parts.length < 2) return false;
  return parts.some((p) => p.trim() === 'Text');
}

let rewritten = 0;
const skipped = [];

for (const file of walk(SRC)) {
  let src = readFileSync(file, 'utf8');

  // Idempotency: already migrated.
  if (src.includes("@/components/AppText")) continue;
  // Only rewrite files that actually render <Text in JSX.
  if (!JSX_TEXT_RE.test(src)) continue;

  let touched = false;

  src = src.replace(RN_IMPORT_RE, (statement, bindingsRaw) => {
    const bindings = bindingsRaw
      .split(',')
      .map((b) => b.trim())
      .filter(Boolean);

    if (bindings.some(isAliased)) {
      skipped.push(`${file} (aliased Text binding)`);
      return statement;
    }
    if (!bindings.includes('Text')) return statement;

    const rest = bindings.filter((b) => b !== 'Text');
    const multiline = bindingsRaw.includes('\n');
    const replacement = rest.length
      ? multiline
        ? `import {\n${rest.map((b) => `  ${b},`).join('\n')}\n} from 'react-native';`
        : `import { ${rest.join(', ')} } from 'react-native';`
      : '';

    touched = true;
    return replacement;
  });

  if (!touched) continue;

  // Insert the AppText import immediately after the (rewritten) react-native
  // import — keeps import order stable for any future lint rules.
  const rnImportIdx = src.search(/import\s*\{[^}]*\}\s*from\s*['"]react-native['"];?/);
  if (rnImportIdx >= 0) {
    const stmtMatch = src.slice(rnImportIdx).match(/import\s*\{[^}]*\}\s*from\s*['"]react-native['"];?\n?/);
    if (stmtMatch) {
      const insertAt = rnImportIdx + stmtMatch[0].length;
      src = src.slice(0, insertAt) + APP_TEXT_IMPORT + '\n' + src.slice(insertAt);
    } else {
      src = APP_TEXT_IMPORT + '\n' + src;
    }
  } else {
    // The file's only react-native import was `Text` — drop in its place.
    src = APP_TEXT_IMPORT + '\n' + src;
  }

  // Collapse accidental double blank lines left by removed statements.
  src = src.replace(/\n{3,}/g, '\n\n');

  writeFileSync(file, src);
  rewritten += 1;
}

console.log(`[apply-app-text] rewritten ${rewritten} file(s)`);
if (skipped.length) {
  console.log('[apply-app-text] skipped (manual handling required):');
  for (const s of skipped) console.log('  - ' + s);
}
