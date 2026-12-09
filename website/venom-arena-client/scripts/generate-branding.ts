import fs from 'fs';
import path from 'path';
import sharp from 'sharp';

const ROOT = path.resolve(__dirname, '..');
const SOURCE_IMAGE = path.join(ROOT, 'public', 'login-logo.jpeg');

// Helper to construct a multi-resolution ICO file from PNG buffers
function createIco(pngBuffers: { size: number; buffer: Buffer }[]): Buffer {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // ICO type 1 = icon
  header.writeUInt16LE(count, 4);

  const dirSize = 16 * count;
  let offset = 6 + dirSize;
  const dirEntries: Buffer[] = [];

  for (const { buffer, size } of pngBuffers) {
    const entry = Buffer.alloc(16);
    entry.writeUInt8(size >= 256 ? 0 : size, 0); // width
    entry.writeUInt8(size >= 256 ? 0 : size, 1); // height
    entry.writeUInt8(0, 2); // colors
    entry.writeUInt8(0, 3); // reserved
    entry.writeUInt16LE(1, 4); // color planes
    entry.writeUInt16LE(32, 6); // bits per pixel
    entry.writeUInt32LE(buffer.length, 8); // size of image data
    entry.writeUInt32LE(offset, 12); // file offset
    dirEntries.push(entry);
    offset += buffer.length;
  }

  return Buffer.concat([header, ...dirEntries, ...pngBuffers.map((p) => p.buffer)]);
}

