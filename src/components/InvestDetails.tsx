import { Text, View } from 'react-native';
import { DateField } from './DateField';
import { Button, Card, Chip, ChipRow, Field, Icon, Row, styles } from './ui';
import { Pressable } from './Tap';
import { addMonths, diffDays, formatDate, parseDate, toISODate } from '../logic/dates';
import { chitStatus, gainOf, gratuity, growTo, maturityOf, PPF, putInThisYear, SCHEMES } from '../logic/invest';
import { parseNum } from '../logic/money';
import type { Account, InvestKind, Transaction } from '../logic/types';
import { colors } from '../theme';

/** The investment form's own fields, as typed (strings), per account. */
export type Inv = {
  platform: string;
  invested: string;
  ref4: string;
  sub: string;
  openedOn: string;
  forWho: string;
  employeeShare: string;
  employerShare: string;
  chitValue: string;
  chitMonths: string;
  chitPayout: string;
  payoutEvery: string;
  updateEvery: string;
  heldIn: string;
  note: string;
  vests: { date: string; note: string }[];
};

const str = (n?: number) => (n ? String(n) : '');
export const invFrom = (a?: Account): Inv => ({
  platform: a?.platform ?? '',
  invested: str(a?.invested),
  ref4: a?.ref4 ?? '',
  sub: a?.sub ?? '',
  openedOn: a?.openedOn ?? '',
  forWho: a?.forWho ?? '',
  employeeShare: str(a?.employeeShare),
  employerShare: str(a?.employerShare),
  chitValue: str(a?.chitValue),
  chitMonths: str(a?.chitMonths),
  chitPayout: str(a?.chitPayout),
  payoutEvery: str(a?.payoutEvery),
  updateEvery: str(a?.updateEvery ?? (a ? undefined : 3)),
  heldIn: a?.heldIn ?? '',
  note: a?.note ?? '',
  vests: (a?.vests ?? []).map((v) => ({ date: v.date, note: v.note ?? '' })),
});

/** What each investment kind asks for: label for the value field, the monthly list (SIPs etc.), which extras. */
export const KIND_FORM: Record<InvestKind, { value: string; monthly?: string; monthlyHint?: string; gain?: boolean; update?: boolean; india?: boolean }> = {
  mutual_fund: { value: 'Current value', monthly: 'Monthly SIPs', monthlyHint: 'One row per fund or plan. Each is a reminder the day before; mark it done on Actions.', gain: true },
  stocks: { value: 'Current value', gain: true, update: true },
  foreign_stocks: { value: 'Current value', gain: true, update: true },
  bonds: { value: 'Current value', gain: true },
  ppf: { value: 'Balance today', monthly: 'Monthly deposit', monthlyHint: 'A reminder the day before. Deposit by the 5th to earn that month’s interest.', india: true },
  govt_scheme: { value: 'Balance today', monthly: 'Monthly deposit', monthlyHint: 'For Sukanya Samriddhi or Post office RD.', india: true },
  epf: { value: 'Balance (from passbook)', update: true, india: true },
  nps: { value: 'Current value', monthly: 'Monthly contribution', update: true, india: true },
  chit: { value: 'Paid so far', monthly: 'Monthly payment', monthlyHint: 'One row: the chit instalment and its day.', india: true },
  crypto: { value: 'Current value', monthly: 'Monthly buy (optional)', gain: true, update: true },
  other: { value: 'Current value', monthly: 'Monthly payment (optional)', gain: true },
};

