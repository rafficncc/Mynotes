import { describe, expect, it, vi } from 'vitest';
import { backupFileName, backupsToPrune } from './google';

vi.mock('expo-auth-session', () => ({ refreshAsync: vi.fn() }));
vi.mock('expo-constants', () => ({ default: {} }));
vi.mock('react-native', () => ({ Platform: { select: () => undefined } }));
vi.mock('expo-file-system', () => ({ File: class {} }));
vi.mock('./billPhotos', () => ({ photoDir: () => '' }));

describe('Drive backups', () => {
  it('names one file per day', () => {
    expect(backupFileName(new Date(2026, 11, 9, 21, 5))).toBe('familyfin-backup-2026-12-09.json');
  });
  it('keeps the newest 5', () => {
    const files = Array.from({ length: 7 }, (_, i) => ({ id: String(i), name: `b${i}`, modifiedTime: '' }));
    expect(backupsToPrune(files).map((f) => f.id)).toEqual(['5', '6']);
    expect(backupsToPrune(files.slice(0, 3))).toEqual([]);
  });
});
