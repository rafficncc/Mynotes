import Constants from 'expo-constants';
import { router } from 'expo-router';
import { useState } from 'react';
import { Platform, Text, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { Button, Card, Field, Icon, Row, Screen, styles } from '../components/ui';
import * as Crypto from 'expo-crypto';
import { FREE_PER_CATEGORY, LIMIT_CATEGORIES, limitUsage, premiumPrice } from '../logic/region';
import { activeBills, activeDocuments, DEV_CODE_HASH, FREE_BILLS, FREE_DOCUMENTS, FREE_MONTHLY } from '../logic/premium';
import { PlanPicker } from '../components/PlanPicker';
import { savingsThisYear } from '../logic/savings';
import { useCurrencies, useMainData } from '../store/hooks';
import { useStore } from '../store/useStore';
import { toISODate } from '../logic/dates';
import { colors } from '../theme';

const PERKS: [string, string, string][] = [
  ['infinite-outline', 'Unlimited accounts & cards', `Free plan: ${FREE_PER_CATEGORY} in each category.`],
  ['scan-outline', 'Unlimited bill scans & voice entry', `Free plan: ${FREE_MONTHLY} of each a month.`],
  ['notifications-outline', 'Unlimited bills & document reminders', `Free plan: ${FREE_BILLS} bills & reminders and ${FREE_DOCUMENTS} documents at a time.`],
  ['people-outline', 'Family group', 'Everyone logs spends against their own allowance.'],
  ['shield-checkmark-outline', 'Money Vault for your family', 'Keep accounts, nominees and contacts ready for your loved ones.'],
  ['trending-up-outline', 'Investments, gold & insurance', 'Mutual funds, SIPs, stocks, FDs, PPF, gold, policies and net worth trend.'],
  ['document-text-outline', 'Reports & year in review', 'Any dates, month comparison, PDF sharing.'],
  ['cloud-download-outline', 'Import from CSV or Excel', 'Bring history from a bank statement or another app in one go.'],
  ['cloud-upload-outline', 'Google Drive backup', 'Back up by hand or automatically every day. Restoring is always free.'],
  ['airplane-outline', 'Money sent home & trips', 'Remittances, events and challenges.'],
];

/** Test builds can unlock Premium without paying; app.config.js turns this off for production (store) builds. */
const allowTestUnlock = Constants.expoConfig?.extra?.allowTestUnlock !== false;

export default function Premium() {
  const settings = useStore((s) => s.settings);
  const accounts = useStore((s) => s.accounts);
  const bills = useStore((s) => s.bills);
  const documents = useStore((s) => s.documents);
  const updateSettings = useStore((s) => s.updateSettings);
  const [taps, setTaps] = useState(0);
  const [devCode, setDevCode] = useState('');
  const data = useMainData();
  const { fmt, main } = useCurrencies();
  const money = (n: number) => fmt(n, main);
  const saved = savingsThisYear(data, new Date()).total;

  // Only the SHA-256 of the code ships in the app, so the code can't be read from it.
  // shortcut: a determined person could patch the app to skip this; fine for a developer unlock.
  const devUnlock = async () => {
    const hash = await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, `familyfin-dev:${devCode.trim().toUpperCase()}`);
    if (hash !== DEV_CODE_HASH) return ask('Wrong code');
    updateSettings({ premium: true, premiumPlan: undefined, devUnlock: DEV_CODE_HASH });
    ask('Premium unlocked', 'Developer access is on for this phone.');
    router.back();
  };
  return (
    <Screen>
      {/* Hero in the app's gradient with a gold diamond. Tapping the diamond 7 times opens the developer code box. */}
      <View style={{ borderRadius: 24, overflow: 'hidden' }}>
        <GradientBg id="prembg" colors={['#141A4A', '#3B2275', '#7A5A12']} />
        <View pointerEvents="none" style={{ position: 'absolute', width: 220, height: 220, borderRadius: 110, backgroundColor: '#FFD97814', top: -90, right: -70 }} />
        <View style={{ padding: 20, alignItems: 'center', gap: 8 }}>
          <Pressable onPress={() => setTaps((n) => n + 1)} accessible={false} style={{ width: 72, height: 72, borderRadius: 36, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            <GradientBg id="premdiamond" colors={['#FFE7A0', '#F5B841', '#D98E04']} />
            <Icon name="diamond" size={34} color="#5A3E00" />
          </Pressable>
          <Text style={{ fontSize: 26, fontWeight: '900', color: '#fff' }}>FamilyFin Premium</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 14, textAlign: 'center' }}>One plan covers your whole family on this phone</Text>
          {settings.premium ? (
            <View style={{ backgroundColor: '#7EE3B533', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 6, flexDirection: 'row', gap: 6, alignItems: 'center' }}>
              <Icon name="checkmark-circle" color="#7EE3B5" size={18} />
              <Text style={{ color: '#7EE3B5', fontWeight: '900' }}>
                Premium is active{settings.premiumPlan ? ` · ${settings.premiumPlan}` : ''}
              </Text>
            </View>
          ) : null}
        </View>
      </View>
      {taps >= 7 && !settings.premium ? (
        <Row>
          <View style={{ flex: 1 }}><Field label="" value={devCode} onChangeText={setDevCode} placeholder="Developer code" autoCapitalize="characters" /></View>
          <Button title="Unlock" variant="secondary" onPress={devUnlock} />
        </Row>
      ) : null}
      {/* Ends developer Premium only; a store purchase (premiumPlan set) is never switched off here. */}
      {taps >= 7 && settings.premium && settings.devUnlock && !settings.premiumPlan ? (
        <Button
          title="Turn off developer Premium"
          variant="secondary"
          icon="close-circle-outline"
          onPress={() => {
            updateSettings({ premium: false, devUnlock: undefined });
            setTaps(0);
            ask('Developer Premium is off', 'This phone is back on the free plan. Your data is unchanged.');
          }}
        />
      ) : null}
      {settings.premium && (settings.premiumPlan === 'yearly' || settings.premiumPlan === 'monthly') ? <Text style={[styles.hint, { textAlign: 'center' }]}>{Platform.OS === 'ios' ? 'Manage or cancel in iPhone Settings → your name → Subscriptions.' : 'Manage or cancel in Google Play → Payments & subscriptions.'}</Text> : null}

      {!settings.premium && saved > 0 ? (
        <View style={{ borderRadius: 20, overflow: 'hidden' }}>
          <GradientBg id="premvalue" colors={['#0B5D3B', '#14915F']} />
          <View style={{ padding: 16, gap: 6 }}>
            <Text style={{ color: '#ffffffcc', fontSize: 13, fontWeight: '700' }}>💰 Value you already got</Text>
            <Text style={{ color: '#fff', fontSize: 15 }}>
              FamilyFin saved you <Text style={{ fontWeight: '900', fontSize: 20, color: '#FFD978' }}>{money(saved)}</Text> this year
            </Text>
            <Text style={{ color: '#fff', fontSize: 15 }}>
              Premium costs <Text style={{ fontWeight: '900' }}>≈ {premiumPrice(settings.currencyCode, 'yearly').label}</Text> a year{premiumPrice(settings.currencyCode, 'yearly').amount < saved ? ', less than it has saved you.' : '.'}
            </Text>
            <Text style={{ color: '#ffffffb3', fontSize: 11 }}>From card rewards, interest-free card days and money left unspent in your budgets.</Text>
          </View>
        </View>
      ) : null}

      {!settings.premium ? (
        <Card style={{ gap: 10 }}>
          <Text style={styles.itemTitle}>Your free plan</Text>
          {[
            ...LIMIT_CATEGORIES.map((c) => ({ key: c.key, label: c.label, used: limitUsage(accounts, c.key), max: FREE_PER_CATEGORY })),
            { key: 'bills', label: 'bills & reminders', used: activeBills(bills), max: FREE_BILLS },
            { key: 'docs', label: 'document reminders', used: activeDocuments(documents, toISODate(new Date())), max: FREE_DOCUMENTS },
          ].map((c) => {
            const full = c.used >= c.max;
            return (
              <View key={c.key} style={{ gap: 4 }}>
                <Row style={{ justifyContent: 'space-between' }}>
                  <Text style={styles.insightText}>{c.label[0].toUpperCase() + c.label.slice(1)}</Text>
                  <Text style={{ fontWeight: '800', color: full ? colors.warning : colors.text }}>
                    {Math.min(c.used, c.max)} of {c.max}{full ? ' · full' : ''}
                  </Text>
                </Row>
                <View style={{ height: 6, borderRadius: 3, backgroundColor: colors.border, overflow: 'hidden' }}>
                  <View style={{ width: `${Math.min(100, (c.used / c.max) * 100)}%`, height: '100%', borderRadius: 3, backgroundColor: full ? colors.warning : colors.success }} />
                </View>
              </View>
            );
          })}
          <Text style={styles.hint}>Accounts, bills and documents you already have keep working. Premium removes the limit for new ones.</Text>
        </Card>
      ) : null}

      <Card>
        {PERKS.map(([icon, title, text]) => (
          <Row key={title} style={{ alignItems: 'flex-start', paddingVertical: 4 }}>
            <Icon name={icon} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={styles.itemTitle}>{title}</Text>
              <Text style={styles.itemSub}>{text}</Text>
            </View>
          </Row>
        ))}
      </Card>

      {!settings.premium ? (
        <PlanPicker onDone={() => router.back()} />
      ) : allowTestUnlock ? (
        <Button title="Turn off Premium (testing)" variant="secondary" onPress={() => updateSettings({ premium: false, premiumPlan: undefined })} />
      ) : null}
    </Screen>
  );
}