async function main() {
  console.log('Generating NaagMoney brand assets (ONLY crowned snake emblem) from:', SOURCE_IMAGE);

  // 1. Extract ONLY the crowned golden cobra emblem (without the text banner)
  // Crowned snake bounding box: x: 320..1220, y: 10..660 (width: 900, height: 650)
  const snakeRaw = await sharp(SOURCE_IMAGE)
    .extract({ left: 320, top: 10, width: 900, height: 650 })
    .raw()
    .toBuffer({ resolveWithObject: true });

  const { width, height, channels } = snakeRaw.info;
  const out = Buffer.alloc(width * height * 4);

  // Create clean transparent background:
  // - Pixels with maxVal < 6 are completely transparent
  // - Pixels between 6 and 35 smoothly ramp alpha
  // - Golden snake artwork (> 35) is fully opaque
  // - Softly feather the bottom 30 rows to prevent any harsh cut
  for (let i = 0; i < width * height; i++) {
    const r = snakeRaw.data[i * channels];
    const g = snakeRaw.data[i * channels + 1];
    const b = snakeRaw.data[i * channels + 2];
    const maxVal = Math.max(r, g, b);

    out[i * 4] = r;
    out[i * 4 + 1] = g;
    out[i * 4 + 2] = b;

    if (maxVal < 6) {
      out[i * 4 + 3] = 0;
    } else if (maxVal < 35) {
      out[i * 4 + 3] = Math.round(((maxVal - 6) / 29) * 255);
    } else {
      out[i * 4 + 3] = 255;
    }
  }

  // Soft fade bottom 30 rows
  for (let y = height - 30; y < height; y++) {
    const fade = (height - 1 - y) / 30;
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4 + 3;
      out[idx] = Math.round(out[idx] * fade);
    }
  }

  // 2. Master square transparent brand badge (1024x1024)
  const master1024 = await sharp(out, { raw: { width, height, channels: 4 } })
    .resize(980, 980, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .extend({
      top: 22,
      bottom: 22,
      left: 22,
      right: 22,
      background: { r: 0, g: 0, b: 0, alpha: 0 },
    })
    .resize(1024, 1024, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer();

  // 3. Create maskable master (with safe-zone inset 80% on dark tab theme #0a0a0f)
  const maskable1024 = await sharp({
    create: {
      width: 1024,
      height: 1024,
      channels: 4,
      background: { r: 10, g: 10, b: 15, alpha: 1 }, // #0a0a0f tab background
    },
  })
    .composite([
      {
        input: await sharp(master1024)
          .resize(800, 800, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
          .toBuffer(),
        gravity: 'center',
      },
    ])
    .png()
    .toBuffer();

  // 4. Generate multi-resolution favicon.ico (16, 32, 48)
  const ico16 = await sharp(master1024).resize(16, 16).png().toBuffer();
  const ico32 = await sharp(master1024).resize(32, 32).png().toBuffer();
  const ico48 = await sharp(master1024).resize(48, 48).png().toBuffer();
  const icoBuffer = createIco([
    { size: 16, buffer: ico16 },
    { size: 32, buffer: ico32 },
    { size: 48, buffer: ico48 },
  ]);

  fs.writeFileSync(path.join(ROOT, 'public', 'favicon.ico'), icoBuffer);
  fs.writeFileSync(path.join(ROOT, 'src', 'app', 'favicon.ico'), icoBuffer);
  console.log('✓ Wrote public/favicon.ico & src/app/favicon.ico');

  // 5. Generate PWA standard icons
  const icon192 = await sharp(master1024).resize(192, 192).png().toBuffer();
  const icon512 = await sharp(master1024).resize(512, 512).png().toBuffer();
  const maskable192 = await sharp(maskable1024).resize(192, 192).png().toBuffer();
  const maskable512 = await sharp(maskable1024).resize(512, 512).png().toBuffer();
  const appleTouch = await sharp(master1024).resize(180, 180).png().toBuffer();

  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-192.png'), icon192);
  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-512.png'), icon512);
  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-maskable-192.png'), maskable192);
  fs.writeFileSync(path.join(ROOT, 'public', 'icons', 'icon-maskable-512.png'), maskable512);
  fs.writeFileSync(path.join(ROOT, 'public', 'apple-touch-icon.png'), appleTouch);
  console.log('✓ Wrote PWA icons: icon-192, icon-512, maskable, apple-touch-icon');

  // 6. Generate public/logo.svg with embedded high-res NaagMoney cobra emblem
  const b64 = icon512.toString('base64');
  const svgContent = `<?xml version="1.0" encoding="utf-8"?>
<svg version="1.1" xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 512 512" width="512" height="512">
  <image href="data:image/png;base64,${b64}" width="512" height="512" x="0" y="0"/>
</svg>
`;
  fs.writeFileSync(path.join(ROOT, 'public', 'logo.svg'), svgContent);
  console.log('✓ Wrote public/logo.svg with authentic NaagMoney cobra artwork');

  // 7. Update Android mipmap launcher icons and splash screens
  const resDir = path.join(ROOT, 'android', 'app', 'src', 'main', 'res');
  if (fs.existsSync(resDir)) {
    const densities = [
      { name: 'mipmap-mdpi', iconSize: 48 },
      { name: 'mipmap-hdpi', iconSize: 72 },
      { name: 'mipmap-xhdpi', iconSize: 96 },
      { name: 'mipmap-xxhdpi', iconSize: 144 },
      { name: 'mipmap-xxxhdpi', iconSize: 192 },
    ];

    for (const d of densities) {
      const dir = path.join(resDir, d.name);
      if (fs.existsSync(dir)) {
        // Standard launcher icon
        const icon = await sharp(master1024).resize(d.iconSize, d.iconSize).png().toBuffer();
        fs.writeFileSync(path.join(dir, 'ic_launcher.png'), icon);

        // Circular round icon
        const round = await sharp({
          create: {
            width: d.iconSize,
            height: d.iconSize,
            channels: 4,
            background: { r: 0, g: 0, b: 0, alpha: 0 },
          },
        })
          .composite([
            {
              input: icon,
              blend: 'over',
            },
            {
              input: Buffer.from(
                `<svg><circle cx="${d.iconSize / 2}" cy="${d.iconSize / 2}" r="${d.iconSize / 2}" fill="#fff"/></svg>`
              ),
              blend: 'dest-in',
            },
          ])
          .png()
          .toBuffer();
        fs.writeFileSync(path.join(dir, 'ic_launcher_round.png'), round);

        // Adaptive foreground
        const fg = await sharp(maskable1024)
          .resize(Math.round(d.iconSize * 1.5), Math.round(d.iconSize * 1.5))
          .png()
          .toBuffer();
        fs.writeFileSync(path.join(dir, 'ic_launcher_foreground.png'), fg);
      }
    }

    // Android splash screens
    const splashFiles = [
      path.join(resDir, 'drawable', 'splash.png'),
      path.join(resDir, 'drawable-land-mdpi', 'splash.png'),
      path.join(resDir, 'drawable-land-hdpi', 'splash.png'),
      path.join(resDir, 'drawable-land-xhdpi', 'splash.png'),
      path.join(resDir, 'drawable-land-xxhdpi', 'splash.png'),
      path.join(resDir, 'drawable-land-xxxhdpi', 'splash.png'),
      path.join(resDir, 'drawable-port-mdpi', 'splash.png'),
      path.join(resDir, 'drawable-port-hdpi', 'splash.png'),
      path.join(resDir, 'drawable-port-xhdpi', 'splash.png'),
      path.join(resDir, 'drawable-port-xxhdpi', 'splash.png'),
      path.join(resDir, 'drawable-port-xxxhdpi', 'splash.png'),
    ];

    for (const sf of splashFiles) {
      if (fs.existsSync(sf)) {
        const meta = await sharp(sf).metadata();
        if (meta.width && meta.height) {
          const minDim = Math.min(meta.width, meta.height);
          const logoDim = Math.round(minDim * 0.55);
          const splash = await sharp({
            create: {
              width: meta.width,
              height: meta.height,
              channels: 4,
              background: { r: 0, g: 0, b: 0, alpha: 1 },
            },
          })
            .composite([
              {
                input: await sharp(master1024).resize(logoDim, logoDim).png().toBuffer(),
                gravity: 'center',
              },
            ])
            .png()
            .toBuffer();
          fs.writeFileSync(sf, splash);
        }
      }
    }

    // Fix ic_launcher_background.xml to #000000
    const bgXml = path.join(resDir, 'values', 'ic_launcher_background.xml');
    if (fs.existsSync(bgXml)) {
      fs.writeFileSync(
        bgXml,
        '<?xml version="1.0" encoding="utf-8"?>\\n<resources>\\n    <color name="ic_launcher_background">#000000</color>\\n</resources>\\n'
      );
    }
    console.log('✓ Updated Android launcher icons, splash screens, and background XML');
  }

  console.log('All brand assets successfully generated!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
