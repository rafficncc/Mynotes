import { CurrencySwitch } from '../components/CurrencyBits';
import { premiumOnly } from '../components/PremiumGate';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { Button, Card, Chip, ChipRow, Row, Screen, SectionTitle, styles } from '../components/ui';
import { canPayFrom } from '../logic/balances';
import { autoMatchAccounts, buildImport, similarAccounts, fileAccounts, findHeader, guessMapping, SKIP, type Field, type Mapping, type Sign } from '../logic/csvImport';
import { readImportFile } from '../logic/xlsx';
import { formatDate } from '../logic/dates';
import { pickFileBytes } from '../services/files';
import { placeLabel } from '../logic/currencyView';
import { useAppData, useCurrencies, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

const FIELDS: [Field, string][] = [
  ['date', 'Date'],
  ['account', 'Account'],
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
  const addAccount = useStore((s) => s.addAccount);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping>({});
  const [editing, setEditing] = useState<Field | null>(null);
  const accounts = data.accounts.filter((a) => !a.archived && (canPayFrom(a) || a.type === 'credit_card'));
  const { two, main, home, view, setView } = useCurrencies();
  const [picked, setAccountId] = useState('');
  // Follows the AED/INR switch: a pick from the other side falls back to this side's bank
  const accountId = accounts.find((a) => a.id === picked)?.id ?? accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? '';
  const [sign, setSign] = useState<Sign>('minus_is_expense');
  // Account names from the old app → FamilyFin account id, SKIP, or a new closed one (`new:credit_card|bank:<name>`)
  const [acctPick, setAcctPick] = useState<Record<string, string>>({});
  const [editingAcct, setEditingAcct] = useState<string | null>(null);

  const open = async () => {
    try {
      const bytes = await pickFileBytes();
      if (!bytes) return;
      const parsed = readImportFile(bytes);
      if (parsed === 'xls') return ask('Old Excel file (.xls)', 'Open it in Excel or Google Sheets and save it as .xlsx or CSV, then pick that file here.');
      if (parsed === 'pdf') return ask('This is a PDF', 'FamilyFin needs a CSV or Excel file. In your bank’s app or website, download the statement as CSV or Excel.');
      const all = parsed.slice(findHeader(parsed));
      if (all.length < 2) return ask('Nothing to import', 'This file has no rows. Pick a CSV file with a header row.');
      setRows(all);
      setMap(guessMapping(all[0]));
      setAcctPick({});
      setEditingAcct(null);
    } catch {
      ask('Could not read the file', 'Please pick a CSV or Excel (.xlsx) file.');
    }
  };

  const header = rows?.[0] ?? [];
  const body = rows?.slice(1) ?? [];
  // Every account this view can hold, closed ones too (they can still receive old history)
  const matchable = data.accounts.filter((a) => a.type !== 'people');
  const names = useMemo(() => fileAccounts(body, map), [rows, map]); // eslint-disable-line react-hooks/exhaustive-deps
  const auto = useMemo(() => autoMatchAccounts(names.map((n) => n.name), matchable), [names, data.accounts]); // eslint-disable-line react-hooks/exhaustive-deps
  const similar = useMemo(() => similarAccounts(names.map((n) => n.name).filter((n) => !auto[n]), matchable), [names, auto]); // eslint-disable-line react-hooks/exhaustive-deps
  const accountMap = { ...Object.fromEntries(Object.entries(similar).map(([n, v]) => [n, v.id])), ...auto, ...acctPick };
  const unmatched = names.filter((n) => !accountMap[n.name]);
  const accountLabel = (id?: string) =>
    !id ? 'Choose' : id === SKIP ? 'Skipped' : id.startsWith('new:') ? (id.startsWith('new:credit_card') ? 'New closed card' : 'New closed account') : (data.accounts.find((a) => a.id === id)?.name ?? 'Choose');
  const nameOf = (id?: string) => (id?.startsWith('?:') ? `Choose account for “${id.slice(2)}”` : id?.startsWith('new:') ? id.split(':').slice(2).join(':') : (data.accounts.find((a) => a.id === id)?.name ?? ''));
  // Rows of a file account not matched yet show as "Choose account" in the preview (saving waits for a match).
  const previewMap = { ...Object.fromEntries(unmatched.map((n) => [n.name, `?:${n.name}`])), ...accountMap };
  const result = rows && accountId ? buildImport(body, map, { accountId, sign, categories: data.categories, existing: data.transactions, currency: view, accountMap: names.length ? previewMap : undefined }) : null;
  const [showAll, setShowAll] = useState(false);
  // The sign choice only matters for a single amount column without an income/expense column.
  const needsSign = map.amount !== undefined && map.type === undefined && map.debit === undefined && map.credit === undefined;
  const ready = map.date !== undefined && (map.amount !== undefined || map.debit !== undefined || map.credit !== undefined);

  const save = () => {
    if (!result?.txns.length || unmatched.length) return;
    // Create the closed cards/accounts the user asked for, then point their rows at the real ids
    const made: Record<string, string> = {};
    for (const v of new Set(Object.values(accountMap).filter((v) => v.startsWith('new:')))) {
      const [, type, ...rest] = v.split(':');
      made[v] = addAccount({ name: rest.join(':'), type: type as 'credit_card' | 'bank', openingBalance: 0, archived: true, currency: view === main ? undefined : view });
    }
    const real = (id?: string) => (id && made[id]) || id;
    addTransactions(result.txns.map((t) => ({ ...t, accountId: real(t.accountId)!, toAccountId: real(t.toAccountId) })));
    toast(`Imported ${result.txns.length} transaction${result.txns.length === 1 ? '' : 's'}`);
    router.back();
  };

  return (
    <Screen>
      <CurrencySwitch />
      <View style={{ borderRadius: 20, overflow: 'hidden' }}>
        <GradientBg id="importbg" />
        <View style={{ padding: 16, gap: 6 }}>
          <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>Import from CSV or Excel 📥</Text>
          <Text style={{ color: '#ffffffcc', fontSize: 13 }}>Bring your history from a bank statement or another money app. Export it as CSV or Excel there, then pick the file here. Rows already in FamilyFin are skipped.</Text>
        </View>
      </View>

      <Button title={rows ? 'Pick another file' : 'Pick a CSV or Excel file'} icon="document-outline" variant={rows ? 'secondary' : 'primary'} onPress={open} />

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

          {names.length ? (
            <>
              <SectionTitle title="Accounts" />
              <Card style={{ gap: 8 }}>
                <Text style={styles.hint}>Match each account from your old app to one in FamilyFin. Same and similar names are matched for you – check any marked “best guess”.</Text>
                {names.map(({ name, rows: n }) => {
                  const cur = accountMap[name];
                  const how = acctPick[name] ? '' : auto[name] ? '✓ same name' : similar[name]?.sure ? '✓ similar name' : similar[name] ? 'best guess – check' : cur ? '' : 'not in FamilyFin';
                  const guess = how === 'best guess – check';
                  const quick = /card|visa|master|amex|\bcc\b|credit/i.test(name) ? `new:credit_card:${name}` : `new:bank:${name}`;
                  const pick = (v: string) => {
                    setAcctPick({ ...acctPick, [name]: v });
                    setEditingAcct(null);
                  };
                  return (
                    <View key={name} style={{ gap: 6 }}>
                      <Row>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{name}</Text>
                          <Text style={styles.hint}>
                            {n ? `${n} row${n === 1 ? '' : 's'}` : 'transfers only'}
                            {how ? <Text style={{ color: guess ? colors.warning : how.startsWith('✓') ? colors.success : colors.muted }}>{` · ${how}`}</Text> : null}
                          </Text>
                        </View>
                        <View style={guess ? { borderWidth: 1.5, borderColor: colors.warning, borderRadius: 20 } : undefined}>
                          <Chip label={`${accountLabel(cur)} ▾`} selected={editingAcct === name} onPress={() => setEditingAcct(editingAcct === name ? null : name)} />
                        </View>
                      </Row>
                      {!cur && editingAcct !== name ? (
                        <ChipRow>
                          <Chip label={`＋ Closed ${quick.startsWith('new:credit_card') ? 'card' : 'account'} “${name}”`} selected={false} onPress={() => pick(quick)} />
                        </ChipRow>
                      ) : null}
                      {editingAcct === name ? (
                        <ChipRow>
                          {matchable.map((a) => (
                            <Chip key={a.id} label={a.archived ? `${a.name} · closed` : a.name} selected={cur === a.id} onPress={() => pick(a.id)} />
                          ))}
                          <Chip label={`＋ Closed card “${name}”`} selected={cur === `new:credit_card:${name}`} onPress={() => pick(`new:credit_card:${name}`)} />
                          <Chip label={`＋ Closed account “${name}”`} selected={cur === `new:bank:${name}`} onPress={() => pick(`new:bank:${name}`)} />
                          <Chip label="Skip these rows" selected={cur === SKIP} onPress={() => pick(SKIP)} />
                        </ChipRow>
                      ) : null}
                    </View>
                  );
                })}
                <Text style={styles.hint}>“Closed” keeps that history in Reports without showing the account in your daily lists.</Text>
              </Card>
              {unmatched.length ? (
                <Card style={{ backgroundColor: colors.warningSoft }}>
                  <Text style={[styles.insightText, { color: colors.warning }]}>Choose a FamilyFin account for {unmatched.map((n) => `“${n.name}”`).join(', ')} to import.</Text>
                </Card>
              ) : null}
            </>
          ) : (
          <Card style={{ gap: 8 }}>
            <Text style={styles.itemTitle}>Add them to which account?</Text>
            <ChipRow>
              {accounts.map((a) => (
                <Chip key={a.id} label={a.name} selected={accountId === a.id} onPress={() => setAccountId(a.id)} />
              ))}
            </ChipRow>
            {two ? <Text style={styles.hint}>Only {placeLabel(view)} · {view} accounts. Switch at the top for {placeLabel(view === main ? home! : main)} accounts.</Text> : null}
          </Card>
          )}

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
                {result.txns.slice(0, showAll ? undefined : 6).map((t, i, shown) => (
                  <Row key={i} style={{ paddingVertical: 8, borderBottomWidth: i < shown.length - 1 || result.txns.length > shown.length ? 1 : 0, borderColor: colors.border }}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.itemTitle} numberOfLines={1}>{t.merchant ?? t.note ?? 'No description'}</Text>
                      <Text style={[styles.hint, t.accountId.startsWith('?:') ? { color: colors.warning } : null]}>
                        {formatDate(t.date)} · {t.type === 'transfer' ? `${nameOf(t.accountId)} → ${nameOf(t.toAccountId)}` : `${nameOf(t.accountId)} · ${data.categories.find((c) => c.id === t.categoryId)?.name ?? ''}`}
                      </Text>
                    </View>
                    <Text style={{ fontWeight: '800', color: t.type === 'income' ? colors.success : t.type === 'transfer' ? colors.text : colors.danger }}>{t.type === 'income' ? '+' : t.type === 'transfer' ? '' : '−'}{money(t.amount)}</Text>
                  </Row>
                ))}
                {result.txns.length > 6 ? (
                  <Row style={{ paddingVertical: 10 }}>
                    <Text style={[styles.hint, { flex: 1 }]}>{showAll ? `Showing all ${result.txns.length}` : `Showing 6 of ${result.txns.length}`}</Text>
                    <Text onPress={() => setShowAll(!showAll)} accessibilityRole="button" style={{ color: colors.primary, fontWeight: '800' }}>
                      {showAll ? 'Show fewer' : `Show all ${result.txns.length} ›`}
                    </Text>
                  </Row>
                ) : null}
                {result.txns.length === 0 ? <Text style={[styles.hint, { paddingVertical: 8 }]}>Nothing new to import.</Text> : null}
              </Card>
              {result.duplicates || result.transfers || result.bad || result.skipped ? (
                <Text style={styles.hint}>
                  Skipped: {[result.duplicates ? `${result.duplicates} already in FamilyFin` : '', result.transfers ? `${result.transfers} transfers` : '', result.bad ? `${result.bad} rows without a date or amount` : '', result.skipped ? `${result.skipped} from skipped accounts` : ''].filter(Boolean).join(' · ')}
                </Text>
              ) : null}
              <Button title={`Import ${result.txns.length} transaction${result.txns.length === 1 ? '' : 's'}`} icon="checkmark" disabled={!result.txns.length || !!unmatched.length} onPress={save} />
            </>
          ) : null}
        </>
      ) : (
        <Card style={{ gap: 6 }}>
          <Text style={styles.itemTitle}>Works with</Text>
          <Text style={styles.insightText}>• Bank statements (date, narration, withdrawal, deposit)</Text>
          <Text style={styles.insightText}>• Other money apps (date, category, amount, type)</Text>
          <Text style={styles.insightText}>• Excel (.xlsx) files and your own spreadsheets</Text>
          <Text style={styles.hint}>Dates like 25/10/2026, 2026-10-25 or 25 Oct 2026. Amounts like 1,250.00, -450 or 450 Dr.</Text>
        </Card>
      )}
    </Screen>
  );
}

export default premiumOnly(Import, 'Import from CSV or Excel', 'Bring your history from a bank statement or another money app in one go, with duplicates skipped.');
