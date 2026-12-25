import { Children, useEffect, useState, type ReactNode } from 'react';
import { Ionicons } from '@expo/vector-icons';
import { AccessibilityInfo, Animated, Easing, LayoutAnimation, Platform, Text, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';

const native = Platform.OS !== 'web';
let reduceMotion = false;
AccessibilityInfo.isReduceMotionEnabled?.()
  .then((v) => (reduceMotion = !!v))
  .catch(() => undefined);
/** The phone's "Reduce motion" setting (read once at start). */
export const prefersReducedMotion = () => reduceMotion;

/** Fades and rises in, one card after another (by `index`), the first time it appears. */
export function Rise({ index = 0, children, style }: { index?: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, { toValue: 1, duration: 480, delay: Math.min(index, 8) * 70, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [v, index]);
  return <Animated.View style={[style, { opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [14, 0] }) }] }]}>{children}</Animated.View>;
}

/** A number that counts up from 0 to `value` when shown (and glides when the value changes). */
export function CountUp({ value, format, style, numberOfLines, adjustsFontSizeToFit }: { value: number; format: (n: number) => string; style?: StyleProp<TextStyle>; numberOfLines?: number; adjustsFontSizeToFit?: boolean }) {
  const [shown, setShown] = useState(reduceMotion ? value : 0);
  useEffect(() => {
    // Reduce motion: no count-up, jump straight to the value.
    const from = reduceMotion ? value : shown;
    const v = new Animated.Value(0);
    const id = v.addListener(({ value: p }) => setShown(from + (value - from) * p));
    Animated.timing(v, { toValue: 1, duration: reduceMotion ? 0 : 1100, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start(() => setShown(value));
    return () => v.removeListener(id);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Text style={style} numberOfLines={numberOfLines} adjustsFontSizeToFit={adjustsFontSizeToFit}>
      {format(shown)}
    </Text>
  );
}

/** Grows up from the bottom (charts) or out from the left (bars) when first shown. */
export function Grow({ children, from = 'bottom', delay = 250, style }: { children: ReactNode; from?: 'bottom' | 'left'; delay?: number; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, { toValue: 1, duration: 900, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [v, delay]);
  const t = from === 'bottom' ? [{ scaleY: v }] : [{ scaleX: v }];
  return <Animated.View style={[style, { transformOrigin: from === 'bottom' ? 'bottom' : 'left', transform: t }]}>{children}</Animated.View>;
}

/** Turns and grows into place (donuts and rings). */
export function Spin({ children, delay = 150 }: { children: ReactNode; delay?: number }) {
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.timing(v, { toValue: 1, duration: 900, delay, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [v, delay]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['-90deg', '0deg'] }) }, { scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.7, 1] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** Pops in with a little overshoot (a tick after paying). */
export function Pop({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(reduceMotion ? 1 : 0));
  useEffect(() => {
    if (reduceMotion) return;
    Animated.spring(v, { toValue: 1, friction: 5, tension: 120, useNativeDriver: native }).start();
  }, [v]);
  return <Animated.View style={[style, { opacity: v.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0, 1, 1] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [0.3, 1] }) }] }]}>{children}</Animated.View>;
}

/** Turns between closed (pointing right) and open (pointing down). */
export function Chevron({ open, size = 16, color }: { open: boolean; size?: number; color: string }) {
  const [v] = useState(() => new Animated.Value(open ? 1 : 0));
  useEffect(() => {
    Animated.timing(v, { toValue: open ? 1 : 0, duration: reduceMotion ? 0 : 220, easing: Easing.out(Easing.cubic), useNativeDriver: native }).start();
  }, [open, v]);
  return (
    <Animated.View style={{ transform: [{ rotate: v.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '90deg'] }) }] }}>
      <Ionicons name="chevron-forward" size={size} color={color} />
    </Animated.View>
  );
}

/** A gentle, endless breathing glow (the + button). */
export function Breathe({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 1, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
        Animated.timing(v, { toValue: 0, duration: 1500, easing: Easing.inOut(Easing.sin), useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={[style, { transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] }) }] }]}>{children}</Animated.View>;
}

/** Softly blinks (late payments). */
export function Blink({ children }: { children: ReactNode }) {
  const [v] = useState(() => new Animated.Value(1));
  useEffect(() => {
    if (reduceMotion) return;
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, { toValue: 0.45, duration: 800, useNativeDriver: native }),
        Animated.timing(v, { toValue: 1, duration: 800, useNativeDriver: native }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{ opacity: v }}>{children}</Animated.View>;
}

/** Animate the next layout change (rows opening or closing); the web preview simply jumps. */
export function smoothLayout() {
  if (native && !reduceMotion) LayoutAnimation.configureNext(LayoutAnimation.create(240, 'easeInEaseOut', 'opacity'));
}

/** Wraps each child in Rise, so a page's cards come in one after another. */
export function Stagger({ children }: { children: ReactNode }) {
  return Children.toArray(children).map((c, i) => (
    <Rise key={(c as { key?: string }).key ?? i} index={i}>
      {c}
    </Rise>
  ));
}

/** Pulses 3 times, then stays still; runs again whenever `run` changes. Nothing with "Reduce motion". */
export function Pulse3({ run, children, style }: { run: number; children: ReactNode; style?: StyleProp<ViewStyle> }) {
  const [v] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (reduceMotion) return;
    const one = Animated.sequence([
      Animated.timing(v, { toValue: 1, duration: 260, useNativeDriver: native }),
      Animated.timing(v, { toValue: 0, duration: 260, useNativeDriver: native }),
    ]);
    Animated.sequence([one, Animated.delay(120), one, Animated.delay(120), one]).start();
  }, [run, v]);
  return <Animated.View style={[style, { opacity: v.interpolate({ inputRange: [0, 1], outputRange: [1, 0.55] }), transform: [{ scale: v.interpolate({ inputRange: [0, 1], outputRange: [1, 1.12] }) }] }]}>{children}</Animated.View>;
}
