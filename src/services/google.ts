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
const BACKUP_NAME = 'familyfin-backup.json';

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
  } catch {
    return null;
  }
}

/** Daily auto-backup is due when the last backup is 20+ hours old. */
export const backupDue = (lastBackup?: string, now = Date.now()) => !lastBackup || now - new Date(lastBackup).getTime() > 20 * 3600_000;

async function driveRequest(token: string, url: string, init: RequestInit = {}) {
  const res = await fetch(url, { ...init, headers: { Authorization: `Bearer ${token}`, ...(init.headers ?? {}) } });
  if (res.status === 401) throw new Error('Your Google sign-in has expired. Sign in again.');
  if (!res.ok) throw new Error(`Google Drive error (${res.status}).`);
  return res;
}

async function findBackup(token: string): Promise<{ id: string; modifiedTime: string } | null> {
  const q = encodeURIComponent(`name='${BACKUP_NAME}'`);
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files?spaces=appDataFolder&q=${q}&fields=files(id,modifiedTime)`);
  const body = (await res.json()) as { files: { id: string; modifiedTime: string }[] };
  return body.files[0] ?? null;
}

/** Uploads (or replaces) the backup file. Login tokens are never included in the backup. */
export async function backupToDrive(token: string, data: AppData): Promise<string> {
  const content = JSON.stringify({ ...data, google: undefined, app: 'FamilyFin', version: 2, savedAt: new Date().toISOString() });
  const existing = await findBackup(token);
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
      JSON.stringify({ name: BACKUP_NAME, parents: ['appDataFolder'] }) +
      `\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${content}\r\n--${boundary}--`;
    await driveRequest(token, 'https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart', {
      method: 'POST',
      headers: { 'Content-Type': `multipart/related; boundary=${boundary}` },
      body,
    });
  }
  await backupPhotosToDrive(token, data);
  return new Date().toISOString();
}

export async function restoreFromDrive(token: string): Promise<{ data: AppData; savedAt?: string } | null> {
  const existing = await findBackup(token);
  if (!existing) return null;
  const res = await driveRequest(token, `https://www.googleapis.com/drive/v3/files/${existing.id}?alt=media`);
  const data = (await res.json()) as AppData & { savedAt?: string };
  return { data, savedAt: data.savedAt ?? existing.modifiedTime };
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
