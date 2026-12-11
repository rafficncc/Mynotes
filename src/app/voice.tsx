import { FreeUsesLeft, takeFreeUse } from '../components/PremiumGate';
import { getLocales } from 'expo-localization';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useShallow } from 'zustand/react/shallow';
import { Pressable } from '../components/Tap';
import { Icon, styles } from '../components/ui';
import { type Answer, answerQuestion, isQuestion } from '../logic/ask';
import { type ChatEntry, entryTxns, readEntry, smallTalk, spokenCurrency } from '../logic/chat';
import { curOf, twoCurrency, viewCode } from '../logic/currencyView';
import { today } from '../logic/dates';
import { personBalances } from '../logic/money2';
import { normalize } from '../logic/text';
import { fmtIn, useAllData, useAppData, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

type Speech = typeof import('expo-speech-recognition');
type Reply = { kind: 'saved'; ids: string[]; entry: ChatEntry; undone?: boolean } | { kind: 'answer'; answer: Answer } | { kind: 'hint'; text: string; transfer?: boolean; chips?: string[] }
  | { kind: 'bot'; text: string; chips?: string[] };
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
  const { money } = useMoney();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [listening, setListening] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [error, setError] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nextId = useRef(0);
  const view = viewCode(all.settings);

  // Examples to try, grouped; they use a person already on file and the user's second currency.
  const person = personBalances(all.transactions)[0]?.person.split(' ')[0] ?? 'Ravi';
  const other = twoCurrency(all.settings) ? (view === all.settings.currencyCode ? all.settings.homeCurrency! : all.settings.currencyCode) : undefined;
  const groups: [string, string[]][] = [
    ['Add an expense', ['Fuel 100 cash', 'Lunch 250 at Cafe', 'Got salary 45000']],
    ['Ask a question', ['Food spend this month?', 'How much is in my bank?', 'Bills due this week', 'Budget left for shopping']],
    ['Split & lend', [`Dinner 1200 split with ${person}`, `Lent 500 to ${person}`, 'Who owes me money?']],
    ...(other ? ([['Other currency', [`500 ${spokenCurrency(other)} groceries`, 'Sent 2000 home']]] as [string, string[]][]) : []),
  ];

  const send = (raw: string) => {
    const said = raw.trim();
    if (!said) return;
    setText('');
    setError('');
    const s = useStore.getState();
    let reply: Reply;
    const me = s.members.find((x) => x.id === s.settings.currentMemberId)?.name.split(' ')[0];
    const talk = smallTalk(said, me, msgs.filter((m) => m.kind === 'saved' && !m.undone).length);
    if (talk) {
      const chips = talk.topic === 'hi' ? [groups[0][1][0], groups[1][1][0], groups[2][1][2]] : talk.topic === 'help' ? [groups[2][1][0], groups[1][1][2]] : undefined;
      reply = { kind: 'bot', text: talk.text, chips };
    } else if (isQuestion(said)) {
      const a = answerQuestion(said, data, money);
      reply = a ? { kind: 'answer', answer: a } : { kind: 'hint', text: 'I can answer from what you have recorded in FamilyFin: spending, balances, bills due, budgets, who owes you, income and loans. Try “Food spend this month?”' };
    } else {
      const entry = readEntry(said, all, view);
      const txns = entryTxns(entry, today(), s.settings.currentMemberId);
      if (!txns.length) reply = { kind: 'hint', text: HINTS[entry.kind] ?? '', transfer: entry.kind === 'transfer', chips: entry.kind === 'noAmount' ? [groups[0][1][0], groups[1][1][0]] : undefined };
      else if (!takeFreeUse('voice')) return setText(said);
      else {
        if (txns.some((t) => t.person)) s.ensurePeopleAccount();
        reply = { kind: 'saved', entry, ids: txns.map((t) => s.addTransaction(t)) };
      }
    }
    setMsgs((m) => [...m, { id: nextId.current++, me: said, ...reply }]);
  };

  const listen = async () => {
    setError('');
    if (!speech) return setError('Voice input works in the installed app. Type it instead.');
    const m = speech.ExpoSpeechRecognitionModule;
    if (listening) return m.stop();
    const perm = await m.requestPermissionsAsync();
    if (!perm.granted) return setError('Allow microphone access for FamilyFin in your phone settings.');
    setText('');
    setListening(true);
    m.start({ lang: getLocales()[0]?.languageTag ?? 'en-IN', interimResults: true, continuous: false });
  };

  // Opened from Siri / Google Assistant with familyfin://voice?text=…, or from the mic on Home (?listen=1)
  useEffect(() => {
    // Runs once on open; the reply has to be added after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (params.text) send(params.text);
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
        const said = ev.results[0]?.transcript ?? '';
        setText(said);
        if (ev.isFinal && said) send(said);
      }),
      m.addListener('end', () => setListening(false)),
      m.addListener('error', (ev) => {
        setListening(false);
        if (ev.error !== 'no-speech' && ev.error !== 'aborted') setError('Could not hear that. Try again or type it.');
      }),
    ];
    if (params.listen) Promise.resolve().then(listen); // start listening once the mic is ready (opened from the mic on Home)
    return () => subs.forEach((s) => s.remove());
  }, [speech]); // eslint-disable-line react-hooks/exhaustive-deps

  const undo = (id: number, ids: string[]) => {
    for (const x of ids) useStore.getState().deleteTransaction(x);
    setMsgs((m) => m.map((x) => (x.id === id ? { ...x, undone: true } : x)));
  };

  const saved = msgs.filter((m) => m.kind === 'saved' && !m.undone).length;

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: colors.bg }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 90 : 0}>
      <Stack.Screen
        options={{
          headerRight: () => (
            <Pressable onPress={() => router.back()} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 6, borderRadius: 16, backgroundColor: colors.primarySoft }}>
              <Text style={{ color: colors.primary, fontWeight: '700' }}>Done</Text>
            </Pressable>
          ),
        }}
      />
      <ScrollView ref={scroll} style={{ flex: 1 }} contentContainerStyle={{ padding: 14, gap: 10, maxWidth: 760, width: '100%', alignSelf: 'center' }} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: true })} keyboardShouldPersistTaps="handled">
        <FreeUsesLeft kind="voice" />
        {!msgs.length ? (
          <View style={{ gap: 6, paddingTop: 4 }}>
            <Text style={[styles.itemSub, { textAlign: 'center' }]}>Type or speak like a message.{'\n'}Tap an example to try it.</Text>
            {groups.map(([title, items]) => (
              <View key={title} style={{ gap: 7, marginTop: 6 }}>
                <Text style={{ fontSize: 11.5, fontWeight: '800', letterSpacing: 0.8, color: colors.muted, textTransform: 'uppercase' }}>{title}</Text>
                <Chips items={items} onPick={send} />
              </View>
            ))}
          </View>
        ) : null}
        {msgs.map((m) => (
          <View key={m.id} style={{ gap: 8 }}>
            <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: colors.primary, borderRadius: 18, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 9 }}>
              <Text style={{ color: '#fff', fontSize: 15 }}>{m.me}</Text>
            </View>
            {m.kind === 'saved' ? <SavedCard ids={m.ids} entry={m.entry} undone={m.undone} onUndo={() => undo(m.id, m.ids)} /> : null}
            {m.kind === 'answer' ? <AnswerCard a={m.answer} money={money} /> : null}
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
      {error ? <Text style={{ color: colors.danger, textAlign: 'center', paddingHorizontal: 16 }}>{error}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + insets.bottom, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={listening ? 'Listening…' : 'Add or ask anything…'}
          placeholderTextColor={colors.muted}
          autoFocus={!params.listen && !params.text}
          onSubmitEditing={() => send(text)}
          returnKeyType="send"
          blurOnSubmit={false}
          accessibilityLabel="Describe an expense or ask a question"
          style={[styles.input, { flex: 1, borderRadius: 22, marginBottom: 0, borderWidth: 1, borderColor: listening ? colors.primary : colors.border }]}
        />
        <Pressable onPress={listen} accessibilityRole="button" accessibilityLabel={listening ? 'Stop listening' : 'Speak'} style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: listening ? colors.danger : colors.primarySoft }}>
          <Icon name={listening ? 'stop' : 'mic'} size={20} color={listening ? '#fff' : colors.primary} />
        </Pressable>
        <Pressable onPress={() => send(text)} disabled={!text.trim()} accessibilityRole="button" accessibilityLabel="Send" style={{ width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary, opacity: text.trim() ? 1 : 0.5 }}>
          <Icon name="arrow-up" size={22} color="#fff" />
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
}

