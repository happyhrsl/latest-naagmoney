// Test stubs — the harness never calls Skia (only clearSnakeRenderState runs,
// which touches plain Maps). Exported as any so type-only imports also work.
export const Skia: any = {};
export const PaintStyle: any = {};
export const TileMode: any = {};
export const BlendMode: any = {};
export const StrokeCap: any = {};
export const StrokeJoin: any = {};
export const ClipOp: any = {};
export type SkCanvas = any; export type SkPaint = any;
export type SkTypeface = any; export type SkPathBuilder = any; export type SkPath = any;
