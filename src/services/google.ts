import { refreshAsync } from 'expo-auth-session';
import Constants from 'expo-constants';
import { Platform } from 'react-native';
import { File } from 'expo-file-system';
import { photoName, photoUris } from '../logic/photos';
import type { AppData, GoogleAccount } from '../logic/types';
import { photoDir } from './billPhotos';

/**
 * Google sign-in + Google Drive backup.
 *
 * Setup (once, by the developer): create OAuth client IDs in Google Cloud Console
 * (Android, iOS and Web), enable the Google Drive API, and put the IDs in app.json →
 * expo.extra.google { androidClientId, iosClientId, webClientId }.
 *
 * Backups go to the hidden "app data" folder of the user's own Drive, so the app can only
 * see its own backup file and nothing else in their Drive.
 */

export const DRIVE_SCOPE = 'https://www.googleapis.com/auth/drive.appdata';
export const GOOGLE_SCOPES = ['openid', 'profile', 'email', DRIVE_SCOPE];
const BACKUP_PREFIX = 'familyfin-backup'; // older versions kept one file named 'familyfin-backup.json'
export const KEEP_BACKUPS = 5;

type GoogleIds = { androidClientId?: string; iosClientId?: string; webClientId?: string };

export const googleIds: GoogleIds = (Constants.expoConfig?.extra?.google as GoogleIds | undefined) ?? {};
export const googleConfigured = !!(googleIds.androidClientId || googleIds.iosClientId || googleIds.webClientId);

export async function fetchGoogleProfile(accessToken: string, expiresIn?: number): Promise<GoogleAccount> {
  const res = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', { headers: { Authorization: `Bearer ${accessToken}` } });
  if (!res.ok) throw new Error('Could not read your Google profile.');
  const p = (await res.json()) as { email: string; name?: string; picture?: string };
  return { email: p.email, name: p.name, photo: p.picture, accessToken, expiresAt: Date.now() + (expiresIn ?? 3600) * 1000 };
}

export function tokenValid(g?: GoogleAccount): g is GoogleAccount & { accessToken: string } {
  return !!g?.accessToken && (g.expiresAt ?? 0) > Date.now() + 30_000;
}

/** A usable access token: the saved one, or a new one from the refresh token. Null means the user must sign in again. */
export async function freshGoogle(g: GoogleAccount): Promise<(GoogleAccount & { accessToken: string }) | null> {
  if (tokenValid(g)) return g;
  const clientId = Platform.select({ android: googleIds.androidClientId, ios: googleIds.iosClientId, default: googleIds.webClientId });
  if (!g.refreshToken || !clientId) return null;
  try {
    const r = await refreshAsync({ clientId, refreshToken: g.refreshToken }, { tokenEndpoint: 'https://oauth2.googleapis.com/token' });
    return { ...g, accessToken: r.accessToken, refreshToken: r.refreshToken ?? g.refreshToken, expiresAt: Date.now() + (r.expiresIn ?? 3600) * 1000 };
  } catch (e) {
    // Google refused the saved sign-in (revoked, or unused for months): only a new sign-in helps.
    if ((e as { code?: string }).code === 'invalid_grant') return null;
    throw new Error('Could not reach Google. Check your internet and try again.');
  }
}

/** Daily auto-backup is due when the last backup is 20+ hours old. */
export const backupDue = (lastBackup?: string, now = Date.now()) => !lastBackup || now - new Date(lastBackup).getTime() > 20 * 3600_000;

async function driveRequest(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (res.status === 401) throw new Error('Your Google sign-in has expired. Sign in again.');
  if (!res.ok) throw new Error(`Google Drive error (${res.status}).${await driveReason(res)}`);
  return res;
}

/** Google's own one-line reason (e.g. "Invalid Value"), so a failed backup can be diagnosed from a screenshot. */
async function driveReason(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
  return body?.error?.message ? ` ${body.error.message}` : '';
}

export type DriveBackup = { id: string; name: string; modifiedTime: string };

/** One file per day; a second backup on the same day replaces that day's file. */
export const backupFileName = (d = new Date()) =>
  `${BACKUP_PREFIX}-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}.json`;

/** Backups beyond the newest `keep` (list is newest first). */
export const backupsToPrune = (files: DriveBackup[], keep = KEEP_BACKUPS) => files.slice(keep);

