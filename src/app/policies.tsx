import { parseNum } from '../logic/money';
import { AddPersonChip } from '../components/AddPerson';
import { premiumOnly } from '../components/PremiumGate';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { DateField } from '../components/DateField';
import { ask } from '../components/Dialog';
import { Button, Card, Chip, ChipRow, Empty, Field, HeaderAdd, ListItem, Row, Screen, Stat, SectionTitle, styles } from '../components/ui';
import { formatDate, toISODate } from '../logic/dates';
import { FREQUENCY_LABEL, nextBillDate } from '../logic/recurring';
import { policyBills } from '../logic/trackers';
import type { Frequency, InsurancePolicy, PolicyType } from '../logic/types';
import { useAppData, useCurrencies, useMoney } from '../store/hooks';
import { CurrencyPick, CurrencySwitch } from '../components/CurrencyBits';
import { storeCur } from '../logic/currencyView';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

const TYPES: { key: PolicyType; label: string; icon: string }[] = [
  { key: 'health', label: 'Health', icon: 'medkit-outline' },
  { key: 'term', label: 'Term life', icon: 'shield-checkmark-outline' },
  { key: 'life', label: 'Life / endowment', icon: 'heart-outline' },
  { key: 'vehicle', label: 'Vehicle', icon: 'car-outline' },
  { key: 'home', label: 'Home', icon: 'home-outline' },
  { key: 'travel', label: 'Travel', icon: 'airplane-outline' },
  { key: 'other', label: 'Other', icon: 'document-outline' },
];
const FREQS: Frequency[] = ['monthly', 'quarterly', 'half_yearly', 'yearly', 'once'];

