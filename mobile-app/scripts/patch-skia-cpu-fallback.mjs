#!/usr/bin/env node
// ============================================================================
// patch-skia-cpu-fallback.mjs — CPU (raster) rendering fallback for RN Skia web
// ============================================================================
// BUG: on browsers that cannot create ANY WebGL context (hardware accel-
// eration disabled and no software-GL fallback — Chrome ≥129 refuses software
// WebGL without --enable-unsafe-swiftshader — plus VMs/remote desktops, GPU
// blocklists, WebGL disabled by policy), @shopify/react-native-skia 2.14's web
// renderers throw "Could not create a WebGL context" the moment the first
// <Canvas> mounts. In this app that is right after the intro video → the boot
// error boundary shows "Something went wrong" and the game is unplayable.
//
// FIX (this patch, idempotent):
//  1. src/views/SkiaPictureView.web.tsx — probe WebGL once per page; if the
//     browser has none, render every canvas through a new CPURenderer that
//     draws with CanvasKit's raster surface (MakeSWCanvasSurface → 2D context
//     blit). Zero WebGL in the pipeline, full Skia draw API unchanged.
//  2. src/skia/web/JsiSkSurfaceFactory.ts — Surface.MakeOffscreen no longer
//     throws on GL-less browsers; it falls back to a raster surface so the
//     sprite pipeline (skia-ctx createSkiaSpriteFactory) keeps working.
//
// Metro resolves this package through the "react-native" mainfield → src/,
// so patching the TS sources is what ships in the expo export.
//
// Run automatically by scripts/export-web.sh. Never patch lib/ copies — they
// are not bundled and would silently mask a resolution change. If an upgrade
// changes the surrounding code the exact-string replace below fails LOUDLY.
// ============================================================================
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = resolve(repoRoot, "node_modules/@shopify/react-native-skia");
const VIEW = resolve(pkg, "src/views/SkiaPictureView.web.tsx");
const FACTORY = resolve(pkg, "src/skia/web/JsiSkSurfaceFactory.ts");

let changed = 0;
const fail = (msg) => {
  console.error(`patch-skia-cpu-fallback: ${msg}`);
  process.exit(1);
};

// ---------------------------------------------------------------------------
// 1. SkiaPictureView.web.tsx — probe + CPURenderer + renderer selection
// ---------------------------------------------------------------------------
const viewMarker = "__SKIA_CPU_FALLBACK__";
let view = readFileSync(VIEW, "utf8");

