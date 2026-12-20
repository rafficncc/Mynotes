import { FreeUsesLeft, takeFreeUse } from '../components/PremiumGate';
import { getLocales } from 'expo-localization';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { Modal, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { Nuts } from '../components/Nuts';
import { StatementCard } from '../components/StatementCard';
import { Pressable } from '../components/Tap';
import { Icon, styles } from '../components/ui';
import { type Answer, answerQuestion, isQuestion } from '../logic/ask';
import { categoryNamed, type ChatCommand, type ChatEdit, type ChatEntry, entryTxns, listLines, perMonth, readCommand, readEdit, readEntry, smallTalk, splitDate, spokenCurrency, spokenNumbers, usualEntries } from '../logic/chat';
import { accountAsk, chatHints, chatPreview, heardEntry } from '../logic/chatHints';
import { curOf, twoCurrency, viewCode } from '../logic/currencyView';
import { formatDate, today } from '../logic/dates';
import { personBalances } from '../logic/money2';
import { normalize } from '../logic/text';
import { pickPdf } from '../services/files';
import { usePdfReader } from '../services/pdfReader';
import { fmtIn, useAllData, useAppData, useMoney } from '../store/hooks';
import type { Transaction } from '../logic/types';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

type Speech = typeof import('expo-speech-recognition');
type Reply = { kind: 'saved'; ids: string[]; entry: ChatEntry; undone?: boolean } | { kind: 'answer'; answer: Answer } | { kind: 'hint'; text: string; transfer?: boolean; chips?: string[] }
  | { kind: 'bot'; text: string; chips?: string[] }
  | { kind: 'list'; groups: string[][]; skipped: string[]; undone?: boolean }
  | { kind: 'cmd'; cmd: ChatCommand; state: 'ask' | 'done' | 'cancelled' | 'undone'; prevLimit?: number; newId?: string }
  | { kind: 'statement'; file: { name: string; base64: string } }
  | { kind: 'fix'; target: number; ids: string[]; patch?: Extract<ChatEdit, { kind: 'edit' }>['patch']; before?: Partial<Transaction>; reverted?: boolean };
type Msg = { id: number; me: string } & Reply;

const HINTS: Partial<Record<ChatEntry['kind'], string>> = {
  noAmount: 'I could not find an amount in that. Try “120 auto cash”.',
  noAccount: 'Add an account first (tap + on Home, then Account).',
  transfer: 'That reads as a move between your own accounts. Use Transfer so both sides stay correct.',
};

/** "Describe it": a chat where each line is either saved as an entry or answered from the user's own data. */
export default function Voice() {
  const params = useLocalSearchParams<{ text?: string; listen?: string }>();
  const data = useAppData();
  const all = useAllData();
  const showNuts = useStore((s) => s.settings.showNuts !== false);
  const { money } = useMoney();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [listening, setListening] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [error, setError] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nextId = useRef(0);
  const heard = useRef('');
  // True from send until the mic is started again: late results must not refill the box.
  const sent = useRef(false);
  const viaMic = useRef(false);
  const [check, setCheck] = useState(false);
  // The whole spoken sentence, kept while the box holds its short form ("Use what I said" brings it back).
  const [said, setSaid] = useState('');
  // 📎: a card or bank statement PDF read on the phone, a CSV/Excel file or a bill photo.
  const [attach, setAttach] = useState(false);
  const pdf = usePdfReader();
  const attachFile = async (what: 'pdf' | 'csv' | 'photo') => {
    setAttach(false);
    if (what === 'photo') return router.push('/scan');
    if (what === 'csv') return router.push('/import');
    if (!useStore.getState().settings.premium) return router.push('/premium');
    // iPhone won't open the file picker while the sheet is still closing; Modal's onDismiss (iOS only) opens it after.
    if (Platform.OS === 'ios') pdfAfterClose.current = true;
    else await openPdf();
  };
  const pdfAfterClose = useRef(false);
  const openPdf = async () => {
    const file = await pickPdf();
    if (file) setMsgs((m) => [...m, { id: nextId.current++, me: `📄 ${file.name}`, kind: 'statement', file }]);
  };
  const view = viewCode(all.settings);

  // Examples to try, grouped; they use a person already on file and the user's second currency.
  const person = personBalances(all.transactions)[0]?.person.split(' ')[0] ?? 'Ravi';
  const other = twoCurrency(all.settings) ? (view === all.settings.currencyCode ? all.settings.homeCurrency! : all.settings.currencyCode) : undefined;
  // What you add most often, one tap away (only worked out while the chat is empty).
  const usual = msgs.length ? [] : usualEntries(all, view, today(), 3);
  const [moreExamples, setMoreExamples] = useState(false);
  // Three to try on an empty chat; the rest behind "More examples".
  const tryFirst = ['Add 45 for Lunch in Dining', 'Food spend this month?', `Lent 500 to ${person}`];
  const groups: [string, string[]][] = [
    ['Add an expense', ['Fuel 100 cash', 'Lunch 250 at Cafe', 'Got salary 45000']],
    ['Ask a question', ['Food spend this month?', 'How much is in my bank?', 'Bills due this week', 'Budget left for shopping']],
    ['Split & lend', [`Dinner 1200 split with ${person}`, `Lent 500 to ${person}`, 'Who owes me money?']],
    ['Set up & move', ['Grocery 250, Fuel 300', 'Budget dining 800', 'Moved 500 from bank to cash', 'Goal holiday 10000 by Dec 2027', 'Add account Cash']],
    ...(other ? ([['Other currency', [`500 ${spokenCurrency(other)} groceries`, 'Sent 2000 home']]] as [string, string[]][]) : []),
  ];

  /** Saves one entry; null when it can't be saved (the reply explains why). */
  /** `when` is the day said for the whole message ("Grocery 250, Fuel 300 yesterday"); a line's own day wins. */
  const save = (line: string, when?: string): { entry: ChatEntry; ids: string[] } | null => {
    const s = useStore.getState();
    const d = splitDate(line, today());
    const entry = readEntry(d.text, all, view);
    const txns = entryTxns(entry, d.date ?? when ?? today(), s.settings.currentMemberId);
    if (!txns.length) return null;
    if (txns.some((t) => t.person)) s.ensurePeopleAccount();
    return { entry, ids: txns.map((t) => s.addTransaction(t)) };
  };

  // Only what came from the mic counts towards the free plan's monthly limit; typing is always free.
  const send = (raw: string, spoken = viaMic.current) => {
    const said = raw.trim();
    if (!said) return;
    // "Petrol two fifty" is read as "Petrol 250"; the bubble shows what was said.
    const plain = spokenNumbers(said);
    // No account yet (an example tapped, or sent while listening): it waits in the box for Which account?.
    if (accountAsk(said, all, view, today())) {
      if (listening) speech?.ExpoSpeechRecognitionModule.abort();
      sent.current = true;
      setListening(false);
      setText(said);
      return;
    }
    viaMic.current = false;
    // Sending ends listening (it keeps going on newer phones until stopped).
    if (listening) speech?.ExpoSpeechRecognitionModule.abort();
    sent.current = true;
    heard.current = '';
    setListening(false);
    const allowed = () => !spoken || takeFreeUse('voice');
    // Out of free voice uses: the spoken text stays in the box (and still counts as spoken).
    const keep = (x: string) => {
      viaMic.current = true;
      setText(x);
    };
    setText('');
    setSaid('');
    setError('');
    setCheck(false);
    const s = useStore.getState();
    let reply: Reply;
    const me = s.members.find((x) => x.id === s.settings.currentMemberId)?.name.split(' ')[0];
    const talk = smallTalk(said, me, msgs.filter((m) => m.kind === 'saved' && !m.undone).length);
    const target = msgs.findLast((m): m is Extract<Msg, { kind: 'saved' | 'list' }> => (m.kind === 'saved' || m.kind === 'list') && !m.undone);
    const last = target && s.transactions.find((t) => t.id === (target.kind === 'saved' ? target.ids[0] : target.groups[0]?.[0]));
    const edit = talk ? null : readEdit(plain, all, today(), last?.type === 'income');
    const cmd = talk || edit || isQuestion(plain) ? null : readCommand(plain, all, view, today());
    // A day said once for a one-line list applies to every item.
    const dated = plain.includes('\n') ? { text: plain, date: undefined } : splitDate(plain, today());
    const list = talk || edit || cmd ? null : listLines(dated.text);
    const read = (x: string) => readEntry(splitDate(x, today()).text, all, view);
    if (talk) {
      const chips = talk.topic === 'hi' ? [groups[0][1][0], groups[1][1][0], groups[2][1][2]] : talk.topic === 'help' ? ['Grocery 250, Fuel 300', 'Budget dining 800', 'Moved 500 from bank to cash', groups[1][1][2]] : undefined;
      reply = { kind: 'bot', text: talk.text, chips };
    } else if (edit) {
      // Changing or deleting the last entry never uses a free voice entry.
      reply = fixLast(edit, target, last);
    } else if (cmd) {
      if (cmd.kind === 'unclear') reply = { kind: 'hint', text: cmd.text };
      else if (cmd.kind === 'budget') {
        const prevLimit = s.budgets.find((b) => b.categoryId === cmd.categoryId)?.monthlyLimit;
        s.setBudget({ categoryId: cmd.categoryId, monthlyLimit: cmd.limit });
        reply = { kind: 'cmd', cmd, state: 'done', prevLimit };
      } else if (cmd.kind === 'category') {
        const same = s.categories.find((c) => normalize(c.name) === normalize(cmd.name));
        reply = same
          ? { kind: 'hint', text: `You already have “${same.name}”.` }
          : { kind: 'cmd', cmd, state: 'done', newId: s.addCategory({ name: cmd.name, icon: 'pricetag-outline', color: '#6D4C41', kind: 'want' }) };
      } else reply = { kind: 'cmd', cmd, state: 'ask' };
    } else if (isQuestion(plain)) {
      const a = answerQuestion(plain, data, money);
      reply = a ? { kind: 'answer', answer: a } : { kind: 'hint', text: 'I can answer from what you have recorded in FamilyFin: spending, balances, bills due, budgets, who owes you, income and loans. Try “Food spend this month?”' };
    } else if (list) {
      // A whole list is one free use.
      const readable = list.items.filter((x) => entryTxns(read(x), today()).length);
      if (!readable.length) reply = { kind: 'hint', text: HINTS.noAccount ?? '' };
      else if (!allowed()) return keep(said);
      else {
        const groups = readable.map((x) => save(x, dated.date)!.ids);
        reply = { kind: 'list', groups, skipped: [...list.skipped, ...list.items.filter((x) => !readable.includes(x))] };
      }
    } else {
      const entry = read(plain);
      if (!entryTxns(entry, today()).length) reply = { kind: 'hint', text: HINTS[entry.kind] ?? '', transfer: entry.kind === 'transfer', chips: entry.kind === 'noAmount' ? [groups[0][1][0], groups[1][1][0]] : undefined };
      else if (!allowed()) return keep(said);
      else reply = { kind: 'saved', ...save(plain)! };
    }
    setMsgs((m) => [...m, { id: nextId.current++, me: said, ...reply }]);
  };

  /** "Change that to 54", "make it cash", "that was yesterday", "delete that": the last entry or list. */
  const fixLast = (edit: ChatEdit, target: Extract<Msg, { kind: 'saved' | 'list' }> | undefined, t: Transaction | undefined): Reply => {
    const s = useStore.getState();
    if (!target || !t) return { kind: 'hint', text: 'There is nothing to change yet. Add an entry first, then say “change that to 54”.' };
    if (edit.kind === 'delete') {
      const ids = target.kind === 'saved' ? target.ids : target.groups.flat();
      for (const x of ids) s.deleteTransaction(x);
      setMsgs((m) => m.map((x) => (x.id === target.id ? { ...x, undone: true } : x)));
      return { kind: 'fix', target: target.id, ids };
    }
    if (target.kind === 'list') return { kind: 'hint', text: 'Tap a row in the list above to change it.' };
    if (target.entry.kind !== 'txn' && target.entry.kind !== 'remit') return { kind: 'hint', text: 'Tap Edit on the entry above to change a split, loan or transfer.' };
    const patch = { ...edit.patch };
    if (patch.categoryId && s.categories.find((c) => c.id === patch.categoryId)?.kind === 'income' !== (t.type === 'income')) delete patch.categoryId;
    if (!Object.keys(patch).length) return { kind: 'hint', text: 'I could not tell what to change. Try “change that to 54”, “make it cash” or “that was yesterday”.' };
    const acc = (id?: string) => s.accounts.find((a) => a.id === id);
    if (patch.accountId && curOf(acc(patch.accountId), s.settings) !== curOf(acc(t.accountId), s.settings)) return { kind: 'hint', text: 'That account is in another currency. Tap Edit on the entry to change it.' };
    const before = Object.fromEntries(Object.keys(patch).map((k) => [k, t[k as keyof Transaction]])) as Partial<Transaction>;
    s.updateTransaction(t.id, patch);
    return { kind: 'fix', target: target.id, ids: [t.id], patch, before };
  };

  /** Puts back what a fix changed or deleted. */
  const unfix = (m: Extract<Msg, { kind: 'fix' }>) => {
    const s = useStore.getState();
    if (m.before) s.updateTransaction(m.ids[0], m.before);
    else {
      for (const x of m.ids) s.restoreTransaction(x);
      setMsgs((all) => all.map((x) => (x.id === m.target ? { ...x, undone: false } : x)));
    }
    setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, reverted: true } : x)));
  };

  const setCmd = (id: number, patch: Partial<Extract<Msg, { kind: 'cmd' }>>) => setMsgs((m) => m.map((x) => (x.id === id && x.kind === 'cmd' ? { ...x, ...patch } : x)));

  /** Confirms, cancels or undoes a set-up message. */
  const act = (m: Extract<Msg, { kind: 'cmd' }>, what: 'add' | 'cancel' | 'undo' | 'edit') => {
    const s = useStore.getState();
    const c = m.cmd;
    if (what === 'cancel') return setCmd(m.id, { state: 'cancelled' });
    if (what === 'edit' && c.kind === 'account') {
      setCmd(m.id, { state: 'cancelled' });
      return router.push({ pathname: '/account-form', params: { type: c.type, name: c.name, balance: c.balance ? String(c.balance) : undefined } });
    }
    if (what === 'add') {
      if (c.kind === 'account') setCmd(m.id, { state: 'done', newId: s.addAccount({ name: c.name, type: c.type, currency: c.currency, openingBalance: c.type === 'credit_card' ? 0 : (c.balance ?? 0), creditLimit: c.type === 'credit_card' ? c.balance : undefined }) });
      if (c.kind === 'goal') {
        s.addGoal({ name: c.name, target: c.target, saved: 0, deadline: c.deadline, currency: c.currency });
        setCmd(m.id, { state: 'done', newId: useStore.getState().goals.at(-1)?.id });
      }
      return;
    }
    // undo
    if (c.kind === 'budget') s.setBudget({ categoryId: c.categoryId, monthlyLimit: m.prevLimit ?? 0 });
    if (c.kind === 'category' && m.newId) s.deleteCategory(m.newId);
    if (c.kind === 'account' && m.newId) s.deleteAccount(m.newId);
    if (c.kind === 'goal' && m.newId) s.deleteGoal(m.newId);
    setCmd(m.id, { state: 'undone' });
  };

  const listen = async () => {
    setError('');
    if (!speech) return setError('Voice input works in the installed app. Type it instead.');
    const m = speech.ExpoSpeechRecognitionModule;
    if (listening) return m.stop();
    const perm = await m.requestPermissionsAsync();
    if (!perm.granted) return setError('Allow microphone access for FamilyFin in your phone settings.');
    setText('');
    setSaid('');
    heard.current = '';
    sent.current = false;
    setListening(true);
    const st = useStore.getState();
    m.start({
      lang: getLocales()[0]?.languageTag ?? 'en-IN',
      interimResults: true,
      maxAlternatives: 3,
      // Keep listening until the mic is tapped again (Android 13+ and iOS); older Android stops after a pause.
      continuous: Platform.OS === 'ios' || Number(Platform.Version) >= 33,
      // Words the recogniser should expect: your categories, accounts, people and money words.
      contextualStrings: [
        ...st.categories.map((c) => c.name),
        ...st.accounts.filter((a) => !a.archived && a.type !== 'people').map((a) => a.name),
        ...personBalances(st.transactions).map((p) => p.person),
        ...['dirhams', 'rupees', 'split with', 'lent', 'borrowed', 'paid back', 'salary', 'yesterday', 'budget', 'goal', 'transfer', 'cash', 'card'],
      ].slice(0, 100),
      androidIntentOptions: { EXTRA_SPEECH_INPUT_COMPLETE_SILENCE_LENGTH_MILLIS: 2500, EXTRA_SPEECH_INPUT_POSSIBLY_COMPLETE_SILENCE_LENGTH_MILLIS: 2500 },
    });
  };

  // Opened from Siri / Google Assistant with familyfin://voice?text=…, or from the mic on Home (?listen=1)
  useEffect(() => {
    // Runs once on open; the reply has to be added after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.text) send(params.text, true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // The speech module is native-only (not in the browser preview or Expo Go).
  useEffect(() => {
    if (Platform.OS === 'web') return;
    import('expo-speech-recognition').then(setSpeech).catch(() => setSpeech(null));
  }, []);

  useEffect(() => {
    if (!speech) return;
    const m = speech.ExpoSpeechRecognitionModule;
    const subs = [
      m.addListener('result', (ev) => {
        if (sent.current) return;
        // Prefer a hearing with an amount in it ("fuel 300" over "fuel three hundred" misheard).
        const best = (ev.results.find((x) => /\d/.test(x.transcript)) ?? ev.results[0])?.transcript.trim() ?? '';
        const said = [heard.current, best].filter(Boolean).join(heard.current.includes('\n') ? '\n' : ' ');
        setText(said);
        viaMic.current = true;
        // Nothing is saved until you check it and tap send.
        if (ev.isFinal) heard.current = said;
      }),
      m.addListener('end', () => {
        setListening(false);
        setCheck(true);
      }),
      m.addListener('error', (ev) => {
        setListening(false);
        if (ev.error !== 'no-speech' && ev.error !== 'aborted') setError('Could not hear that. Try again or type it.');
      }),
    ];
    if (params.listen) Promise.resolve().then(listen); // start listening once the mic is ready (opened from the mic on Home)
    return () => subs.forEach((s) => s.remove());
  }, [speech]); // eslint-disable-line react-hooks/exhaustive-deps

  // When you stop speaking, a long sentence is put in the box in its short form (same entry, fewer words).
  useEffect(() => {
    if (!check || !viaMic.current) return;
    const h = heardEntry(text, all, today(), view);
    if (!h?.short) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSaid(text);
    setText(h.short);
  }, [check]); // eslint-disable-line react-hooks/exhaustive-deps

  // An entry that moves money needs an account; the arrow waits for one (Which account? under the box).
  const needAccount = useMemo(() => !listening && !!text.trim() && !!accountAsk(text, all, view, today()), [listening, text, all, view]);

  const undo = (id: number, ids: string[]) => {
    for (const x of ids) useStore.getState().deleteTransaction(x);
    setMsgs((m) => m.map((x) => (x.id === id ? { ...x, undone: true } : x)));
  };

  const saved = msgs.reduce((n, m) => n + ('undone' in m && m.undone ? 0 : m.kind === 'saved' ? 1 : m.kind === 'list' ? m.groups.length : 0), 0);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.primarySoft }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Done</Text>
            </Pressable>
          ),
        }}
      />
      {pdf.reader}
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} onLayout={() => scroll.current?.scrollToEnd({ animated: false })} keyboardShouldPersistTaps="handled">
        <FreeUsesLeft kind="voice" />
        {!msgs.length && !text.trim() ? (
          <View style={{ gap: 6, paddingTop: 4 }}>
            <Text style={[styles.itemSub, { textAlign: 'center', marginVertical: 8 }]}>Type or speak like a message.{'\n'}Suggestions appear as you type.</Text>
            {usual.length ? (
              <View style={{ gap: 7, marginTop: 6 }}>
                <Text style={chipTitle}>Again?</Text>
                {/* Your repeats fill the box (the "Will save" card shows the account) instead of saving at once. */}
                <Chips items={usual} onPick={setText} label={(x) => x.replace(/ from .*$/, '')} />
              </View>
            ) : null}
            {(moreExamples ? groups : ([['Try', tryFirst]] as [string, string[]][])).map(([title, items]) => (
              <View key={title} style={{ gap: 7, marginTop: 6 }}>
                <Text style={chipTitle}>{title}</Text>
                <Chips items={items} onPick={send} />
              </View>
            ))}
            <Pressable onPress={() => setMoreExamples((x) => !x)} accessibilityRole="button" style={{ marginTop: 8, alignSelf: 'flex-start' }}>
              <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 13.5 }}>{moreExamples ? 'Fewer examples ‹' : 'More examples ›'}</Text>
            </Pressable>
            {showNuts ? (
              <View style={{ alignItems: 'center', marginTop: 24, gap: 4 }}>
                <Nuts height={140} />
                <Text style={{ fontSize: 18, fontWeight: '800', color: colors.text, marginTop: 6 }}>Hi! I’m Nutty 🐿️</Text>
                <Text style={[styles.itemSub, { textAlign: 'center', maxWidth: 300 }]}>I’m listening. Tell me what you spent, or ask me about your money.</Text>
              </View>
            ) : null}
          </View>
        ) : null}
        {msgs.map((m) => (
          <View key={m.id} style={{ gap: 8 }}>
            <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: colors.primary, borderRadius: 18, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 9 }}>
              <Text style={{ color: '#fff', fontSize: 15 }}>{m.me}</Text>
            </View>
            {m.kind === 'saved' ? <SavedCard ids={m.ids} entry={m.entry} undone={m.undone} onUndo={() => undo(m.id, m.ids)} /> : null}
            {m.kind === 'answer' ? <AnswerCard a={m.answer} money={money} /> : null}
            {m.kind === 'list' ? (
              <ListCard
                groups={m.groups}
                skipped={m.skipped}
                undone={m.undone}
                onFix={(x) => setText(`${x} `)}
                onUndo={() => {
                  for (const x of m.groups.flat()) useStore.getState().deleteTransaction(x);
                  setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, undone: true } : x)));
                }}
              />
            ) : null}
            {m.kind === 'cmd' ? <CmdCard m={m} onAct={(what) => act(m, what)} /> : null}
            {m.kind === 'statement' ? <StatementCard file={m.file} read={pdf.read} /> : null}
            {m.kind === 'fix' ? <FixCard m={m} onRevert={() => unfix(m)} /> : null}
            {m.kind === 'hint' ? (
              <View style={{ alignSelf: 'flex-start', maxWidth: '90%', backgroundColor: colors.warningSoft, borderRadius: 12, padding: 11, gap: 6 }}>
                <Text style={{ color: colors.text, fontSize: 13.5 }}>{m.text}</Text>
                {m.transfer ? (
                  <Pressable onPress={() => router.push('/add?type=transfer')} accessibilityRole="link">
                    <Text style={{ color: colors.primary, fontWeight: '700' }}>Open Transfer ›</Text>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {m.kind === 'bot' ? (
              <View style={{ alignSelf: 'flex-start', maxWidth: '88%', backgroundColor: colors.card, borderRadius: 14, borderBottomLeftRadius: 4, padding: 12, borderWidth: 1, borderColor: colors.border }}>
                <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20 }}>{m.text}</Text>
              </View>
            ) : null}
            {(m.kind === 'bot' || m.kind === 'hint') && m.chips ? <Chips items={m.chips} onPick={send} /> : null}
          </View>
        ))}
        {saved > 1 ? (
          <Text style={{ alignSelf: 'center', backgroundColor: colors.primarySoft, color: colors.primary, fontWeight: '700', fontSize: 12.5, paddingHorizontal: 12, paddingVertical: 5, borderRadius: 12, overflow: 'hidden' }}>{saved} saved</Text>
        ) : null}
      </ScrollView>
      {listening && text.trim() ? <HeardCard text={text} /> : null}
      {!listening && said && text.trim() ? (
        <Text style={[styles.itemSub, { paddingHorizontal: 16, paddingBottom: 6, fontStyle: 'italic' }]} numberOfLines={3}>
          You said: “{said}” ·{' '}
          <Text
            onPress={() => {
              setText(said);
              setSaid('');
            }}
            accessibilityRole="button"
            style={{ color: colors.primary, textDecorationLine: 'underline', fontStyle: 'normal' }}
          >
            Use what I said
          </Text>
        </Text>
      ) : null}
      {!listening && text.trim() ? <Assist text={text} onFill={setText} /> : null}
      {error ? <Text style={{ color: colors.danger, textAlign: 'center', paddingHorizontal: 16 }}>{error}</Text> : null}
      {listening && !text.trim() ? <SayItShort /> : null}
      {listening ? <Text style={[styles.itemSub, { textAlign: 'center', paddingTop: 6 }]}>Listening… tap the red button when you finish.</Text> : check && text ? <Text style={[styles.itemSub, { textAlign: 'center', paddingTop: 6 }]}>{needAccount ? 'Pick an account, then tap the arrow to save.' : 'Check it, then tap the arrow to save.'}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + insets.bottom, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Pressable onPress={() => setAttach(true)} accessibilityRole="button" accessibilityLabel="Attach a statement or bill" style={{ width: 40, height: 44, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="attach" size={24} color={colors.primary} />
        </Pressable>
        <TextInput
          value={text}
          onChangeText={(x) => {
            if (!x) {
              viaMic.current = false;
              setCheck(false);
            }
            setText(x);
          }}
          placeholder={listening ? 'Listening…' : 'Add or ask anything…'}
          placeholderTextColor={colors.muted}
          autoFocus={!params.listen && !params.text}
          multiline
          // Lists are one per line; Enter adds a new line, the arrow sends.
          accessibilityLabel="Describe an expense or ask a question"
          style={[styles.input, { flex: 1, borderRadius: 22, marginBottom: 0, maxHeight: 140, textAlignVertical: 'center', borderWidth: 1, borderColor: listening ? colors.primary : colors.border }]}
        />
        <Pressable onPress={listen} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Speak'} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: listening ? colors.danger : colors.primarySoft }}>
          <Icon name={listening ? 'stop' : 'mic'} size={20} color={listening ? '#fff' : colors.primary} />
        </Pressable>
        <Pressable onPress={() => send(text)} disabled={!text.trim() || needAccount} accessibilityRole="button" accessibilityLabel={needAccount ? 'Send – pick an account first' : 'Send'} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, opacity: text.trim() && !needAccount ? 1 : 0.5 }}>
          <Icon name="arrow-up" size={22} color="#fff" />
        </Pressable>
      </View>
      <KeyboardSpace bottomInset={insets.bottom} />
      <Modal
        visible={attach}
        transparent
        animationType="slide"
        onRequestClose={() => setAttach(false)}
        onDismiss={() => {
          if (!pdfAfterClose.current) return;
          pdfAfterClose.current = false;
          openPdf();
        }}
      >
        <Pressable style={{ flex: 1, backgroundColor: '#0006' }} onPress={() => setAttach(false)} accessibilityLabel="Close" />
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 18, paddingBottom: 18 + insets.bottom, gap: 4 }}>
          <Text style={[styles.sectionTitle, { marginBottom: 6 }]}>Attach</Text>
          {(
            [
              ['pdf', 'document-text-outline', 'Card or bank statement (PDF)', 'Adds every transaction, read on your phone'],
              ['csv', 'grid-outline', 'CSV or Excel file', 'Opens Import'],
              ['photo', 'receipt-outline', 'Bill or receipt photo', 'Reads one bill'],
            ] as const
          ).map(([what, icon, title, sub]) => (
            <Pressable key={what} onPress={() => attachFile(what)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingVertical: 12, borderBottomWidth: what === 'photo' ? 0 : 1, borderBottomColor: colors.border }}>
              <Icon name={icon} size={24} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>{title}</Text>
                <Text style={styles.itemSub}>{sub}</Text>
              </View>
            </Pressable>
          ))}
        </View>
      </Modal>
    </View>
  );
}

