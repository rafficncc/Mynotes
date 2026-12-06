import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { countdown, offerLeft, OFFER_OFF } from '../logic/offer';
import { useStore } from '../store/useStore';
import { Pressable } from './Tap';
import { Icon } from './ui';

/** Time left on the welcome offer, ticking every second; 0 when there is none. */
export function useOfferLeft() {
  const premium = useStore((s) => s.settings.premium);
  const start = useStore((s) => s.settings.welcomeOfferStart);
  const [left, setLeft] = useState(0);
  useEffect(() => {
    const tick = () => setLeft(offerLeft({ premium, welcomeOfferStart: start }, Date.now()));
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [premium, start]);
  return left;
}

const pct = `${Math.round(OFFER_OFF * 100)}%`;

/** Home card: 30% off Lifetime for the first 24 hours, with a live countdown. */
export function WelcomeOfferCard() {
  const left = useOfferLeft();
  const hidden = useStore((s) => s.settings.welcomeOfferHidden);
  const updateSettings = useStore((s) => s.updateSettings);
  if (!left || hidden) return null;
  return (
    <Pressable onPress={() => router.push('/premium')} accessibilityRole="button" accessibilityLabel={`Welcome offer: ${pct} off Lifetime Premium. Ends in ${countdown(left)}`} style={{ borderRadius: 18, padding: 14, gap: 10, backgroundColor: '#14306A', overflow: 'hidden' }}>
      <View style={{ position: 'absolute', right: -30, top: -30, width: 120, height: 120, borderRadius: 60, backgroundColor: '#F5B84133' }} />
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <Text style={{ fontSize: 22 }}>🎁</Text>
        <View style={{ flex: 1 }}>
          <Text style={{ color: '#F5B841', fontSize: 11, fontWeight: '900', letterSpacing: 1 }}>WELCOME OFFER · TODAY ONLY</Text>
          <Text style={{ color: '#fff', fontSize: 16, fontWeight: '900' }}>{pct} off Lifetime Premium</Text>
        </View>
        <Pressable onPress={() => updateSettings({ welcomeOfferHidden: true })} hitSlop={10} accessibilityRole="button" accessibilityLabel="Hide offer">
          <Icon name="close" size={16} color="#ffffffaa" />
        </Pressable>
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
        <View style={{ flexDirection: 'row', gap: 4 }}>
          {countdown(left).split(':').map((n, i) => (
            <View key={i} style={{ alignItems: 'center', backgroundColor: '#ffffff1f', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, minWidth: 44 }}>
              <Text style={{ color: '#fff', fontSize: 18, fontWeight: '900', fontVariant: ['tabular-nums'] }}>{n}</Text>
              <Text style={{ color: '#ffffffaa', fontSize: 9, fontWeight: '700' }}>{['HRS', 'MIN', 'SEC'][i]}</Text>
            </View>
          ))}
        </View>
        <View style={{ flex: 1 }} />
        <View style={{ backgroundColor: '#F5B841', borderRadius: 999, paddingHorizontal: 14, paddingVertical: 8 }}>
          <Text style={{ color: '#3A2800', fontWeight: '900', fontSize: 13 }}>Claim offer</Text>
        </View>
      </View>
      <Text style={{ color: '#ffffffcc', fontSize: 11 }}>Pay once, yours forever. This price is shown only once, for your first 24 hours.</Text>
    </Pressable>
  );
}
