import { CurrencySwitch } from '../components/CurrencyBits';
import { premiumOnly } from '../components/PremiumGate';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Text, View } from 'react-native';
import { ask } from '../components/Dialog';
import { GradientBg } from '../components/GradientBg';
import { toast } from '../components/Toast';
import { runICloudBackup } from '../services/icloud';
import { Button, Card, Chip, ChipRow, Row, Screen, SectionTitle, styles } from '../components/ui';
import { canPayFrom } from '../logic/balances';
import { CATEGORY_COLORS } from '../components/NewBudgetCategory';
import { autoMatchAccounts, buildImport, catKey, guessType, investKind, propertyKind, type NewType, similarAccounts, fileAccounts, findHeader, guessMapping, SKIP, type Field, type Mapping, type Sign } from '../logic/csvImport';
import { readImportFile } from '../logic/xlsx';
import { formatDate } from '../logic/dates';
import { pickFileBytes } from '../services/files';
import { placeLabel } from '../logic/currencyView';
import { CURRENCIES } from '../logic/region';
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

const NEW_LABEL: Record<string, string> = { credit_card: 'card', bank: 'bank account', cash: 'cash account', gold: 'gold & jewellery', property: 'property', investment: 'investment', deposit: 'deposit', loan: 'loan' };
const SAVINGS: NewType[] = ['gold', 'property', 'investment', 'deposit'];
// Icon for a category created from the file, by its name
const ICON_WORDS: [RegExp, string][] = [
  [/pet|dog|cat\b/, 'paw-outline'], [/gym|fitness|sport/, 'barbell-outline'], [/book|school|educat|tuition/, 'book-outline'],
  [/utilit|water|electric|dewa|power/, 'water-outline'], [/cafe|coffee/, 'cafe-outline'], [/food|restaurant|dining|grocer/, 'restaurant-outline'],
  [/cloth|fashion/, 'shirt-outline'], [/gift|donat|charity/, 'gift-outline'], [/travel|holiday|flight|trip/, 'globe-outline'],
  [/bus|transport|taxi|metro|fuel|car\b/, 'bus-outline'], [/music/, 'musical-notes-outline'], [/game/, 'game-controller-outline'],
  [/salary|freelance|income|bonus|wage/, 'cash-outline'],
];
const iconFor = (name: string) => ICON_WORDS.find(([re]) => re.test(name.toLowerCase()))?.[1] ?? 'pricetag-outline';
const made = (id?: string) => !!id && (id.startsWith('new:') || id.startsWith('add:'));

