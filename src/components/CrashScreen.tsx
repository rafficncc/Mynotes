import Constants from 'expo-constants';
import * as MailComposer from 'expo-mail-composer';
import { router, type ErrorBoundaryProps } from 'expo-router';
import { useState } from 'react';
import { Linking, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { colors } from '../theme';

export const SUPPORT_EMAIL = 'mrkapplabs@gmail.com';

/**
 * Shown instead of the app closing when a screen throws. Kept plain (no app providers or store),
 * because it replaces the whole app when it shows. Data is saved on every change, so nothing is lost.
 */
export function CrashScreen({ error, retry }: ErrorBoundaryProps) {
  const [open, setOpen] = useState(false);
  const model = (Platform.constants as { Model?: string } | undefined)?.Model ?? '';
  // Only technical details: never amounts, names or other money data.
  const details = [
    `${error?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 300)}`,
    ...(error?.stack ?? '').split('\n').slice(1, 6).map((l) => l.trim()),
    `FamilyFin ${Constants.expoConfig?.version ?? ''} · ${Platform.OS} ${Platform.Version}${model ? ` · ${model}` : ''}`,
  ].join('\n');

  const home = () => {
    try {
      router.replace('/');
    } catch {
      // Navigation itself may be what failed; retrying still re-renders the app.
    }
    retry();
  };

  const report = async () => {
    const subject = `FamilyFin crash: ${String(error?.message ?? 'error').slice(0, 60)}`;
    const body = `What were you doing when it happened?\n\n\n---\n${details}`;
    try {
      if (await MailComposer.isAvailableAsync()) await MailComposer.composeAsync({ recipients: [SUPPORT_EMAIL], subject, body });
      else await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
    } catch {
      setOpen(true);
    }
  };

  const btn = (label: string, onPress: () => void, main = false) => (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={{ borderRadius: 14, paddingVertical: 14, alignItems: 'center', backgroundColor: main ? colors.primary : colors.primarySoft }}
    >
      <Text style={{ color: main ? '#fff' : colors.primary, fontWeight: '800', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );

  return (
    <ScrollView style={{ flex: 1, backgroundColor: colors.bg }} contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 24, gap: 12, maxWidth: 480, width: '100%', alignSelf: 'center' }}>
      <View style={{ alignSelf: 'center', width: 84, height: 84, borderRadius: 42, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
        <Text style={{ fontSize: 40 }}>🛟</Text>
      </View>
      <Text style={{ color: colors.text, fontSize: 22, fontWeight: '800', textAlign: 'center' }}>Something went wrong</Text>
      <Text style={{ color: colors.muted, fontSize: 14, lineHeight: 21, textAlign: 'center', marginBottom: 12 }}>
        Sorry about that. <Text style={{ color: colors.success, fontWeight: '800' }}>Your data is safe</Text> – nothing was lost.{'\n'}Tap Try again to carry on.
      </Text>
      {btn('↻  Try again', retry, true)}
      {btn('⌂  Go to Home', home)}
      {btn('✉  Send report to FamilyFin', report)}
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" style={{ marginTop: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 12, padding: 12 }}>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13 }}>{open ? '▾' : '▸'} Details for support</Text>
        {open ? (
          <Text selectable style={{ color: colors.muted, fontSize: 11.5, marginTop: 6 }}>
            {details}
          </Text>
        ) : null}
      </Pressable>
      <Text style={{ color: colors.muted, fontSize: 11.5, textAlign: 'center', marginTop: 6 }}>Please don’t clear the app’s storage – that erases your data. Clearing the cache is fine.</Text>
    </ScrollView>
  );
}
