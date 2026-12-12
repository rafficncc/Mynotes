import type { ReactNode } from 'react';
import { Platform, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { Account, CardFinish, CardNetwork } from '../logic/types';
import { GradientBg } from './GradientBg';
import { Icon } from './ui';

/** `bar`: the card's colour for bars and charts, visible on light and dark backgrounds. */
export const FINISHES: Record<CardFinish, { label: string; colors: string[]; bar: string; dark?: boolean }> = {
  black: { label: 'Midnight Black', colors: ['#0b0b0f', '#2b2d36', '#0b0b0f'], bar: '#7C8494' },
  platinum: { label: 'Platinum', colors: ['#8e9aa8', '#dfe5ec', '#9aa6b4'], bar: '#8E9AA8', dark: true },
  gold: { label: 'Royal Gold', colors: ['#7a5a12', '#d9b45a', '#8a6a1c'], bar: '#C9A54C' },
  sapphire: { label: 'Sapphire', colors: ['#0b1f5e', '#2f6fc4', '#0b1f5e'], bar: '#2F6FC4' },
  emerald: { label: 'Emerald', colors: ['#053b2e', '#0b6e4f', '#0e8a7a'], bar: '#0E8A7A' },
  rose: { label: 'Rose', colors: ['#5b1530', '#c33764', '#7a2350'], bar: '#C33764' },
  amethyst: { label: 'Amethyst', colors: ['#2e0b4f', '#7b3fc4', '#2e0b4f'], bar: '#8B5CF6' },
  ruby: { label: 'Ruby Red', colors: ['#5a0a0a', '#d12b2b', '#6e1010'], bar: '#D12B2B' },
  copper: { label: 'Copper', colors: ['#5a2a10', '#c8743a', '#6a3416'], bar: '#C8743A' },
  ocean: { label: 'Ocean', colors: ['#04384a', '#1ba3b8', '#055266'], bar: '#1BA3B8' },
  graphite: { label: 'Graphite', colors: ['#2a2f36', '#6b7480', '#2a2f36'], bar: '#8A93A0' },
  sunset: { label: 'Sunset', colors: ['#7a1f3d', '#f08a3c', '#8a2a3a'], bar: '#F08A3C' },
};
export const FINISH_KEYS = Object.keys(FINISHES) as CardFinish[];
// Cards without a chosen finish cycle through the original six, so adding finishes never changes their look.
const AUTO_FINISHES = FINISH_KEYS.slice(0, 6);
export const NETWORKS: { key: CardNetwork; label: string }[] = [
  { key: 'visa', label: 'Visa' },
  { key: 'mastercard', label: 'Mastercard' },
  { key: 'rupay', label: 'RuPay' },
  { key: 'amex', label: 'Amex' },
];

/** The card's finish; cards without one get a finish by their position, so every card still looks different. */
export function cardLook(card: Pick<Account, 'cardFinish'>, index: number) {
  const key = card.cardFinish ?? AUTO_FINISHES[index % AUTO_FINISHES.length];
  const f = FINISHES[key];
  return { key, colors: f.colors, text: f.dark ? '#1F2937' : '#FFFFFF', soft: f.dark ? '#1F2937b3' : '#ffffffd9', accent: f.bar };
}

/** Finish, fine wave lines and a diagonal shine; put it first inside a View with overflow hidden. */
export function CardSkin({ id, colors, dark }: { id: string; colors: string[]; dark?: boolean }) {
  const line = dark ? '#1F2937' : '#FFFFFF';
  return (
    <>
      <GradientBg id={id} colors={colors} />
      <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, opacity: 0.16 }} viewBox="0 0 300 190" preserveAspectRatio="none" {...((Platform.OS as string) === 'web' ? { width: '100%', height: '100%' } : {})}>
        {Array.from({ length: 9 }, (_, i) => (
          <Path key={i} d={`M-10 ${40 + i * 16} C 80 ${10 + i * 16}, 160 ${90 + i * 16}, 310 ${30 + i * 16}`} stroke={line} strokeWidth={1} fill="none" />
        ))}
      </Svg>
      {/* Shine: a soft white band across the card */}
      <View pointerEvents="none" style={{ position: 'absolute', top: -40, bottom: -40, left: '38%', width: '18%', backgroundColor: '#ffffff26', transform: [{ rotate: '25deg' }] }} />
    </>
  );
}

