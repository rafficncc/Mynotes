import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import { Platform } from 'react-native';
import { photoName, photoUris } from '../logic/photos';
import type { AppData } from '../logic/types';

export function photoDir() {
  const dir = new Directory(Paths.document, 'bills');
  if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
  return dir;
}

/** Bill photos (and own bank logos) are copied into the app's private documents folder so they survive cache clean-ups. */
export async function keepPhoto(uri: string): Promise<string> {
  if (Platform.OS === 'web') return uri;
  const dest = new File(photoDir(), `${randomUUID()}.jpg`);
  await new File(uri).copy(dest);
  return dest.uri;
}

export function deletePhoto(uri?: string) {
  if (!uri || Platform.OS === 'web') return;
  try {
    const f = new File(uri);
    if (f.exists) f.delete();
  } catch {
    // Already gone – nothing to clean up.
  }
}

// A backup file is one JSON text, so very large photo sets would not fit in memory.
const FILE_PHOTO_LIMIT = 40 * 1024 * 1024;

/** Photos for the backup file, as base64 by file name. `skipped` = photos left out (missing, or over the size limit). */
export async function photosForFile(d: Pick<AppData, 'transactions' | 'trash' | 'accounts'>) {
  const photos: Record<string, string> = {};
  let total = 0;
  let skipped = 0;
  if (Platform.OS === 'web') return { photos, skipped };
  for (const uri of photoUris(d)) {
    try {
      const f = new File(uri);
      if (!f.exists || total + f.size > FILE_PHOTO_LIMIT) { skipped++; continue; }
      photos[photoName(uri)] = await f.base64();
      total += f.size;
    } catch {
      skipped++;
    }
  }
  return { photos, skipped };
}

/** Saves photos from a backup file on this phone. Returns file name → new uri, for relinkPhotos. */
export async function savePhotosFromFile(photos: Record<string, string> | undefined) {
  const found: Record<string, string> = {};
  if (!photos || Platform.OS === 'web') return found;
  const dir = photoDir();
  for (const [name, b64] of Object.entries(photos)) {
    if (!/^[\w-]+\.jpg$/.test(name)) continue; // only our own file names, never a path
    try {
      const f = new File(dir, name);
      await f.write(b64, { encoding: 'base64' });
      found[name] = f.uri;
    } catch {
      // Skip a broken photo; the rest of the restore goes on.
    }
  }
  return found;
}