if (view.includes(viewMarker)) {
  console.log("patch-skia-cpu-fallback: view already patched, skipping");
} else {
  const cpuBlock = `// __SKIA_CPU_FALLBACK__ (naagmoney patch — scripts/patch-skia-cpu-fallback.mjs)
// Some browsers cannot create ANY WebGL context (hardware acceleration
// disabled with no software-GL fallback, VMs / remote desktops, blocklisted
// GPUs, WebGL disabled by policy). The stock renderers then throw
// "Could not create a WebGL context" and the app dies on the boot error
// boundary right after the intro. CPURenderer draws through CanvasKit's
// raster surface, which blits to the canvas' 2D context on flush() — the
// full Skia pipeline with zero WebGL.
let __cpuProbeDone = false;
let __cpuProbeNoWebGL = false;
function __webglUnavailable(): boolean {
  if (!__cpuProbeDone) {
    __cpuProbeDone = true;
    try {
      const probe = document.createElement("canvas");
      probe.width = 1;
      probe.height = 1;
      const gl =
        (probe.getContext("webgl2") as WebGL2RenderingContext | null) ||
        (probe.getContext("webgl") as WebGLRenderingContext | null);
      __cpuProbeNoWebGL = !gl;
      if (gl) {
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch {
      __cpuProbeNoWebGL = true;
    }
    if (__cpuProbeNoWebGL) {
      (globalThis as any).__SKIA_CPU_RENDER__ = true;
      console.warn(
        "[Skia] WebGL unavailable — falling back to CPU raster rendering"
      );
    }
  }
  return __cpuProbeNoWebGL;
}

class CPURenderer implements Renderer {
  private canvas: HTMLCanvasElement;
  private surface: JsiSkSurface | null = null;
  private pd = 1;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.onResize();
  }

  onResize() {
    const { canvas } = this;
    // Cap the raster resolution: software rendering cost scales with the
    // pixel count, and on GL-less machines there is no GPU to lean on.
    this.pd = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.round(canvas.clientWidth * this.pd);
    const height = Math.round(canvas.clientHeight * this.pd);
    if (width === 0 || height === 0) {
      // Not laid out yet — the ResizeObserver re-runs onResize once the
      // canvas is measurable, mirroring the WebGL surface lifecycle.
      return;
    }
    if (canvas.width !== width) {
      canvas.width = width;
    }
    if (canvas.height !== height) {
      canvas.height = height;
    }
    const makeSW = (CanvasKit as any).MakeSWCanvasSurface?.bind(CanvasKit);
    const raw = makeSW ? makeSW(canvas) : null;
    if (!raw) {
      // Transient failure (wasm not ready): stay blank; the next resize or
      // repaint retries, mirroring the WebGL restore path.
      return;
    }
    if (this.surface) {
      this.surface.ref.delete();
    }
    this.surface = new JsiSkSurface(CanvasKit, raw);
  }

  draw(picture: SkPicture) {
    if (!this.surface) {
      this.onResize();
      if (!this.surface) {
        return;
      }
    }
    const canvas = this.surface.getCanvas();
    canvas.clear(Float32Array.of(0, 0, 0, 0));
    canvas.save();
    canvas.scale(this.pd, this.pd);
    canvas.drawPicture(picture);
    canvas.restore();
    this.surface.ref.flush();
  }

  makeImageSnapshot(picture: SkPicture, rect?: SkRect): SkImage | null {
    if (!this.surface) {
      return null;
    }
    this.draw(picture);
    return this.surface.makeImageSnapshot(dp2Pixel(this.pd, rect) as any);
  }

  dispose() {
    if (this.surface) {
      this.surface.ref.delete();
      this.surface = null;
    }
    // Free the raster buffer (mirrors WebGLRenderer.dispose()).
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}

class WebGLRenderer implements Renderer {`;

  const anchor = "class WebGLRenderer implements Renderer {";
  if (!view.includes(anchor)) {
    fail(`anchor not found in ${VIEW}: ${anchor}`);
  }
  view = view.replace(anchor, cpuBlock);

  const oldSelect = `    const renderer = isStatic
      ? new StaticWebGLRenderer(canvas)
      : new WebGLRenderer(canvas, redraw);`;
  const newSelect = `    const renderer = __webglUnavailable()
      ? new CPURenderer(canvas)
      : isStatic
        ? new StaticWebGLRenderer(canvas)
        : new WebGLRenderer(canvas, redraw);`;
  if (!view.includes(oldSelect)) {
    fail(`renderer selection not found in ${VIEW}`);
  }
  view = view.replace(oldSelect, newSelect);

  writeFileSync(VIEW, view);
  changed++;
  console.log("patch-skia-cpu-fallback: patched SkiaPictureView.web.tsx");
}

// ---------------------------------------------------------------------------
// 2. JsiSkSurfaceFactory.ts — MakeOffscreen raster fallback
// ---------------------------------------------------------------------------
const factMarker = "__NM_CPU_FALLBACK__";
let fact = readFileSync(FACTORY, "utf8");

