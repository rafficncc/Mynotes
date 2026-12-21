import { describe, expect, it, vi } from 'vitest';
import { datedBackups, datedName, parseDated } from './icloud';
vi.mock('react-native', () => ({ Platform: { OS: 'ios' } }));
vi.mock('react-native-cloud-storage', () => ({ CloudStorage: {}, CloudStorageScope: {} }));
vi.mock('./google', () => ({ backupDue: () => false }));
vi.mock('./billPhotos', () => ({ photosForFile: async () => ({}) }));
vi.mock('../store/useStore', () => ({ selectData: () => ({}), useStore: {} }));

describe('iCloud dated backups', () => {
  it('round-trips the time and entry count through the name', () => {
    const at = new Date('2026-12-21T17:14:05.123Z');
    const n = datedName(at, 1284);
    expect(n).toBe('familyfin-backup-2026-12-21T17-14-05Z-1284.json');
    expect(parseDated(n)).toEqual({ name: n, at: new Date('2026-12-21T17:14:05Z'), entries: 1284 });
  });
  it('lists newest first and ignores other files', () => {
    const names = ['familyfin-backup.json', datedName(new Date('2026-12-16T10:00:00Z'), 1), datedName(new Date('2026-12-21T10:00:00Z'), 3), 'x.txt', datedName(new Date('2026-12-18T10:00:00Z'), 2)];
    expect(datedBackups(names).map((b) => b.entries)).toEqual([3, 2, 1]);
  });
});
