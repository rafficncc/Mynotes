import type { BottomTabBarProps } from 'expo-router/js-tabs';
import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, Text, View } from 'react-native';
import { Pressable } from './Tap';
import { colors, isDark } from '../theme';
import { GradientBg } from './GradientBg';

const PILL = isDark ? ['#FFD978', '#F5B841'] : ['#1B1F5E', '#0E4D64'];
const PILL_TEXT = isDark ? '#0C1222' : '#FFD978';

function Tab({ focused, label, icon, badge, onPress }: { focused: boolean; label: string; icon: (color: string) => React.ReactNode; badge?: number | string; onPress: () => void }) {
  const [v] = useState(() => new Animated.Value(focused ? 1 : 0));
  useEffect(() => {
    Animated.timing(v, { toValue: focused ? 1 : 0, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
  }, [focused, v]);
  const color = focused ? PILL_TEXT : colors.muted;
  return (
    <Pressable onPress={onPress} accessibilityRole="tab" accessibilityState={{ selected: focused }} accessibilityLabel={label} hitSlop={6} style={{ borderRadius: 999, overflow: 'hidden' }}>
      {focused ? <GradientBg id={`tabpill${label}`} colors={PILL} /> : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 40, paddingHorizontal: focused ? 14 : 10 }}>
        {icon(color)}
        {/* Only the selected tab shows its name; it slides out next to the icon. */}
        <Animated.View style={{ overflow: 'hidden', maxWidth: v.interpolate({ inputRange: [0, 1], outputRange: [0, 120] }), opacity: v }}>
          <Text numberOfLines={1} style={{ color, fontWeight: '800', fontSize: 13, marginLeft: 6 }}>
            {label}
          </Text>
        </Animated.View>
        {badge ? (
          <View style={{ position: 'absolute', top: 3, left: 20, minWidth: 16, height: 16, borderRadius: 8, paddingHorizontal: 3, backgroundColor: '#EF4444', alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: colors.card }}>
            <Text style={{ color: '#fff', fontSize: 9, fontWeight: '900' }}>{badge}</Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/** Icon-only bottom bar; the selected tab becomes a pill with its name. */
export function PillTabBar({ state, descriptors, navigateToTab, insets }: BottomTabBarProps) {
  return (
    <View
      style={{
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingTop: 8,
        paddingBottom: Math.max(insets.bottom, Platform.OS === 'web' ? 10 : 8),
        backgroundColor: colors.card,
        borderTopWidth: 1,
        borderTopColor: colors.border,
      }}
    >
      {state.routes.map((route, i) => {
        const { options } = descriptors[route.key];
        const label = typeof options.title === 'string' ? options.title : route.name;
        return (
          <Tab
            key={route.key}
            focused={state.index === i}
            label={label}
            badge={options.tabBarBadge}
            icon={(color) => options.tabBarIcon?.({ focused: state.index === i, color, size: 22 })}
            onPress={() => navigateToTab(route.key)}
          />
        );
      })}
    </View>
  );
}