if (fact.includes(factMarker)) {
  console.log("patch-skia-cpu-fallback: factory already patched, skipping");
} else {
  const oldBlock = `  MakeOffscreen(width: number, height: number) {
    // OffscreenCanvas may be unvailable in some environments.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const OC = (globalThis as any).OffscreenCanvas;
    let surface: Surface | null;
    if (OC === undefined) {
      return this.Make(width, height);
    } else {
      const offscreen = new OC(width, height);
      const webglContext = this.CanvasKit.GetWebGLContext(offscreen);
      const grContext = this.CanvasKit.MakeWebGLContext(webglContext);
      if (!grContext) {
        throw new Error("Could not make a graphics context");
      }
      surface = this.CanvasKit.MakeRenderTarget(grContext, width, height);
    }
    if (!surface) {
      return null;
    }
    return new JsiSkSurface(this.CanvasKit, surface);
  }`;

  const newBlock = `  MakeOffscreen(width: number, height: number) {
    // __NM_CPU_FALLBACK__ (naagmoney patch — scripts/patch-skia-cpu-fallback.mjs):
    // this silently assumed the browser can create WebGL contexts. On
    // CPU-only browsers (hardware acceleration off, VMs, software WebGL
    // refused) GetWebGLContext fails and this THREW, taking the whole
    // sprite pipeline down. Fall back to CanvasKit's raster surface.
    try {
      // OffscreenCanvas may be unvailable in some environments.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const OC = (globalThis as any).OffscreenCanvas;
      let surface: Surface | null;
      if (OC === undefined) {
        return this.Make(width, height);
      } else {
        const offscreen = new OC(width, height);
        const webglContext = this.CanvasKit.GetWebGLContext(offscreen);
        const grContext = this.CanvasKit.MakeWebGLContext(webglContext);
        if (!grContext) {
          throw new Error("Could not make a graphics context");
        }
        surface = this.CanvasKit.MakeRenderTarget(grContext, width, height);
      }
      if (!surface) {
        return this.Make(width, height);
      }
      return new JsiSkSurface(this.CanvasKit, surface);
    } catch {
      let __warnedOnce = (globalThis as any).__NM_CPU_FALLBACK_WARNED__;
      if (!__warnedOnce) {
        (globalThis as any).__NM_CPU_FALLBACK_WARNED__ = true;
        console.warn(
          "[Skia] Surface.MakeOffscreen falling back to CPU raster surface"
        );
      }
      return this.Make(width, height);
    }
  }`;

  if (!fact.includes(oldBlock)) {
    fail(`MakeOffscreen block not found in ${FACTORY}`);
  }
  fact = fact.replace(oldBlock, newBlock);

  writeFileSync(FACTORY, fact);
  changed++;
  console.log("patch-skia-cpu-fallback: patched JsiSkSurfaceFactory.ts");
}

if (changed === 0) {
  console.log("patch-skia-cpu-fallback: nothing to do (already patched)");
} else {
  console.log(`patch-skia-cpu-fallback: ${changed} file(s) patched`);
}

