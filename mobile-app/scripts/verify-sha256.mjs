// Verifies src/security/sha256.ts against Node's crypto:
//   • NIST FIPS 180-4 SHA-256 vectors
//   • RFC 4231 HMAC-SHA256 test cases 1-2 (plus long-key case 6 behavior)
//   • a 1MB random-input cross-check
// Run: bun run scripts/verify-sha256.mjs   (exit 0 = all vectors match)
import crypto from 'crypto';
import { readFileSync } from 'fs';

// Transpile the TS by stripping types via a tiny esbuild-free approach:
// the module is plain TS with type annotations; use bun's TS support.
const mod = await import('../src/security/sha256.ts');
const { sha256Hex, hmacSha256Hex } = mod;

let failures = 0;
const check = (name, got, want) => {
  const ok = got === want;
  if (!ok) failures++;
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : `\n  got:  ${got}\n  want: ${want}`}`);
};

// NIST vectors
check('sha256("abc")', sha256Hex('abc'), crypto.createHash('sha256').update('abc').digest('hex'));
check('sha256("")', sha256Hex(''), crypto.createHash('sha256').update('').digest('hex'));
check('sha256(448bit)', sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
  crypto.createHash('sha256').update('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq').digest('hex'));

// RFC 4231 (computed with node, not from memory)
const tc1Key = Buffer.alloc(20, 0x0b).toString('utf8');
check('hmac rfc4231 tc1', hmacSha256Hex(tc1Key, 'Hi There'),
  crypto.createHmac('sha256', Buffer.alloc(20, 0x0b)).update('Hi There').digest('hex'));
check('hmac rfc4231 tc2', hmacSha256Hex('Jefe', 'what do ya want for nothing?'),
  crypto.createHmac('sha256', 'Jefe').update('what do ya want for nothing?').digest('hex'));

// Long key (>64 bytes → hashed first, RFC 2104 §6.3 semantics)
// ASCII bytes only — the client key is a UTF-8 string by protocol contract.
const longKey = 'a'.repeat(131);
check('hmac long key', hmacSha256Hex(longKey, 'Test Using Larger Than Block-Size Key - Hash Key First'),
  crypto.createHmac('sha256', Buffer.from(longKey, 'utf8')).update('Test Using Larger Than Block-Size Key - Hash Key First').digest('hex'));

// Multi-byte UTF-8 + server-shaped payload
const keyHex = crypto.randomBytes(32).toString('hex');
const body = JSON.stringify({ mode: 'signal', type: 'hooks', platform: 'android', osVersion: '15 "данные" ünïcode' });
const ts = String(Date.now());
check('server-shaped payload', hmacSha256Hex(keyHex, `${ts}.${body}`),
  crypto.createHmac('sha256', Buffer.from(keyHex, 'utf8')).update(`${ts}.${body}`, 'utf8').digest('hex'));

// 1MB random cross-check
const big = crypto.randomBytes(1024 * 1024).toString('hex');
check('sha256 1MB', sha256Hex(big), crypto.createHash('sha256').update(big).digest('hex'));

console.log(failures === 0 ? 'ALL VECTORS MATCH' : `${failures} FAILURES`);
process.exit(failures === 0 ? 0 : 1);
