import { useNavigation } from 'expo-router';
import { premiumOnly } from '../components/PremiumGate';
import { ask } from '../components/Dialog';
import { useEffect, useMemo, useState } from 'react';
import * as Clipboard from 'expo-clipboard';
import { Linking, Modal, Pressable, ScrollView, Share, Text, TextInput, View } from 'react-native';
import { toast } from '../components/Toast';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { Button, Card, Chip, ChipRow, Field, Icon, ProgressBar, Row, Screen, SectionTitle, styles, HeaderAdd } from '../components/ui';
import { expenses, inMonth } from '../logic/analytics';
import { diffDays, formatDate, toISODate } from '../logic/dates';
import { findCode, makeInvite, newGroupCode, parseInvite, parseUpdate, unsentSpends, updateMessage } from '../logic/familySync';

import { uid, parseNum } from '../logic/money';
import { useAllData, useAppData, useCycle, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

function Family() {
  const data = useAppData();
  // Family updates carry everything, in every currency
  const all = useAllData();
  const cycle = useCycle();
  const { addMember, updateMember, deleteMember, setGroup, importFamilySpends, updateSettings } = useStore();
  const { money } = useMoney();
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('');
  const [budget, setBudget] = useState('');
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const formOpen = adding || !!editing;
  const navigation = useNavigation();
  useEffect(() => navigation.setOptions({ headerRight: formOpen ? undefined : () => <HeaderAdd label="Add a family member" onPress={() => setAdding(true)} /> }), [navigation, formOpen]);
  const close = () => reset();
  const [groupName, setGroupName] = useState('');
  const [paste, setPaste] = useState('');
  // "Who uses this phone?": asked right after joining, and from Change
  const [pickWho, setPickWho] = useState(false);
  const [picked, setPicked] = useState('');
  const [pickAfterAdd, setPickAfterAdd] = useState(false);

  const spent = useMemo(() => {
    const txns = expenses(inMonth(data.transactions, cycle.key, cycle.startDay));
    const map = new Map<string, number>();
    for (const t of txns) map.set(t.memberId ?? '_family', (map.get(t.memberId ?? '_family') ?? 0) + t.amount);
    return map;
  }, [data.transactions, cycle.key, cycle.startDay]);
  const allowanceTotal = data.members.reduce((s, m) => s + (m.budget ?? 0), 0);
  const me = data.members.find((m) => m.id === data.settings.currentMemberId);
  const others = data.members.filter((m) => m.id !== data.settings.currentMemberId);
  const unsent = me && data.group ? unsentSpends(all, me.id) : { count: 0, total: 0 };
  // Who this phone's spends go to: one name, or the whole family
  const sendTo = others.length === 1 ? others[0].name : 'the family';

  const edit = (id: string) => {
    const m = data.members.find((x) => x.id === id)!;
    setEditing(id);
    setName(m.name);
    setRelation(m.relation);
    setBudget(m.budget ? String(m.budget) : '');
  };
  const reset = () => {
    setEditing(null);
    setAdding(false);
    setName('');
    setRelation('');
    setBudget('');
  };
  const save = () => {
    if (!name.trim()) return ask('Enter a name');
    const patch = { name: name.trim(), relation: relation.trim() || 'Family', budget: parseNum(budget) || undefined };
    if (editing) updateMember(editing, patch);
    else addMember(patch);
    reset();
    if (pickAfterAdd) {
      setPickAfterAdd(false);
      setPickWho(true);
    }
  };

  const share = async (message: string) => {
    try {
      return (await Share.share({ message })).action !== Share.dismissedAction;
    } catch {
      ask('Could not open the share sheet');
      return false;
    }
  };
  // Copies the message and opens WhatsApp with it typed; any other app via the share sheet if WhatsApp isn't there.
  const sendMine = async () => {
    const message = updateMessage(all, me!, money);
    await Clipboard.setStringAsync(message).catch(() => undefined);
    const opened = await Linking.openURL(`whatsapp://send?text=${encodeURIComponent(message)}`).then(
      () => true,
      () => share(message),
    );
    if (!opened) return;
    toast(`✓ Copied · pick ${sendTo} in WhatsApp and send`);
    setGroup({ ...data.group!, sentAt: new Date().toISOString() });
  };
  const invite = () => share(`Join our family budget on FamilyFin.\nOpen More → Family & allowances → paste this code:\n\n${makeInvite(data.group!, data.members)}`);
  const askUpdate = (name: string) => share(`Hi ${name}, please send me your FamilyFin spends: open More → Family & allowances → “Send my spends”.`);
  const openPicker = () => {
    setPicked(data.settings.currentMemberId ?? '');
    setPickWho(true);
  };

  const createGroup = () => {
    const g = { id: uid(), name: groupName.trim() || 'Our family', code: newGroupCode(), isAdmin: true };
    setGroup(g);
    setGroupName('');
  };

  const handlePaste = () => {
    // A whole WhatsApp message works too: only the code inside is read
    const text = findCode(paste) ?? paste.trim();
    if (!text) return;
    try {
      if (text.startsWith('FFI1:')) {
        const inv = parseInvite(text);
        setGroup(inv.group, inv.members);
        setPicked('');
        setPickWho(true);
      } else {
        const upd = parseUpdate(text, all);
        const added = importFamilySpends(upd.transactions, upd.memberId);
        const who = data.members.find((m) => m.id === upd.memberId)?.name ?? 'Member';
        ask('Update imported', `${added} new spend${added === 1 ? '' : 's'} from ${who}.`);
      }
      setPaste('');
    } catch (e) {
      ask('Could not read the code', (e as Error).message);
    }
  };

  if (formOpen) {
    return (
      <Screen>
        <SectionTitle title={editing ? 'Edit member' : 'Add member'} />
        <Card>
          <Row style={{ alignItems: 'flex-start' }}>
            <View style={{ flex: 1 }}><Field label="Name" value={name} onChangeText={setName} placeholder="Name" /></View>
            <View style={{ flex: 1 }}><Field label="Relation" value={relation} onChangeText={setRelation} placeholder="Spouse, Son…" /></View>
          </Row>
          <Field label="Allowance per cycle (optional)" value={budget} onChangeText={setBudget} keyboardType="decimal-pad" placeholder="e.g. 5000" />
          <Button title={editing ? 'Save member' : 'Add member'} icon="person-add-outline" onPress={save} />
          {editing ? (
            <ChipRow>
              <Chip label="This phone is theirs" icon="phone-portrait-outline" onPress={() => { updateSettings({ currentMemberId: editing }); reset(); }} />
              <Chip label="Cancel" onPress={reset} />
              {editing !== 'me' ? (
                <Chip
                  label="Remove"
                  icon="trash-outline"
                  onPress={() =>
                    ask('Remove member?', 'Past spends stay, shown as “Whole family”.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => { deleteMember(editing); reset(); } },
                    ])
                  }
                />
              ) : null}
            </ChipRow>
          ) : null}
          <Button title="Cancel" variant="secondary" onPress={close} />
        </Card>
      </Screen>
    );
  }

  return (
    <Screen>
      <Card>
        <Text style={styles.itemTitle}>Allowances this cycle · {cycle.label}</Text>
        {allowanceTotal > 0 ? <Text style={styles.itemSub}>{money(allowanceTotal)} allocated across the family</Text> : <Text style={styles.itemSub}>Give each member a spending allowance. Tap a member to set it.</Text>}
        {data.members.map((m) => {
          const used = spent.get(m.id) ?? 0;
          return (
            <View key={m.id} style={{ gap: 4, paddingVertical: 4 }}>
              <Row style={{ justifyContent: 'space-between' }}>
                <Text style={styles.itemTitle} onPress={() => edit(m.id)}>
                  {m.name} <Text style={styles.itemSub}>· {m.relation}{data.settings.currentMemberId === m.id ? ' · this phone' : ''}</Text>
                </Text>
                <Text style={styles.insightText}>
                  {money(used)}{m.budget ? ` / ${money(m.budget)}` : ''}
                </Text>
              </Row>
              {m.budget ? <ProgressBar value={used / m.budget} /> : null}
              {m.budget ? (
                <Text style={[styles.hint, used > m.budget && { color: colors.danger }]}>
                  {used > m.budget ? `${money(used - m.budget)} over allowance` : `${money(m.budget - used)} left`}
                </Text>
              ) : null}
            </View>
          );
        })}
        {(spent.get('_family') ?? 0) > 0 ? <Text style={styles.itemSub}>Shared family spends: {money(spent.get('_family') ?? 0)}</Text> : null}
      </Card>

      <Button title="Add a family member" icon="add" onPress={() => setAdding(true)} />

      <SectionTitle title="Family group" />
      <Card>
        {!data.group ? (
          <>
            <Text style={styles.itemSub}>
              Create a group so each person logs spends on their own phone. Everyone sends their spends to the others over WhatsApp, so you all see the whole family’s spending.
            </Text>
            <Field label="Group name" value={groupName} onChangeText={setGroupName} placeholder="e.g. Sharma family" />
            <Button title="Create family group" icon="people-outline" onPress={createGroup} />
          </>
        ) : (
          <>
            <Row>
              <Icon name="people" color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={styles.itemTitle}>{data.group.name}</Text>
                <Text style={styles.itemSub}>
                  Code {data.group.code} · {data.group.isAdmin ? 'you organise this group' : 'member'}
                  {data.group.lastSync ? ` · last import ${formatDate(toISODate(new Date(data.group.lastSync)))}` : ''}
                </Text>
              </View>
            </Row>
            {data.group.isAdmin ? <Button title="Invite family members" icon="share-social-outline" onPress={invite} /> : null}
            {others.length ? <Text style={[styles.label, { marginTop: 4 }]}>Family phones</Text> : null}
            {others.map((m) => {
              const at = data.group!.updates?.[m.id];
              const days = at ? diffDays(new Date(), new Date(at)) : null;
              return (
                <Row key={m.id} style={{ paddingVertical: 4 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.itemTitle}>{m.name}</Text>
                    <Text style={[styles.hint, days !== null && days >= 7 && { color: colors.warning }]}>
                      {days === null ? 'Nothing received yet' : `Received ${days === 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`} · ${money(spent.get(m.id) ?? 0)} this cycle`}
                    </Text>
                  </View>
                  {days === null && data.group!.isAdmin ? (
                    <Chip label="Send invite" icon="share-social-outline" onPress={invite} />
                  ) : (
                    <Chip label="Ask for update" icon="chatbubble-outline" onPress={() => askUpdate(m.name)} />
                  )}
                </Row>
              );
            })}
            <Text style={styles.itemSub}>
              This phone: <Text style={{ fontWeight: '800', color: colors.text }}>{me?.name ?? 'not chosen'}</Text> ·{' '}
              <Text style={{ color: colors.primary, fontWeight: '800' }} onPress={openPicker} accessibilityRole="button">{me ? 'Change' : 'Choose'}</Text>
            </Text>
            {me && unsent.count ? (
              <View style={{ backgroundColor: colors.warningSoft, borderRadius: 12, padding: 10 }}>
                <Text style={{ color: colors.warning, fontWeight: '700' }}>📤 {unsent.count} new spend{unsent.count === 1 ? '' : 's'} not sent to {sendTo} yet · {money(unsent.total)}</Text>
              </View>
            ) : null}
            {me ? (
              <Button title={`Send my spends to ${sendTo}`} icon="paper-plane-outline" variant={unsent.count ? 'primary' : 'secondary'} onPress={sendMine} />
            ) : (
              <Button title="Choose who uses this phone" icon="person-outline" onPress={openPicker} />
            )}
            <Text style={styles.hint}>{data.group.sentAt ? `Last sent ${formatDate(toISODate(new Date(data.group.sentAt)))} · ` : ''}Opens WhatsApp with the message ready. When someone sends you theirs, copy it and open FamilyFin.</Text>
            <Button title="Leave group" variant="danger" icon="exit-outline" onPress={() => setGroup(undefined)} />
          </>
        )}
        <Text style={styles.label}>Paste an invite or update code</Text>
        <TextInput value={paste} onChangeText={setPaste} accessibilityLabel="Paste the family code" placeholder="FFI1:… or FFU1:…" placeholderTextColor={colors.muted} style={[styles.input, { minHeight: 70 }]} multiline />
        <Button title="Import code" variant="secondary" icon="download-outline" onPress={handlePaste} disabled={!paste.trim()} />
        <Text style={styles.hint}>Codes only contain the spends of that member. Importing the same code twice adds nothing new.</Text>
      </Card>

      <Modal transparent visible={pickWho} animationType="fade" onRequestClose={() => setPickWho(false)}>
        <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: 16 }}>
          <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }}>
            <View style={{ backgroundColor: colors.card, borderRadius: 18, padding: 16, gap: 10, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
              <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{data.group && !data.settings.currentMemberId ? `👋 Joined ${data.group.name}` : 'Who uses this phone?'}</Text>
              <Text style={styles.itemSub}>Who uses this phone? Spends recorded here count against that person’s allowance.</Text>
              {data.members.map((m) => (
                <Pressable key={m.id} onPress={() => setPicked(m.id)} accessibilityRole="radio" accessibilityState={{ selected: picked === m.id }} style={{ flexDirection: 'row', justifyContent: 'space-between', padding: 12, borderRadius: 12, borderWidth: picked === m.id ? 2 : 1.5, borderColor: picked === m.id ? colors.primary : colors.border, backgroundColor: picked === m.id ? colors.primarySoft : colors.card }}>
                  <Text style={styles.itemTitle}>{m.name}</Text>
                  <Text style={styles.itemSub}>{m.relation}</Text>
                </Pressable>
              ))}
              <Pressable onPress={() => { setPickWho(false); setPickAfterAdd(true); setAdding(true); }} accessibilityRole="button" style={{ padding: 12, borderRadius: 12, borderWidth: 1.5, borderStyle: 'dashed', borderColor: colors.muted }}>
                <Text style={{ color: colors.primary, fontWeight: '800' }}>＋ Someone else</Text>
              </Pressable>
              <Button
                title={picked ? `This is ${data.members.find((m) => m.id === picked)?.name}’s phone` : 'Choose a name'}
                disabled={!picked}
                onPress={() => { updateSettings({ currentMemberId: picked }); setPickWho(false); }}
              />
              <Button title="Later" variant="secondary" onPress={() => setPickWho(false)} />
            </View>
          </ScrollView>
        </KeyboardAvoidingView>
      </Modal>
    </Screen>
  );
}

export default premiumOnly(Family, 'Family group & allowances', 'Give each member an allowance and let everyone log their spending from their own phone.');
