import { CurrencySwitch } from '../components/CurrencyBits';
import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { Pressable } from '../components/Tap';
import { GradientBg } from '../components/GradientBg';
import { Icon } from '../components/ui';
import { weekStory } from '../logic/coach';
import { formatDate } from '../logic/dates';
import { useAppData, useMoney } from '../store/hooks';
import { colors } from '../theme';

const PAGES = [
  ['#1B1F5E', '#0E4D64', '#0B6E4F'],
  ['#7A1F33', '#C2414F'],
  ['#0B5450', '#14918B'],
  ['#3B2275', '#6E48C2'],
  ['#6B4A07', '#B9860F'],
];

/** "Where did it go?": the last 7 days as swipeable story cards. */
export default function Week() {
  const data = useAppData();
  const { money } = useMoney();
  const { width } = useWindowDimensions();
  const w = Math.min(width, 760) - 32;
  const s = useMemo(() => weekStory(data.transactions, data.categories), [data]);
  const [page, setPage] = useState(0);

  const cards: { emoji: string; title: string; big: string; line: string }[] = [
    {
      emoji: '📖',
      title: 'Your week',
      big: money(s.spent),
      line: `${formatDate(s.from)} – ${formatDate(s.to)} · ${s.count} spend${s.count === 1 ? '' : 's'}${s.change === null ? '' : s.change <= 0 ? ` · ${Math.abs(s.change)}% less than last week 👏` : ` · ${s.change}% more than last week`}`,
    },
    s.biggestDay
      ? { emoji: '📅', title: 'Biggest day', big: new Date(`${s.biggestDay.date}T00:00:00`).toLocaleDateString('en', { weekday: 'long' }), line: `${money(s.biggestDay.amount)} spent on ${formatDate(s.biggestDay.date)}` }
      : { emoji: '🌿', title: 'A quiet week', big: 'No spending', line: 'Nothing spent in the last 7 days.' },
    { emoji: '🌿', title: 'No-spend days', big: `${s.noSpendDays} of 7`, line: s.noSpendDays >= 2 ? 'Lovely. Days without spending add up fast.' : 'Try one no-spend day next week.' },
    s.topCategory
      ? { emoji: '🏷️', title: 'Most went to', big: s.topCategory.label, line: `${money(s.topCategory.value)} · ${s.topCategory.share}% of the week` }
      : { emoji: '🏷️', title: 'Most went to', big: '—', line: 'Nothing spent yet.' },
    s.mover
      ? { emoji: s.mover.diff < 0 ? '📉' : '📈', title: s.mover.diff < 0 ? 'Biggest saving' : 'Biggest jump', big: s.mover.label, line: `${s.mover.diff < 0 ? '−' : '+'}${money(Math.abs(s.mover.diff))} vs last week${s.topShop ? ` · favourite shop ${s.topShop.merchant}` : ''}` }
      : { emoji: '⚖️', title: 'Steady week', big: 'No big changes', line: 'Spending looked like last week.' },
  ];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingVertical: 16, gap: 14 }}>
      <View style={{ paddingHorizontal: 16 }}><CurrencySwitch /></View>
      <ScrollView
        horizontal
        style={{ flexGrow: 0 }}
        showsHorizontalScrollIndicator={false}
        snapToInterval={w + 16}
        decelerationRate="fast"
        contentContainerStyle={{ paddingHorizontal: 16, gap: 16 }}
        onScroll={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / (w + 16)))}
        scrollEventThrottle={32}
      >
        {cards.map((c, i) => (
          <View key={c.title} style={{ width: w, height: 420, borderRadius: 28, overflow: 'hidden' }}>
            <GradientBg id={`week${i}`} colors={PAGES[i]} />
            <View pointerEvents="none" style={{ position: 'absolute', width: 260, height: 260, borderRadius: 130, backgroundColor: '#ffffff10', top: -100, right: -90 }} />
            <View pointerEvents="none" style={{ position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: '#ffffff0a', bottom: -70, left: -60 }} />
            <View style={{ flex: 1, padding: 26, justifyContent: 'center', gap: 12 }}>
              <Text style={{ color: '#ffffffb3', fontSize: 12, fontWeight: '800', letterSpacing: 1.5 }}>WHERE DID IT GO? · {i + 1}/{cards.length}</Text>
              <Text style={{ fontSize: 56 }}>{c.emoji}</Text>
              <Text style={{ color: '#ffffffd9', fontSize: 18, fontWeight: '600' }}>{c.title}</Text>
              <Text style={{ color: '#fff', fontSize: 38, fontWeight: '900', letterSpacing: -1 }} numberOfLines={2} adjustsFontSizeToFit>{c.big}</Text>
              <Text style={{ color: '#ffffffd9', fontSize: 15, lineHeight: 21 }}>{c.line}</Text>
            </View>
          </View>
        ))}
      </ScrollView>
      <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 6 }}>
        {cards.map((c, i) => (
          <View key={c.title} style={{ width: page === i ? 18 : 7, height: 7, borderRadius: 4, backgroundColor: page === i ? colors.primary : colors.border }} />
        ))}
      </View>
      <Text style={{ color: colors.muted, textAlign: 'center', fontSize: 12 }}>Swipe to see more</Text>
      <Pressable onPress={() => router.replace('/transactions')} accessibilityRole="button" style={{ alignSelf: 'center', flexDirection: 'row', gap: 6, alignItems: 'center', padding: 10 }}>
        <Icon name="list" size={16} color={colors.primary} />
        <Text style={{ color: colors.primary, fontWeight: '800' }}>See all transactions</Text>
      </Pressable>
    </View>
  );
}
