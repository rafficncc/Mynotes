import * as Clipboard from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { AppState, Platform, Text, View } from 'react-native';
import { newInUpdate } from '../logic/familySync';
import { useAllData, useMoney } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors } from '../theme';
import { choose } from './Dialog';
import { toast } from './Toast';
import { Button } from './ui';

/**
 * A family update copied from WhatsApp: offers to import it on Home.
 * Android reads the clipboard when the app opens. iPhone asks before every read, so it shows
 * Apple's own Paste button instead (no prompt), only while something is copied.
 */
export function FamilyInbox() {
  const all = useAllData();
  const { importFamilySpends } = useStore();
  const { money } = useMoney();
  const inGroup = !!all.group;
  const [canPaste, setCanPaste] = useState(false);
  const seen = useRef('');

  const offer = (text: string, quiet: boolean) => {
    const upd = newInUpdate(text, all);
    if (!upd) return quiet || toast('No new family spends in what you copied');
    if (quiet && seen.current === text) return;
    seen.current = text;
    const who = all.members.find((m) => m.id === upd.memberId)?.name ?? 'Family';
    const total = upd.transactions.reduce((s, t) => s + t.amount, 0);
    const list = upd.transactions.slice(0, 3).map((t) => `${t.merchant || all.categories.find((c) => c.id === t.categoryId)?.name || 'Spend'} · ${money(t.amount)}`);
    const more = upd.transactions.length > 3 ? `\n+ ${upd.transactions.length - 3} more` : '';
    const n = upd.transactions.length;
    choose(`📥 ${who} sent ${n} spend${n === 1 ? '' : 's'}`, `${list.join('\n')}${more}`, [
      {
        text: `Import ${n} spend${n === 1 ? '' : 's'} · ${money(total)}`,
        onPress: () => {
          const added = importFamilySpends(upd.transactions, upd.memberId);
          toast(`✓ Added ${added} spend${added === 1 ? '' : 's'} from ${who}`);
        },
      },
      { text: 'Not now', style: 'cancel' },
    ]);
  };

  // The app-open check runs from a listener: keep it on the latest data
  const latest = useRef(offer);
  useEffect(() => {
    latest.current = offer;
  });
  useEffect(() => {
    if (!inGroup) return;
    const check = async () => {
      const has = await Clipboard.hasStringAsync().catch(() => false);
      if (Platform.OS === 'ios') return setCanPaste(has);
      if (has) latest.current(await Clipboard.getStringAsync().catch(() => ''), true);
    };
    check();
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check());
    return () => sub.remove();
  }, [inGroup]);

  if (!inGroup || !canPaste) return null;
  return (
    <View style={{ backgroundColor: colors.card, borderRadius: 16, borderWidth: 1, borderColor: colors.border, padding: 12, gap: 8 }}>
      <Text style={{ color: colors.text, fontWeight: '800' }}>📥 Got a family update on WhatsApp?</Text>
      {Clipboard.isPasteButtonAvailable ? (
        <Clipboard.ClipboardPasteButton
          acceptedContentTypes={['plain-text']}
          onPress={(d) => d.type === 'text' && offer(d.text, false)}
          backgroundColor={colors.primary}
          foregroundColor="#ffffff"
          cornerStyle="medium"
          style={{ height: 44, width: '100%' }}
        />
      ) : (
        <Button title="Paste it here" icon="clipboard-outline" onPress={async () => offer(await Clipboard.getStringAsync(), false)} />
      )}
    </View>
  );
}
