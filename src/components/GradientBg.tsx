import type { ReactNode } from 'react';
import { Platform, View, type ViewStyle } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

/** The app's hero colours (Home net worth card, Cards summary, Insights health). */
export const HERO: [string, string, string] = ['#1B1F5E', '#0E4D64', '#0B6E4F'];

/** Diagonal gradient filling its parent; put it first inside a View with overflow hidden. */
export function GradientBg({ id, colors = HERO }: { id: string; colors?: string[] }) {
  // Web (preview): a CSS gradient. SVG url(#id) fills break in embedded viewers that set a <base> URL.
  if (Platform.OS === 'web') return <div style={{ position: 'absolute', inset: 0, backgroundImage: `linear-gradient(135deg, ${colors.join(', ')})` }} />;
  return (
    // Stretch a 100×100 drawing over the whole parent: percentage sizes leave gaps on some Android phones.
    // On the web an <svg> doesn't stretch with top/bottom alone, so give it an explicit full size there.
    <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} viewBox="0 0 100 100" preserveAspectRatio="none" {...((Platform.OS as string) === 'web' ? { width: '100%', height: '100%' } : {})}>
      <Defs>
        <LinearGradient id={id} x1="0" y1="0" x2="1" y2="1">
          {colors.map((c, i) => (
            <Stop key={c + i} offset={i / (colors.length - 1)} stopColor={c} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="100" height="100" fill={`url(#${id})`} />
    </Svg>
  );
}

/** Rounded card on the hero gradient with a soft circle for depth; put white text inside. */
export function HeroCard({ id, children, style }: { id: string; children: ReactNode; style?: ViewStyle }) {
  return (
    <View style={{ borderRadius: 20, overflow: 'hidden' }}>
      <GradientBg id={id} />
      <View pointerEvents="none" style={{ position: 'absolute', width: 180, height: 180, borderRadius: 90, backgroundColor: '#ffffff10', top: -70, right: -60 }} />
      <View style={[{ padding: 16, gap: 12 }, style]}>{children}</View>
    </View>
  );
}
