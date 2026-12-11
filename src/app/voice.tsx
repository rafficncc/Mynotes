import { FreeUsesLeft, takeFreeUse } from '../components/PremiumGate';
import { getLocales } from 'expo-localization';
import { router, Stack, useLocalSearchParams } from 'expo-router';
import { type ComponentRef, useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../components/Tap';
import { Icon, styles } from '../components/ui';
import { type Answer, answerQuestion, isQuestion } from '../logic/ask';
import { today } from '../logic/dates';
import { defaultPayAccount } from '../logic/payments';
import { parseSpoken } from '../logic/voice';
import { useAppData, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

type Speech = typeof import('expo-speech-recognition');
type Reply = { kind: 'saved'; txnId: string; undone?: boolean } | { kind: 'answer'; answer: Answer } | { kind: 'hint'; text: string; transfer?: boolean };
type Msg = { id: number; me: string } & Reply;

const EXAMPLES = ['Food spend this month?', 'How much is in my bank?', 'Who owes me money?', 'Bills due this week', 'Fuel 100 cash', 'Got salary 45000'];

/** "Describe it": a chat where each line is either saved as an entry or answered from the user's own data. */
export default function Voice() {
  const params = useLocalSearchParams<{ text?: string; listen?: string }>();
  const data = useAppData();
  const { money } = useMoney();
  const insets = useSafeAreaInsets();
  const [text, setText] = useState('');
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [listening, setListening] = useState(false);
  const [speech, setSpeech] = useState<Speech | null>(null);
  const [error, setError] = useState('');
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);
  const nextId = useRef(0);

  const send = (raw: string) => {
    const said = raw.trim();
    if (!said) return;
    setText('');
    setError('');
    const s = useStore.getState();
    let reply: Reply;
    if (isQuestion(said)) {
      const a = answerQuestion(said, data, money);
      reply = a ? { kind: 'answer', answer: a } : { kind: 'hint', text: 'I can answer from what you have recorded in FamilyFin: spending, balances, bills due, budgets, who owes you, income and loans. Try “Food spend this month?”' };
    } else if (/\b(transfer|move|moved)\b/i.test(said) && /\bto\b/i.test(said)) {
      reply = { kind: 'hint', text: 'That reads as a move between your own accounts. Use Transfer so both sides stay correct.', transfer: true };
    } else {
      const e = parseSpoken(said, data.accounts, data.transactions);
      const accountId = e.accountId ?? defaultPayAccount(data.accounts);
      if (!e.amount) reply = { kind: 'hint', text: 'I could not find an amount in that. Try “120 auto cash”.' };
      else if (!accountId) reply = { kind: 'hint', text: 'Add an account first (tap + on Home, then Account).' };
      else if (!takeFreeUse('voice')) return setText(said);
      else {
        const txnId = s.addTransaction({
          type: e.type,
          amount: e.amount,
          date: today(),
          accountId,
          categoryId: e.categoryId ?? (e.type === 'income' ? 'other_income' : 'other'),
          merchant: e.merchant,
          memberId: s.settings.currentMemberId || undefined,
        });
        reply = { kind: 'saved', txnId };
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

  const undo = (id: number, txnId: string) => {
    useStore.getState().deleteTransaction(txnId);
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
          <View style={{ gap: 12, paddingTop: 8 }}>
            <Text style={[styles.itemSub, { textAlign: 'center' }]}>Add an expense or ask a question, like a message.{'\n'}Each entry is saved when you send it.</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
              {EXAMPLES.map((x) => (
                <Pressable key={x} onPress={() => send(x)} accessibilityRole="button" style={{ backgroundColor: colors.card, borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 7 }}>
                  <Text style={{ color: colors.primary, fontSize: 13 }}>{x}</Text>
                </Pressable>
              ))}
            </View>
          </View>
        ) : null}
        {msgs.map((m) => (
          <View key={m.id} style={{ gap: 8 }}>
            <View style={{ alignSelf: 'flex-end', maxWidth: '82%', backgroundColor: colors.primary, borderRadius: 18, borderBottomRightRadius: 4, paddingHorizontal: 14, paddingVertical: 9 }}>
              <Text style={{ color: '#fff', fontSize: 15 }}>{m.me}</Text>
            </View>
            {m.kind === 'saved' ? <SavedCard txnId={m.txnId} undone={m.undone} onUndo={() => undo(m.id, m.txnId)} /> : null}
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

function SavedCard({ txnId, undone, onUndo }: { txnId: string; undone?: boolean; onUndo: () => void }) {
  const t = useStore((s) => s.transactions.find((x) => x.id === txnId));
  const cat = useStore((s) => s.categories.find((c) => c.id === t?.categoryId));
  const acc = useStore((s) => s.accounts.find((a) => a.id === t?.accountId));
  const { money } = useMoney();
  if (undone || !t) return <Text style={[styles.itemSub, { paddingLeft: 4 }]}>Undone – not saved.</Text>;
  const income = t.type === 'income';
  return (
    <View style={{ gap: 4 }}>
      <Pressable onPress={() => router.push(`/add?id=${t.id}`)} accessibilityRole="button" accessibilityLabel="Edit this entry" style={{ backgroundColor: colors.card, borderRadius: 14, padding: 11, flexDirection: 'row', alignItems: 'center', gap: 10, borderWidth: 1, borderColor: colors.border }}>
        <View style={{ width: 38, height: 38, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: `${cat?.color ?? colors.primary}22` }}>
          <Icon name={cat?.icon ?? 'pricetag-outline'} size={20} color={cat?.color ?? colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.itemTitle} numberOfLines={1}>
            {[cat?.name ?? 'Other', t.merchant].filter(Boolean).join(' · ')}
          </Text>
          <Text style={styles.itemSub}>{acc?.name ?? ''} · Today</Text>
        </View>
        <Text style={{ fontWeight: '800', fontSize: 15, color: income ? colors.success : colors.danger }}>
          {income ? '+' : '−'}
          {money(t.amount)}
        </Text>
      </Pressable>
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
