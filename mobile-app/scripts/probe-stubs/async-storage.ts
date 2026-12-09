// Probe stub for @react-native-async-storage/async-storage — headless only.
// custom-skins.ts imports { storage } from '@/lib/storage', which imports
// AsyncStorage. In probes, storage access is a no-op (returns null).

const noop = async () => null;
const AsyncStorage = {
  getItem: noop,
  setItem: async () => undefined,
  removeItem: async () => undefined,
  multiGet: async () => [] as [string, string | null][],
  multiSet: async () => undefined,
  multiRemove: async () => undefined,
  getAllKeys: async () => [] as string[],
  clear: async () => undefined,
};
export default AsyncStorage;
