import { Pressable as RNPressable, type PressableProps } from 'react-native';

const PRESSED = { transform: [{ scale: 0.97 }], opacity: 0.9 };

/**
 * Drop-in Pressable that shrinks a little while held, so every tap feels responsive.
 * `noFeedback` for backdrops and sheets that only catch taps.
 */
export function Pressable({ style, noFeedback, ...props }: PressableProps & { noFeedback?: boolean }) {
  if (noFeedback) return <RNPressable {...props} style={style} />;
  return <RNPressable {...props} style={(s) => [typeof style === 'function' ? style(s) : style, s.pressed && !props.disabled ? PRESSED : null]} />;
}
