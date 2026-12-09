// Probe stub for react-native — headless only. Permissive proxy.

const chainable: any = () => new Proxy(function () {} as any, {
  get(_t, p) {
    if (p === 'toString') return () => '[rn-stub]';
    if (p === Symbol.toPrimitive) return () => 0;
    return chainable();
  },
  apply: () => chainable(),
  construct: () => chainable(),
});

const RN: any = new Proxy({
  Platform: { OS: 'web', select: (o: any) => o?.web ?? Object.values(o ?? {})[0] },
  Dimensions: { get: () => ({ width: 1280, height: 720 }), addEventListener: () => ({ remove: () => {} }) },
  PixelRatio: { get: () => 2 },
  AppState: { currentState: 'active', addEventListener: () => ({ remove: () => {} }) },
  NativeModules: {},
  DeviceEventEmitter: { addListener: () => ({ remove: () => {} }) },
}, {
  get(_t, p) {
    if (p in _t) return (_t as any)[p];
    if (p === 'toString') return () => '[rn-stub]';
    return chainable();
  },
});

export default RN;
export const Platform = RN.Platform;
export const Dimensions = RN.Dimensions;
export const PixelRatio = RN.PixelRatio;
export const AppState = RN.AppState;
export const NativeModules = RN.NativeModules;
export const StyleSheet = { create: (s: any) => s, flatten: (s: any) => s, hairlineWidth: 1 };
export const View = chainable;
export const Text = chainable;
export const InteractionManager = { runAfterInteractions: (f: any) => (typeof f === 'function' ? f() : undefined) };
