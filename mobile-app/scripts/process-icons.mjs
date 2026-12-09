/**
 * process-icons.mjs — converts the generated 1024px brand icon into all
 * Expo-required asset sizes.
 *   assets/icon.png            1024×1024 (opaque)
 *   assets/adaptive-icon.png   1024×1024 foreground (opaque, safe-zone padded)
 *   assets/splash-icon.png     1024×1024 with transparency-friendly margins
 *   assets/favicon.png         128×128
 *   assets/android-icon-foreground.png 1024 (adaptive foreground)
 * Run: node scripts/process-icons.mjs
 */
import Jimp from 'jimp';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const assets = join(__dirname, '..', 'assets');

const raw = await Jimp.read(join(assets, 'icon-raw.png'));

async function saveAt(img, size, name, padRatio = 0) {
  let work = img;
  if (padRatio > 0) {
    const pad = Math.floor(size * padRatio);
    work = img.clone().contain(size + pad * 2, size + pad * 2); // letterbox into a padded square
    work.crop(pad, pad, size, size);
  }
  const out = work.clone().resize(size, size, Jimp.RESIZE_BICUBIC);
  await out.quality(90).writeAsync(join(assets, name));
  console.log('wrote', name, size + 'x' + size);
}

// App icon — opaque square
await saveAt(raw, 1024, 'icon.png');
// Android adaptive foreground — icon padded to safe zone (66% center)
await saveAt(raw, 1024, 'adaptive-icon.png', 0.12);
await saveAt(raw, 1024, 'android-icon-foreground.png', 0.12);
// Splash — generous margins
await saveAt(raw, 1024, 'splash-icon.png', 0.18);
// Favicon
await saveAt(raw, 128, 'favicon.png');

console.log('done');
