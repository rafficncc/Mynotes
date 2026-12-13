import { router } from 'expo-router';
import { Text } from 'react-native';
import { ask } from '../components/Dialog';
import { GoogleBackupPanel } from '../components/GoogleBackup';
import { Button, Card, Screen, SectionTitle, styles } from '../components/ui';
import { toISODate } from '../logic/dates';
import { relinkPhotos } from '../logic/photos';
import type { AppData } from '../logic/types';
import { photosForFile, savePhotosFromFile } from '../services/billPhotos';
import { pickTextFile, shareTextFile } from '../services/files';
import { useAllData } from '../store/hooks';
import { useStore } from '../store/useStore';

/** Google Drive backup and the backup file, in one place (opened from More). */
export default function Backup() {
  // Everything, in every currency
  const data = useAllData();
  const replaceAll = useStore((s) => s.replaceAll);
  const updateSettings = useStore((s) => s.updateSettings);

  const shareBackup = async () => {
    const real = data.demo ? data.demo.backup : data;
    const { photos, skipped } = await photosForFile(real);
    try {
      await shareTextFile(`familyfin-backup-${toISODate(new Date())}.json`, JSON.stringify({ ...real, demo: undefined, google: undefined, app: 'FamilyFin', savedAt: new Date().toISOString(), photos }), 'application/json');
    } catch {
      return ask('Could not share the file');
    }
    // Counts as a backup for the Home reminder (demo settings are thrown away, so skip there).
    if (!data.demo) updateSettings({ lastFileBackup: new Date().toISOString() });
    if (skipped) ask('Some photos were left out', `${skipped} bill photo${skipped === 1 ? ' was' : 's were'} too large for one file. Google Drive backup (Premium) keeps all photos.`);
  };

  const restoreFromFile = async () => {
    let text: string | null;
    try {
      text = await pickTextFile();
    } catch {
      return ask('Could not open the file');
    }
    if (!text) return;
    let backup: AppData & { savedAt?: string; photos?: Record<string, string> };
    try {
      backup = JSON.parse(text);
    } catch {
      return ask('Not a FamilyFin backup', 'Choose the .json file made with “Share backup file”.');
    }
    if (!Array.isArray(backup?.accounts) || !Array.isArray(backup?.transactions)) return ask('Not a FamilyFin backup', 'Choose the .json file made with “Share backup file”.');
    ask('Restore this backup?', `${backup.transactions.length} transactions${backup.savedAt ? ` from ${backup.savedAt.slice(0, 10)}` : ''}. Everything on this phone will be replaced.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Restore',
        style: 'destructive',
        onPress: async () => {
          const { photos, ...rest } = backup;
          const found = await savePhotosFromFile(photos);
          replaceAll(relinkPhotos({ ...rest, google: data.google }, found));
          router.replace('/');
        },
      },
    ]);
  };

  return (
    <Screen>
      <SectionTitle title="Google Drive" />
      <Card>
        <GoogleBackupPanel />
      </Card>

      <SectionTitle title="Backup file" />
      <Card>
        <Text style={styles.hint}>
          A full copy of everything in FamilyFin. Keep it on Drive, email or WhatsApp. To move to a new phone without Google sign-in, install FamilyFin there and tap “Restore from backup file”.
        </Text>
        <Button title="Share backup file (JSON)" variant="secondary" icon="share-outline" onPress={shareBackup} />
        <Button title="Restore from backup file" variant="secondary" icon="folder-open-outline" onPress={restoreFromFile} />
      </Card>

      <SectionTitle title="Your data" />
      <Card>
        <Text style={styles.itemSub}>
          {data.transactions.length} transactions · {data.accounts.length} accounts. Stored on this phone{data.google?.lastBackup ? ' and in your Google Drive backup' : ''}.
        </Text>
      </Card>
    </Screen>
  );
}
