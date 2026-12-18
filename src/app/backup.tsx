import { Text } from 'react-native';
import { ask } from '../components/Dialog';
import { GoogleBackupPanel } from '../components/GoogleBackup';
import { askRestore, ICloudBackupPanel, parseBackup } from '../components/ICloudBackup';
import { Button, Card, Screen, SectionTitle, styles } from '../components/ui';
import { toISODate } from '../logic/dates';
import { pickTextFile, shareTextFile } from '../services/files';
import { backupJson, icloudSupported } from '../services/icloud';
import { useAllData } from '../store/hooks';
import { useStore } from '../store/useStore';

/** iCloud (iPhone), Google Drive and the backup file, in one place (opened from More). */
export default function Backup() {
  // Everything, in every currency
  const data = useAllData();
  const updateSettings = useStore((s) => s.updateSettings);

  const shareBackup = async () => {
    const { json, skipped } = await backupJson(data.demo ? data.demo.backup : data);
    try {
      await shareTextFile(`familyfin-backup-${toISODate(new Date())}.json`, json, 'application/json');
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
    const backup = parseBackup(text);
    if (!backup) return ask('Not a FamilyFin backup', 'Choose the .json file made with “Share backup file”.');
    askRestore(backup);
  };

  return (
    <Screen>
      {icloudSupported ? (
        <>
          <SectionTitle title="iCloud" />
          <Card>
            <ICloudBackupPanel />
          </Card>
        </>
      ) : null}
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
          {data.transactions.length} transactions · {data.accounts.length} accounts. Stored on this phone{data.google?.lastBackup ? ' and in your Google Drive backup' : ''}{data.settings.lastICloudBackup ? ' and in iCloud' : ''}.
        </Text>
      </Card>
    </Screen>
  );
}
