import { router } from 'expo-router';
import { useState } from 'react';
import { FlatList, Modal, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Pressable } from '../components/Tap';
import { Chip, Empty, Icon, styles } from '../components/ui';
import { curOf } from '../logic/currencyView';
import { formatShortDate, parseDate } from '../logic/dates';
import type { StatementItem } from '../logic/pdfStatement';
import { fmtIn } from '../store/hooks';
import { statementDraft } from '../store/statementDraft';
import { useStore } from '../store/useStore';
import { colors } from '../theme';

/** Every row of a statement read in the chat: untick rows or change a category, then add the ticked ones. */
export default function StatementReview() {
  const draft = statementDraft();
  const insets = useSafeAreaInsets();
  const settings = useStore((s) => s.settings);
  const categories = useStore((s) => s.categories);
  const account = useStore((s) => s.accounts.find((a) => a.id === draft?.accountId));
  const [items, setItems] = useState<(StatementItem & { on: boolean })[]>(() => (draft?.items ?? []).map((i) => ({ ...i, on: !i.dup })));
  const [picking, setPicking] = useState<number | null>(null);
  if (!draft) return <Empty icon="document-text-outline" title="Nothing to review" text="Attach a statement in the chat first." />;

  const code = curOf(account, settings);
  const money = (n: number) => fmtIn(n, code, settings.hideAmounts, settings.currency, settings.currencyCode, settings.locale);
  const on = items.filter((i) => i.on);
  const set = (k: number, patch: Partial<(typeof items)[number]>) => setItems((l) => l.map((x, j) => (j === k ? { ...x, ...patch } : x)));
  const pickFor = picking === null ? null : items[picking];
  const kindOk = (kind: string) => (pickFor?.txn.type === 'income' ? kind === 'income' : kind !== 'income');

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <FlatList
        data={items}
        keyExtractor={(_, k) => String(k)}
        contentContainerStyle={{ padding: 14, paddingBottom: 24 }}
        ListHeaderComponent={
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
            <Text style={[styles.itemSub, { flex: 1 }]}>Dates are from the statement. Tap a category to change it.</Text>
            <Pressable onPress={() => setItems((l) => l.map((x) => ({ ...x, on: on.length < l.length })))} accessibilityRole="button">
              <Text style={{ color: colors.primary, fontWeight: '700' }}>{on.length < items.length ? 'Tick all' : 'Untick all'}</Text>
            </Pressable>
          </View>
        }
        renderItem={({ item: i, index: k }) => {
          const t = i.txn;
          const cat = categories.find((c) => c.id === t.categoryId);
          const into = t.type !== 'expense';
          return (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.border, opacity: i.on ? 1 : 0.55 }}>
              <Pressable onPress={() => set(k, { on: !i.on })} accessibilityRole="checkbox" accessibilityState={{ checked: i.on }} accessibilityLabel={`${t.merchant ?? t.note ?? ''} ${t.amount}`} hitSlop={8}>
                <View style={{ width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: i.on ? colors.primary : colors.muted, backgroundColor: i.on ? colors.primary : 'transparent', alignItems: 'center', justifyContent: 'center' }}>
                  {i.on ? <Icon name="checkmark" size={15} color="#fff" /> : null}
                </View>
              </Pressable>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontSize: 14.5 }} numberOfLines={1}>
                  <Text style={{ fontWeight: '800' }}>{formatShortDate(parseDate(t.date))}</Text> · {t.merchant ?? t.note}
                </Text>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  {t.type === 'transfer' ? (
                    <Text style={styles.hint}>↔ Card payment</Text>
                  ) : (
                    <Pressable onPress={() => setPicking(k)} accessibilityRole="button" accessibilityLabel={`Category ${cat?.name ?? 'Other'}, change`}>
                      <Text style={[styles.hint, { color: colors.primary }]}>{cat?.name ?? 'Other'} ▾</Text>
                    </Pressable>
                  )}
                  {i.dup ? <Text style={{ fontSize: 11.5, fontWeight: '700', color: colors.warning, backgroundColor: colors.warningSoft, borderRadius: 8, paddingHorizontal: 6, overflow: 'hidden' }}>Already in app</Text> : null}
                </View>
              </View>
              <Text style={{ fontWeight: '800', color: into ? colors.success : colors.danger }}>
                {into ? '+' : '−'}
                {money(t.amount)}
              </Text>
            </View>
          );
        }}
      />
      <View style={{ padding: 12, paddingBottom: 12 + insets.bottom, backgroundColor: colors.card, borderTopWidth: 1, borderTopColor: colors.border }}>
        <Pressable
          onPress={() => {
            draft.onAdd(on);
            router.back();
          }}
          disabled={!on.length}
          accessibilityRole="button"
          style={{ backgroundColor: colors.primary, borderRadius: 24, paddingVertical: 14, alignItems: 'center', opacity: on.length ? 1 : 0.5 }}
        >
          <Text style={{ color: '#fff', fontWeight: '800', fontSize: 15.5 }}>
            Add {on.length} to {account?.name ?? 'account'}
          </Text>
        </Pressable>
      </View>
      <Modal visible={picking !== null} transparent animationType="slide" onRequestClose={() => setPicking(null)}>
        <Pressable style={{ flex: 1, backgroundColor: '#0006' }} onPress={() => setPicking(null)} accessibilityLabel="Close" />
        <View style={{ backgroundColor: colors.card, borderTopLeftRadius: 22, borderTopRightRadius: 22, padding: 16, paddingBottom: 16 + insets.bottom, gap: 12 }}>
          <Text style={styles.sectionTitle}>Category for {pickFor?.txn.merchant}</Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {categories
              .filter((c) => kindOk(c.kind))
              .map((c) => (
                <Chip
                  key={c.id}
                  label={c.name}
                  icon={c.icon}
                  selected={c.id === pickFor?.txn.categoryId}
                  onPress={() => {
                    if (picking !== null) set(picking, { txn: { ...items[picking].txn, categoryId: c.id } });
                    setPicking(null);
                  }}
                />
              ))}
          </View>
        </View>
      </Modal>
    </View>
  );
}
