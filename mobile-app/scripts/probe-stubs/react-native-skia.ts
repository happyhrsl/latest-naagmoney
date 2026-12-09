// Probe stub for @shopify/react-native-skia — headless verification only.
// The probes import snake-render-core for PURE GEOMETRY functions
// (walkPathFixedStep / applyOrganicNeck / bodyDrawStep); painting is never
// invoked. This stub survives module-level paint/font creation with a
// permissive chainable proxy so the real geometry code can run under bun.

const chainable: any = () => new Proxy(function () {} as any, {
  get(_t, p) {
    if (p === 'toString') return () => '[skia-stub]';
    if (p === Symbol.toPrimitive) return () => 0;
    return chainable();
  },
  apply: () => chainable(),
  construct: () => chainable(),
});

export const Skia: any = new Proxy({}, {
  get(_t, p) {
    if (p === 'toString') return () => '[skia-stub]';
    return chainable();
  },
});

export const PaintStyle = { Fill: 0, Stroke: 1, FillAndStroke: 2 };
export const TileMode = { Clamp: 0, Repeat: 1, Mirror: 2, Decal: 3 };
export const BlendMode = { SrcOver: 3, Screen: 7, Overlay: 8, Plus: 15, Multiply: 10 };
export const BlurStyle = { Normal: 0, Solid: 1, Outer: 2, Inner: 3 };
export const StrokeCap = { Butt: 0, Round: 1, Square: 2 };
export const StrokeJoin = { Miter: 0, Round: 1, Bevel: 2 };
export const ClipOp = { Difference: 0, Intersect: 1 };
export const ProcessTransform = chainable;
export const useFont = () => null;
export const useTypeface = () => null;
export const matchFont = () => chainable();
export const RoundedRect = chainable;
export const Circle = chainable;
export const Group = chainable;
export const Path = chainable;
export const Canvas = chainable;
export const Image = chainable;
export default Skia;
