import { CurrencySwitch } from '../components/CurrencyBits';
import { premiumOnly } from '../components/PremiumGate';
import { router } from 'expo-router';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Row, Screen, SectionTitle, styles } from '../components/ui';
import { canPayFrom } from '../logic/balances';
import { buildImport, guessMapping, parseCsv, type Field, type Mapping, type Sign } from '../logic/csvImport';
import { formatDate } from '../logic/dates';
import { pickTextFile } from '../services/files';
import { placeLabel } from '../logic/currencyView';
import { useAppData, useCurrencies, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

const FIELDS: [Field, string][] = [
  ['date', 'Date'],
  ['amount', 'Amount'],
  ['debit', 'Money out (debit)'],
  ['credit', 'Money in (credit)'],
  ['description', 'Shop / description'],
  ['category', 'Category'],
  ['type', 'Income or expense'],
  ['note', 'Note'],
  ['currency', 'Currency'],
];

/** Import transactions from a CSV exported by a bank or another money app. */
function Import() {
  const data = useAppData();
  const { money } = useMoney();
  const addTransactions = useStore((s) => s.addTransactions);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping>({});
  const [editing, setEditing] = useState<Field | null>(null);
  const accounts = data.accounts.filter((a) => !a.archived && (canPayFrom(a) || a.type === 'credit_card'));
  const { two, main, home, view, setView } = useCurrencies();
  const [picked, setAccountId] = useState('');
  // Follows the AED/INR switch: a pick from the other side falls back to this side's bank
  const accountId = accounts.find((a) => a.id === picked)?.id ?? accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? '';
  const [sign, setSign] = useState<Sign>('minus_is_expense');

  const open = async () => {
    try {
      const text = await pickTextFile();
      if (!text) return;
      const all = parseCsv(text);
      if (all.length < 2) return ask('Nothing to import', 'This file has no rows. Pick a CSV file with a header row.');
      setRows(all);
      setMap(guessMapping(all[0]));
    } catch {
      ask('Could not read the file', 'Please pick a CSV file.');
    }
  };

  const header = rows?.[0] ?? [];
  const body = rows?.slice(1) ?? [];
  const result = rows && accountId ? buildImport(body, map, { accountId, sign, categories: data.categories, existing: data.transactions, currency: view }) : null;
  // The sign choice only matters for a single amount column without an income/expense column.
  const needsSign = map.amount !== undefined && map.type === undefined && map.debit === undefined && map.credit === undefined;
  const ready = map.date !== undefined && (map.amount !== undefined || map.debit !== undefined || map.credit !== undefined);

  const save = () => {
    if (!result?.txns.length) return;
    addTransactions(result.txns);
    toast(`Imported ${result.txns.length} transaction${result.txns.length === 1 ? '' : 's'}`);
    router.back();
  };

  return (
    <Screen>
      <CurrencySwitch />
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="importbg" />
        <View style={{ padding: 16, gap: 6 }}>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>Import from CSV 📥</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Bring your history from a bank statement or another money app. Export it as CSV there, then pick the file here. Rows already in FamilyFin are skipped.</Text>
        </View>
      </View>

      <Button title={rows ? 'Pick another file' : 'Pick a CSV file'} icon="document-outline" variant={rows ? 'secondary' : 'primary'} onPress={open} />

      {rows ? (
        <>
          <SectionTitle title="Columns" />
          <Card style={{ gap: 8 }}>
            <Text style={styles.hint}>We guessed these from your file. Tap one to change it.</Text>
            {FIELDS.map(([f, label]) => (
              <View key={f} style={{ gap: 6 }}>
                <Row>
                  <Text style={[styles.insightText, { flex: 1 }]}>{label}</Text>
                  <Chip label={map[f] === undefined ? 'Not in file' : header[map[f]!] || `Column ${map[f]! + 1}`} selected={editing === f} onPress={() => setEditing(editing === f ? null : f)} />
                </Row>
                {editing === f ? (
                  <ChipRow>
                    <Chip label="Not in file" selected={map[f] === undefined} onPress={() => { setMap({ ...map, [f]: undefined }); setEditing(null); }} />
                    {header.map((h, i) => (
                      <Chip key={i} label={h || `Column ${i + 1}`} selected={map[f] === i} onPress={() => { setMap({ ...map, [f]: i }); setEditing(null); }} />
                    ))}
                  </ChipRow>
                ) : null}
              </View>
            ))}
          </Card>

          {needsSign ? (
            <Card style={{ gap: 8 }}>
              <Text style={styles.itemTitle}>How are amounts written?</Text>
              <ChipRow>
                <Chip label="Minus = spent, plus = received" selected={sign === 'minus_is_expense'} onPress={() => setSign('minus_is_expense')} />
                <Chip label="All are spending" selected={sign === 'all_expense'} onPress={() => setSign('all_expense')} />
                <Chip label="All are income" selected={sign === 'all_income'} onPress={() => setSign('all_income')} />
              </ChipRow>
            </Card>
          ) : null}

          <Card style={{ gap: 8 }}>
            <Text style={styles.itemTitle}>Add them to which account?</Text>
            <ChipRow>
              {accounts.map((a) => (
                <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
              ))}
            </ChipRow>
            {two ? <Text style={styles.hint}>Only {placeLabel(view)} · {view} accounts. Switch at the top for {placeLabel(view === main ? home! : main)} accounts.</Text> : null}
          </Card>

          {!ready ? (
            <Card style={{ backgroundColor: colors.warningSoft }}>
              <Text style={[styles.insightText, { color: colors.warning }]}>Pick the Date column and an Amount (or Money out / Money in) column.</Text>
            </Card>
          ) : result ? (
            <>
              {Object.entries(result.otherCurrency).map(([c, n]) => {
                const other = two && (c === main || c === home);
                return (
                  <Card key={c} style={{ backgroundColor: colors.warningSoft, gap: 6 }}>
                    <Text style={[styles.insightText, { color: colors.warning }]}>
                      {n} {c} row{n === 1 ? '' : 's'} skipped: {other ? `they belong to your ${placeLabel(c)} accounts` : `not in ${view}`}, not {accounts.find((a) => a.id === accountId)?.name ?? 'this account'} ({view}).
                    </Text>
                    {other ? <Text onPress={() => setView(c)} accessibilityRole="button" style={{ color: colors.primary, fontWeight: '800' }}>Switch to {placeLabel(c)} · {c} to import them →</Text> : null}
                  </Card>
                );
              })}
              <SectionTitle title={`Preview · ${result.txns.length} to import${two ? ` (${view})` : ''}`} />
              <Card style={{ gap: 0, paddingVertical: 6 }}>
                {result.txns.slice(0, 6).map((t, i) => (
                  <Row key={i} style={{ paddingVertical: 8, borderBottomWidth: i < Math.min(5, result.txns.length - 1) ? 1 : 0, borderColor: colors.border }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle} numberOfLines={1}>{t.merchant ?? t.note ?? 'No description'}</Text>
                      <Text style={styles.hint}>{formatDate(t.date)} · {data.categories.find((c) => c.id === t.categoryId)?.name ?? ''}</Text>
                    </View>
                    <Text style={{ fontWeight: '800', color: t.type === 'income' ? colors.success : colors.danger }}>{t.type === 'income' ? '+' : '−'}{money(t.amount)}</Text>
                  </Row>
                ))}
                {result.txns.length === 0 ? <Text style={[styles.hint, { paddingVertical: 8 }]}>Nothing new to import.</Text> : null}
              </Card>
              {result.duplicates || result.transfers || result.bad ? (
                <Text style={styles.hint}>
                  Skipped: {[result.duplicates ? `${result.duplicates} already in FamilyFin` : '', result.transfers ? `${result.transfers} transfers` : '', result.bad ? `${result.bad} rows without a date or amount` : ''].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              <Button title={`Import ${result.txns.length} transaction${result.txns.length === 1 ? '' : 's'}`} icon="checkmark" disabled={!result.txns.length} onPress={save} />
            </>
          ) : null}
        </>
      ) : (
        <Card style={{ gap: 6 }}>
          <Text style={styles.itemTitle}>Works with</Text>
          <Text style={styles.insightText}>• Bank statements (date, narration, withdrawal, deposit)</Text>
          <Text style={styles.insightText}>• Other money apps (date, category, amount, type)</Text>
          <Text style={styles.insightText}>• Your own spreadsheet saved as CSV</Text>
          <Text style={styles.hint}>Dates like 25/10/2026, 2026-10-25 or 25 Oct 2026. Amounts like 1,250.00, -450 or 450 Dr.</Text>
        </Card>
      )}
    </Screen>
  );
}

export default premiumOnly(Import, 'Import from CSV', 'Bring your history from a bank statement or another money app in one go, with duplicates skipped.');
