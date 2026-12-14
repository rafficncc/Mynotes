import { useState } from 'react';
import { Modal, ScrollView, Text, View } from 'react-native';
import { KeyboardAvoidingView } from 'react-native-keyboard-controller';
import { DateField } from './DateField';
import { Button, Chip, ChipRow, Field, styles } from './ui';
import { canPayFrom } from '../logic/balances';
import { toISODate } from '../logic/dates';
import { parseNum } from '../logic/money';
import type { ActionItem } from '../logic/actions';
import type { Account } from '../logic/types';
import { colors, radius, spacing } from '../theme';

/** "Mark done" for a monthly plan: confirm (or change) the amount, account and date before it is recorded. */
export function PlanConfirm({ item, accounts, balances, money, onClose, onConfirm }: {
  item: ActionItem;
  accounts: Account[];
  balances: Record<string, number>;
  money: (n: number) => string;
  onClose: () => void;
  onConfirm: (amount: number, fromId: string, date: string) => void;
}) {
  const payers = accounts.filter((a) => !a.archived && a.id !== item.plan?.toId && a.type !== 'credit_card' && canPayFrom(a) && !(a.type === 'debit_card' && a.linkedBankId));
  const toAcc = accounts.find((a) => a.id === item.plan?.toId);
  const [amount, setAmount] = useState(String(item.amount ?? ''));
  const [fromId, setFromId] = useState(item.plan?.fromId && payers.some((a) => a.id === item.plan!.fromId) ? item.plan.fromId : payers[0]?.id ?? '');
  const [date, setDate] = useState(toISODate(new Date()));
  const amt = parseNum(amount) || 0;
  return (
    <Modal transparent visible animationType="fade" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: spacing.lg }}>
        <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center' }} keyboardShouldPersistTaps="handled">
          <View style={{ backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, width: '100%', maxWidth: 420, alignSelf: 'center' }}>
            <Text style={{ fontSize: 17, fontWeight: '800', color: colors.text }}>{item.title}</Text>
            <Text style={styles.hint}>{toAcc ? `Recorded as a transfer into ${toAcc.name}.` : item.plan?.ref.kind === 'emergency' ? `Keeps this much more of ${accounts.find((a) => a.id === item.plan?.fromId)?.name ?? 'the account'} aside for emergencies. No transaction is recorded.` : 'Adds to the goal’s saved amount. No transaction is recorded: the money stays in your account.'} Change anything that was different.</Text>
            <Field label="Amount" value={amount} onChangeText={setAmount} keyboardType="decimal-pad" />
            {toAcc ? (
              <>
                <Text style={styles.label}>From</Text>
                <ChipRow>
                  {payers.map((a) => (
                    <Chip key={a.id} label={`${a.name} (${money(balances[a.id] ?? 0)})`} selected={fromId === a.id} onPress={() => setFromId(a.id)} />
                  ))}
                </ChipRow>
              </>
            ) : null}
            {toAcc ? <DateField label="Date" value={date} onChange={setDate} /> : null}
            <Button title="Confirm" icon="checkmark" disabled={!amt || (!!toAcc && !fromId)} onPress={() => onConfirm(amt, fromId, date)} />
            <Button title="Cancel" variant="secondary" onPress={onClose} />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </Modal>
  );
}
