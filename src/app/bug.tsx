import Constants from 'expo-constants';
import * as ImagePicker from 'expo-image-picker';
import * as MailComposer from 'expo-mail-composer';
import { router } from 'expo-router';
import { useState } from 'react';
import { Image, Linking, Platform, Text, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { ask, choose } from '../components/Dialog';
import { composeUrl, offerable } from '../logic/mailApps';
import { SUPPORT_EMAIL } from '../components/CrashScreen';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { Button, Card, Field, Icon, Row, Screen, styles } from '../components/ui';
import { colors } from '../theme';


/** Report a bug: opens the email app to the developer with the app and phone details. No money data is sent. */
export default function Bug() {
  const [what, setWhat] = useState('');
  const [steps, setSteps] = useState('');
  const [shot, setShot] = useState('');

  const pick = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 });
    if (!res.canceled && res.assets[0]) setShot(res.assets[0].uri);
  };

  const send = async () => {
    if (!what.trim()) return ask('What went wrong?', 'A line or two is enough.');
    const model = (Platform.constants as { Model?: string } | undefined)?.Model ?? '';
    const body = [
      what.trim(),
      steps.trim() ? `\nSteps to see it:\n${steps.trim()}` : '',
      `\n---\nFamilyFin ${Constants.expoConfig?.version ?? ''} · ${Platform.OS} ${Platform.Version}${model ? ` · ${model}` : ''}`,
    ].join('\n');
    const subject = `FamilyFin bug: ${what.trim().slice(0, 60)}`;
    const thanks = (msg = 'Thanks! We read every report.') => {
      toast(msg);
      router.back();
    };
    const viaMail = async () => {
      try {
        if (await MailComposer.isAvailableAsync()) {
          // Android: the phone's own chooser of email apps (Gmail, Outlook…), screenshot attached
          await MailComposer.composeAsync({ recipients: [SUPPORT_EMAIL], subject, body, attachments: shot ? [shot] : undefined });
        } else {
          // No mail account set up in the phone's mail app: hand off to any email app (no attachment possible this way).
          await Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`);
        }
        thanks();
      } catch {
        ask('No email app found', `Please email ${SUPPORT_EMAIL} and describe the problem.`);
      }
    };
    // iPhone: Apple's composer only uses Mail, so offer the email apps installed (Gmail, Outlook…)
    const apps = Platform.OS === 'ios' ? offerable(MailComposer.getClients().map((c) => c.label)) : [];
    if (apps.length < 2) return viaMail();
    choose('Send with', `Email apps on your phone · to ${SUPPORT_EMAIL}`, [
      ...apps.map((label) => ({
        text: label,
        onPress: () => {
          const url = composeUrl(label, { to: SUPPORT_EMAIL, subject, body });
          if (!url) return void viaMail();
          // Other apps can't receive a file from us: remind them to attach the screenshot
          Linking.openURL(url).then(() => thanks(shot ? `Add your screenshot in ${label} with 📎` : undefined), viaMail);
        },
      })),
      { text: 'Cancel', style: 'cancel' as const },
    ]);
  };

  return (
    <Screen>
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="bugbg" />
        <View style={{ padding: 16, gap: 6 }}>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>Report a bug 🐞</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Tell us what went wrong. It opens your email app to {SUPPORT_EMAIL}. Your money data is never included.</Text>
        </View>
      </View>
      <Card style={{ gap: 10 }}>
        <Field label="What went wrong?" value={what} onChangeText={setWhat} placeholder="e.g. The balance didn’t change after I added an expense" multiline />
        <Field label="How can we see it? (optional)" value={steps} onChangeText={setSteps} placeholder="1. Open Cards  2. Tap…" multiline />
        {shot ? (
          <Row>
            <Image source={{ uri: shot }} style={{ width: 64, height: 110, borderRadius: 8 }} />
            <Text style={[styles.itemSub, { flex: 1 }]}>Screenshot attached</Text>
            <Pressable onPress={() => setShot('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Remove screenshot">
              <Icon name="close-circle" color={colors.muted} />
            </Pressable>
          </Row>
        ) : (
          <Button title="Attach a screenshot" variant="secondary" icon="image-outline" onPress={pick} />
        )}
        <Text style={styles.hint}>We add the app version and phone model so we can find the problem faster.</Text>
        <Button title="Send report" icon="send-outline" onPress={send} />
      </Card>
    </Screen>
  );
}