/** Example lines to tap; tapping sends one like a message. */
function Chips({ items, onPick }: { items: string[]; onPick: (x: string) => void }) {
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
      {items.map((x) => (
        <Pressable key={x} onPress={() => onPick(x)} accessibilityRole="button" style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 15, paddingHorizontal: 11, paddingVertical: 7 }}>
          <Text style={{ color: colors.primary, fontSize: 13 }}>{x}</Text>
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
  const accId = entry.kind === 'lend' || entry.kind === 'split' || entry.kind === 'txn' || entry.kind === 'remit' ? entry.accountId : t?.accountId;
  const acc = useStore((s) => s.accounts.find((a) => a.id === accId));
  if (undone || !t) return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone – not saved.</Text>;
  const code = curOf(acc, settings);
  const fmt = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  const otherCur = code !== viewCode(settings);

  const catName = cat?.name ?? 'Other';
  // "Groceries · Groceries" reads twice: show the shop only when it adds something.
  let title = t.merchant && !normalize(catName).includes(normalize(t.merchant)) ? `${catName} · ${t.merchant}` : catName;
  let sub = `${acc?.name ?? ''} · Today`;
  let amount = `−${fmt(t.amount)}`;
  let tone = colors.danger;
  let icon = cat?.icon ?? 'pricetag-outline';
  let tint = cat?.color ?? colors.primary;
  const pills: { text: string; good: boolean }[] = [];
  if (t.type === 'income') [amount, tone] = [`+${fmt(t.amount)}`, colors.success];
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
