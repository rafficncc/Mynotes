import { ask, choose } from './Dialog';
import { Prompt } from 'expo-auth-session';
import * as Google from 'expo-auth-session/providers/google';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { router } from 'expo-router';
import { ActivityIndicator, Switch, Text, View } from 'react-native';
import { formatDate, toISODate } from '../logic/dates';
import { backupDue, backupToDrive, fetchGoogleProfile, freshGoogle, GOOGLE_SCOPES, googleConfigured, googleIds, downloadBackup, listBackups, restorePhotosFromDrive, type DriveBackup, tokenValid } from '../services/google';
import { relinkPhotos } from '../logic/photos';
import { useAllData } from '../store/hooks';
import { selectData, useStore } from '../store/useStore';
import { colors } from '../theme';
import { Button, Icon, Row, styles } from './ui';

WebBrowser.maybeCompleteAuthSession();

/** "Continue with Google" – rendered only when OAuth client IDs are configured (hooks need them). */
function GoogleSignInButton({ title, onSignedIn }: { title: string; onSignedIn?: () => void }) {
  const setGoogle = useStore((s) => s.setGoogle);
  const [busy, setBusy] = useState(false);
  // On Android, Google returns a code first; the library swaps it for a token and only then fills `response`.
  const [request, response, promptAsync] = Google.useAuthRequest({
    ...googleIds,
    scopes: GOOGLE_SCOPES,
    // Consent every time so Google always sends a refresh token; without it the sign-in dies after an hour.
    prompt: [Prompt.Consent, Prompt.SelectAccount],
    extraParams: { access_type: 'offline' },
  });

  useEffect(() => {
    if (response?.type === 'error') ask('Google sign-in failed', response.error?.message ?? 'Please try again.');
    const auth = response?.type === 'success' ? response.authentication : null;
    if (!auth?.accessToken) return;
    Promise.resolve()
      .then(() => {
        setBusy(true);
        return fetchGoogleProfile(auth.accessToken, auth.expiresIn);
      })
      .then((g) => {
        const prev = useStore.getState().google;
        setGoogle({
          ...g,
          refreshToken: auth.refreshToken ?? (prev?.email === g.email ? prev.refreshToken : undefined),
          lastBackup: prev?.email === g.email ? prev.lastBackup : undefined,
        });
        onSignedIn?.();
      })
      .catch((e: Error) => ask('Google sign-in failed', e.message))
      .finally(() => setBusy(false));
  }, [response]); // eslint-disable-line react-hooks/exhaustive-deps

  return busy ? <ActivityIndicator color={colors.primary} /> : <Button title={title} icon="logo-google" disabled={!request} onPress={() => promptAsync()} />;
}

export function GoogleConnectButton({ title = 'Continue with Google', onSignedIn }: { title?: string; onSignedIn?: () => void }) {
  if (!googleConfigured) {
    return (
      <View style={{ gap: 6 }}>
        <Button title={title} icon="logo-google" variant="secondary" disabled onPress={() => undefined} />
        <Text style={[styles.hint, { textAlign: 'center' }]}>Google sign-in needs the app’s Google client IDs, which are added when the app is published. Everything else works without it.</Text>
      </View>
    );
  }
  return <GoogleSignInButton title={title} onSignedIn={onSignedIn} />;
}

let running = false;
/** Premium daily backup: runs on app open and when the app goes to the background, at most once a day. Silent on failure. */
export async function runAutoBackup() {
  const st = useStore.getState();
  if (running || !st.settings.premium || !st.settings.autoBackup || !st.google || !backupDue(st.google.lastBackup)) return;
  running = true;
  try {
    const g = await freshGoogle(st.google);
    if (!g) return; // Backup & restore shows "Sign in again"
    const at = await backupToDrive(g.accessToken, selectData(useStore.getState()));
    useStore.getState().setGoogle({ ...g, lastBackup: at });
  } catch {
    // shortcut: offline or Drive errors are retried on the next open; no error screen for a background job
  } finally {
    running = false;
  }
}

