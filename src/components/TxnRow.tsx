import { router } from 'expo-router';
import { formatDate } from '../logic/dates';
import { txnSign, type SplitBill } from '../logic/money2';
import type { Account, Category, Member, Transaction } from '../logic/types';
import { TAG_LABEL, type TxnTag } from '../logic/txnTags';
import { colors } from '../theme';
import { Text, View } from 'react-native';
import { Pressable } from './Tap';
import { Icon } from './ui';
import { useStore } from '../store/useStore';
import { curOf } from '../logic/currencyView';

/** One transaction in a list: money in is "+" and green, money out is "−" and red, moves between your own accounts are blue. */
export function TxnRow({ t, accounts, categories, members, money, detailed, hideDate, big, split, interest, tag, onTag }: { t: Transaction; accounts: Account[]; categories: Category[]; members?: Member[]; money: (n: number) => string; detailed?: boolean; hideDate?: boolean; big?: boolean; split?: SplitBill; interest?: number; tag?: TxnTag; onTag?: (tag: TxnTag) => void }) {
  // Names from every account: a transfer between currencies shows in both, with the amount on this side
  const allAccounts = useStore((s) => s.accounts);
  const settings = useStore((s) => s.settings);
  const acc = (id?: string) => allAccounts.find((a) => a.id === id) ?? accounts.find((a) => a.id === id);
  const crossIn = t.toAmount !== undefined && !accounts.some((a) => a.id === t.accountId);
  const shown = crossIn ? t.toAmount! : t.amount;
  const c = categories.find((x) => x.id === t.categoryId);
  const sign = txnSign(t);
  const from = acc(t.accountId);
  const to = acc(t.toAccountId);
  const isTransfer = t.type === 'transfer';
  const own = t.person ? (sign < 0 ? from : to) : from; // the user's account in a lend/borrow entry
  const cardBill = isTransfer && !t.person && to?.type === 'credit_card' && from?.type !== 'credit_card';
  const title = t.person
    ? `${t.person} · ${t.note ?? (sign < 0 ? 'Money given' : 'Money received')}`
    : cardBill
      ? `Card bill · ${to?.name}`
      : isTransfer
        ? `${from?.name ?? '?'} → ${to?.name ?? '?'}`
        : t.merchant || c?.name || 'Transaction';
  const member = members?.find((m) => m.id === t.memberId);
  // A split bill shown as one row: the whole bill, with your share below it.
  const iPaid = split?.payer === 'me';
  const splitLine = split
    ? split.settled
      ? iPaid ? 'Everyone paid you back' : `${split.payer} paid · you paid back`
      : iPaid
        ? split.parts.filter((p) => !p.settled).map((p) => `${p.person} owes you ${money(p.amount - p.paidBack)}`).join(', ')
        : `${split.payer} paid · you owe ${money(split.mine)}`
    : undefined;
  const subtitle = splitLine ?? [hideDate ? undefined : formatDate(t.date), t.person || cardBill ? own?.name ?? from?.name : isTransfer ? t.note : detailed ? c?.name : undefined, !isTransfer ? from?.name : undefined, member?.name]
    .filter(Boolean)
    .join(' · ');
  const iconColor = (t.person ? (sign < 0 ? colors.danger : colors.success) : isTransfer ? colors.info : c?.color) ?? colors.primary;
  const amountColor = sign < 0 ? colors.danger : sign > 0 ? colors.success : colors.info;
  // Small tags for what is special about this entry
  const badges: [string, string][] = [
    ...(split ? [[split.settled ? 'Split · settled' : `Split · ${split.parts.length + 1}`, split.settled ? colors.success : colors.warning] as [string, string]] : []),
    ...(big ? [['Big spend', colors.danger] as [string, string]] : []),
    ...(t.photoUri ? [['📷 Bill', colors.info] as [string, string]] : []),
    ...(t.emiPlanId ? [['💳 EMI', colors.accent] as [string, string]] : []),
    ...(t.type === 'expense' && (t.spreadMonths ?? 1) > 1 ? [[`↔ Spread · ${t.spreadMonths} months · ${money(Math.round((t.amount / t.spreadMonths!) * 100) / 100)}/mo`, colors.primary] as [string, string]] : []),
    ...(t.fx ? [[`🌍 ${t.fx.currency}`, colors.info] as [string, string]] : []),
    ...(t.toAmount !== undefined ? [[crossIn ? `🌍 from ${t.amount.toLocaleString()} ${curOf(acc(t.accountId), settings)}` : `🌍 arrived ${t.toAmount.toLocaleString()} ${curOf(acc(t.toAccountId), settings)}`, colors.info] as [string, string]] : []),
    ...(t.warrantyUntil ? [['🛡 Warranty', colors.success] as [string, string]] : []),
  ];
  return (
    <Pressable
      onPress={() => router.push(t.splitId ? `/split-bill?id=${t.splitId}` : `/add?id=${t.interestOf ?? t.id}`)}
      accessibilityRole="button"
      accessibilityLabel={split ? `${title}, split bill ${money(split.total)}, your share ${money(split.mine)}` : `${title}, ${sign < 0 ? 'minus' : sign > 0 ? 'plus' : ''} ${money(shown)}`}
      style={({ pressed }) => ({ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, opacity: pressed ? 0.6 : 1 })}
    >
      {/* Soft tint of the category colour: calm, still easy to scan */}
      <View style={{ width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: `${iconColor}1f` }}>
        <Icon name={t.person ? 'people-outline' : cardBill ? 'card' : isTransfer ? 'swap-horizontal' : c?.icon ?? 'pricetag-outline'} size={19} color={iconColor} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={{ fontSize: 15, fontWeight: '600', color: colors.text }} numberOfLines={1}>
          {title}
        </Text>
        {subtitle ? (
          <Text style={{ fontSize: 12, color: colors.muted }} numberOfLines={1}>
            {subtitle}
          </Text>
        ) : null}
        {interest ? (
          <View style={{ gap: 2, marginTop: 2 }}>
            <View style={{ flexDirection: 'row', height: 5, borderRadius: 3, overflow: 'hidden', backgroundColor: colors.border }}>
              <View style={{ flex: t.amount, backgroundColor: colors.primary }} />
              <View style={{ flex: interest, backgroundColor: colors.warning }} />
            </View>
            <Text style={{ fontSize: 11, color: colors.muted }} numberOfLines={1}>
              <Text style={{ color: colors.primary, fontWeight: '800' }}>Principal {money(t.amount)}</Text> · <Text style={{ color: colors.warning, fontWeight: '800' }}>Interest {money(interest)}</Text>
            </Text>
          </View>
        ) : null}
        {badges.length || tag ? (
          <View style={{ flexDirection: 'row', gap: 4, flexWrap: 'wrap' }}>
            {tag ? (
              // Tap the tag to see every entry like this
              <Pressable onPress={() => onTag?.(tag)} disabled={!onTag} accessibilityRole="button" accessibilityLabel={`Show all ${TAG_LABEL[tag].slice(2).trim()} entries`} hitSlop={6} style={{ backgroundColor: `${colors.primary}1f`, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
                <Text style={{ color: colors.primary, fontSize: 10, fontWeight: '800' }}>{TAG_LABEL[tag]}</Text>
              </Pressable>
            ) : null}
            {badges.map(([label, tone]) => (
              <View key={label} style={{ backgroundColor: `${tone}1f`, borderRadius: 999, paddingHorizontal: 6, paddingVertical: 1 }}>
                <Text style={{ color: tone, fontSize: 10, fontWeight: '800' }}>{label}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </View>
      {split ? (
        <View style={{ alignItems: 'flex-end' }}>
          <Text style={{ fontSize: 15, fontWeight: '700', color: iPaid ? colors.danger : colors.muted }}>
            {iPaid ? '−' : ''}
            {money(split.total)}
          </Text>
          <Text style={{ fontSize: 11, color: colors.muted }}>your share {money(split.mine)}</Text>
        </View>
      ) : interest ? (
        <Text style={{ fontSize: 15, fontWeight: '700', color: colors.danger }}>−{money(t.amount + interest)}</Text>
      ) : (
        <Text style={{ fontSize: 15, fontWeight: '700', color: amountColor }}>
          {sign < 0 ? '−' : sign > 0 ? '+' : ''}
          {money(shown)}
        </Text>
      )}
    </Pressable>
  );
}
