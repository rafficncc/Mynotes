import { Platform } from 'react-native';
import { CloudStorage, CloudStorageScope } from 'react-native-cloud-storage';
import { backupDue } from './google';
import { photosForFile } from './billPhotos';
import type { AppData } from '../logic/types';
import { selectData, useStore } from '../store/useStore';

/** iPhone only: one backup file in FamilyFin's own (hidden) iCloud folder, private to the user's Apple ID. */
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

/** Writes the backup; returns the time it was saved. iOS uploads it to iCloud in the background. */
export async function backupToICloud(data: AppData) {
  const { json } = await backupJson(data);
  await CloudStorage.writeFile(FILE, json, SCOPE);
  return new Date().toISOString();
}

/** When the iCloud backup was saved and how big it is, or null if there is none. */
export async function icloudBackupInfo(): Promise<{ at: Date; size: number } | null> {
  if (!(await icloudAvailable()) || !(await CloudStorage.exists(FILE, SCOPE))) return null;
  const st = await CloudStorage.stat(FILE, SCOPE);
  return { at: st.mtime, size: st.size };
}

/** The backup's text. On a new iPhone it may not be downloaded yet, so ask for it first. */
export async function readICloudBackup() {
  await CloudStorage.downloadFile(FILE, SCOPE).catch(() => undefined);
  return CloudStorage.readFile(FILE, SCOPE);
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
