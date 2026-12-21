import { router } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { Switch } from './Switch';
import { formatDate, toISODate } from '../logic/dates';
import { relinkPhotos } from '../logic/photos';
import type { AppData } from '../logic/types';
import { savePhotosFromFile } from '../services/billPhotos';
import { backupToICloud, icloudAvailable, icloudBackupInfo, icloudBackups, KEEP, readICloudBackup, type ICloudCopy } from '../services/icloud';
import { useAllData } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { ask } from './Dialog';
import { Button, Icon, Row, styles } from './ui';

export type Backup = AppData & { savedAt?: string; photos?: Record<string, string> };

/** A FamilyFin backup (file or iCloud), or null if the text isn't one. */
export function parseBackup(text: string): Backup | null {
  try {
    const b = JSON.parse(text);
    return Array.isArray(b?.accounts) && Array.isArray(b?.transactions) ? b : null;
  } catch {
    return null;
  }
}

/** Replaces everything on this phone with the backup (keeps this phone's Google sign-in), then opens Home. */
export async function restoreBackup(b: Backup) {
  const { photos, ...rest } = b;
  const found = await savePhotosFromFile(photos);
  useStore.getState().replaceAll(relinkPhotos({ ...rest, google: useStore.getState().google }, found));
  router.replace('/');
}

export function askRestore(b: Backup) {
  ask('Restore this backup?', `${b.transactions.length} transactions${b.savedAt ? ` from ${b.savedAt.slice(0, 10)}` : ''}. Everything on this phone will be replaced.`, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Restore', style: 'destructive', onPress: () => restoreBackup(b) },
  ]);
}

const when = (d: Date) => `${formatDate(toISODate(d))}, ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
const mb = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1e3))} KB`);

const day = (d: Date) => {
  const days = Math.round((new Date(toISODate(new Date())).getTime() - new Date(toISODate(d)).getTime()) / 86400000);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return days === 0 ? `Today, ${time}` : days === 1 ? `Yesterday, ${time}` : formatDate(toISODate(d));
};

