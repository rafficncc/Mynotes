import { router } from 'expo-router';
import { useState } from 'react';
import { Modal, Text, useWindowDimensions, View } from 'react-native';
import { Pressable } from './Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useStore } from '../store/useStore';
import { GradientBg } from './GradientBg';
import { Icon } from './ui';

/** Tab order in the bottom bar: Home, Transactions, Actions, Insights, Cards, More. */
const TABS = 6;
const TAB_BAR = 50;

// tab: index of the tab the arrow points at; 'fab' points at the round + button; null centres the card.
const STEPS: { emoji: string; title: string; text: string; tab: number | 'fab' | null; href?: string }[] = [
  { emoji: '👋', title: 'Welcome', text: 'A 30-second tour of FamilyFin. You can skip it any time.', tab: null },
  { emoji: '➕', title: 'Add in seconds', text: 'Tap + to add spending or income. Scan a bill or just say it with your voice. FamilyFin fills in the category for you.', tab: 'fab', href: '/' },
  { emoji: '🏠', title: 'Home', text: 'Your net worth, this month’s money and budgets at a glance. Tap any tile to dig in.', tab: 0, href: '/' },
  { emoji: '🧾', title: 'Transactions', text: 'Every entry by day, with a calendar and category chart. Search and filter by account.', tab: 1, href: '/transactions' },
  { emoji: '✅', title: 'Actions', text: 'Bills, EMIs and card dues coming up. Mark them paid in one tap.', tab: 2, href: '/actions' },
  { emoji: '💡', title: 'Insights', text: 'Where you can save, prices that went up, and your week in 5 cards.', tab: 3, href: '/insights' },
  { emoji: '💳', title: 'Cards', text: 'Which card to swipe today for the most interest-free days, and every bill date.', tab: 4, href: '/cards' },
  { emoji: '🧰', title: 'More', text: 'Accounts, budgets, goals, Money Vault, reports, import and settings. All here.', tab: 5, href: '/more' },
];

/** One-time tour after first-time setup; also started again from Settings. */
export function Tour() {
  const pending = useStore((s) => s.settings.tourPending);
  const name = useStore((s) => s.settings.firstName);
  const updateSettings = useStore((s) => s.updateSettings);
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [i, setI] = useState(0);
  if (!pending) return null;

  const step = STEPS[i];
  const last = i === STEPS.length - 1;
  const end = () => {
    updateSettings({ tourPending: false });
    setI(0);
    router.navigate('/');
  };
  const go = (n: number) => {
    setI(n);
    if (STEPS[n].href) router.navigate(STEPS[n].href as '/');
  };
  const bottom = insets.bottom + TAB_BAR;
  // Arrow under the card, over the tab (or the + button, which sits just above the tab bar on the right).
  const arrowX = step.tab === 'fab' ? width - 50 : step.tab === null ? null : ((step.tab + 0.5) / TABS) * width;
  const cardBottom = step.tab === 'fab' ? bottom + 110 : bottom + 14;

  return (
    <Modal transparent visible animationType="fade" onRequestClose={end}>
      <View style={{ flex: 1, backgroundColor: '#000000a6' }}>
        <View
          style={
            step.tab === null
              ? { flex: 1, justifyContent: 'center', padding: 20 }
              : { position: 'absolute', left: 16, right: 16, bottom: cardBottom }
          }
        >
          <View style={{ borderRadius: 22, overflow: 'hidden', maxWidth: 520, alignSelf: 'center', width: '100%' }}>
            <GradientBg id="tourbg" />
            <View style={{ padding: 18, gap: 8 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }}>QUICK TOUR · {i + 1}/{STEPS.length}</Text>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>
                {step.emoji} {i === 0 && name ? `Welcome, ${name}!` : step.title}
              </Text>
              <Text style={{ color: '#ffffffe0', fontSize: 14, lineHeight: 20 }}>{step.text}</Text>
              <View style={{ flexDirection: 'row', gap: 4, marginTop: 2 }}>
                {STEPS.map((s, n) => (
                  <View key={s.title} style={{ width: n === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: n === i ? '#FFD978' : '#ffffff4d' }} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
                <Pressable onPress={end} hitSlop={10} accessibilityRole="button" style={{ paddingVertical: 8 }}>
                  <Text style={{ color: '#ffffffb3', fontWeight: '800' }}>Skip tour</Text>
                </Pressable>
                <View style={{ flex: 1 }} />
                {i > 0 ? (
                  <Pressable onPress={() => go(i - 1)} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: '#ffffff26' }}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>Back</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => (last ? end() : go(i + 1))} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, backgroundColor: '#FFD978' }}>
                  <Text style={{ color: '#5A3E00', fontWeight: '900' }}>{last ? 'Start using FamilyFin' : i === 0 ? 'Show me' : 'Next'}</Text>
                  {last ? null : <Icon name="arrow-forward" size={16} color="#5A3E00" />}
                </Pressable>
              </View>
            </View>
          </View>
        </View>
        {arrowX !== null ? (
          <>
            {/* Ring around the target and a small pointer to it */}
            <View
              pointerEvents="none"
              style={{
                position: 'absolute',
                left: arrowX - (step.tab === 'fab' ? 32 : 30),
                bottom: step.tab === 'fab' ? bottom + 21 : insets.bottom + 2,
                width: step.tab === 'fab' ? 64 : 60,
                height: step.tab === 'fab' ? 64 : TAB_BAR - 4,
                borderRadius: step.tab === 'fab' ? 32 : 14,
                borderWidth: 3,
                borderColor: '#FFD978',
              }}
            />
            <Text pointerEvents="none" style={{ position: 'absolute', left: arrowX - 10, bottom: cardBottom - 22, fontSize: 18, color: '#FFD978' }}>▼</Text>
          </>
        ) : null}
      </View>
    </Modal>
  );
}
