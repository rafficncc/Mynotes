import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { useStore } from '../store/useStore';
import { colors, isDark } from '../theme';
import { Pressable } from './Tap';
import { Icon } from './ui';

/**
 * Home: "Explore with sample data" for new users (until their first entry), and while a demo runs,
 * "Demo mode is on" with End demo. The real data is kept aside and comes back untouched.
 */
export function DemoBanner() {
  const demo = useStore((s) => s.demo);
  const hasEntries = useStore((s) => s.transactions.length > 0);
  const hidden = useStore((s) => !!s.settings.demoCardHidden);
  const { startDemo, endDemo, updateSettings } = useStore.getState();
  if (!demo && (hasEntries || hidden)) return null;
  const bg = isDark ? '#12454F' : '#DDEFF0';
  const fg = isDark ? '#E6F6F7' : '#0B3F4A';
  return (
    <View style={{ backgroundColor: bg, borderRadius: 16, padding: 12, gap: 10, borderWidth: 1, borderColor: isDark ? '#1E6470' : '#B9DDE0' }}>
      <View style={{ flexDirection: 'row', gap: 10, alignItems: 'flex-start' }}>
        <Icon name="flask-outline" size={20} color={fg} />
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: fg, fontWeight: '900', fontSize: 14 }}>{demo ? 'Demo mode is on' : 'See how FamilyFin helps'}</Text>
          <Text style={{ color: fg, opacity: 0.85, fontSize: 12.5, lineHeight: 18 }}>
            {demo
              ? 'You’re exploring a sample family. It stays on until you end it. Changes here are not kept, and your own data is safe.'
              : 'Explore with sample data: cards, bills, money on hold and insights. Your own data stays safe. Try demo any time from Settings.'}
          </Text>
        </View>
        {demo ? null : (
          <Pressable onPress={() => updateSettings({ demoCardHidden: true })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Hide">
            <Icon name="close" size={16} color={fg} />
          </Pressable>
        )}
      </View>
      <Pressable
        onPress={() => {
          if (demo) endDemo();
          else startDemo();
          router.replace('/');
        }}
        accessibilityRole="button"
        style={{ backgroundColor: isDark ? '#7FCFD4' : colors.primary, borderRadius: 12, paddingVertical: 10, alignItems: 'center' }}
      >
        <Text style={{ color: isDark ? '#0C1222' : '#fff', fontWeight: '900', fontSize: 14 }}>{demo ? 'End demo' : 'Try demo'}</Text>
      </Pressable>
    </View>
  );
}

/** Slim bar above the tab bar on every tab while a demo is on, so ending it is always one tap away. */
export function DemoStrip() {
  const demo = useStore((s) => !!s.demo);
  if (!demo) return null;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: isDark ? '#12454F' : '#0B3F4A', paddingHorizontal: 14, paddingVertical: 7 }}>
      <Icon name="flask-outline" size={16} color="#E6F6F7" />
      <Text style={{ flex: 1, color: '#E6F6F7', fontSize: 12.5, fontWeight: '700' }}>Demo mode · sample data</Text>
      <Pressable
        onPress={() => {
          useStore.getState().endDemo();
          router.replace('/');
        }}
        accessibilityRole="button"
        accessibilityLabel="End demo mode"
        style={{ backgroundColor: '#F5B841', borderRadius: 999, paddingHorizontal: 12, paddingVertical: 4 }}
      >
        <Text style={{ color: '#3A2800', fontWeight: '900', fontSize: 12 }}>End demo</Text>
      </Pressable>
    </View>
  );
}
