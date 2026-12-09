import { readFileSync, writeFileSync, readdirSync, statSync } from 'fs';
import { join } from 'path';

const ROOT = 'src/app/api/clans';
const TIMEOUT_MS = 30_000;

const files: string[] = [];
function walk(dir: string) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) walk(p);
    else if (p.endsWith('.ts')) files.push(p);
  }
}
walk(ROOT);

let total = 0;
for (const f of files) {
  const src = readFileSync(f, 'utf8');
  if (!src.includes('db.$transaction')) continue;

  let out = '';
  let i = 0;
  let modified = false;
  while (i < src.length) {
    const marker = 'db.$transaction(';
    const idx = src.indexOf(marker, i);
    if (idx === -1) {
      out += src.slice(i);
      break;
    }

    let parenStart = idx + marker.length - 1;
    let depth = 1;
    let j = parenStart + 1;
    let inString: string | null = null;
    let inLineComment = false;
    let inBlockComment = false;
    while (j < src.length && depth > 0) {
      const c = src[j];
      const nc = src[j + 1];
      if (inLineComment) { if (c === '\n') inLineComment = false; j++; continue; }
      if (inBlockComment) { if (c === '*' && nc === '/') { inBlockComment = false; j += 2; continue; } j++; continue; }
      if (inString) { if (c === '\\') { j += 2; continue; } if (c === inString) inString = null; j++; continue; }
      if (c === '/' && nc === '/') { inLineComment = true; j += 2; continue; }
      if (c === '/' && nc === '*') { inBlockComment = true; j += 2; continue; }
      if (c === '"' || c === "'" || c === '`') { inString = c; j++; continue; }
      if (c === '(') depth++;
      else if (c === ')') depth--;
      j++;
    }
    if (depth !== 0) { out += src.slice(i, idx + 1); i = idx + 1; continue; }

    const fullCall = src.slice(idx, j);
    if (fullCall.includes('timeout:')) {
      out += src.slice(i, j);
      i = j;
      continue;
    }

    let insertPos = j - 1;
    while (insertPos > parenStart && /\s/.test(src[insertPos - 1])) {
      insertPos--;
    }
    out += src.slice(i, insertPos);
    out += `, { timeout: ${TIMEOUT_MS} }`;
    out += src.slice(insertPos);
    i = j;
    modified = true;
    total++;
    console.log(`Patched: ${f}`);
  }
  if (modified) writeFileSync(f, out);
}
console.log(`Done. Patched ${total} db.$transaction call(s).`);