/** Import transactions from a CSV exported by a bank or another money app. */
function Import() {
  const data = useAppData();
  const { money } = useMoney();
  const addTransactions = useStore((s) => s.addTransactions);
  const addAccount = useStore((s) => s.addAccount);
  const addCategory = useStore((s) => s.addCategory);
  const updateSettings = useStore((s) => s.updateSettings);
  const [rows, setRows] = useState<string[][] | null>(null);
  const [map, setMap] = useState<Mapping>({});
  const [editing, setEditing] = useState<Field | null>(null);
  const accounts = data.accounts.filter((a) => !a.archived && (canPayFrom(a) || a.type === 'credit_card'));
  const { two, main, home, view, setView } = useCurrencies();
  const [picked, setAccountId] = useState('');
  // Follows the AED/INR switch: a pick from the other side falls back to this side's bank
  const accountId = accounts.find((a) => a.id === picked)?.id ?? accounts.find((a) => a.type === 'bank')?.id ?? accounts[0]?.id ?? '';
  const [sign, setSign] = useState<Sign>('minus_is_expense');
  // Account names from the old app → FamilyFin account id, SKIP, a new closed one (`new:credit_card|bank:<name>`)
  // or a new active one (`add:credit_card|bank|cash:<name>`)
  const [acctPick, setAcctPick] = useState<Record<string, string>>({});
  const [editingAcct, setEditingAcct] = useState<string | null>(null);
  // File category (catKey) → FamilyFin category id, `newcat:<catKey>` (created on save) or '' (keep in Other)
  const [catPick, setCatPick] = useState<Record<string, string>>({});
  const [editingCat, setEditingCat] = useState<string | null>(null);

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
      setCatPick({});
      setEditingCat(null);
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
  // Not in FamilyFin: no match, or only a weak "best guess" the user hasn't confirmed
  const missing = names.filter((n) => !acctPick[n.name] && !auto[n.name] && !similar[n.name]?.sure);
  const accountLabel = (id?: string) =>
    !id
      ? 'Choose'
      : id === SKIP
        ? 'Skipped'
        : id.startsWith('add:')
          ? `＋ New ${NEW_LABEL[id.split(':')[1]]}`
          : id.startsWith('new:')
            ? id.startsWith('new:credit_card') ? 'New closed card' : id.startsWith('new:loan') ? 'New closed loan' : 'New closed account'
            : (data.accounts.find((a) => a.id === id)?.name ?? 'Choose');
  const nameOf = (id?: string) => (id?.startsWith('?:') ? `Choose account for “${id.slice(2)}”` : made(id) ? id!.split(':').slice(2).join(':') : (data.accounts.find((a) => a.id === id)?.name ?? ''));
  // Rows of a file account not matched yet show as "Choose account" in the preview (saving waits for a match).
  const previewMap = { ...Object.fromEntries(unmatched.map((n) => [n.name, `?:${n.name}`])), ...accountMap };
  const result = rows && accountId ? buildImport(body, map, { accountId, sign, categories: data.categories, existing: data.transactions, currency: view, accountMap: names.length ? previewMap : undefined, categoryMap: catPick }) : null;
  const [showAll, setShowAll] = useState(false);
  const fileCats = result?.categories ?? [];
  const missingCats = fileCats.filter((c) => !c.match && catPick[catKey(c.name, c.income)] === undefined);
  const catName = (id?: string) => (id?.startsWith('newcat:') ? fileCats.find((c) => `newcat:${catKey(c.name, c.income)}` === id)?.name : data.categories.find((c) => c.id === id)?.name) ?? '';
  // The sign choice only matters for a single amount column without an income/expense column.
  const needsSign = map.amount !== undefined && map.type === undefined && map.debit === undefined && map.credit === undefined;
  const ready = map.date !== undefined && (map.amount !== undefined || map.debit !== undefined || map.credit !== undefined);

  const save = () => {
    if (!result?.txns.length || unmatched.length) return;
    // Create the new accounts the user asked for (closed or active), then point their rows at the real ids
    const ids: Record<string, string> = {};
    const cards: { id: string; name: string }[] = [];
    for (const v of new Set(Object.values(accountMap).filter(made))) {
      const [kind, type, ...rest] = v.split(':');
      const name = rest.join(':');
      const t = type as NewType;
      ids[v] = addAccount({
        name, type: t, openingBalance: 0, archived: kind === 'new' || undefined, currency: view === main ? undefined : view,
        property: t === 'property' && propertyKind(name) ? { kind: propertyKind(name) } : undefined,
        investKind: t === 'investment' ? investKind(name) : undefined,
      });
      if (kind === 'add' && type === 'credit_card') cards.push({ id: ids[v], name });
    }
    const real = (id?: string) => (id && ids[id]) || id;
    // Create the new categories the user asked for, then point their rows at the real ids
    const catIds: Record<string, string> = {};
    let i = data.categories.filter((c) => c.custom).length;
    for (const c of fileCats) {
      const k = `newcat:${catKey(c.name, c.income)}`;
      if (catPick[catKey(c.name, c.income)] !== k) continue;
      catIds[k] = addCategory({ name: c.name, icon: iconFor(c.name), color: CATEGORY_COLORS[i++ % CATEGORY_COLORS.length], kind: c.income ? 'income' : 'want' });
    }
    addTransactions(result.txns.map((t) => ({ ...t, accountId: real(t.accountId)!, toAccountId: real(t.toAccountId), categoryId: (t.categoryId && catIds[t.categoryId]) || t.categoryId })));
    runICloudBackup(true);
    toast(`Imported ${result.txns.length} transaction${result.txns.length === 1 ? '' : 's'}`);
    if (!cards.length) return router.back();
    // New cards need their statement and due day before bills can be worked out
    ask(
      `Set up ${cards.map((c) => c.name).join(', ')}`,
      `Add the statement day and payment due day${cards.length > 1 ? ' for each card (from the Cards tab)' : ''}, so FamilyFin can work out the bill.`,
      [
        { text: 'Later', style: 'cancel', onPress: () => router.back() },
        { text: 'Set up now', onPress: () => router.replace(`/account-form?id=${cards[0].id}`) },
      ],
    );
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
              {missing.length ? (
                <Card style={{ backgroundColor: colors.warningSoft, gap: 8 }}>
                  <Text style={[styles.itemTitle, { color: colors.warning }]}>
                    {missing.length === 1 ? `“${missing[0].name}” isn’t in FamilyFin yet` : `${missing.length} accounts from your file aren’t in FamilyFin yet`}
                  </Text>
                  <Button
                    title={missing.length === 1 ? 'Add it as a new account' : `Add all ${missing.length} as new accounts`}
                    icon="add"
                    onPress={() => setAcctPick({ ...acctPick, ...Object.fromEntries(missing.map((n) => [n.name, `add:${guessType(n.name)}:${n.name}`])) })}
                  />
                  <Text style={styles.hint}>Each gets the type we guessed from its name. Or choose for each one below.</Text>
                </Card>
              ) : null}
              <Card style={{ gap: 8 }}>
                <Text style={styles.hint}>Match each account from your old app to one in FamilyFin. Same and similar names are matched for you – check any marked “best guess”.</Text>
                {names.map(({ name, rows: n }) => {
                  const cur = accountMap[name];
                  const how = acctPick[name] ? '' : auto[name] ? '✓ same name' : similar[name]?.sure ? '✓ similar name' : similar[name] ? 'best guess – check' : cur ? '' : 'not in FamilyFin';
                  const guess = how === 'best guess – check';
                  const type = guessType(name);
                  const closed = type === 'credit_card' || type === 'loan' ? `new:${type}:${name}` : `new:bank:${name}`;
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
                      {missing.some((m) => m.name === name) && editingAcct !== name ? (
                        <ChipRow>
                          <Chip label={`＋ New ${NEW_LABEL[type]}${type === 'property' && propertyKind(name) ? ` (${propertyKind(name)})` : ''} “${name}”`} selected={false} onPress={() => pick(`add:${type}:${name}`)} />
                          <Chip label={`Closed ${type === 'credit_card' ? 'card' : type === 'loan' ? 'loan' : 'account'}`} selected={false} onPress={() => pick(closed)} />
                        </ChipRow>
                      ) : null}
                      {editingAcct === name ? (
                        <View style={{ gap: 6 }}>
                          {matchable.length ? (
                            <ChipRow>
                              {matchable.map((a) => (
                                <Chip key={a.id} label={a.archived ? `${a.name} · closed` : a.name} selected={cur === a.id} onPress={() => pick(a.id)} />
                              ))}
                            </ChipRow>
                          ) : null}
                          {([['Everyday', ['credit_card', 'bank', 'cash']], ['Savings & investments', SAVINGS]] as [string, NewType[]][]).map(([title, types]) => (
                            <View key={title} style={{ gap: 6 }}>
                              <Text style={[styles.hint, { fontWeight: '700', color: colors.text }]}>{title}</Text>
                              <ChipRow>
                                {types.map((t) => (
                                  <Chip key={t} label={`＋ New ${NEW_LABEL[t]}`} selected={cur === `add:${t}:${name}`} onPress={() => pick(`add:${t}:${name}`)} />
                                ))}
                              </ChipRow>
                            </View>
                          ))}
                          <Text style={[styles.hint, { fontWeight: '700', color: colors.text }]}>Loans</Text>
                          <ChipRow>
                            <Chip label="＋ New loan" selected={cur === `add:loan:${name}`} onPress={() => pick(`add:loan:${name}`)} />
                            <Chip label="Closed loan" selected={cur === `new:loan:${name}`} onPress={() => pick(`new:loan:${name}`)} />
                          </ChipRow>
                          <Text style={[styles.hint, { fontWeight: '700', color: colors.text }]}>Other</Text>
                          <ChipRow>
                            <Chip label="Closed card" selected={cur === `new:credit_card:${name}`} onPress={() => pick(`new:credit_card:${name}`)} />
                            <Chip label="Closed account" selected={cur === `new:bank:${name}`} onPress={() => pick(`new:bank:${name}`)} />
                            <Chip label="Skip these rows" selected={cur === SKIP} onPress={() => pick(SKIP)} />
                          </ChipRow>
                        </View>
                      ) : null}
                    </View>
                  );
                })}
                <Text style={styles.hint}>“New” = an active account you’ll keep using. “Closed” = old history only, hidden from your daily lists.</Text>
              </Card>
              {Object.values(accountMap).some((v) => /^add:(credit_card|bank|cash):/.test(v)) ? (
                <Card style={{ backgroundColor: colors.primarySoft }}>
                  <Text style={styles.insightText}>
                    💡 New accounts start at 0 and their balance comes from the imported history. If your old app didn’t start from 0, edit the account after import to set today’s balance.
                    {Object.values(accountMap).some((v) => v.startsWith('add:credit_card')) ? ' Cards need their statement and due day – you’ll be asked after import.' : ''}
                  </Text>
                </Card>
              ) : null}
              {Object.values(accountMap).some((v) => SAVINGS.some((t) => v.startsWith(`add:${t}:`))) ? (
                <Card style={{ backgroundColor: colors.primarySoft }}>
                  <Text style={styles.insightText}>
                    💡 New gold, property and investment accounts start with what you paid in (money moved into them in your file). After import, open each one from your accounts (Home → <Text style={{ fontWeight: '800' }}>Tap for all accounts</Text>) to add today’s value, grams or the property papers.
                  </Text>
                </Card>
              ) : null}
              {Object.values(accountMap).some((v) => v.startsWith('add:loan:')) ? (
                <Card style={{ backgroundColor: colors.primarySoft }}>
                  <Text style={styles.insightText}>
                    💡 New loans start at 0 and only show the EMIs paid in your file. After import, open each loan (Home → <Text style={{ fontWeight: '800' }}>Tap for all accounts</Text>) and set the <Text style={{ fontWeight: '800' }}>outstanding amount</Text> and EMI.
                  </Text>
                </Card>
              ) : null}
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

          {fileCats.length ? (
            <>
              <SectionTitle title="Categories" />
              {missingCats.length ? (
                <Card style={{ backgroundColor: colors.warningSoft, gap: 8 }}>
                  <Text style={[styles.itemTitle, { color: colors.warning }]}>
                    {missingCats.length === 1 ? `“${missingCats[0].name}” isn’t a FamilyFin category yet` : `${missingCats.length} categories from your file aren’t in FamilyFin yet`}
                  </Text>
                  <Button
                    title={missingCats.length === 1 ? 'Add it as a new category' : `Add all ${missingCats.length} as new categories`}
                    icon="add"
                    onPress={() => setCatPick({ ...catPick, ...Object.fromEntries(missingCats.map((c) => [catKey(c.name, c.income), `newcat:${catKey(c.name, c.income)}`])) })}
                  />
                  <Text style={styles.hint}>Or choose for each one below. Left as they are, rows go to a category guessed from the shop name, or Other.</Text>
                </Card>
              ) : null}
              <Card style={{ gap: 8 }}>
                {fileCats.map((c) => {
                  const k = catKey(c.name, c.income);
                  const cur = catPick[k];
                  const other = c.income ? 'Other income' : 'Other';
                  const label = cur === undefined ? (c.match ? catName(c.match.id) : 'Choose') : cur === '' ? `Keep in ${other}` : cur.startsWith('newcat:') ? '＋ New' : catName(cur);
                  const how = cur !== undefined ? '' : c.match?.how === 'same' ? '✓ same name' : c.match ? '✓ similar name' : 'not in FamilyFin';
                  const pick = (v: string) => {
                    setCatPick({ ...catPick, [k]: v });
                    setEditingCat(null);
                  };
                  return (
                    <View key={k} style={{ gap: 6 }}>
                      <Row>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.itemTitle}>{c.name}</Text>
                          <Text style={styles.hint}>
                            <Text style={{ color: c.income ? colors.success : colors.danger, fontWeight: '800' }}>{c.income ? 'Income' : 'Expense'}</Text>
                            {` · ${c.rows} row${c.rows === 1 ? '' : 's'}`}
                            {how ? <Text style={{ color: how.startsWith('✓') ? colors.success : colors.muted }}>{` · ${how}`}</Text> : null}
                          </Text>
                        </View>
                        <Chip label={`${label} ▾`} selected={editingCat === k} onPress={() => setEditingCat(editingCat === k ? null : k)} />
                      </Row>
                      {!c.match && cur === undefined && editingCat !== k ? (
                        <ChipRow>
                          <Chip label={`＋ New ${c.income ? 'income ' : ''}category “${c.name}”`} selected={false} onPress={() => pick(`newcat:${k}`)} />
                          <Chip label={`Keep in ${other}`} selected={false} onPress={() => pick('')} />
                        </ChipRow>
                      ) : null}
                      {editingCat === k ? (
                        <ChipRow>
                          {data.categories.filter((x) => (c.income ? x.kind === 'income' : x.kind !== 'income')).map((x) => (
                            <Chip key={x.id} label={x.name} selected={(cur ?? c.match?.id) === x.id} onPress={() => pick(x.id)} />
                          ))}
                          <Chip label={`＋ New “${c.name}”`} selected={cur === `newcat:${k}`} onPress={() => pick(`newcat:${k}`)} />
                          <Chip label={`Keep in ${other}`} selected={cur === ''} onPress={() => pick('')} />
                        </ChipRow>
                      ) : null}
                    </View>
                  );
                })}
              </Card>
              {Object.values(catPick).some((v) => v.startsWith('newcat:')) ? (
                <Card style={{ backgroundColor: colors.primarySoft }}>
                  <Text style={styles.insightText}>💡 New categories get a matching icon and colour – you can change them, or set a budget, under More → Categories.</Text>
                </Card>
              ) : null}
            </>
          ) : null}

          {!ready ? (
            <Card style={{ backgroundColor: colors.warningSoft }}>
              <Text style={[styles.insightText, { color: colors.warning }]}>Pick the Date column and an Amount (or Money out / Money in) column.</Text>
            </Card>
          ) : result ? (
            <>
              {Object.entries(result.otherCurrency).map(([c, n]) => {
                const other = two && (c === main || c === home);
                // The whole file is in one currency the app doesn't use: say so, and offer to switch the app to it.
                const all = !two && !result.txns.length && Object.keys(result.otherCurrency).length === 1;
                const info = CURRENCIES.find((x) => x.code === c);
                if (all) return (
                  <Card key={c} style={{ backgroundColor: colors.warningSoft, gap: 6 }}>
                    <Text style={[styles.insightText, { color: colors.warning, fontWeight: '800' }]}>⚠️ All {n} rows skipped: your file is in {c}, but FamilyFin is set to {main}.</Text>
                    <Text style={[styles.insightText, { color: colors.warning }]}>Nothing was imported.{info ? ` If ${c} is the money you use day to day, switch FamilyFin to ${c}.` : ''}</Text>
                    {info ? (
                      <Button
                        title={`Use ${c} in FamilyFin`}
                        onPress={() =>
                          ask(`Use ${c} in FamilyFin?`, `Amounts show as ${c} everywhere. Your existing entries keep their numbers — they are not converted.`, [
                            { text: 'Cancel', style: 'cancel' },
                            { text: `Use ${c}`, onPress: () => updateSettings({ currencyCode: info.code, currency: info.symbol, locale: info.locale }) },
                          ])
                        }
                      />
                    ) : null}
                    <Text onPress={() => router.push('/settings')} accessibilityRole="button" style={{ color: colors.primary, fontWeight: '800' }}>Or set it in Settings → Currency ›</Text>
                  </Card>
                );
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
                        {formatDate(t.date)} · {t.type === 'transfer' ? `${nameOf(t.accountId)} → ${nameOf(t.toAccountId)}` : `${nameOf(t.accountId)} · ${catName(t.categoryId)}`}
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
