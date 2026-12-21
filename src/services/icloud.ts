import { Platform } from 'react-native';
import { CloudStorage, CloudStorageScope } from 'react-native-cloud-storage';
import { backupDue } from './google';
import { photosForFile } from './billPhotos';
import type { AppData } from '../logic/types';
import { selectData, useStore } from '../store/useStore';

/** iPhone only: backups in FamilyFin's own (hidden) iCloud folder, private to the user's Apple ID. */
export const icloudSupported = Platform.OS === 'ios';
const FILE = '/familyfin-backup.json';
const SCOPE = CloudStorageScope.AppData;

/** The same JSON as "Share backup file", so either can be restored the same way. */
export async function backupJson(data: AppData) {
  const { photos, skipped } = await photosForFile(data);
  const json = JSON.stringify({ ...data, demo: undefined, google: undefined, app: 'FamilyFin', savedAt: new Date().toISOString(), photos });
  return { json, skipped };
}

export const icloudAvailable = (): Promise<boolean> => (icloudSupported ? CloudStorage.isCloudAvailable().catch(() => false) : Promise.resolve(false));

export const KEEP = 5;
/** Dated copy name: the time and entry count live in the name, so the list needs no downloads. */
export const datedName = (at: Date, entries: number) => `familyfin-backup-${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z-${entries}.json`;
export function parseDated(name: string): { name: string; at: Date; entries: number } | null {
  const m = name.match(/^familyfin-backup-(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z-(\d+)\.json$/);
  return m ? { name, at: new Date(`${m[1]}T${m[2]}:${m[3]}:${m[4]}Z`), entries: +m[5] } : null;
}
/** Newest first. */
export const datedBackups = (names: string[]) => names.map(parseDated).filter((x) => !!x).sort((a, b) => b.at.getTime() - a.at.getTime());

/** Writes the backup (the latest file, for older app versions and "Welcome back", plus a dated copy) and keeps the newest 5 dated copies. Returns the time it was saved. iOS uploads in the background. */
export async function backupToICloud(data: AppData) {
  const { json } = await backupJson(data);
  const at = new Date();
  await CloudStorage.writeFile(FILE, json, SCOPE);
  await CloudStorage.writeFile('/' + datedName(at, data.transactions.length), json, SCOPE);
  const old = datedBackups(await CloudStorage.readdir('/', SCOPE).catch(() => [])).slice(KEEP);
  await Promise.all(old.map((b) => CloudStorage.unlink('/' + b.name, SCOPE).catch(() => undefined)));
  return at.toISOString();
}

export type ICloudCopy = { name: string; at: Date; entries: number; size?: number };
/** The dated backups, newest first, with their sizes. */
export async function icloudBackups(): Promise<ICloudCopy[]> {
  if (!(await icloudAvailable())) return [];
  const list = datedBackups(await CloudStorage.readdir('/', SCOPE).catch(() => [])).slice(0, KEEP);
  return Promise.all(list.map(async (b) => ({ ...b, size: await CloudStorage.stat('/' + b.name, SCOPE).then((st) => st.size, () => undefined) })));
}

/** When the iCloud backup was saved and how big it is, or null if there is none. */
export async function icloudBackupInfo(): Promise<{ at: Date; size: number } | null> {
  if (!(await icloudAvailable()) || !(await CloudStorage.exists(FILE, SCOPE))) return null;
  const st = await CloudStorage.stat(FILE, SCOPE);
  return { at: st.mtime, size: st.size };
}

/** A backup's text (the latest unless `name` is given). On a new iPhone it may not be downloaded yet, so ask for it first. */
export async function readICloudBackup(name?: string) {
  const path = name ? '/' + name : FILE;
  await CloudStorage.downloadFile(path, SCOPE).catch(() => undefined);
  return CloudStorage.readFile(path, SCOPE);
}

let running = false;
/** Premium automatic iCloud backup: on app open and going to the background (once a day), or now with `force` (after an import). Silent on failure. */
export async function runICloudBackup(force = false) {
  const st = useStore.getState();
  if (running || !icloudSupported || st.demo || !st.settings.premium || !st.settings.icloudBackup) return;
  if (!force && !backupDue(st.settings.lastICloudBackup)) return;
  running = true;
  try {
    if (!(await icloudAvailable())) return;
    const at = await backupToICloud(selectData(useStore.getState()));
    useStore.getState().updateSettings({ lastICloudBackup: at });
  } catch {
    // shortcut: iCloud errors are retried on the next open; no error screen for a background job
  } finally {
    running = false;
  }
}