/** Pick one of the kept iCloud backups, then the usual "Restore this backup?" question. */
function BackupPicker({ list, onCancel }: { list: ICloudCopy[]; onCancel: () => void }) {
  const [pick, setPick] = useState(0);
  const [busy, setBusy] = useState(false);
  const restore = async () => {
    setBusy(true);
    try {
      const b = parseBackup(await readICloudBackup(list[pick].name));
      if (!b) return ask('Backup can’t be read', 'The iCloud backup may still be downloading. Try again in a minute.');
      askRestore(b);
    } catch (e) {
      ask('Restore failed', (e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View style={{ alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 4 }}>
      <Text style={styles.itemTitle}>Restore from iCloud</Text>
      <Text style={styles.hint}>Pick a backup. It replaces the data on this iPhone.</Text>
      {list.map((b, i) => (
        <Pressable key={b.name} onPress={() => setPick(i)} accessibilityRole="radio" accessibilityState={{ checked: i === pick }}>
          <Row style={{ paddingVertical: 8, borderRadius: 12, paddingHorizontal: 8, backgroundColor: i === pick ? colors.bg : undefined }}>
            <Icon name="cloud-outline" color={colors.muted} />
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{day(b.at)}</Text>
              <Text style={styles.hint}>{b.entries.toLocaleString()} entries{b.size ? ` · ${mb(b.size)}` : ''}{i === 0 ? ' · latest' : ''}</Text>
            </View>
            <Icon name={i === pick ? 'radio-button-on' : 'radio-button-off'} color={i === pick ? colors.primary : colors.muted} />
          </Row>
        </Pressable>
      ))}
      {busy ? <ActivityIndicator color={colors.primary} /> : <Button title="Restore this backup" icon="cloud-download-outline" onPress={restore} />}
      <Button title="Cancel" variant="secondary" onPress={onCancel} />
    </View>
  );
}

/** iPhone: manual iCloud backup (free), automatic daily backup (Premium) and restore. */
export function ICloudBackupPanel() {
  const data = useAllData();
  const updateSettings = useStore((s) => s.updateSettings);
  const [avail, setAvail] = useState<boolean | null>(null);
  const [info, setInfo] = useState<{ at: Date; size: number } | null>(null);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);
  const [kept, setKept] = useState<ICloudCopy[]>([]);
  const [picking, setPicking] = useState(false);

  useEffect(() => {
    icloudAvailable().then(setAvail);
    icloudBackupInfo().then(setInfo).catch(() => undefined);
    icloudBackups().then(setKept).catch(() => undefined);
  }, []);

  const premium = data.settings.premium;
  const off = avail === false;
  const auto = premium && !!data.settings.icloudBackup && !off;

  const backup = async () => {
    setBusy('backup');
    try {
      const at = await backupToICloud(data.demo ? data.demo.backup : data);
      // Demo settings are thrown away, so the time is kept only for real data.
      if (!data.demo) updateSettings({ lastICloudBackup: at });
      setInfo(await icloudBackupInfo().catch(() => null));
      setKept(await icloudBackups().catch(() => []));
      ask('Backed up', 'Your data is saved in your iCloud. It uploads in the background when you are online.');
    } catch (e) {
      ask('Backup failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restore = async () => {
    setBusy('restore');
    try {
      if (!(await icloudBackupInfo())) return ask('No backup found', 'There is no FamilyFin backup in this iCloud yet.');
      const list = await icloudBackups();
      if (list.length > 1) return (setKept(list), setPicking(true));
      const b = parseBackup(await readICloudBackup());
      if (!b) return ask('Backup can’t be read', 'The iCloud backup may still be downloading. Try again in a minute.');
      askRestore(b);
    } catch (e) {
      ask('Restore failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <Text style={styles.itemSub}>Saves your FamilyFin data to your own iCloud, private to your Apple ID. Comes back when you install FamilyFin on a new iPhone.</Text>
      <Row style={{ backgroundColor: auto ? colors.successSoft : colors.bg, borderRadius: 12, padding: 10 }}>
        <Icon name="cloud-outline" color={auto ? colors.success : colors.muted} />
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>Back up to iCloud {premium ? '' : '💎'}</Text>
          <Text style={styles.hint}>Automatic: every day, and after big changes like an import</Text>
        </View>
        <Switch
          value={auto}
          disabled={off}
          onValueChange={(v) => (premium ? updateSettings({ icloudBackup: v }) : router.push('/premium'))}
          accessibilityLabel="Back up to iCloud automatically"
        />
      </Row>
      {off ? (
        <View style={{ backgroundColor: colors.warningSoft, borderRadius: 12, padding: 10 }}>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>
            ⚠️ iCloud Drive is off on this iPhone. Turn it on in <Text style={{ fontWeight: '800' }}>Settings → your name → iCloud → iCloud Drive</Text>, then come back.
          </Text>
        </View>
      ) : (
        <>
          {info ? <Text style={{ color: colors.success, fontWeight: '700', fontSize: 13 }}>✓ Last backup: {when(info.at)} · {mb(info.size)}</Text> : <Text style={styles.hint}>Not backed up to iCloud yet.</Text>}
          {kept.length > 1 ? (
            <View style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 10 }}>
              <Text style={{ color: colors.text, fontSize: 13 }}>
                🗂️ <Text style={{ fontWeight: '800' }}>{kept.length} backups kept</Text> · oldest from {formatDate(toISODate(kept[kept.length - 1].at))}
              </Text>
              <Text style={styles.hint}>Keeps your last {KEEP}. Older ones are removed automatically.</Text>
            </View>
          ) : null}
          {avail === null ? <ActivityIndicator color={colors.primary} /> : null}
          <Button title={busy === 'backup' ? 'Backing up…' : 'Back up now'} variant="secondary" icon="cloud-upload-outline" disabled={!!busy || !avail} onPress={backup} />
          <Button title={busy === 'restore' ? 'Checking…' : 'Restore from iCloud'} variant="secondary" icon="cloud-download-outline" disabled={!!busy || !avail} onPress={restore} />
          {picking ? <BackupPicker list={kept} onCancel={() => setPicking(false)} /> : null}
        </>
      )}
    </View>
  );
}

/** First launch on a new iPhone: offers the iCloud backup in place of the welcome screen (`children`) until restored or skipped. */
export function ICloudWelcomeBack({ children }: { children: ReactNode }) {
  const [found, setFound] = useState<Backup | null>(null);
  const [busy, setBusy] = useState(false);
  const [others, setOthers] = useState<ICloudCopy[] | null>(null);
  useEffect(() => {
    icloudBackupInfo()
      .then(async (i) => (i ? parseBackup(await readICloudBackup()) : null))
      .then(setFound)
      .catch(() => undefined);
  }, []);
  if (!found) return <>{children}</>;
  const saved = found.savedAt ? new Date(found.savedAt) : null;
  const photos = Object.keys(found.photos ?? {}).length;
  return (
    <View style={{ gap: 14, alignItems: 'center', paddingVertical: 12 }}>
      <View style={{ width: 84, height: 84, borderRadius: 24, backgroundColor: colors.infoSoft, alignItems: 'center', justifyContent: 'center' }}>
        <Icon name="cloud-download-outline" size={46} color={colors.info} />
      </View>
      <Text style={{ color: colors.text, fontSize: 24, fontWeight: '900' }}>Welcome back 👋</Text>
      <Text style={styles.itemSub}>We found your FamilyFin backup in iCloud.</Text>
      <View style={{ alignSelf: 'stretch', backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 2 }}>
        {saved ? <Text style={{ color: colors.text }}>Backed up <Text style={{ fontWeight: '800' }}>{when(saved)}</Text></Text> : null}
        <Text style={styles.itemSub}>
          {found.transactions.length} transactions · {found.accounts.length} account{found.accounts.length === 1 ? '' : 's'}{photos ? ` · ${photos} bill photo${photos === 1 ? '' : 's'}` : ''}
        </Text>
      </View>
      <View style={{ alignSelf: 'stretch', gap: 8 }}>
        {busy ? <ActivityIndicator color={colors.primary} /> : <Button title="Restore my data" icon="cloud-download-outline" onPress={() => (setBusy(true), restoreBackup(found).catch((e: Error) => (setBusy(false), ask('Restore failed', e.message))))} />}
        <Button title="Start fresh" variant="secondary" disabled={busy} onPress={() => setFound(null)} />
        {others ? (
          <BackupPicker list={others} onCancel={() => setOthers(null)} />
        ) : (
          <Text onPress={() => icloudBackups().then((l) => (l.length > 1 ? setOthers(l) : ask('No other dates', 'Only the latest backup is in iCloud.')))} accessibilityRole="button" style={{ color: colors.primary, fontWeight: '800', textAlign: 'center' }}>
            Other dates ›
          </Text>
        )}
      </View>
      <Text style={[styles.hint, { textAlign: 'center' }]}>Start fresh keeps the backup in iCloud – you can still restore it later from More → Backup.</Text>
    </View>
  );
}
