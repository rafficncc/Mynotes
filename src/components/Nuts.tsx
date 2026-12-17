import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, View } from 'react-native';
import { prefersReducedMotion } from './Motion';

const pawUp = require('../../assets/nuts-up.png');
const pawDown = require('../../assets/nuts-down.png');
const RATIO = 247 / 300;

/** Nuts the squirrel, the chat buddy: paw at his ear, now and then dropping it for a moment. Still with "Reduce motion". */
export function Nuts({ height }: { height: number }) {
  const [down] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (prefersReducedMotion()) return;
    const swap = (to: number) => Animated.timing(down, { toValue: to, duration: 120, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' });
    const loop = Animated.loop(Animated.sequence([Animated.delay(2100), swap(1), Animated.delay(480), swap(0)]));
    loop.start();
    return () => loop.stop();
  }, [down]);
  const size = { width: height * RATIO, height };
  return (
    <View style={size} accessible={false} importantForAccessibility="no-hide-descendants">
      <Animated.Image source={pawUp} style={[size, { position: 'absolute', opacity: down.interpolate({ inputRange: [0, 1], outputRange: [1, 0] }) }]} />
      <Animated.Image source={pawDown} style={[size, { position: 'absolute', opacity: down }]} />
    </View>
  );
}
