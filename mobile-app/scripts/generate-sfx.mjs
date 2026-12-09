/**
 * generate-sfx.mjs — builds the native app's SFX wav files procedurally.
 * Mirrors the web client's WebAudio oscillator envelopes (audio.ts blip()).
 * Output: assets/sfx/*.wav  (tiny, 8-40KB each, bundled into the app)
 * Run: node scripts/generate-sfx.mjs
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const outDir = join(__dirname, '..', 'assets', 'sfx');
mkdirSync(outDir, { recursive: true });

const SR = 22050; // sample rate — plenty for UI bleeps, tiny files

function writeWav(name, samples) {
  const n = samples.length;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(SR, 24);
  buf.writeUInt32LE(SR * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i++) {
    const v = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE((v * 32767) | 0, 44 + i * 2);
  }
  writeFileSync(join(outDir, name), buf);
  console.log('wrote', name, (buf.length / 1024).toFixed(1) + 'KB');
}

function tone({ dur, freq, freqEnd, type = 'sine', gain = 0.5, decay = 6 }) {
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = freqEnd ? freq + (freqEnd - freq) * (t / dur) : freq;
    phase += (2 * Math.PI * f) / SR;
    let s;
    if (type === 'square') s = Math.sin(phase) > 0 ? 1 : -1;
    else if (type === 'tri') s = Math.asin(Math.sin(phase)) * (2 / Math.PI);
    else s = Math.sin(phase);
    const env = Math.exp(-decay * (t / dur)) * Math.min(1, i / (SR * 0.004));
    out[i] = s * env * gain;
  }
  return out;
}

function noise({ dur, gain = 0.3, decay = 5, lowpass = 0.2 }) {
  const n = Math.floor(SR * dur);
  const out = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const env = Math.exp(-decay * (t / dur)) * Math.min(1, i / (SR * 0.002));
    last = last * (1 - lowpass) + (Math.random() * 2 - 1) * lowpass;
    out[i] = last * env * gain;
  }
  return out;
}

function concat(...parts) {
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Float32Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

// click — 60ms square blip (matches web blip 'click')
writeWav('click.wav', tone({ dur: 0.06, freq: 880, type: 'square', gain: 0.22, decay: 9 }));

// eat — soft sine pip with pitch drop (food pickup)
writeWav('eat.wav', tone({ dur: 0.09, freq: 660, freqEnd: 440, gain: 0.35, decay: 7 }));

// kill — rising two-tone (killer confirmation)
writeWav(
  'kill.wav',
  concat(
    tone({ dur: 0.07, freq: 440, type: 'tri', gain: 0.4, decay: 4 }),
    tone({ dur: 0.12, freq: 660, freqEnd: 880, type: 'tri', gain: 0.4, decay: 5 }),
  ),
);

// death — descending dark sweep (matches web 'death' thud + sweep)
writeWav(
  'death.wav',
  concat(
    noise({ dur: 0.12, gain: 0.25, decay: 6, lowpass: 0.35 }),
    tone({ dur: 0.45, freq: 220, freqEnd: 60, type: 'sine', gain: 0.5, decay: 3.5 }),
  ),
);

// cash — chip extraction chime (3 ascending gold tones)
writeWav(
  'cash.wav',
  concat(
    tone({ dur: 0.09, freq: 880, type: 'sine', gain: 0.4, decay: 4 }),
    tone({ dur: 0.09, freq: 1174, type: 'sine', gain: 0.4, decay: 4 }),
    tone({ dur: 0.18, freq: 1568, type: 'sine', gain: 0.42, decay: 4.5 }),
  ),
);

// boost — continuous loopable noise sweep (bandpassed 600→1800Hz feel)
{
  const n = SR; // 1 second loop
  const out = new Float32Array(n);
  let last = 0;
  for (let i = 0; i < n; i++) {
    const lp = 0.12 + 0.25 * (i / n);
    last = last * (1 - lp) + (Math.random() * 2 - 1) * lp;
    const seam = Math.min(i, n - 1 - i) / (SR * 0.05);
    out[i] = last * Math.min(1, seam) * 0.3;
  }
  writeWav('boost.wav', out);
}

console.log('done →', outDir);