function Policies() {
  const data = useAppData();
  const { saveItem, deleteItem } = useStore();
  const { money } = useMoney();
  const cx = useCurrencies();
  const blank = { cur: cx.view, type: 'health' as PolicyType, name: '', insurer: '', policyNo: '', memberId: '', sumAssured: '', premium: '', frequency: 'yearly' as Frequency, nextDue: toISODate(new Date()), remindDaysBefore: 15, renewalDate: '', premiumsUntil: '', nominee: '' };
  const formOf = (p: InsurancePolicy) => ({ cur: cx.of(p), type: p.type, name: p.name, insurer: p.insurer ?? '', policyNo: p.policyNo ?? '', memberId: p.memberId ?? '', sumAssured: p.sumAssured ? String(p.sumAssured) : '', premium: String(p.premium), frequency: p.frequency, nextDue: p.nextDue, remindDaysBefore: p.remindDaysBefore, renewalDate: p.renewalDate ?? '', premiumsUntil: p.premiumsUntil ?? '', nominee: p.nominee ?? '' });
  // Opened from a policy's own page (Edit): straight into its form, and back there when done
  const { edit: editParam } = useLocalSearchParams<{ edit?: string }>();
  const start = data.policies.find((p) => p.id === editParam);
  const [f, setF] = useState(start ? formOf(start) : blank);
  const [editing, setEditing] = useState<string | null>(start?.id ?? null);
  const [adding, setAdding] = useState(false);
  const formOpen = adding || !!editing;
  const close = () => {
    if (start) return router.back();
    setEditing(null);
    setAdding(false);
    setF(blank);
  };
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ headerRight: formOpen ? undefined : () => <HeaderAdd label="Add a policy" onPress={() => setAdding(true)} /> }), [navigation, formOpen]);
  const set = (patch: Partial<typeof blank>) => setF((x) => ({ ...x, ...patch }));

  const save = () => {
    // 0 = no premium to pay (employer cover, already fully paid)
    const premium = parseNum(f.premium) || 0;
    if (!f.name.trim()) return ask('Enter the policy name');
    if (premium < 0) return ask('The premium can’t be negative');
    const old = data.policies.find((p) => p.id === editing);
    saveItem('policies', {
      id: editing ?? undefined,
      currency: storeCur(f.cur, cx.settings),
      type: f.type,
      name: f.name.trim(),
      insurer: f.insurer.trim() || undefined,
      policyNo: f.policyNo.trim() || undefined,
      memberId: f.memberId || undefined,
      sumAssured: parseNum(f.sumAssured) || undefined,
      premium,
      frequency: f.frequency,
      nextDue: f.nextDue,
      remindDaysBefore: f.remindDaysBefore,
      renewalDate: f.renewalDate || undefined,
      premiumsUntil: premium > 0 ? f.premiumsUntil || undefined : undefined,
      nominee: f.nominee.trim() || undefined,
      lastPaid: old?.nextDue === f.nextDue ? old?.lastPaid : undefined,
    });
    close();
  };

  const paying = (p: InsurancePolicy) => !!policyBills([p]).length && !!nextBillDate(policyBills([p])[0], new Date());
  const yearly = data.policies.filter(paying).reduce((s, p) => s + p.premium * ({ monthly: 12, bimonthly: 6, quarterly: 4, half_yearly: 2, yearly: 1, once: 0 } as const)[p.frequency], 0);
  const cover = data.policies.reduce((s, p) => s + (p.sumAssured ?? 0), 0);

  if (formOpen) {
    return (
      <Screen>
        <SectionTitle title={editing ? 'Edit policy' : 'Add a policy'} />
        <Card>
          <ChipRow>
            {TYPES.map((t) => (
              <Chip key={t.key} label={t.label} icon={t.icon} selected={f.type === t.key} onPress={() => set({ type: t.key })} />
            ))}
          </ChipRow>
          <Field label="Policy name" value={f.name} onChangeText={(v) => set({ name: v })} placeholder="e.g. Family floater health" />
          <CurrencyPick label="Where is this policy?" value={f.cur} onChange={(c) => set({ cur: c })} />
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Insurer" value={f.insurer} onChangeText={(v) => set({ insurer: v })} placeholder="Company" /></View>
            <View style={{ flex: 1 }}><Field label="Policy no." value={f.policyNo} onChangeText={(v) => set({ policyNo: v })} /></View>
          </Row>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Premium" value={f.premium} onChangeText={(v) => set({ premium: v })} keyboardType="decimal-pad" placeholder="0 if none" /></View>
            <View style={{ flex: 1 }}><Field label="Sum assured" value={f.sumAssured} onChangeText={(v) => set({ sumAssured: v })} keyboardType="decimal-pad" /></View>
          </Row>
          <ChipRow>
            {FREQS.map((x) => (
              <Chip key={x} label={FREQUENCY_LABEL[x]} selected={f.frequency === x} onPress={() => set({ frequency: x })} />
            ))}
          </ChipRow>
          <DateField label="Next premium due" value={f.nextDue} onChange={(v) => set({ nextDue: v })} quick={false} />
          {(parseNum(f.premium) || 0) > 0 ? (
            <DateField label="Premiums paid until (optional)" value={f.premiumsUntil} onChange={(v) => set({ premiumsUntil: v })} optional quick={false} hint="Limited-pay policy (e.g. pay 5 years, covered 30): the last premium date. Reminders stop after it." />
          ) : (
            <Text style={styles.hint}>No premium: no reminders. Cover, nominee and end date are still kept.</Text>
          )}
          <DateField label="Cover until / renewal date (optional)" value={f.renewalDate} onChange={(v) => set({ renewalDate: v })} optional quick={false} />
          <Text style={styles.label}>Remind me</Text>
          <ChipRow>
            {[3, 7, 15, 30].map((d) => (
              <Chip key={d} label={`${d} days before`} selected={f.remindDaysBefore === d} onPress={() => set({ remindDaysBefore: d })} />
            ))}
          </ChipRow>
          <Text style={styles.label}>Insured person</Text>
          <ChipRow>
            <Chip label="Whole family" selected={!f.memberId} onPress={() => set({ memberId: '' })} />
            {data.members.map((m) => (
              <Chip key={m.id} label={m.name} selected={f.memberId === m.id} onPress={() => set({ memberId: m.id })} />
            ))}
            <AddPersonChip onAdded={(id) => set({ memberId: id })} />
          </ChipRow>
          <Field label="Nominee" value={f.nominee} onChangeText={(v) => set({ nominee: v })} placeholder="Name and relation" />
          <Button title={editing ? 'Save policy' : 'Add policy'} icon="checkmark" onPress={save} />
          {editing ? (
            <Button
              title="Delete policy"
              variant="danger"
              icon="trash-outline"
              onPress={() =>
                ask('Delete this policy?', undefined, [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Delete', style: 'destructive', onPress: () => { deleteItem('policies', editing); if (start) router.dismiss(2); else close(); } },
                ])
              }
            />
          ) : null}
          {editing ? <Text style={[styles.hint, { color: colors.muted }]}>Tip: the nominee also appears in the Money vault.</Text> : null}
          <Button title="Cancel" variant="secondary" onPress={close} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <CurrencySwitch />
      <Card gradient>
        <Row>
          <Stat light label="Policies" value={`${data.policies.length}`} />
          <Stat light label="Premiums a year" value={money(yearly)} color={colors.warning} />
          <Stat light label="Total cover" value={money(cover)} color={colors.success} />
        </Row>
        <Text style={{ color: '#ffffffb3', fontSize: 12 }}>Premium reminders appear on the Actions tab.</Text>
      </Card>
      {data.policies.length === 0 ? <Empty icon="shield-checkmark-outline" title="No policies yet" text="Add health, term, vehicle and other policies to never miss a premium." /> : null}
      {data.policies.map((p) => {
        const bill = policyBills([p])[0];
        const due = bill ? nextBillDate(bill, new Date()) : null;
        const covered = p.renewalDate ? `covered till ${formatDate(p.renewalDate)}` : null;
        const status = [!bill ? 'No premium to pay' : due ? (p.premiumsUntil ? `Last premium ${formatDate(p.premiumsUntil)}` : null) : '✓ Premiums fully paid', covered].filter(Boolean).join(' · ');
        const member = data.members.find((m) => m.id === p.memberId)?.name;
        return (
          <Card key={p.id} style={{ padding: 12 }}>
            <ListItem
              icon={TYPES.find((t) => t.key === p.type)!.icon}
              title={`${p.name}${member ? ` · ${member}` : ''}`}
              subtitle={[p.insurer, p.policyNo, p.sumAssured ? `cover ${money(p.sumAssured)}` : null, p.nominee ? `nominee ${p.nominee}` : null, due ? `next premium ${formatDate(toISODate(due))}` : null].filter(Boolean).join(' · ')}
              right={due ? money(p.premium) : undefined}
              rightSub={due ? FREQUENCY_LABEL[p.frequency] : undefined}
              onPress={() => router.push(`/policy?id=${p.id}`)}
            />
            {status ? <Text style={[styles.hint, { color: due ? colors.muted : colors.success, fontWeight: '700' }]}>{status}</Text> : null}
            {due ? (
              <ChipRow>
                <Chip label="Pay premium" icon="wallet-outline" onPress={() => router.push(`/add?type=expense&policyId=${p.id}`)} />
              </ChipRow>
            ) : null}
          </Card>
        );
      })}

      <Button title="Add a policy" icon="add" onPress={() => setAdding(true)} />
    </Screen>
  );
}

export default premiumOnly(Policies, 'Insurance policies', 'Premiums, cover, nominees and renewal reminders in one place.');
