import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { bankOf } from '../logic/banks';
import { curOf } from '../logic/currencyView';
import { formatShortDate, parseDate } from '../logic/dates';
import { readStatement, statementItems, type Statement, type StatementItem } from '../logic/pdfStatement';
import type { PdfRead } from '../services/pdfReader';
import { fmtIn } from '../store/hooks';
import { setStatementDraft } from '../store/statementDraft';
import { runICloudBackup } from '../services/icloud';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { Pressable } from './Tap';
import { Chip, Icon, styles } from './ui';

type State =
  | { at: 'reading' }
  | { at: 'password'; wrong?: boolean }
  | { at: 'unreadable' }
  | { at: 'empty' }
  | { at: 'cancelled' }
  | { at: 'ready'; st: Statement }
  | { at: 'added'; ids: string[]; accountId: string; undone?: boolean };

const STATEMENT_TYPES = ['bank', 'credit_card', 'debit_card', 'wallet'];

/** The chat's reply to an attached PDF statement: reads it, asks the password if locked, then adds the entries to one account. */
export function StatementCard({ file, read }: { file: { name: string; base64: string }; read: (b64: string, password?: string) => Promise<PdfRead> }) {
  const [state, setState] = useState<State>({ at: 'reading' });
  const [password, setPassword] = useState('');

  const opened = (r: PdfRead) => {
    if ('error' in r) return setState(r.error === 'unreadable' ? { at: 'unreadable' } : { at: 'password', wrong: r.error === 'wrong' });
    setPassword(''); // used once to open the file, never kept
    const st = readStatement(r.pages, new Date().toISOString().slice(0, 10));
    setState(st.rows.length ? { at: 'ready', st } : { at: 'empty' });
  };
  const open = (pw: string) => {
    setState({ at: 'reading' });
    read(file.base64, pw).then(opened);
  };
  useEffect(() => {
    read(file.base64).then(opened);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- read the file once, when it is attached
  }, []);

  const box = { alignSelf: 'flex-start', width: '94%', backgroundColor: colors.card, borderRadius: 16, padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border } as const;
  const note = (text: string) => <View style={[box, { backgroundColor: colors.warningSoft, borderWidth: 0 }]}><Text style={{ color: colors.text, fontSize: 13.5 }}>{text}</Text></View>;

  if (state.at === 'reading')
    return (
      <View style={[box, { flexDirection: 'row', alignItems: 'center' }]}>
        <ActivityIndicator color={colors.primary} />
        <Text style={styles.itemSub}>Reading the statement on your phone…</Text>
      </View>
    );
  if (state.at === 'unreadable') return note('I could not read this PDF. If it is a scanned copy (a photo of paper), use the PDF the bank emailed you, or More → Import from CSV or Excel.');
  if (state.at === 'empty') return note('I found no transactions in this PDF. Is it a bank or card statement? Rows need a date and an amount.');
  if (state.at === 'cancelled') return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Cancelled – nothing added.</Text>;
  if (state.at === 'password')
    return (
      <View style={box}>
        <Text style={{ fontWeight: '800', fontSize: 15.5, color: colors.text }}>🔒 This statement is locked</Text>
        <Text style={[styles.itemSub, state.wrong && { color: colors.danger }]}>
          {state.wrong ? 'That password did not open it. Try again.' : "Enter the password from the bank's email. It is often your date of birth (DDMMYYYY) or the last 4 card digits."}
        </Text>
        <TextInput
          value={password}
          onChangeText={setPassword}
          secureTextEntry
          autoFocus
          autoCapitalize="none"
          autoCorrect={false}
          onSubmitEditing={() => password && open(password)}
          placeholder="Statement password"
          placeholderTextColor={colors.muted}
          accessibilityLabel="Statement password"
          style={[styles.input, { marginBottom: 0, borderColor: colors.primary }]}
        />
        <Text style={styles.hint}>🛡️ Used only to open this file on your phone. Not saved, not uploaded.</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <Btn label="Cancel" onPress={() => setState({ at: 'cancelled' })} />
          <Btn label="Open statement" main disabled={!password} onPress={() => open(password)} />
        </View>
      </View>
    );
  if (state.at === 'added') return <Added ids={state.ids} accountId={state.accountId} undone={state.undone} onUndo={() => setState({ ...state, undone: true })} />;
  return <Ready st={state.st} box={box} onAdded={(ids, accountId) => setState({ at: 'added', ids, accountId })} />;
}