/** Google account + Drive backup / restore panel used on the Backup & restore page. */
export function GoogleBackupPanel() {
  const data = useAllData();
  const google = useStore((s) => s.google);
  const setGoogle = useStore((s) => s.setGoogle);
  const replaceAll = useStore((s) => s.replaceAll);
  const [busy, setBusy] = useState<'backup' | 'restore' | null>(null);

  const premium = data.settings.premium;
  const auto = premium && !!data.settings.autoBackup;
  const autoRow = (
    <Row
      style={{
        backgroundColor: auto ? colors.successSoft : colors.bg,
        borderRadius: 12,
        padding: 10,
      }}
    >
      <Icon name="time-outline" color={auto ? colors.success : colors.muted} />
      <View style={{ flex: 1 }}>
        <Text style={styles.itemTitle}>Back up every day {premium ? '' : '💎'}</Text>
        <Text style={styles.hint}>
          {premium ? (auto ? 'On. Saved quietly once a day when you use the app.' : 'Saves to your Drive once a day, without you doing anything.') : 'Premium: never lose your data, even if the phone is lost.'}
        </Text>
      </View>
      <Switch
        value={auto}
        onValueChange={(v) => (premium ? useStore.getState().updateSettings({ autoBackup: v }) : router.push('/premium'))}
        trackColor={{ true: colors.primary }}
        accessibilityLabel="Back up every day"
      />
    </Row>
  );

  if (!google) {
    return (
      <View style={{ gap: 8 }}>
        <Text style={styles.itemSub}>Google is used only to back up your data to your own Google Drive, and to restore it on a new phone. FamilyFin can’t see your other files or emails.</Text>
        {autoRow}
        <GoogleConnectButton title="Connect Google Drive" />
      </View>
    );
  }

  const valid = tokenValid(google) || !!google.refreshToken;
  // Forget the dead sign-in so the panel shows "Connect Google Drive again" instead of a backup button that can't work.
  const signInAgain = () => {
    setGoogle({ ...google, accessToken: undefined, expiresAt: 0, refreshToken: undefined });
    ask('Sign in to Google again', 'Your Google sign-in has expired. Tap “Connect Google Drive again” below. Your data on this phone is safe.');
  };
  const backup = async () => {
    setBusy('backup');
    try {
      const g = await freshGoogle(google);
      if (!g) return signInAgain();
      const at = await backupToDrive(g.accessToken, data);
      setGoogle({ ...g, lastBackup: at });
      ask('Backed up', 'Your data is saved in your Google Drive.');
    } catch (e) {
      ask('Backup failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };
  const restore = async () => {
    setBusy('restore');
    try {
      const g = await freshGoogle(google);
      if (!g) return signInAgain();
      const files = await listBackups(g.accessToken);
      if (!files.length) return ask('No backup found', 'There is no FamilyFin backup in this Google account yet.');
      const when = (f: DriveBackup) => {
        const d = new Date(f.modifiedTime);
        return `${formatDate(toISODate(d))} · ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
      };
      const confirm = (f: DriveBackup) =>
        ask('Restore backup?', `Backup from ${when(f)} will replace the data on this phone.`, [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Restore',
            style: 'destructive',
            onPress: async () => {
              setBusy('restore');
              try {
                const found = await downloadBackup(g.accessToken, f);
                // Photos are downloaded only once the user has said yes.
                const photos = await restorePhotosFromDrive(g.accessToken, found.data).catch(() => ({}));
                replaceAll(relinkPhotos({ ...found.data, google }, photos));
              } catch (e) {
                ask('Restore failed', (e as Error).message);
              } finally {
                setBusy(null);
              }
            },
          },
        ]);
      if (files.length === 1) return confirm(files[0]);
      choose('Choose a backup', `Your last ${files.length} backups. The newest is at the top.`, [
        ...files.map((f, i) => ({ text: (i === 0 ? 'Latest · ' : '') + when(f), onPress: () => confirm(f) })),
        { text: 'Cancel', style: 'cancel' as const },
      ]);
    } catch (e) {
      ask('Restore failed', (e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: 8 }}>
      <Row>
        <Icon name="logo-google" color={colors.info} />
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle}>{google.name ?? google.email}</Text>
          <Text style={styles.itemSub}>
            {google.email} · {google.lastBackup ? `last backup ${formatDate(toISODate(new Date(google.lastBackup)))}` : 'not backed up yet'}
          </Text>
        </View>
      </Row>
      <Text style={styles.hint}>{premium ? 'Used only for backup. FamilyFin can’t see your other Drive files.' : 'Google Drive backup is part of Premium. Restoring a backup is always free.'}</Text>
      {autoRow}
      {valid ? (
        <>
          {premium ? (
            <Button title={busy === 'backup' ? 'Backing up…' : 'Back up to Google Drive'} icon="cloud-upload-outline" disabled={!!busy} onPress={backup} />
          ) : (
            <Button title="Back up to Google Drive 💎" icon="diamond-outline" onPress={() => router.push('/premium')} />
          )}
          <Button title={busy === 'restore' ? 'Checking…' : 'Restore from Google Drive'} variant="secondary" icon="cloud-download-outline" disabled={!!busy} onPress={restore} />
        </>
      ) : (
        <GoogleConnectButton title="Connect Google Drive again" />
      )}
      <Button title="Disconnect Google account" variant="danger" icon="log-out-outline" onPress={() => setGoogle(undefined)} />
    </View>
  );
}
