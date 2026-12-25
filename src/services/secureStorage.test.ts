import { beforeEach, describe, expect, it, vi } from 'vitest';

// A phone whose keystore fails: the stored key can't be read the first time.
const disk = new Map<string, string>();
const keystore = new Map<string, string>();
let keystoreBroken = true;

vi.mock('react-native', () => ({ Platform: { OS: 'android' } }));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: { getItem: async (k: string) => disk.get(k) ?? null, setItem: async (k: string, v: string) => void disk.set(k, v), removeItem: async (k: string) => void disk.delete(k) },
}));
vi.mock('expo-secure-store', () => ({
  getItemAsync: async (k: string) => {
    if (keystoreBroken) throw new Error('Could not decrypt the value');
    return keystore.get(k) ?? null;
  },
  setItemAsync: async (k: string, v: string) => void keystore.set(k, v),
  deleteItemAsync: async (k: string) => {
    keystore.delete(k);
    keystoreBroken = false;
  },
}));
// Fake AES: "sealing" just wraps the text, enough to check what is saved and read back.
vi.mock('expo-crypto', () => ({
  AESEncryptionKey: { generate: async () => ({ encoded: async () => 'k' }), import: async () => ({}) },
  AESSealedData: { fromCombined: (c: string) => c },
  // Plaintext comes as base64 text or as bytes, like the real API
  aesEncryptAsync: async (p: string | Uint8Array) => ({ combined: async () => (typeof p === 'string' ? p : btoa(String.fromCharCode(...p))) }),
  aesDecryptAsync: async (sealed: string) => sealed,
}));

describe('encrypted storage on a phone with a broken keystore', () => {
  beforeEach(() => {
    disk.clear();
    keystore.clear();
    keystoreBroken = true;
  });

  it('still saves, and the data is there after reopening', async () => {
    const { encryptedStorage } = await import('./secureStorage');
    await encryptedStorage.setItem('familyfin', '{"onboarded":true}');
    await encryptedStorage.setItem('familyfin', '{"onboarded":true,"n":2}');
    expect(await encryptedStorage.getItem('familyfin')).toBe('{"onboarded":true,"n":2}');
  });

  it('saves only the newest of quick changes, with non-English text intact', async () => {
    const { encryptedStorage } = await import('./secureStorage');
    let writes = 0;
    const real = disk.set.bind(disk);
    disk.set = (k, v) => (writes++, real(k, v));
    const saves = ['1', '2', '{"note":"café ₹ عربي हिंदी"}'].map((v) => encryptedStorage.setItem('familyfin', v));
    await Promise.all(saves);
    disk.set = real;
    expect(writes).toBe(1);
    expect(await encryptedStorage.getItem('familyfin')).toBe('{"note":"café ₹ عربي हिंदी"}');
  });
});