/** Gold EMV chip with contact lines. */
export function CardChip({ w = 34 }: { w?: number }) {
  const h = Math.round(w * 0.76);
  return (
    <View style={{ width: w, height: h, borderRadius: w * 0.15, backgroundColor: '#E2C26C', overflow: 'hidden', borderWidth: 1, borderColor: '#B8912F' }}>
      {w >= 26 ? (
        <>
          <View style={{ position: 'absolute', left: w * 0.3, right: w * 0.3, top: 0, bottom: 0, borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#8a6d2a88' }} />
          <View style={{ position: 'absolute', top: h * 0.3, bottom: h * 0.3, left: 0, right: 0, borderTopWidth: 1, borderBottomWidth: 1, borderColor: '#8a6d2a88' }} />
        </>
      ) : null}
    </View>
  );
}

/** A simple drawn network mark (not the brands' own artwork). */
export function NetworkMark({ network, size = 20, color = '#fff' }: { network?: CardNetwork; size?: number; color?: string }) {
  if (!network) return null;
  if (network === 'mastercard')
    return (
      <View style={{ flexDirection: 'row' }} accessibilityLabel="Mastercard">
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#EB001B' }} />
        <View style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: '#F79E1B', opacity: 0.9, marginLeft: -size * 0.4 }} />
      </View>
    );
  if (network === 'amex')
    return (
      <View style={{ borderWidth: 1.5, borderColor: color, paddingHorizontal: 3, paddingVertical: 2 }}>
        <Text style={{ color, fontSize: size * 0.4, fontWeight: '900', lineHeight: size * 0.45 }}>AMERICAN{'\n'}EXPRESS</Text>
      </View>
    );
  if (network === 'rupay')
    return (
      <Text style={{ color, fontSize: size * 0.75, fontWeight: '900', fontStyle: 'italic' }}>
        Ru<Text style={{ color: '#F58220' }}>Pay</Text>
      </Text>
    );
  return <Text style={{ color, fontSize: size, fontWeight: '900', fontStyle: 'italic', letterSpacing: -0.5 }}>VISA</Text>;
}

/** The whole card: name, chip, tap-to-pay, masked number, name on card and network. `small` for lists, `tiny` for rankings (chip and network only). */
export function CardFace({ card, index, small, tiny, children }: { card: Pick<Account, 'id' | 'name' | 'cardFinish' | 'cardNetwork' | 'cardName'>; index: number; small?: boolean; tiny?: boolean; children?: ReactNode }) {
  const look = cardLook(card, index);
  const dark = look.text !== '#FFFFFF';
  if (tiny)
    return (
      <View style={{ width: 54, aspectRatio: 1.586, borderRadius: 6, overflow: 'hidden' }}>
        <CardSkin id={`facet${card.id}`} colors={look.colors} dark={dark} />
        <View style={{ flex: 1, padding: 4, justifyContent: 'space-between' }}>
          <CardChip w={12} />
          <View style={{ alignItems: 'flex-end' }}>
            <NetworkMark network={card.cardNetwork} size={8} color={look.text} />
          </View>
        </View>
      </View>
    );
  return (
    <View style={{ borderRadius: small ? 10 : 16, overflow: 'hidden', aspectRatio: 1.586, width: small ? 104 : '100%' }}>
      <CardSkin id={`face${small ? 's' : 'f'}${card.id}`} colors={look.colors} dark={dark} />
      <View style={{ flex: 1, padding: small ? 7 : 16, justifyContent: 'space-between' }}>
        <Row2>
          <Text style={{ color: look.text, fontSize: small ? 10 : 16, fontWeight: '900', flex: 1 }} numberOfLines={1}>
            {card.name}
          </Text>
          {small ? null : <View style={{ transform: [{ rotate: '90deg' }] }}><Icon name="wifi" size={18} color={look.soft} /></View>}
        </Row2>
        <CardChip w={small ? 18 : 36} />
        {small ? null : <Text style={{ color: look.text, fontSize: 15, letterSpacing: 2, fontFamily: Platform.select({ ios: 'Courier', default: 'monospace' }) }}>•••• •••• •••• ••••</Text>}
        <Row2>
          <Text style={{ color: look.soft, fontSize: small ? 8 : 11, letterSpacing: 1, flex: 1 }} numberOfLines={1}>
            {small ? '•••• ••••' : (card.cardName || '').toUpperCase()}
          </Text>
          <NetworkMark network={card.cardNetwork} size={small ? 11 : 20} color={look.text} />
        </Row2>
      </View>
      {children}
    </View>
  );
}

const Row2 = ({ children }: { children: ReactNode }) => <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>{children}</View>;
