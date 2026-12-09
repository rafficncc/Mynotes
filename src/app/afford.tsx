import { CurrencySwitch } from '../components/CurrencyBits';
import { parseNum } from '../logic/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { GradientBg } from '../components/GradientBg';
import { premiumOnly } from '../components/PremiumGate';
import { toast } from '../components/Toast';
import { Button, Card, Field, Icon, Row, Screen, styles } from '../components/ui';
import { affordability, type Affordability } from '../logic/coach';
import { addMonths, toISODate } from '../logic/dates';
import { useAppData, useCurrencies, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

const TONE: Record<Affordability['verdict'], string[]> = { yes: ['#0B5D3B', '#14915F'], wait: ['#6B4A07', '#B9860F'], no: ['#7A1F33', '#C2414F'] };

/** "Can I afford it?": answers from the family's real money, without touching the emergency fund. */
function Afford() {
  const data = useAppData();
  const addGoal = useStore((s) => s.addGoal);
  const { money } = useMoney();
  const [item, setItem] = useState('');
  const [price, setPrice] = useState('');
  const { view } = useCurrencies();
  // Checked against the side being viewed; switching currency clears the verdict
  const [checked, setChecked] = useState<string | null>(null);
  const p = parseNum(price) || 0;
  const result: Affordability | null = checked === view && p > 0 ? affordability(data, p) : null;
  const name = item.trim() || 'it';
  const ready = result?.months ? addMonths(new Date(), result.months, 1).toLocaleDateString('en', { month: 'short', year: 'numeric' }) : '';

  const check = () => setChecked(view);
  const makeGoal = () => {
    addGoal({ name: item.trim() || 'Big purchase', target: p, saved: 0, deadline: result?.months ? toISODate(addMonths(new Date(), result.months, 1)) : undefined });
    toast(`Goal “${item.trim() || 'Big purchase'}” created`);
    router.push('/goals');
  };

  return (
    <Screen>
      <CurrencySwitch />
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="affordbg" />
        <View pointerEvents="none" style={{ position: 'absolute', width: 200, height: 200, borderRadius: 100, backgroundColor: '#ffffff10', top: -80, right: -60 }} />
        <View style={{ padding: 16, gap: 6 }}>
          <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900' }}>Can I afford it? 🤔</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Checks your cash and bank, the bills still due this cycle and a month’s cushion. Your emergency fund is never counted.</Text>
        </View>
      </View>

      <Card style={{ gap: 10 }}>
        <Field label="What do you want to buy?" value={item} onChangeText={setItem} placeholder="e.g. New phone, sofa, holiday" />
        <Field label="Price" value={price} onChangeText={(v) => { setPrice(v); setChecked(null); }} keyboardType="decimal-pad" placeholder="0" />
        <Button title="Check" icon="sparkles-outline" onPress={check} />
      </Card>

      {result ? (
        <>
          <View style={{ borderRadius: 20, overflow: 'hidden' }}>
            <GradientBg id={`verdict-${result.verdict}`} colors={TONE[result.verdict]} />
            <View style={{ padding: 18, gap: 6, alignItems: 'center' }}>
              <Text style={{ fontSize: 44 }}>{result.verdict === 'yes' ? '🎉' : result.verdict === 'wait' ? '⏳' : '🛑'}</Text>
              <Text style={{ color: '#fff', fontSize: 22, fontWeight: '900', textAlign: 'center' }}>
                {result.verdict === 'yes' ? `Yes, you can buy ${name}` : result.verdict === 'wait' ? `Not yet, in ${result.months} month${result.months === 1 ? '' : 's'}` : 'Not right now'}
              </Text>
              <Text style={{ color: '#ffffffd9', fontSize: 14, textAlign: 'center' }}>
                {result.verdict === 'yes'
                  ? `You’d still have ${money(result.free - p)} free after paying ${money(p)}.`
                  : result.verdict === 'wait'
                    ? `Put aside ${money(result.surplus)} a month and it’s yours by ${ready}.`
                    : 'Your spending is about the same as your income, so there’s nothing left over to save. Look at Insights for ways to free up money first.'}
              </Text>
            </View>
          </View>

          <Card style={{ gap: 8 }}>
            <Text style={styles.itemTitle}>How we worked it out</Text>
            {(
              [
                ['wallet-outline', 'Cash, bank and wallets', result.liquid, colors.text],
                ['receipt-outline', 'On hold for bills, EMIs, cards and SIPs', -result.upcoming, colors.danger],
                ['shield-outline', 'One month of spending kept in hand', -result.cushion, colors.danger],
              ] as const
            ).map(([icon, label, v, c]) => (
              <Row key={label}>
                <Icon name={icon} size={18} color={colors.muted} />
                <Text style={[styles.insightText, { flex: 1 }]}>{label}</Text>
                <Text style={{ color: c, fontWeight: '700' }}>{v < 0 ? '−' : ''}{money(Math.abs(v))}</Text>
              </Row>
            ))}
            <View style={{ height: 1, backgroundColor: colors.border }} />
            <Row>
              <Icon name="checkmark-circle" size={18} color={result.free > 0 ? colors.success : colors.danger} />
              <Text style={[styles.itemTitle, { flex: 1 }]}>Free to spend today</Text>
              <Text style={{ color: result.free > 0 ? colors.success : colors.danger, fontWeight: '900', fontSize: 16 }}>{money(result.free)}</Text>
            </Row>
            <Text style={styles.hint}>You usually have {money(result.surplus)} left over each month.</Text>
          </Card>

          {result.verdict !== 'yes' && result.goalsDelayed.length ? (
            <Card style={{ backgroundColor: colors.warningSoft, gap: 4 }}>
              <Text style={[styles.itemTitle, { color: colors.warning }]}>Heads-up</Text>
              <Text style={styles.insightText}>Saving for this would slow down: {result.goalsDelayed.join(', ')}.</Text>
            </Card>
          ) : null}

          {result.verdict === 'wait' ? <Button title={`Make “${item.trim() || 'Big purchase'}” a savings goal`} icon="flag-outline" onPress={makeGoal} /> : null}
          {result.verdict === 'yes' ? <Button title="Record the purchase" variant="secondary" icon="add" onPress={() => router.push(`/add?type=expense&amount=${p}&merchant=${encodeURIComponent(item.trim())}`)} /> : null}
        </>
      ) : null}
    </Screen>
  );
}

export default premiumOnly(Afford, 'Can I afford it?', 'Type what you want to buy and see, from your real money, if you can buy it now or how many months to save.');
