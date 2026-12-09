#!/usr/bin/env node
// Minimal ustar/GNU-tar extractor (regular files + dirs + GNU long names).
// Usage: node untar.js <archive.tar.gz> <destDir>
'use strict';
const fs = require('fs');
const zlib = require('zlib');
const path = require('path');

const [, , archive, dest] = process.argv;
fs.mkdirSync(dest, { recursive: true });
const buf = zlib.gunzipSync(fs.readFileSync(archive));
const B = 512;
let off = 0;

function str(h, a, b) { return h.slice(a, b).toString('utf8').replace(/\0+$/, ''); }
function hdrSize(h) { return parseInt(str(h, 124, 136).replace(/ /g, ''), 8) || 0; }
function hdrName(h) {
  let n = str(h, 0, 100);
  const pfx = str(h, 345, 500);
  if (pfx) n = pfx + '/' + n;
  return n;
}

while (off + B <= buf.length) {
  const h = buf.slice(off, off + B);
  if (h.every((b) => b === 0)) break;
  let size = hdrSize(h);
  let type = String.fromCharCode(h[156] === 0 ? 48 : h[156]);
  let name = hdrName(h);
  off += B;
  if (type === 'L') {
    // GNU long name: next header holds the real entry
    const longName = buf.slice(off, off + size).toString('utf8').replace(/\0+$/, '');
    off += Math.ceil(size / B) * B;
    const h2 = buf.slice(off, off + B);
    size = hdrSize(h2);
    type = String.fromCharCode(h2[156] === 0 ? 48 : h2[156]);
    name = longName;
    off += B;
  } else if (type === 'x' || type === 'g') {
    // pax headers: skip payload
    off += Math.ceil(size / B) * B;
    continue;
  }
  const out = path.join(dest, name);
  if (type === '5') {
    fs.mkdirSync(out, { recursive: true });
    continue;
  }
  if (type === '0' || type === '48' || type === '\0') {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, buf.slice(off, off + size));
  }
  off += Math.ceil(size / B) * B;
}
console.log('[untar] extracted', archive, '->', dest);