function Ready({ st, box, onAdded }: { st: Statement; box: object; onAdded: (ids: string[], accountId: string) => void }) {
  const accounts = useStore((s) => s.accounts);
  const categories = useStore((s) => s.categories);
  const transactions = useStore((s) => s.transactions);
  const settings = useStore((s) => s.settings);
  const open = accounts.filter((a) => !a.archived && STATEMENT_TYPES.includes(a.type));
  const fits = open.filter((a) => (st.card ? a.type === 'credit_card' : a.type !== 'credit_card'));
  const sameBank = (a: (typeof open)[number]) => !!st.bank && bankOf(a)?.key === st.bank.key;
  const byDigits = (a: (typeof open)[number]) => !!st.last4 && a.name.includes(st.last4);
  const guess = fits.find((a) => byDigits(a)) ?? fits.find(sameBank) ?? fits[0] ?? open[0];
  const [accountId, setAccountId] = useState(guess?.id ?? '');
  const banks = open.filter((a) => a.type === 'bank');
  // Who paid the card last time, else the first bank.
  const lastPayer = transactions.find((t) => t.type === 'transfer' && t.toAccountId === accountId)?.accountId;
  const [payFrom, setPayFrom] = useState<string | null>(null);
  const payFromId = payFrom === 'skip' ? undefined : (payFrom ?? (banks.find((b) => b.id === lastPayer) ?? banks[0])?.id);

  const items = statementItems(st, { accountId, payFromId, categories, existing: transactions });
  const acc = accounts.find((a) => a.id === accountId);
  const code = curOf(acc, settings);
  const money = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  const fresh = items.filter((i) => !i.dup && !i.skip);
  const spends = fresh.filter((i) => i.txn.type === 'expense');
  const ins = fresh.filter((i) => i.txn.type !== 'expense');
  const sum = (l: StatementItem[]) => l.reduce((t, i) => t + i.txn.amount, 0);
  const dups = items.filter((i) => i.dup).length;
  const payments = items.filter((i) => i.txn.type === 'transfer').length;
  const day = (d?: string) => (d ? formatShortDate(parseDate(d)) : '');

  if (!open.length) return <View style={box}><Text style={styles.itemSub}>Add a bank or card account first (More → Accounts), then attach the statement again.</Text></View>;
  const add = (list: StatementItem[]) => {
    onAdded(useStore.getState().addTransactions(list.map((i) => i.txn)), accountId);
    runICloudBackup(true);
  };
  return (
    <View style={box}>
      <View>
        <Text style={{ fontWeight: '800', fontSize: 16, color: colors.primary }}>📄 {st.bank?.short ?? ''} {st.card ? 'credit card' : 'bank'} statement</Text>
        <Text style={styles.itemSub}>
          {day(st.from)} – {day(st.to)}
          {st.last4 ? ` · ${st.card ? 'card' : 'account'} ending ${st.last4}` : ''}
        </Text>
      </View>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Tile label="Spends" value={`${spends.length} · ${money(sum(spends))}`} />
        <Tile label={st.card ? 'Payments & refunds' : 'Money in'} value={`${ins.length} · ${money(sum(ins))}`} />
      </View>
      <Text style={styles.itemSub}>Add all to</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {(fits.length ? fits : open).map((a) => (
          <Chip key={a.id} label={`${a.name}${settings.homeCurrency ? ` · ${curOf(a, settings)}` : ''}`} selected={a.id === accountId} onPress={() => setAccountId(a.id)} />
        ))}
      </View>
      {acc && (byDigits(acc) || sameBank(acc)) ? <Text style={styles.hint}>✓ Matched by {byDigits(acc) ? `card ending ${st.last4}` : `bank (${st.bank?.short})`}</Text> : null}
      {st.currency && acc && st.currency !== code ? <Text style={[styles.hint, { color: colors.danger }]}>This statement looks like {st.currency}, but {acc.name} is in {code}. Pick the right account.</Text> : null}
      {st.card && payments ? (
        <>
          <Text style={styles.itemSub}>Card payments ({payments}) were paid from</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {banks.map((b) => (
              <Chip key={b.id} label={b.name} selected={b.id === payFromId} onPress={() => setPayFrom(b.id)} />
            ))}
            <Chip label="Leave them out" selected={!payFromId} onPress={() => setPayFrom('skip')} />
          </View>
        </>
      ) : null}
      {dups ? <Text style={[styles.hint, { color: colors.warning }]}>{dups} already in the app – skipped</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Btn
          label="Review list"
          onPress={() => {
            setStatementDraft({ items: items.filter((i) => !i.skip), accountId, onAdd: add });
            router.push('/statement-review');
          }}
        />
        <Btn label={`Add all ${fresh.length}`} main disabled={!fresh.length} onPress={() => add(fresh)} />
      </View>
    </View>
  );
}

function Added({ ids, accountId, undone, onUndo }: { ids: string[]; accountId: string; undone?: boolean; onUndo: () => void }) {
  const name = useStore((s) => s.accounts.find((a) => a.id === accountId)?.name ?? '');
  if (undone) return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone – the statement entries were removed.</Text>;
  return (
    <View style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: colors.card, borderRadius: 14, padding: 12, borderWidth: 1, borderColor: colors.border }}>
      <Icon name="checkmark-circle" size={20} color={colors.success} />
      <Text style={{ color: colors.text, fontWeight: '700' }}>
        Added {ids.length} to {name}
      </Text>
      <Pressable
        onPress={() => {
          for (const id of ids) useStore.getState().deleteTransaction(id);
          onUndo();
        }}
        accessibilityRole="button"
      >
        <Text style={{ color: colors.primary, fontWeight: '700' }}>Undo</Text>
      </Pressable>
    </View>
  );
}

function Tile({ label, value }: { label: string; value: string }) {
  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, borderRadius: 10, padding: 9 }}>
      <Text style={styles.hint}>{label}</Text>
      <Text style={{ fontWeight: '800', color: colors.text }}>{value}</Text>
    </View>
  );
}

function Btn({ label, onPress, main, disabled }: { label: string; onPress: () => void; main?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={{ flex: main ? 1 : undefined, alignItems: 'center', borderRadius: 22, paddingVertical: 10, paddingHorizontal: 16, backgroundColor: main ? colors.primary : colors.primarySoft, opacity: disabled ? 0.5 : 1 }}
    >
      <Text style={{ color: main ? '#fff' : colors.primary, fontWeight: '700' }}>{label}</Text>
    </Pressable>
  );
}