/**
 * Room for the keyboard under the message bar, as tall as the keyboard itself. Measuring the screen
 * (KeyboardAvoidingView) left the bar behind the keyboard on some Android phones.
 */
function KeyboardSpace({ bottomInset }: { bottomInset: number }) {
  const { height } = useReanimatedKeyboardAnimation();
  // The bar already pads for the navigation bar, which the keyboard covers.
  const style = useAnimatedStyle(() => ({ height: Math.max(-height.value - bottomInset, 0) }));
  return <Animated.View style={[style, { backgroundColor: colors.card }]} />;
}

/** While typing: your past entries, the right word after "from" / "category", sentence shapes, and a preview. */
function Assist({ text, onFill }: { text: string; onFill: (x: string) => void }) {
  const all = useAllData();
  const view = viewCode(all.settings);
  const day = today();
  const hints = useMemo(() => chatHints(text, all, view, day), [text, all, view, day]);
  const preview = useMemo(() => chatPreview(text, all, view, day), [text, all, view, day]);
  const s = all.settings;
  const accName = (id?: string) => all.accounts.find((a) => a.id === id)?.name ?? '';
  const fmt = (n: number, accountId?: string) => fmtIn(n, curOf(all.accounts.find((a) => a.id === accountId), s), s.hideAmounts, s.currency, s.currencyCode, s.locale);

  let card: { good: boolean; icon: string; tint: string; title: string; amount?: string; sub?: string } | null = null;
  if (preview && !preview.ok && !(preview.soft && hints.sections.length)) card = { good: false, icon: 'alert-circle-outline', tint: colors.warning, title: preview.text };
  else if (preview && 'count' in preview) card = { good: true, icon: 'list-outline', tint: colors.success, title: `${preview.count} entries, one per line` };
  else if (preview && 'entry' in preview) {
    const e = preview.entry;
    const when = dayLabel(preview.date);
    if (e.kind === 'txn') {
      const cat = all.categories.find((c) => c.id === e.categoryId);
      const shop = e.merchant && !normalize(cat?.name ?? '').includes(normalize(e.merchant)) ? ` · ${e.merchant}` : '';
      card = { good: true, icon: cat?.icon ?? 'pricetag-outline', tint: cat?.color ?? colors.primary, title: `${cat?.name ?? 'Other'}${shop}`, amount: `${e.type === 'income' ? '+' : '−'}${fmt(e.amount, e.accountId)}`, sub: `${accName(e.accountId)} · ${when}${e.spreadMonths ? ` · spread over ${e.spreadMonths} months` : ''}` };
    } else if (e.kind === 'remit') card = { good: true, icon: 'home-outline', tint: colors.primary, title: 'Money sent home', amount: fmt(e.amount, e.accountId), sub: `${accName(e.accountId)} · ${when}` };
    else if (e.kind === 'split') card = { good: true, icon: 'people-outline', tint: colors.primary, title: `Split with ${e.people.join(', ')}`, amount: fmt(e.total, e.accountId), sub: `${accName(e.accountId)} · ${when}` };
    else if (e.kind === 'lend') card = { good: true, icon: 'people-outline', tint: colors.primary, title: entryTxns(e, preview.date)[0]?.note ?? e.person, amount: fmt(e.amount, e.accountId), sub: `${accName(e.accountId)} · ${when}` };
    else if (e.kind === 'move') card = { good: true, icon: 'swap-horizontal', tint: colors.primary, title: `${accName(e.accountId)} → ${accName(e.toAccountId)}`, amount: fmt(e.amount, e.accountId), sub: when };
  }
  // No account named: ask for one (its currency decides the entry's). Last time's account for this shop first, then the most used.
  const ask = useMemo(() => accountAsk(text, all, view, day), [text, all, view, day]);
  const askAccount = ask?.needAccount ? [...usedAccounts(all)].filter((a) => !ask.currency || curOf(a, s) === ask.currency).sort((a, b) => Number(b.id === ask.lastId) - Number(a.id === ask.lastId)).slice(0, 3) : [];
  // Puts a pick where the unknown words were ("from Mashreq bank" → "from Emirates NBD").
  const swap = (phrase: string, to: string) => text.replace(new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i'), to);
  const pick = (name: string) => (ask?.items ? `from ${name}\n${ask.items.join('\n')}` : ask?.newAccount ? swap(ask.newAccount.phrase, `from ${name}`) : `${text.trim()} from ${name}`);
  const newCat = ask?.newCategory;
  const suggested = newCat && all.categories.find((c) => c.id === newCat.suggestedId && !c.id.startsWith('other'));
  const next = askAccount.length ? hints.next.filter((x) => !x.label.startsWith('from ')) : hints.next;
  if ((askAccount.length || newCat) && card?.good) card = null;
  if (!hints.sections.length && !next.length && !card && !askAccount.length && !newCat) return null;
  const pending = preview && 'entry' in preview ? preview.entry : undefined;
  const summary0 = ask?.items ? `${ask.items.length} entries · one account for all` : pending && 'amount' in pending ? [pending.kind === 'txn' ? (pending.merchant ?? '') : pending.kind === 'lend' ? pending.person : '', String(pending.amount)].filter(Boolean).join(' · ') : pending?.kind === 'split' ? `${pending.merchant} · ${pending.total}` : '';
  const summary = pending && 'accountSaid' in pending && pending.accountSaid && !ask?.needAccount ? `${summary0} · ${accName(pending.accountId)}` : summary0;
  const chip = (strong: boolean) => ({ backgroundColor: strong ? colors.primary : colors.card, borderWidth: 1, borderColor: strong ? colors.primary : colors.border, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 6 });

  return (
    <View style={{ paddingHorizontal: 12, paddingBottom: 8, gap: 8, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      {hints.sections.length ? (
        <ScrollView style={{ maxHeight: 220, backgroundColor: colors.card, borderRadius: 14, borderWidth: 1, borderColor: colors.border }} keyboardShouldPersistTaps="always">
          {hints.sections.map((sec) => (
            <View key={sec.title}>
              <Text style={{ fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: colors.muted, textTransform: 'uppercase', paddingHorizontal: 12, paddingTop: 9, paddingBottom: 3 }}>{sec.title}</Text>
              {sec.items.map((x) => {
                const cat = x.categoryId ? all.categories.find((c) => c.id === x.categoryId) : undefined;
                const icon = cat?.icon ?? (x.accountId ? 'wallet-outline' : sec.kind === 'template' ? 'create-outline' : sec.title === 'Person' ? 'person-outline' : 'time-outline');
                return (
                  <Pressable key={x.fill + x.title} onPress={() => onFill(x.fill)} accessibilityRole="button" accessibilityLabel={`Use ${x.title}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingVertical: 8, borderTopWidth: 1, borderTopColor: colors.border }}>
                    <View style={{ width: 28, height: 28, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: `${cat?.color ?? colors.primary}22` }}>
                      <Icon name={icon as never} size={16} color={cat?.color ?? colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontSize: 14 }} numberOfLines={sec.kind === 'template' ? 2 : 1}>{x.title}</Text>
                      {x.sub ? <Text style={styles.itemSub} numberOfLines={1}>{x.sub}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
          ))}
        </ScrollView>
      ) : null}
      {newCat ? (
        <View style={{ borderRadius: 12, padding: 9, gap: 6, borderWidth: 1, backgroundColor: colors.warningSoft, borderColor: `${colors.warning}66` }}>
          <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, color: colors.warning }}>NOT READY · NO CATEGORY “{newCat.name.toUpperCase()}”</Text>
          {summary ? <Text style={{ color: colors.text, fontSize: 13.5 }}>{summary}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <Pressable
              onPress={() => useStore.getState().addCategory({ name: newCat.name, icon: 'pricetag-outline', color: '#6D4C41', kind: pending?.kind === 'txn' && pending.type === 'income' ? 'income' : 'want' })}
              accessibilityRole="button"
              style={chip(true)}
            >
              <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>+ Create “{newCat.name}”</Text>
            </Pressable>
            {suggested ? (
              <Pressable onPress={() => onFill(swap(newCat.phrase, `in ${suggested.name}`))} accessibilityRole="button" style={chip(false)}>
                <Text style={{ color: colors.primary, fontSize: 13 }}>{suggested.name} · suggested</Text>
              </Pressable>
            ) : null}
            <Pressable onPress={() => onFill(swap(newCat.phrase, 'in Other'))} accessibilityRole="button" style={chip(false)}>
              <Text style={{ color: colors.primary, fontSize: 13 }}>Other</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
      {askAccount.length ? (
        <View style={{ borderRadius: 12, padding: 9, gap: 6, borderWidth: 1, backgroundColor: colors.warningSoft, borderColor: `${colors.warning}66` }}>
          <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, color: colors.warning }}>{ask?.newAccount ? `NOT READY · NO ACCOUNT “${ask.newAccount.name.toUpperCase()}”` : 'NOT READY · WHICH ACCOUNT?'}</Text>
          {summary && !newCat ? <Text style={{ color: colors.text, fontSize: 13.5 }}>{summary}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {ask?.newAccount ? (
              <Pressable onPress={() => router.push({ pathname: '/account-form', params: { type: ask.newAccount!.card ? 'credit_card' : 'bank', name: ask.newAccount!.name } })} accessibilityRole="button" style={chip(true)}>
                <Text style={{ color: '#fff', fontSize: 13, fontWeight: '700' }}>+ Add {ask.newAccount.name} account</Text>
              </Pressable>
            ) : null}
            {askAccount.map((a) => {
              const last = a.id === ask?.lastId;
              return (
                <Pressable key={a.id} onPress={() => onFill(pick(a.name))} accessibilityRole="button" accessibilityLabel={`From ${a.name}${last ? ', used last time' : ''}`} style={{ backgroundColor: last ? colors.primarySoft : colors.card, borderWidth: 1, borderColor: last ? colors.primary : colors.border, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 6 }}>
                  <Text style={{ color: colors.primary, fontSize: 13, fontWeight: last ? '700' : '400' }}>
                    {a.name}
                    {twoCurrency(s) ? ` · ${curOf(a, s)}` : ''}
                    {last ? ' · last time' : ''}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </View>
      ) : null}
      {next.length ? (
        <ScrollView horizontal keyboardShouldPersistTaps="always" showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
          {next.map((x) => (
            <Pressable key={x.label} onPress={() => onFill(x.fill)} accessibilityRole="button" style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 6 }}>
              <Text style={{ color: colors.primary, fontSize: 13 }}>{x.label}</Text>
            </Pressable>
          ))}
        </ScrollView>
      ) : null}
      {card ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, borderRadius: 12, padding: 9, borderWidth: 1, backgroundColor: card.good ? colors.successSoft : colors.warningSoft, borderColor: card.good ? `${colors.success}55` : `${colors.warning}66` }}>
          <Icon name={card.icon as never} size={18} color={card.tint} />
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 10.5, fontWeight: '800', letterSpacing: 0.6, color: card.good ? colors.success : colors.warning }}>{card.good ? '✓ WILL SAVE' : 'NOT READY YET'}</Text>
            <Text style={{ color: colors.text, fontSize: 13.5, fontWeight: card.good ? '700' : '400' }} numberOfLines={2}>{card.title}</Text>
            {card.sub ? <Text style={styles.itemSub} numberOfLines={1}>{card.sub}</Text> : null}
          </View>
          {card.amount ? <Text style={{ fontWeight: '800', color: colors.text, fontSize: 14 }}>{card.amount}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Your accounts, most used first. */
function usedAccounts(all: ReturnType<typeof useAllData>) {
  const used = (id: string) => all.transactions.filter((t) => t.accountId === id).length;
  return all.accounts.filter((a) => !a.archived && a.type !== 'people').sort((a, b) => used(b.id) - used(a.id));
}

/** While you speak: what has been understood so far, so you can stop once it has everything. */
function HeardCard({ text }: { text: string }) {
  const all = useAllData();
  const view = viewCode(all.settings);
  const day = today();
  const h = useMemo(() => heardEntry(text, all, day, view), [text, all, day, view]);
  if (!h) return null;
  const s = all.settings;
  const acc = all.accounts.find((a) => a.id === h.accountId);
  const cat = h.categoryId && !h.categoryId.startsWith('other') ? all.categories.find((c) => c.id === h.categoryId) : undefined;
  const rows: [string, string | undefined, string][] = [
    ['Amount', h.amount ? fmtIn(h.amount, h.currency, s.hideAmounts, s.currency, s.currencyCode, s.locale) : undefined, 'say the amount'],
    ['For', h.merchant, 'say what it was for'],
    ['Category', h.newCategory ? undefined : cat?.name, h.newCategory ? `“${h.newCategory}” is new` : 'say the category'],
    ['From', acc?.name, h.newAccount ? `“${h.newAccount}” is new` : 'say the account (needed)'],
    ['When', dayLabel(h.date), ''],
  ];
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 8, padding: 10, borderRadius: 14, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.card, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <Text style={{ fontWeight: '800', color: colors.text, marginBottom: 2 }}>Heard so far</Text>
      {rows.map(([label, value, ask]) => (
        <View key={label} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 }}>
          <Text style={{ color: colors.text, fontSize: 13.5 }}>{label}</Text>
          <Text style={{ fontSize: 13.5, fontWeight: '700', color: value ? colors.success : colors.warning }} numberOfLines={1}>
            {value ? `✓ ${value}` : `… ${ask}`}
          </Text>
        </View>
      ))}
    </View>
  );
}

/** Shown while listening, before anything is heard: the short way to say an entry. */
function SayItShort() {
  const all = useAllData();
  const acc = usedAccounts(all)[0]?.name ?? 'Cash';
  const s = all.settings;
  const other = twoCurrency(s) ? (viewCode(s) === s.currencyCode ? s.homeCurrency! : s.currencyCode) : undefined;
  return (
    <View style={{ marginHorizontal: 12, marginBottom: 4, padding: 10, borderRadius: 14, backgroundColor: colors.primarySoft, maxWidth: 760, width: '100%', alignSelf: 'center' }}>
      <Text style={{ color: colors.text, fontSize: 13.5 }}>
        Say it short: <Text style={{ fontWeight: '800' }}>“250 haircut beauty {acc}”</Text>
      </Text>
      {other ? (
        <Text style={{ color: colors.text, fontSize: 13.5 }}>
          Other currency: <Text style={{ fontWeight: '800' }}>“500 {spokenCurrency(other)} groceries”</Text>
        </Text>
      ) : null}
      <Text style={styles.itemSub}>Amount · what · category · account</Text>
    </View>
  );
}

const chipTitle = { fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, color: colors.muted, textTransform: 'uppercase' } as const;

/** Example lines to tap; tapping sends one like a message. */
function Chips({ items, onPick, label = (x) => x }: { items: string[]; onPick: (x: string) => void; label?: (x: string) => string }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
      {items.map((x) => (
        <Pressable key={x} onPress={() => onPick(x)} accessibilityRole="button" style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 7 }}>
          <Text style={{ color: colors.primary, fontSize: 13 }}>{label(x)}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function SavedCard({ ids, entry, undone, onUndo }: { ids: string[]; entry: ChatEntry; undone?: boolean; onUndo: () => void }) {
  const txns = useStore(useShallow((s) => s.transactions.filter((x) => ids.includes(x.id))));
  const all = useStore(useShallow((s) => s.transactions));
  const t = txns.find((x) => x.id === ids[0]);
  const cat = useStore((s) => s.categories.find((c) => c.id === t?.categoryId));
  const settings = useStore((s) => s.settings);
  // A txn can be changed by chat later ("make it cash"), so read its account from the store.
  const accId = entry.kind === 'lend' || entry.kind === 'split' ? entry.accountId : t?.accountId;
  const acc = useStore((s) => s.accounts.find((a) => a.id === accId));
  if (undone || !t) return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone – not saved.</Text>;
  const code = curOf(acc, settings);
  const fmt = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  const otherCur = code !== viewCode(settings);

  const catName = cat?.name ?? 'Other';
  // "Groceries · Groceries" reads twice: show the shop only when it adds something.
  let title = t.merchant && !normalize(catName).includes(normalize(t.merchant)) ? `${catName} · ${t.merchant}` : catName;
  let sub = `${acc?.name ?? ''} · ${dayLabel(t.date)}`;
  let amount = `−${fmt(t.amount)}`;
  let tone = colors.danger;
  let icon = cat?.icon ?? 'pricetag-outline';
  let tint = cat?.color ?? colors.primary;
  const pills: { text: string; good: boolean }[] = [];
  if (t.type === 'income') [amount, tone] = [`+${fmt(t.amount)}`, colors.success];
  if (entry.kind === 'move') {
    const to = useStore.getState().accounts.find((a) => a.id === entry.toAccountId);
    [title, sub, amount, tone, icon, tint] = [`${acc?.name ?? ''} → ${to?.name ?? ''}`, `Transfer · ${dayLabel(t.date)} · both balances updated`, fmt(t.amount), colors.text, 'swap-horizontal', colors.primary];
  }
  if (entry.kind === 'split') {
    sub = `Your share of ${fmt(entry.total)} · ${sub}`;
    for (const x of txns.filter((y) => y.person)) pills.push({ text: `${x.person} owes ${fmt(x.amount)}`, good: true });
  }
  if (entry.kind === 'lend') {
    const bal = personBalances(all).find((p) => normalize(p.person) === normalize(entry.person))?.balance ?? 0;
    title = t.note ?? entry.person;
    icon = entry.dir === 'paidMe' ? 'checkmark-circle-outline' : 'people-outline';
    const inflow = entry.dir === 'borrowed' || entry.dir === 'paidMe';
    [amount, tone, tint] = [`${inflow ? '+' : '−'}${fmt(t.amount)}`, inflow ? colors.success : colors.danger, inflow ? colors.success : colors.primary];
    sub += ' · not spending';
    pills.push(
      Math.abs(bal) < 0.01 ? { text: `${entry.person} is settled`, good: true } : bal > 0 ? { text: `${entry.person} owes you ${fmt(bal)}`, good: true } : { text: `You owe ${entry.person} ${fmt(-bal)}`, good: false },
    );
  }
  return (
    <View style={{ gap: 5 }}>
      <Pressable onPress={() => router.push(`/add?id=${t.id}`)} accessibilityRole="button" accessibilityLabel="Edit this entry" style={{ backgroundColor: colors.card, borderRadius: 14, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: `${tint}22` }}>
          <Icon name={icon} size={20} color={tint} />
        </View>
        <View style={{ flex: 1 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text style={[styles.itemTitle, { flexShrink: 1 }]} numberOfLines={1}>
              {title}
            </Text>
            {otherCur ? <Text style={{ flexShrink: 0, fontSize: 10.5, fontWeight: '800', color: colors.warning, backgroundColor: colors.warningSoft, paddingHorizontal: 5, borderRadius: 5, overflow: 'hidden' }}>{code}</Text> : null}
          </View>
          <Text style={styles.itemSub} numberOfLines={1}>
            {sub}
          </Text>
        </View>
        <Text style={{ fontWeight: '800', fontSize: 15, color: tone }}>{amount}</Text>
      </Pressable>
      {pills.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, paddingLeft: 58 }}>
          {pills.map((p) => (
            <Text key={p.text} style={{ fontSize: 12, fontWeight: '700', paddingHorizontal: 9, paddingVertical: 3, borderRadius: 10, overflow: 'hidden', color: p.good ? colors.success : colors.danger, backgroundColor: p.good ? colors.successSoft : colors.dangerSoft }}>
              {p.text}
            </Text>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 16, paddingLeft: 58 }}>
        <Pressable onPress={() => router.push(`/add?id=${t.id}`)} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 12.5 }}>Edit</Text>
        </Pressable>
        <Pressable onPress={onUndo} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: '600', fontSize: 12.5 }}>Undo</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** "Today", "Yesterday" or the date. */
function dayLabel(date: string) {
  const t = today();
  return date === t ? 'Today' : date === splitDate('yesterday', t).date ? 'Yesterday' : formatDate(date);
}

/** What "change that…" or "delete that" did to the last entry, with a way back. */
function FixCard({ m, onRevert }: { m: Extract<Msg, { kind: 'fix' }>; onRevert: () => void }) {
  const t = useStore((s) => s.transactions.find((x) => x.id === m.ids[0]));
  const accounts = useStore((s) => s.accounts);
  const cats = useStore((s) => s.categories);
  const settings = useStore((s) => s.settings);
  const p = m.patch;
  const code = curOf(accounts.find((a) => a.id === (t?.accountId ?? p?.accountId)), settings);
  const changes = p
    ? [
        p.amount !== undefined ? `amount to ${fmtIn(p.amount, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale)}` : '',
        p.accountId ? `account to ${accounts.find((a) => a.id === p.accountId)?.name ?? ''}` : '',
        p.date ? `date to ${dayLabel(p.date)}` : '',
        p.categoryId ? `category to ${cats.find((c) => c.id === p.categoryId)?.name ?? ''}` : '',
      ].filter(Boolean)
    : [];
  const text = m.reverted ? (p ? 'Change undone.' : 'Restored.') : p ? `✓ Changed ${changes.join(', ')}.` : `Deleted ${m.ids.length > 1 ? `${m.ids.length} entries` : 'it'}. It is in the Recycle bin for 30 days.`;
  return (
    <View style={{ alignSelf: 'flex-start', maxWidth: '90%', backgroundColor: p && !m.reverted ? colors.successSoft : colors.card, borderRadius: 12, padding: 11, gap: 6, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color: colors.text, fontSize: 13.5 }}>{text}</Text>
      {m.reverted ? null : (
        <Pressable onPress={onRevert} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12.5 }}>{p ? 'Undo change' : 'Restore'}</Text>
        </Pressable>
      )}
    </View>
  );
}

/** A list saved from one message: a row per line, one Undo for all. */
function ListCard({ groups, skipped, undone, onUndo, onFix }: { groups: string[][]; skipped: string[]; undone?: boolean; onUndo: () => void; onFix: (line: string) => void }) {
  const firsts = groups.map((g) => g[0]);
  const txns = useStore(useShallow((s) => firsts.map((id) => s.transactions.find((x) => x.id === id)).filter((x) => !!x)));
  const cats = useStore((s) => s.categories);
  const accounts = useStore((s) => s.accounts);
  const settings = useStore((s) => s.settings);
  if (undone || !txns.length) return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone – none of these were saved.</Text>;
  const code = curOf(accounts.find((a) => a.id === txns[0].accountId), settings);
  const fmt = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  const spent = txns.filter((t) => t.type === 'expense').reduce((n, t) => n + t.amount, 0);
  const days = [...new Set(txns.map((t) => dayLabel(t.date)))].join(', ');
  const accs = [...new Set(txns.map((t) => accounts.find((a) => a.id === t.accountId)?.name ?? ''))].join(', ');
  return (
    <View style={{ alignSelf: 'flex-start', width: '92%', backgroundColor: colors.card, borderRadius: 14, padding: 12, gap: 2, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ fontWeight: '800', fontSize: 15, color: colors.success }}>
        ✓ Saved {txns.length} {txns.length === 1 ? 'entry' : 'entries'}{spent ? ` · ${fmt(spent)} spent` : ''}
      </Text>
      <Text style={styles.itemSub}>{`${days} · ${accs}`}</Text>
      {txns.map((t) => {
        const cat = cats.find((c) => c.id === t.categoryId);
        const shop = t.merchant && !normalize(cat?.name ?? '').includes(normalize(t.merchant)) && categoryNamed(t.merchant, cats, t.type === 'income') !== t.categoryId ? t.merchant : '';
        const name = t.type === 'transfer' ? (t.person ?? t.note ?? 'Transfer') : (cat?.name ?? 'Other');
        return (
          <Pressable key={t.id} onPress={() => router.push(`/add?id=${t.id}`)} accessibilityRole="button" accessibilityLabel={`Edit ${name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 6, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <Icon name={(cat?.icon ?? 'pricetag-outline') as never} size={16} color={cat?.color ?? colors.primary} />
            <Text style={{ flex: 1, color: colors.text, fontSize: 13.5 }} numberOfLines={1}>
              {name}
              {shop ? <Text style={styles.itemSub}>{` · ${shop}`}</Text> : null}
            </Text>
            <Text style={{ fontWeight: '700', fontSize: 13.5, color: t.type === 'income' ? colors.success : colors.text }}>{`${t.type === 'income' ? '+' : ''}${fmt(t.amount)}`}</Text>
          </Pressable>
        );
      })}
      {skipped.length ? (
        <View style={{ gap: 6, paddingTop: 8 }}>
          <Text style={{ color: colors.danger, fontSize: 12.5 }}>{`Couldn't read ${skipped.length === 1 ? '1 line' : `${skipped.length} lines`} – add the amount and send:`}</Text>
          <Chips items={skipped} onPick={onFix} />
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', gap: 16, paddingTop: 8 }}>
        <Text style={styles.itemSub}>Tap a row to edit</Text>
        <Pressable onPress={onUndo} accessibilityRole="button">
          <Text style={{ color: colors.primary, fontWeight: '700', fontSize: 12.5 }}>{`Undo all ${txns.length}`}</Text>
        </Pressable>
      </View>
    </View>
  );
}

/** A set-up message: account, budget, goal or category. */
function CmdCard({ m, onAct }: { m: Extract<Msg, { kind: 'cmd' }>; onAct: (what: 'add' | 'cancel' | 'undo' | 'edit') => void }) {
  const cats = useStore((s) => s.categories);
  const txns = useStore((s) => s.transactions);
  const settings = useStore((s) => s.settings);
  const spentNow = useAppData();
  const c = m.cmd;
  const code = 'currency' in c && c.currency ? c.currency : viewCode(settings);
  const fmt = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  if (m.state === 'cancelled') return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Not added.</Text>;
  if (m.state === 'undone') return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone.</Text>;
  let head = '';
  const rows: [string, string][] = [];
  let note = '';
  let extra: { label: string; onPress: () => void } | undefined;
  if (c.kind === 'account') {
    const kind = { bank: 'bank account', cash: 'cash account', credit_card: 'credit card', debit_card: 'debit card', wallet: 'wallet' }[c.type as string] ?? 'account';
    head = m.state === 'ask' ? `New ${kind}` : `✓ ${c.name} added`;
    rows.push(['Name', c.name]);
    if (c.balance) rows.push([c.type === 'credit_card' ? 'Credit limit' : 'Balance today', fmt(c.balance)]);
  }
  if (c.kind === 'goal') {
    head = m.state === 'ask' ? 'New goal' : `✓ Goal “${c.name}” added`;
    rows.push([c.name, fmt(c.target)]);
    if (c.deadline) rows.push([`By ${formatDate(c.deadline)}`, `≈ ${fmt(perMonth(c.target, c.deadline, today()))}/month`]);
  }
  if (c.kind === 'budget') {
    const name = cats.find((x) => x.id === c.categoryId)?.name ?? '';
    const start = today().slice(0, 7);
    const spent = spentNow.transactions.filter((t) => t.type === 'expense' && t.categoryId === c.categoryId && t.date.startsWith(start)).reduce((n, t) => n + t.amount, 0);
    head = `✓ ${name} budget set · ${fmt(c.limit)}/month`;
    note = `Spent so far this month: ${fmt(spent)}`;
  }
  if (c.kind === 'category') {
    head = `✓ Category “${c.name}” added`;
    // Earlier entries filed under Other with this name ("Camping 250") can move across.
    const earlier = txns.filter((t) => t.categoryId === 'other' && t.merchant && normalize(t.merchant).includes(normalize(c.name)));
    if (earlier.length && m.newId) {
      note = `${earlier.length} earlier “${c.name}” ${earlier.length === 1 ? 'entry is' : 'entries are'} in Other.`;
      extra = { label: `Move ${earlier.length === 1 ? 'it' : 'them'} to ${c.name}`, onPress: () => earlier.forEach((t) => useStore.getState().updateTransaction(t.id, { categoryId: m.newId })) };
    }
  }
  const btn = (label: string, onPress: () => void, solid = false) => (
    <Pressable key={label} onPress={onPress} accessibilityRole="button" style={{ borderRadius: 16, paddingHorizontal: 14, paddingVertical: 7, backgroundColor: solid ? colors.primary : 'transparent', borderWidth: solid ? 0 : 1, borderColor: colors.border }}>
      <Text style={{ color: solid ? '#fff' : colors.primary, fontWeight: '700', fontSize: 13 }}>{label}</Text>
    </Pressable>
  );
  return (
    <View style={{ alignSelf: 'flex-start', width: '92%', backgroundColor: colors.card, borderRadius: 14, padding: 12, gap: 4, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ fontWeight: '800', fontSize: 15, color: m.state === 'ask' ? colors.text : colors.success }}>{head}</Text>
      {rows.map(([a, b]) => (
        <View key={a} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingTop: 2 }}>
          <Text style={{ color: colors.text, fontSize: 13.5, flex: 1 }}>{a}</Text>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 13.5 }}>{b}</Text>
        </View>
      ))}
      {note ? <Text style={styles.itemSub}>{note}</Text> : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingTop: 6, alignItems: 'center' }}>
        {m.state === 'ask'
          ? [btn(c.kind === 'goal' ? 'Add goal' : 'Add account', () => onAct('add'), true), c.kind === 'account' ? btn('Edit', () => onAct('edit')) : btn('Cancel', () => onAct('cancel'))]
          : [extra ? btn(extra.label, extra.onPress, true) : null, btn('Undo', () => onAct('undo'))]}
      </View>
    </View>
  );
}

function AnswerCard({ a, money }: { a: Answer; money: (n: number) => string }) {
  return (
    <View style={{ alignSelf: 'flex-start', width: '92%', backgroundColor: colors.card, borderRadius: 14, padding: 12, gap: 4, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ fontWeight: '800', fontSize: 15.5, color: colors.primary }}>{a.title}</Text>
      {a.sub ? <Text style={styles.itemSub}>{a.sub}</Text> : null}
      {a.rows?.map((r, i) => (
        <View key={i} style={{ flexDirection: 'row', justifyContent: 'space-between', gap: 10, paddingTop: 4 }}>
          <Text style={{ color: colors.text, fontSize: 13.5, flex: 1 }} numberOfLines={1}>
            {r.label}
          </Text>
          <Text style={{ fontWeight: '700', fontSize: 13.5, color: r.tone === 'good' ? colors.success : r.tone === 'bad' ? colors.danger : colors.text }}>{money(r.value)}</Text>
        </View>
      ))}
    </View>
  );
}
