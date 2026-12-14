import { router } from 'expo-router';
import type { ComponentType } from 'react';
import { Text, View } from 'react-native';
import { GradientBg } from './GradientBg';
import { FREE_BILLS, FREE_DOCUMENTS, FREE_MONTHLY, countUse, usesLeft, type UseKind } from '../logic/premium';
import { savingsThisYear } from '../logic/savings';
import { useCurrencies, useMainData } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { ask } from './Dialog';
import { Button, Card, Icon, Screen, styles } from './ui';

const GOLD_GRADIENT = ['#FFE7A0', '#F5B841', '#D98E04'];

/** Small gold "PREMIUM" pill with a diamond, shown next to paid features. */
export function PremiumBadge({ id = 'pbadge' }: { id?: string }) {
  return (
    <View accessibilityLabel="Premium" style={{ flexDirection: 'row', alignItems: 'center', gap: 3, borderRadius: 999, overflow: 'hidden', paddingHorizontal: 7, paddingVertical: 2 }}>
      <GradientBg id={id} colors={GOLD_GRADIENT} />
      <Icon name="diamond" size={10} color="#5A3E00" />
      <Text style={{ color: '#5A3E00', fontSize: 9, fontWeight: '900', letterSpacing: 0.8 }}>PREMIUM</Text>
    </View>
  );
}

/** Wraps a screen so free users see what it offers and how to unlock it. */
/** `sample`: a button that shows what the feature makes (e.g. a sample family file) before buying. */
export function premiumOnly<P extends object>(Screen_: ComponentType<P>, title: string, text: string, sample?: { label: string; open: (money: (n: number) => string) => void }) {
  return function PremiumOnly(props: P) {
    const premium = useStore((s) => s.settings.premium);
    const data = useMainData();
    const { fmt, main } = useCurrencies();
  const money = (n: number) => fmt(n, main);
    if (premium) return <Screen_ {...props} />;
    const saved = savingsThisYear(data, new Date()).total;
    return (
      <Screen>
        <Card style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}>
          <View accessibilityLabel="Premium feature" style={{ width: 76, height: 76, borderRadius: 38, overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
            <GradientBg id="gatebadge" colors={GOLD_GRADIENT} />
            <Icon name="diamond" size={36} color="#5A3E00" />
          </View>
          <PremiumBadge />
          <Text style={[styles.sectionTitle, { textAlign: 'center' }]}>{title}</Text>
          <Text style={[styles.itemSub, { textAlign: 'center' }]}>{text}</Text>
          {saved > 0 ? (
            <Text style={{ color: colors.success, fontWeight: '800', textAlign: 'center' }}>💰 FamilyFin has saved you {money(saved)} this year</Text>
          ) : null}
          <Text style={[styles.hint, { textAlign: 'center' }]}>Part of FamilyFin Premium. Try it free for 7 days with the yearly plan.</Text>
        </Card>
        {sample ? <Button title={sample.label} variant="secondary" icon="document-text-outline" onPress={() => sample.open(money)} /> : null}
        <Button title="See Premium" icon="diamond-outline" onPress={() => router.push('/premium')} />
        <Button title="Not now" variant="secondary" onPress={() => router.back()} />
      </Screen>
    );
  };
}

/**
 * Uses one free scan or voice entry this month. Returns false (and offers Premium) when none are left.
 * Premium users always get true.
 */
export function takeFreeUse(kind: UseKind): boolean {
  const { settings, updateSettings } = useStore.getState();
  if (settings.premium) return true;
  const now = new Date();
  if (usesLeft(settings.usage, kind, now) <= 0) {
    ask(`You've used your ${FREE_MONTHLY} free ${kind === 'scans' ? 'bill scans' : 'voice entries'} this month`, kind === 'voice' ? 'Get Premium for unlimited voice, or type it instead – typing is always free. Free uses come back next month.' : 'Get Premium for unlimited use, or add this one by hand. Free uses come back next month.', [
      { text: 'Not now', style: 'cancel' },
      { text: 'See Premium', onPress: () => router.push('/premium') },
    ]);
    return false;
  }
  updateSettings({ usage: countUse(settings.usage, kind, now) });
  return true;
}

/** "3 of 10 free scans left this month" line for free users. */
/** Free plan limit on bills or documents: explain, keep what's there, offer Premium. */
export function freeLimitReached(what: 'bills' | 'documents') {
  const label = what === 'bills' ? 'bills & reminders' : 'document reminders';
  const n = what === 'bills' ? FREE_BILLS : FREE_DOCUMENTS;
  ask(`Free plan: ${n} ${label}`, `The free plan includes ${n} ${label} at a time. Your existing ones keep reminding you. Premium tracks unlimited bills and documents.`, [
    { text: 'Not now', style: 'cancel' },
    { text: 'See Premium', onPress: () => router.push('/premium') },
  ]);
}

/** "3 of 5 free bills & reminders" under the Add button (free plan only). */
export function FreeSlotsUsed({ used, max, label }: { used: number; max: number; label: string }) {
  const full = used >= max;
  return (
    <Text style={[styles.hint, { textAlign: 'center', color: full ? colors.warning : colors.muted }]}>
      <Icon name="diamond-outline" size={12} color={colors.accent} /> {Math.min(used, max)} of {max} free {label}
      {full ? ' · Premium for more' : ''}
    </Text>
  );
}

export function FreeUsesLeft({ kind }: { kind: UseKind }) {
  const settings = useStore((s) => s.settings);
  if (settings.premium) return null;
  const left = usesLeft(settings.usage, kind, new Date());
  return (
    <Text style={[styles.hint, { textAlign: 'center', color: left ? colors.muted : colors.danger }]}>
      <Icon name="diamond-outline" size={12} color={colors.accent} /> {left} of {FREE_MONTHLY} free {kind === 'scans' ? 'scans' : 'voice entries'} left this month{kind === 'voice' ? ' · typing is free' : ''}
    </Text>
  );
}
