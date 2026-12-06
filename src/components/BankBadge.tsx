import { Image, Text, View } from 'react-native';
import type { Bank } from '../logic/banks';

/** A bank's short name on its brand colour, or the user's own image. */
export function BankBadge({ bank, uri, size = 38 }: { bank?: Bank; uri?: string; size?: number }) {
  const box = { width: size, height: size, borderRadius: size * 0.3, overflow: 'hidden' as const, alignItems: 'center' as const, justifyContent: 'center' as const };
  if (uri) return <Image source={{ uri }} style={[box, { backgroundColor: '#fff' }]} accessibilityIgnoresInvertColors />;
  if (!bank) return null;
  const len = bank.short.length;
  return (
    <View style={[box, { backgroundColor: bank.bg, borderWidth: bank.bg === '#FFFFFF' ? 1 : 0, borderColor: '#0002' }]}>
      <Text style={{ color: bank.fg ?? '#fff', fontWeight: '900', fontSize: size * (len <= 2 ? 0.4 : len === 3 ? 0.32 : len === 4 ? 0.26 : 0.21), letterSpacing: -0.3 }} numberOfLines={1}>{bank.short}</Text>
    </View>
  );
}