/** All backups in the app's Drive folder, newest first. */
export async function listBackups(token: string): Promise<DriveBackup[]> {
  const q = encodeURIComponent(`name contains '${BACKUP_PREFIX}'`);
  // No raw spaces: iOS re-encodes a URL with a space, which double-encodes `q` and Drive answers 400.
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&orderBy=modifiedTime%20desc&pageSize=100&fields=files(id,name,modifiedTime)`);
  const body = (await res.json()) as { files: DriveBackup[] };
  return body.files;
}

/** Saves today's backup and deletes all but the newest KEEP_BACKUPS. Login tokens are never included in the backup. */
export async function backupToDrive(token: string, data: AppData): Promise<string> {
  const content = JSON.stringify({ ...data, google: undefined, app: 'FamilyFin', version: 2, savedAt: new Date().toISOString() });
  const name = backupFileName();
  const existing = (await listBackups(token)).find((f) => f.name === name);
  if (existing) {
    await driveRequest(token, `https://www.googleapis.com/upload/drive/v3/files/${existing.id}?uploadType=media`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: content,
    });
  } else {
    const boundary = 'familyfin' + Date.now();
    const body =
      `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n` +
      JSON.stringify({ name, parents: ['appDataFolder'] }) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
    await driveRequest(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }
  // Prune only after the new backup is safely saved; a failed delete just leaves an extra copy.
  for (const old of backupsToPrune(await listBackups(token))) {
    await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${old.id}`, { method: 'DELETE' }).catch(() => undefined);
  }
  await backupPhotosToDrive(token, data);
  return new Date().toISOString();
}

export async function downloadBackup(token: string, file: DriveBackup): Promise<{ data: AppData; savedAt?: string }> {
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${file.id}?alt=media`);
  const data = (await res.json()) as AppData & { savedAt?: string };
  return { data, savedAt: data.savedAt ?? file.modifiedTime };
}

/* ------------------------------ photos ------------------------------ */
// Each photo is its own file in the app's hidden Drive folder, uploaded once (file names never change).

async function drivePhotos(token: string): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  let page = '';
  do {
    const q = encodeURIComponent("name contains 'photo-'");
    const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&pageSize=1000&fields=nextPageToken,files(id,name)${page ? `&pageToken=${page}` : ''}`);
    const body = (await res.json()) as { nextPageToken?: string; files: { id: string; name: string }[] };
    for (const f of body.files) out[f.name.replace(/^photo-/, '')] = f.id;
    page = body.nextPageToken ?? '';
  } while (page);
  return out;
}

/** Uploads photos not yet on Drive. shortcut: photos of deleted entries stay on Drive; clean up if storage becomes a concern. */
export async function backupPhotosToDrive(token: string, d: Pick<AppData, 'transactions' | 'trash' | 'accounts'>) {
  if (Platform.OS === 'web') return;
  const have = await drivePhotos(token);
  for (const uri of photoUris(d)) {
    const name = photoName(uri);
    const file = new File(uri);
    if (have[name] || !file.exists) continue;
    const res = await driveRequest(token, 'https://www.googleapis.com/drive/v3/files?fields=id', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: `photo-${name}`, parents: ['appDataFolder'] }),
    });
    const { id } = (await res.json()) as { id: string };
    const up = await file.upload(`https://www.googleapis.com/upload/drive/v3/files/${id}?uploadType=media`, {
      httpMethod: 'PATCH',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'image/jpeg' },
    });
    if (up.status >= 300) throw new Error(`Google Drive error (${up.status}).`);
  }
}

/** Downloads the backup's photos to this phone. Returns file name → new uri, for relinkPhotos. */
export async function restorePhotosFromDrive(token: string, d: Pick<AppData, 'transactions' | 'trash' | 'accounts'>) {
  const found: Record<string, string> = {};
  if (Platform.OS === 'web') return found;
  const have = await drivePhotos(token);
  const dir = photoDir();
  for (const uri of photoUris(d)) {
    const name = photoName(uri);
    if (!have[name]) continue;
    try {
      const f = await File.downloadFileAsync(`https://www.googleapis.com/drive/v3/files/${have[name]}?alt=media`, new File(dir, name), {
        headers: { Authorization: `Bearer ${token}` },
        idempotent: true,
      });
      found[name] = f.uri;
    } catch {
      // One missing photo should not stop the restore.
    }
  }
  return found;
}