const Two = ({ a, b }: { a: React.ReactNode; b: React.ReactNode }) => (
  <Row style={{ alignItems: 'flex-start' }}>
    <View style={{ flex: 1 }}>{a}</View>
    <View style={{ flex: 1 }}>{b}</View>
  </Row>
);
const Result = ({ children }: { children: React.ReactNode }) => (
  <View style={{ backgroundColor: colors.successSoft, borderRadius: 12, padding: 12, gap: 2 }}>
    <Text style={{ color: colors.success, fontWeight: '700', fontSize: 13, lineHeight: 19 }}>{children}</Text>
  </View>
);
const Picks = ({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) => (
  <ChipRow>
    {options.map(([k, l]) => (
      <Chip key={k} label={l} selected={value === k} onPress={() => onChange(k)} />
    ))}
  </ChipRow>
);

/**
 * Investment details by kind (shown under the value field): only what that kind needs.
 * Works out maturity, gain, gratuity and chit progress as you type.
 */
export function InvestDetails({
  kind,
  v,
  set,
  value,
  setValue,
  rate,
  setRate,
  maturityDate,
  setMaturityDate,
  maturityAmount,
  setMaturityAmount,
  monthly,
  accountId,
  txns,
  money,
  main,
}: {
  kind: InvestKind;
  v: Inv;
  set: (patch: Partial<Inv>) => void;
  value: string;
  setValue: (s: string) => void;
  rate: string;
  setRate: (s: string) => void;
  maturityDate: string;
  setMaturityDate: (s: string) => void;
  maturityAmount: string;
  setMaturityAmount: (s: string) => void;
  monthly: number;
  accountId?: string;
  txns: Transaction[];
  money: (n: number) => string;
  main: string;
}) {
  const on = new Date();
  const val = parseNum(value) || 0;
  const f = KIND_FORM[kind];
  const gain = f.gain ? gainOf(val, parseNum(v.invested)) : undefined;
  const putIn = accountId ? putInThisYear(accountId, txns, on) : 0;
  const scheme = kind === 'govt_scheme' ? SCHEMES[v.sub] : undefined;
  const r = parseNum(rate) || (kind === 'ppf' ? PPF.rate : kind === 'epf' ? 8.25 : scheme?.rate ?? 0);
  const matures = maturityOf({ investKind: kind, sub: v.sub, openedOn: v.openedOn || undefined });
  const yearsLeft = matures ? Math.max(0, diffDays(matures, on) / 365) : 0;
  const invested = <Field label="Total invested" value={v.invested} onChangeText={(x) => set({ invested: x })} keyboardType="decimal-pad" placeholder="What you put in" />;
  const rateField = (ph: string) => <Field label="Interest % / year" value={rate} onChangeText={setRate} keyboardType="decimal-pad" placeholder={ph} />;

  return (
    <Card style={{ gap: 10 }}>
      <Text style={styles.itemTitle}>Details</Text>

      {kind === 'mutual_fund' ? <Two a={<Field label="App / platform" value={v.platform} onChangeText={(x) => set({ platform: x })} placeholder="e.g. Groww, Kuvera" />} b={invested} /> : null}

      {kind === 'stocks' ? (
        <>
          <Two a={<Field label="Broker" value={v.platform} onChangeText={(x) => set({ platform: x })} placeholder="e.g. Zerodha" />} b={<Field label="Demat ID (last 4)" value={v.ref4} onChangeText={(x) => set({ ref4: x.slice(0, 4) })} keyboardType="number-pad" maxLength={4} />} />
          {invested}
        </>
      ) : null}

      {kind === 'foreign_stocks' ? (
        <>
          <Field label="Broker / plan" value={v.platform} onChangeText={(x) => set({ platform: x })} placeholder="e.g. Employer plan, Vested, IBKR" />
          <Text style={styles.label}>Shares held in</Text>
          <Picks options={['USD', 'GBP', 'EUR', 'Other'].map((c) => [c, c])} value={v.heldIn} onChange={(x) => set({ heldIn: x })} />
          <Text style={styles.hint}>Enter the value in {main} (what the shares are worth in your money today), so it fits your net worth.</Text>
          {invested}
          <Text style={styles.label}>Vesting dates (RSU / ESOP)</Text>
          {v.vests.map((x, i) => (
            <Row key={i} style={{ alignItems: 'flex-end' }}>
              <View style={{ flex: 1 }}><DateField label={`Vesting ${i + 1}`} value={x.date} onChange={(d) => set({ vests: v.vests.map((y, j) => (j === i ? { ...y, date: d } : y)) })} quick={false} /></View>
              <View style={{ flex: 1 }}><Field label="Shares / note" value={x.note} onChangeText={(n) => set({ vests: v.vests.map((y, j) => (j === i ? { ...y, note: n } : y)) })} placeholder="e.g. 40 shares" /></View>
              <Pressable onPress={() => set({ vests: v.vests.filter((_, j) => j !== i) })} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Remove vesting ${i + 1}`} style={{ paddingBottom: 14 }}>
                <Icon name="close-circle" color={colors.danger} />
              </Pressable>
            </Row>
          ))}
          <Button title="Add a vesting date" variant="secondary" icon="add" onPress={() => set({ vests: [...v.vests, { date: toISODate(addMonths(on, 3)), note: '' }] })} />
        </>
      ) : null}

      {kind === 'bonds' ? (
        <>
          <Two a={invested} b={rateField('e.g. 2.5')} />
          <Text style={styles.label}>Interest paid out</Text>
          <Picks options={[['12', 'Yearly'], ['6', 'Half-yearly'], ['', 'At the end']]} value={v.payoutEvery} onChange={(x) => set({ payoutEvery: x })} />
          <Two a={<DateField label="Bought on" value={v.openedOn} onChange={(d) => set({ openedOn: d })} optional quick={false} />} b={<DateField label="Maturity date" value={maturityDate} onChange={setMaturityDate} optional quick={false} />} />
          <Field label="Amount at maturity (optional)" value={maturityAmount} onChangeText={setMaturityAmount} keyboardType="decimal-pad" />
          {parseNum(v.invested) && r ? <Result>Interest about {money(Math.round((parseNum(v.invested) * r) / 100))} a year{v.payoutEvery ? `, paid every ${v.payoutEvery} months` : ''}</Result> : null}
        </>
      ) : null}

      {kind === 'ppf' ? (
        <>
          <Two a={rateField(String(PPF.rate))} b={<DateField label="Opened on" value={v.openedOn} onChange={(d) => set({ openedOn: d })} optional quick={false} />} />
          {matures ? (
            <Result>
              Matures {formatDate(toISODate(matures))} (15 years) · about {money(growTo(val, monthly * 12, r, yearsLeft))} at {r}%{'\n'}
              Room left this year: {money(Math.max(0, PPF.max - putIn))} of {money(PPF.max)}
            </Result>
          ) : (
            <Text style={styles.hint}>Add the date it was opened to see when it matures.</Text>
          )}
          <Text style={styles.hint}>⏰ Reminds you to put in at least {money(PPF.min)} before 31 March, so the account stays active.</Text>
        </>
      ) : null}

      {kind === 'govt_scheme' ? (
        <>
          <Text style={styles.label}>Scheme</Text>
          <Picks options={Object.entries(SCHEMES).map(([k, s]) => [k, s.label])} value={v.sub} onChange={(x) => set({ sub: x })} />
          <Two a={rateField(scheme ? String(scheme.rate) : 'e.g. 7.7')} b={<DateField label="Opened on" value={v.openedOn} onChange={(d) => set({ openedOn: d })} optional quick={false} />} />
          {v.sub === 'ssy' ? <Field label="For (child)" value={v.forWho} onChangeText={(x) => set({ forWho: x })} placeholder="Daughter’s name" /> : null}
          {scheme && matures ? (
            <Result>
              Matures {formatDate(toISODate(matures))}
              {v.sub === 'ssy' || v.sub === 'rd' || v.sub === 'nsc' || v.sub === 'kvp'
                ? ` · about ${money(v.sub === 'kvp' ? val * 2 : v.sub === 'ssy' ? growTo(growTo(val, monthly * 12, r, Math.max(0, yearsLeft - 6)), 0, r, Math.min(6, yearsLeft)) : growTo(val, monthly * 12, r, yearsLeft))}`
                : ''}
              {v.sub === 'ssy' && v.openedOn ? `\nDeposits until ${formatDate(toISODate(addMonths(parseDate(v.openedOn), 15 * 12)))} · room left this year: ${money(Math.max(0, (scheme.max ?? 0) - putIn))}` : ''}
              {scheme.payEvery ? `\nInterest about ${money(Math.round((val * r) / 100 / (12 / scheme.payEvery)))} every ${scheme.payEvery === 1 ? 'month' : `${scheme.payEvery} months`} – you’ll get a reminder` : ''}
            </Result>
          ) : (
            <Text style={styles.hint}>Pick the scheme and the date it was opened to see when it matures.</Text>
          )}
        </>
      ) : null}

      {kind === 'epf' ? (
        <>
          <Picks options={[['epf', 'EPF / PF'], ['gratuity', 'Gratuity (end-of-service)']]} value={v.sub || 'epf'} onChange={(x) => set({ sub: x })} />
          {v.sub === 'gratuity' ? (
            <>
              <Two a={<Field label="Basic salary a month" value={v.employeeShare} onChangeText={(x) => set({ employeeShare: x })} keyboardType="decimal-pad" />} b={<DateField label="Joined on" value={v.openedOn} onChange={(d) => set({ openedOn: d })} optional quick={false} />} />
              {parseNum(v.employeeShare) && v.openedOn ? (
                <>
                  <Result>End-of-service today: about {money(gratuity(parseNum(v.employeeShare), v.openedOn, on))}{'\n'}21 days’ basic pay a year for the first 5 years, 30 days after (UAE rule)</Result>
                  <Button title="Use this as the value" variant="secondary" onPress={() => setValue(String(gratuity(parseNum(v.employeeShare), v.openedOn, on)))} />
                </>
              ) : null}
            </>
          ) : (
            <>
              <Two a={<Field label="UAN (last 4)" value={v.ref4} onChangeText={(x) => set({ ref4: x.slice(0, 4) })} keyboardType="number-pad" maxLength={4} />} b={rateField('8.25')} />
              <Two a={<Field label="Your share / month" value={v.employeeShare} onChangeText={(x) => set({ employeeShare: x })} keyboardType="decimal-pad" />} b={<Field label="Employer share / month" value={v.employerShare} onChangeText={(x) => set({ employerShare: x })} keyboardType="decimal-pad" />} />
              {parseNum(v.employeeShare) + parseNum(v.employerShare) ? (
                <Result>Grows about {money(parseNum(v.employeeShare) + parseNum(v.employerShare))} a month + {r}% interest a year{'\n'}Taken from salary – not from your bank</Result>
              ) : null}
            </>
          )}
        </>
      ) : null}

      {kind === 'nps' ? (
        <>
          <Picks options={[['tier1', 'Tier 1'], ['tier2', 'Tier 2'], ['pension', 'Other pension']]} value={v.sub || 'tier1'} onChange={(x) => set({ sub: x })} />
          <Field label={v.sub === 'pension' ? 'Pension plan / provider' : 'PRAN (last 4)'} value={v.sub === 'pension' ? v.platform : v.ref4} onChangeText={(x) => set(v.sub === 'pension' ? { platform: x } : { ref4: x.slice(0, 4) })} />
          <Result>
            {(v.sub || 'tier1') === 'tier1' ? 'Tier 1 is locked until age 60 – not counted as money you can use.\n' : ''}Put in this year (Apr–Mar): {money(putIn)}
          </Result>
        </>
      ) : null}

      {kind === 'chit' ? (
        <>
          <Field label="Chit company" value={v.platform} onChangeText={(x) => set({ platform: x })} placeholder="e.g. Shriram, KSFE" />
          <Two a={<Field label="Chit value" value={v.chitValue} onChangeText={(x) => set({ chitValue: x })} keyboardType="decimal-pad" />} b={<Field label="Months" value={v.chitMonths} onChangeText={(x) => set({ chitMonths: x })} keyboardType="number-pad" />} />
          <Two a={<DateField label="Started" value={v.openedOn} onChange={(d) => set({ openedOn: d })} optional quick={false} />} b={<Field label="Payout received" value={v.chitPayout} onChangeText={(x) => set({ chitPayout: x })} keyboardType="decimal-pad" placeholder="Not yet" />} />
          {monthly && parseNum(v.chitMonths)
            ? (() => {
                const c = chitStatus({ chitMonths: parseNum(v.chitMonths), openedOn: v.openedOn || undefined }, monthly, parseNum(v.chitPayout) ? Math.abs(val) : val);
                return parseNum(v.chitPayout) ? (
                  <Result>Payout taken: {money(parseNum(v.chitPayout))}. The value above is what’s still to pay, so it counts as money you owe.</Result>
                ) : (
                  <Result>{c.done} of {c.months} paid · {money(c.left)} still to pay{c.ends ? ` · ends ${formatDate(toISODate(c.ends))}` : ''}</Result>
                );
              })()
            : <Text style={styles.hint}>Add the monthly payment below and the number of months to see your progress.</Text>}
        </>
      ) : null}

      {kind === 'crypto' ? <Two a={<Field label="Exchange" value={v.platform} onChangeText={(x) => set({ platform: x })} placeholder="e.g. Binance" />} b={invested} /> : null}

      {kind === 'other' ? (
        <>
          <Text style={styles.label}>What is it?</Text>
          <Picks options={[['business', 'Business / partnership'], ['lent', 'Lent at interest'], ['p2p', 'P2P lending'], ['other', 'Something else']]} value={v.sub || 'other'} onChange={(x) => set({ sub: x })} />
          <Two a={invested} b={rateField('Optional')} />
          <Two a={<DateField label="Maturity / end date" value={maturityDate} onChange={setMaturityDate} optional quick={false} />} b={<Field label="Expected at the end" value={maturityAmount} onChangeText={setMaturityAmount} keyboardType="decimal-pad" placeholder="Optional" />} />
          <Field label="Note" value={v.note} onChangeText={(x) => set({ note: x })} placeholder="Who to contact, where the papers are" />
        </>
      ) : null}

      {gain ? (
        <Row style={{ gap: 8 }}>
          <View style={{ flex: 1, backgroundColor: gain.gain >= 0 ? colors.successSoft : colors.dangerSoft, borderRadius: 10, padding: 10 }}>
            <Text style={styles.hint}>{gain.gain >= 0 ? 'Gain' : 'Loss'}</Text>
            <Text style={{ fontWeight: '800', color: gain.gain >= 0 ? colors.success : colors.danger }}>{gain.gain >= 0 ? '+' : '−'}{money(Math.abs(gain.gain))}</Text>
          </View>
          <View style={{ flex: 1, backgroundColor: gain.gain >= 0 ? colors.successSoft : colors.dangerSoft, borderRadius: 10, padding: 10 }}>
            <Text style={styles.hint}>Return</Text>
            <Text style={{ fontWeight: '800', color: gain.gain >= 0 ? colors.success : colors.danger }}>{gain.pct >= 0 ? '+' : ''}{gain.pct}%</Text>
          </View>
        </Row>
      ) : null}

      {f.update ? (
        <>
          <Text style={styles.label}>Remind me to update the value</Text>
          <Picks options={[['1', 'Monthly'], ['3', 'Every 3 months'], ['', 'Never']]} value={v.updateEvery} onChange={(x) => set({ updateEvery: x })} />
        </>
      ) : null}
    </Card>
  );
}