// ---------------------------------------------------------------------------
// 3+4. Compiled copies (lib/module ESM + lib/commonjs CJS).
// Metro resolves this package for the web export through the "module" /
// "main" mainfields on some resolver configs — patch the compiled copies too
// so the fallback ships regardless of which copy is bundled. Same logic,
// plain JS (no types). Idempotent via the same markers.
// ---------------------------------------------------------------------------
const jsViewBlock = `// __SKIA_CPU_FALLBACK__ (naagmoney patch — scripts/patch-skia-cpu-fallback.mjs)
// Some browsers cannot create ANY WebGL context (hardware acceleration
// disabled with no software-GL fallback, VMs / remote desktops, blocklisted
// GPUs, WebGL disabled by policy). The stock renderers then throw
// "Could not create a WebGL context" and the app dies on the boot error
// boundary right after the intro. CPURenderer draws through CanvasKit's
// raster surface, which blits to the canvas' 2D context on flush() — the
// full Skia pipeline with zero WebGL.
let __cpuProbeDone = false;
let __cpuProbeNoWebGL = false;
function __webglUnavailable() {
  if (!__cpuProbeDone) {
    __cpuProbeDone = true;
    try {
      const probe = document.createElement("canvas");
      probe.width = 1;
      probe.height = 1;
      const gl = probe.getContext("webgl2") || probe.getContext("webgl");
      __cpuProbeNoWebGL = !gl;
      if (gl) {
        const lose = gl.getExtension("WEBGL_lose_context");
        if (lose) lose.loseContext();
      }
    } catch (e) {
      __cpuProbeNoWebGL = true;
    }
    if (__cpuProbeNoWebGL) {
      globalThis.__SKIA_CPU_RENDER__ = true;
      console.warn("[Skia] WebGL unavailable — falling back to CPU raster rendering");
    }
  }
  return __cpuProbeNoWebGL;
}
class CPURenderer {
  constructor(canvas, requestRedraw) {
    this.canvas = canvas;
    this.requestRedraw = requestRedraw;
    this.surface = null;
    this.pd = 1;
    this.onResize();
  }
  onResize() {
    const { canvas } = this;
    // Cap the raster resolution: software rendering cost scales with the
    // pixel count, and on GL-less machines there is no GPU to lean on.
    this.pd = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.round(canvas.clientWidth * this.pd);
    const height = Math.round(canvas.clientHeight * this.pd);
    if (width === 0 || height === 0) {
      // Not laid out yet — the ResizeObserver re-runs onResize once the
      // canvas is measurable, mirroring the WebGL surface lifecycle.
      return;
    }
    if (canvas.width !== width) {
      canvas.width = width;
    }
    if (canvas.height !== height) {
      canvas.height = height;
    }
    const makeSW = CanvasKit.MakeSWCanvasSurface && CanvasKit.MakeSWCanvasSurface.bind(CanvasKit);
    const raw = makeSW ? makeSW(canvas) : null;
    if (!raw) {
      // Transient failure (wasm not ready): stay blank; the next resize or
      // repaint retries, mirroring the WebGL restore path.
      return;
    }
    if (this.surface) {
      this.surface.ref.delete();
    }
    this.surface = new JsiSkSurface(CanvasKit, raw);
  }
  draw(picture) {
    if (!this.surface) {
      this.onResize();
      if (!this.surface) {
        return;
      }
    }
    const surfaceCanvas = this.surface.getCanvas();
    surfaceCanvas.clear(Float32Array.of(0, 0, 0, 0));
    surfaceCanvas.save();
    surfaceCanvas.scale(this.pd, this.pd);
    surfaceCanvas.drawPicture(picture);
    surfaceCanvas.restore();
    this.surface.ref.flush();
  }
  makeImageSnapshot(picture, rect) {
    if (!this.surface) {
      return null;
    }
    this.draw(picture);
    return this.surface.makeImageSnapshot(dp2Pixel(this.pd, rect));
  }
  dispose() {
    if (this.surface) {
      this.surface.ref.delete();
      this.surface = null;
    }
    // Free the raster buffer (mirrors WebGLRenderer.dispose()).
    this.canvas.width = 0;
    this.canvas.height = 0;
  }
}
class WebGLRenderer {`;

const jsViewOldSelect = `    const renderer = isStatic ? new StaticWebGLRenderer(canvas) : new WebGLRenderer(canvas, redraw);`;
const jsViewNewSelect = `    const renderer = /* __SKIA_CPU_SELECT_SWAP__ */ __webglUnavailable() ? new CPURenderer(canvas) : isStatic ? new StaticWebGLRenderer(canvas) : new WebGLRenderer(canvas, redraw);`;

const jsFactoryOld = `  MakeOffscreen(width, height) {
    // OffscreenCanvas may be unvailable in some environments.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const OC = globalThis.OffscreenCanvas;
    let surface;
    if (OC === undefined) {
      return this.Make(width, height);
    } else {
      const offscreen = new OC(width, height);
      const webglContext = this.CanvasKit.GetWebGLContext(offscreen);
      const grContext = this.CanvasKit.MakeWebGLContext(webglContext);
      if (!grContext) {
        throw new Error("Could not make a graphics context");
      }
      surface = this.CanvasKit.MakeRenderTarget(grContext, width, height);
    }
    if (!surface) {
      return null;
    }
    return new JsiSkSurface(this.CanvasKit, surface);
  }`;

