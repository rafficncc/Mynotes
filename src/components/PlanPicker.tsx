import Constants from 'expo-constants';
import { useEffect, useState } from 'react';
import { addDays, toISODate } from '../logic/dates';
import { Text, View } from 'react-native';
import { Pressable } from './Tap';
import { premiumPrice } from '../logic/region';
import { buyPremium, ownedPlan, storePrices, type Plan, type StorePrices } from '../services/purchases';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { ask } from './Dialog';
import { Button, Icon, Row, styles } from './ui';

const allowTestUnlock = Constants.expoConfig?.extra?.allowTestUnlock !== false;

const PLANS: { plan: Plan; title: string; per: string; note: (trial: boolean) => string }[] = [
  { plan: 'monthly', title: 'Monthly', per: '/ month', note: () => 'Cancel any time.' },
  { plan: 'yearly', title: 'Yearly', per: '/ year', note: (trial) => (trial ? '7 days free, then yearly. Cancel any time.' : 'Cancel any time.') },
  { plan: 'lifetime', title: 'Lifetime', per: 'once', note: () => 'Pay once, yours forever.' },
];

/** Monthly / yearly / lifetime choice with buy and restore. Used on the Premium screen and in first-time setup. */
export function PlanPicker({ onDone }: { onDone: () => void }) {
  const currencyCode = useStore((s) => s.settings.currencyCode);
  const updateSettings = useStore((s) => s.updateSettings);
  const [prices, setPrices] = useState<StorePrices | null>(null);
  const [plan, setPlan] = useState<Plan>('yearly');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    storePrices().then(setPrices);
  }, []);

  // Google Play's price in the buyer's own currency; an estimate only where the store isn't available.
  const label = (p: Plan) => prices?.[p] ?? (prices ? 'Coming soon' : `≈ ${premiumPrice(currencyCode, p).label}`);

  const unlock = (p: Plan) => {
    updateSettings({ premium: true, premiumPlan: p });
    onDone();
  };

  const buy = async () => {
    if (prices && !prices[plan]) return ask('This plan isn’t available yet', 'This plan isn’t on sale in your country yet. Please choose another plan or try again later.');
    setBusy(true);
    const result = await buyPremium(plan);
    setBusy(false);
    if (result === 'purchased') {
      // Yearly with Play's free trial: remember when it ends, for the reminder 2 days before.
      if (plan === 'yearly' && prices?.trial) updateSettings({ trialEndsAt: toISODate(addDays(new Date(), 7)) });
      unlock(plan);
      return ask('Thank you!', 'Premium is now active on this phone.');
    }
    if (result === 'cancelled') return;
    if (result === 'unavailable') {
      // Store billing only works in builds installed from Google Play / TestFlight.
      return ask(
        'Store payment not available here',
        'Purchases work in the app installed from Google Play or TestFlight.' + (allowTestUnlock ? ' For testing, you can unlock Premium on this phone.' : ''),
        allowTestUnlock ? [{ text: 'Cancel', style: 'cancel' }, { text: 'Unlock for testing', onPress: () => unlock(plan) }] : undefined,
      );
    }
    ask('Purchase failed', /query the product/i.test(result) ? 'Google Play couldn’t find this plan. Please try again later.' : result);
  };

  const restore = async () => {
    setBusy(true);
    const owned = await ownedPlan();
    setBusy(false);
    if (owned && owned !== 'none') return unlock(owned);
    ask(owned === null ? 'Store not available' : 'No purchase found', owned === null ? 'Open the app installed from Google Play or the App Store to restore.' : 'This store account has no active Premium plan.');
  };

  return (
    <View style={{ gap: 10 }}>
      {PLANS.map(({ plan: p, title, per, note }) => {
        const on = plan === p;
        return (
          <Pressable
            key={p}
            onPress={() => setPlan(p)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={{ backgroundColor: colors.card, borderRadius: 16, padding: 14, borderWidth: 2, borderColor: on ? '#D98E04' : colors.border }}
          >
            <Row>
              <Icon name={on ? 'radio-button-on' : 'radio-button-off'} color={on ? '#D98E04' : colors.muted} />
              <View style={{ flex: 1 }}>
                <Row style={{ gap: 6 }}>
                  <Text style={styles.itemTitle}>{title}</Text>
                  {p === 'yearly' ? (
                    <View style={{ backgroundColor: '#F5B841', borderRadius: 999, paddingHorizontal: 8, paddingVertical: 1 }}>
                      <Text style={{ color: '#5A3E00', fontSize: 10, fontWeight: '900' }}>BEST VALUE</Text>
                    </View>
                  ) : null}
                </Row>
                <Text style={styles.hint}>{note(!!prices?.trial)}</Text>
              </View>
              <View style={{ alignItems: 'flex-end' }}>
                <Text style={{ fontSize: 18, fontWeight: '900', color: colors.text }}>{label(p)}</Text>
                <Text style={styles.hint}>{per}</Text>
              </View>
            </Row>
          </Pressable>
        );
      })}
      {!prices ? <Text style={[styles.hint, { textAlign: 'center' }]}>≈ estimate. Google Play shows the exact price in your currency before you pay.</Text> : null}
      <Button
        title={busy ? 'Please wait…' : plan === 'yearly' && prices?.trial ? 'Start 7-day free trial' : `Get ${plan} Premium`}
        icon="diamond-outline"
        disabled={busy}
        onPress={buy}
      />
      <Button title="Restore purchase" variant="secondary" icon="refresh-outline" disabled={busy} onPress={restore} />
    </View>
  );
}
