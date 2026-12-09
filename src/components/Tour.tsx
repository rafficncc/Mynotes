import { router, usePathname } from 'expo-router';
import { useState } from 'react';
import { Modal, Text, useWindowDimensions, View } from 'react-native';
import { Pressable } from './Tap';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { twoCurrency } from '../logic/currencyView';
import { useStore } from '../store/useStore';
import { GradientBg } from './GradientBg';
import { Icon } from './ui';

/** Tab order in the bottom bar: Home, Transactions, Actions, Insights, Cards, More. */
const TABS = 6;
const TAB_BAR = 50;

// tab: index of the tab the arrow points at; 'fab' points at the round + button; 'switch' the country switch on Home; null centres the card.
type Step = { emoji: string; title: string; text: string; tab: number | 'fab' | 'switch' | null; href?: string; two?: boolean; twoText?: string };

const CURRENCY_STEP: Step = { emoji: '🌍', title: 'Two countries, kept apart', text: 'This switch shows one country’s money at a time, each in its own currency. You’ll find it on Home, Actions, Insights and most pages under More. Reminders come for both.', tab: 'switch', href: '/', two: true };

const ALL: Step[] = [
  { emoji: '👋', title: 'Welcome', text: 'A 30-second tour of FamilyFin. You can skip it any time.', tab: null },
  CURRENCY_STEP,
  { emoji: '➕', title: 'Add in seconds', text: 'Tap + to add spending or income. Scan a bill or just say it with your voice. FamilyFin fills in the category for you.', tab: 'fab', href: '/' },
  { emoji: '🏠', title: 'Home', text: 'Your net worth, this month’s money and budgets at a glance. Tap any tile to dig in.', tab: 0, href: '/' },
  { emoji: '🧾', title: 'Transactions', text: 'Every entry by day, with a calendar and category chart. Search and filter by account.', tab: 1, href: '/transactions' },
  { emoji: '✅', title: 'Actions', text: 'Bills, EMIs, card dues, SIPs and savings top-ups coming up. Mark them done in one tap.', twoText: 'Switch country at the top to see each side’s reminders.', tab: 2, href: '/actions' },
  { emoji: '💡', title: 'Insights', text: 'Where you can save, prices that went up, and your week in 5 cards.', tab: 3, href: '/insights' },
  { emoji: '💳', title: 'Cards', text: 'Which card to swipe today for the most interest-free days, and every bill date.', tab: 4, href: '/cards' },
  { emoji: '🧰', title: 'More', text: 'Accounts, budgets, goals, Money Vault, reports, import and settings. All here.', tab: 5, href: '/more' },
];

/** One-time tour after first-time setup; also started again from Settings. 'currency': just the two-country card, once, on Home. */
export function Tour() {
  const pending = useStore((s) => s.settings.tourPending);
  const name = useStore((s) => s.settings.firstName);
  const two = useStore((s) => twoCurrency(s.settings));
  const updateSettings = useStore((s) => s.updateSettings);
  const path = usePathname();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [i, setI] = useState(0);
  const only = pending === 'currency';
  // The one-off card waits until you are back on Home, where the switch is
  if (!pending || (only && (!two || path !== '/'))) return null;

  const STEPS = only ? [CURRENCY_STEP] : ALL.filter((s) => two || !s.two);
  const step = STEPS[Math.min(i, STEPS.length - 1)];
  const last = i >= STEPS.length - 1;
  const end = () => {
    updateSettings({ tourPending: false });
    setI(0);
    if (!only) router.navigate('/');
  };
  const go = (n: number) => {
    setI(n);
    if (STEPS[n].href) router.navigate(STEPS[n].href as '/');
  };
  const bottom = insets.bottom + TAB_BAR;
  // Arrow under the card, over the tab (or the + button, which sits just above the tab bar on the right).
  const atSwitch = step.tab === 'switch';
  const arrowX = step.tab === 'fab' ? width - 50 : step.tab === null || step.tab === 'switch' ? null : ((step.tab + 0.5) / TABS) * width;
  const cardBottom = step.tab === 'fab' ? bottom + 110 : bottom + 14;
  // shortcut: the switch is found by its usual place under Home's greeting; measure it if Home's header changes.
  const switchTop = insets.top + 38;

  return (
    <Modal transparent visible animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={end}>
      <View style={{ flex: 1, backgroundColor: '#000000a6' }}>
        <View
          style={
            step.tab === null
              ? { flex: 1, justifyContent: 'center', padding: 20 }
              : atSwitch
                ? { position: 'absolute', left: 16, right: 16, top: switchTop + 74 }
                : { position: 'absolute', left: 16, right: 16, bottom: cardBottom }
          }
        >
          <View style={{ borderRadius: 22, overflow: 'hidden', maxWidth: 520, alignSelf: 'center', width: '100%' }}>
            <GradientBg id="tourbg" />
            <View style={{ padding: 18, gap: 8 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 11, fontWeight: '800', letterSpacing: 1.2 }}>{only ? 'NEW IN YOUR APP' : `QUICK TOUR · ${i + 1}/${STEPS.length}`}</Text>
              <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>
                {step.emoji} {i === 0 && name ? `Welcome, ${name}!` : step.title}
              </Text>
              <Text style={{ color: '#ffffffe0', fontSize: 14, lineHeight: 20 }}>
                {step.text}
                {two && step.twoText ? <Text style={{ color: '#FFD978', fontWeight: '800' }}> {step.twoText}</Text> : null}
              </Text>
              <View style={{ flexDirection: 'row', gap: 4, marginTop: 2, display: only ? 'none' : 'flex' }}>
                {STEPS.map((s, n) => (
                  <View key={s.title} style={{ width: n === i ? 16 : 6, height: 6, borderRadius: 3, backgroundColor: n === i ? '#FFD978' : '#ffffff4d' }} />
                ))}
              </View>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 }}>
                {only ? null : (
                  <Pressable onPress={end} hitSlop={10} accessibilityRole="button" style={{ paddingVertical: 8 }}>
                    <Text style={{ color: '#ffffffb3', fontWeight: '800' }}>Skip tour</Text>
                  </Pressable>
                )}
                <View style={{ flex: 1 }} />
                {i > 0 ? (
                  <Pressable onPress={() => go(i - 1)} accessibilityRole="button" style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: 999, backgroundColor: '#ffffff26' }}>
                    <Text style={{ color: '#fff', fontWeight: '800' }}>Back</Text>
                  </Pressable>
                ) : null}
                <Pressable onPress={() => (last ? end() : go(i + 1))} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 16, paddingVertical: 9, borderRadius: 999, backgroundColor: '#FFD978' }}>
                  <Text style={{ color: '#5A3E00', fontWeight: '900' }}>{only ? 'Got it' : last ? 'Start using FamilyFin' : i === 0 ? 'Show me' : 'Next'}</Text>
                  {last ? null : <Icon name="arrow-forward" size={16} color="#5A3E00" />}
                </Pressable>
              </View>
            </View>
          </View>
        </View>
        {atSwitch ? (
          <>
            <View pointerEvents="none" style={{ position: 'absolute', left: 10, right: 10, top: switchTop, height: 46, borderRadius: 14, borderWidth: 3, borderColor: '#FFD978' }} />
            <Text pointerEvents="none" style={{ position: 'absolute', left: width / 2 - 9, top: switchTop + 50, fontSize: 18, color: '#FFD978' }}>▲</Text>
          </>
        ) : null}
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