const jsFactoryNew = `  MakeOffscreen(width, height) {
    // __NM_CPU_FALLBACK__ (naagmoney patch — scripts/patch-skia-cpu-fallback.mjs):
    // falls back to a raster surface when the browser cannot create WebGL
    // contexts (CPU-only browsers) instead of throwing and killing the
    // whole sprite pipeline.
    try {
      const OC = globalThis.OffscreenCanvas;
      let surface;
      if (OC === undefined) {
        return this.Make(width, height);
      } else {
        const offscreen = new OC(width, height);
        const webglContext = this.CanvasKit.GetWebGLContext(offscreen);
        const grContext = this.CanvasKit.MakeWebGLContext(webglContext);
        if (!grContext) {
          throw new Error("Could not make a graphics context");
        }
        surface = this.CanvasKit.MakeRenderTarget(grContext, width, height);
      }
      if (!surface) {
        return this.Make(width, height);
      }
      return new JsiSkSurface(this.CanvasKit, surface);
    } catch (e) {
      if (!globalThis.__NM_CPU_FALLBACK_WARNED__) {
        globalThis.__NM_CPU_FALLBACK_WARNED__ = true;
        console.warn("[Skia] Surface.MakeOffscreen falling back to CPU raster surface");
      }
      return this.Make(width, height);
    }
  }`;

const patchJsFile = (path, edits) => {
  let src = readFileSync(path, "utf8");
  let did = 0;
  for (const { marker, old: oldStr, new: newStr, name } of edits) {
    if (src.includes(marker)) {
      continue;
    }
    if (!src.includes(oldStr)) {
      fail(`${name} not found in ${path}`);
    }
    src = src.replace(oldStr, newStr);
    did++;
  }
  if (did > 0) {
    writeFileSync(path, src);
    changed++;
    console.log(`patch-skia-cpu-fallback: patched ${path.replace(pkg + "/", "")}`);
  } else {
    console.log(`patch-skia-cpu-fallback: already patched, skipping ${path.replace(pkg + "/", "")}`);
  }
};

for (const copy of ["lib/module", "lib/commonjs"]) {
  patchJsFile(resolve(pkg, `${copy}/views/SkiaPictureView.web.js`), [
    {
      // Anchor insert: the block REPLACES the class opener and re-appends it.
      marker: viewMarker,
      name: "view anchor",
      old: `class WebGLRenderer {`,
      new: jsViewBlock,
    },
    {
      // Selection swap — independent marker, NOT adjacent to the anchor
      // (~500 lines apart in the compiled file).
      marker: "__SKIA_CPU_SELECT_SWAP__",
      name: "view selection",
      old: jsViewOldSelect,
      new: jsViewNewSelect,
    },
  ]);
  // The CJS copy references the import through interop
  // (_JsiSkSurface.JsiSkSurface) — swap the reference style accordingly.
  const cjsRef =
    copy === "lib/commonjs" ? "_JsiSkSurface.JsiSkSurface" : "JsiSkSurface";
  patchJsFile(resolve(pkg, `${copy}/skia/web/JsiSkSurfaceFactory.js`), [
    {
      marker: factMarker,
      name: "MakeOffscreen block",
      old: jsFactoryOld.replace(
        /new JsiSkSurface\(this\.CanvasKit, surface\)/g,
        `new ${cjsRef}(this.CanvasKit, surface)`
      ),
      new: jsFactoryNew.replace(
        /new JsiSkSurface\(this\.CanvasKit, surface\)/g,
        `new ${cjsRef}(this.CanvasKit, surface)`
      ),
    },
  ]);
}

console.log(`patch-skia-cpu-fallback: done (${changed} file(s) patched this run)`);
