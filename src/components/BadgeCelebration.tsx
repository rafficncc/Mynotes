import { router } from 'expo-router';
import { useEffect, useMemo } from 'react';
import { Modal, Text, View } from 'react-native';
import { Button, Icon } from './ui';
import { badges } from '../logic/motivation';
import { useMainData } from '../store/hooks';
import { useStore } from '../store/useStore';
import { colors, radius, spacing } from '../theme';

/** Shows each newly earned badge once. Badges earned before this existed are marked seen without a pop-up. */
export function BadgeCelebration() {
  const data = useMainData();
  const updateSettings = useStore((s) => s.updateSettings);
  const earned = useMemo(() => badges(data, new Date()).filter((b) => b.earned), [data]);
  const seen = data.settings.badgesSeen;
  useEffect(() => {
    if (!seen && data.transactions.length) updateSettings({ badgesSeen: earned.map((b) => b.id) });
  }, [seen, earned, data.transactions.length, updateSettings]);
  const fresh = seen ? earned.find((b) => !seen.includes(b.id)) : undefined;
  if (!fresh) return null;
  const close = (go?: boolean) => {
    updateSettings({ badgesSeen: [...(seen ?? []), fresh.id] });
    if (go) router.push('/challenges');
  };
  return (
    <Modal transparent visible animationType="fade" onRequestClose={() => close()}>
      <View style={{ flex: 1, backgroundColor: '#0008', justifyContent: 'center', padding: spacing.lg }}>
        <View accessibilityRole="alert" style={{ backgroundColor: colors.card, borderRadius: radius.lg, padding: spacing.lg, gap: spacing.sm, alignItems: 'center', width: '100%', maxWidth: 380, alignSelf: 'center' }}>
          <Text style={{ fontSize: 28 }}>🎉</Text>
          <View style={{ width: 72, height: 72, borderRadius: 36, backgroundColor: colors.warningSoft, alignItems: 'center', justifyContent: 'center' }}>
            <Icon name={fresh.icon} size={38} color={colors.warning} />
          </View>
          <Text style={{ fontSize: 13, fontWeight: '800', color: colors.muted }}>NEW BADGE</Text>
          <Text style={{ fontSize: 20, fontWeight: '900', color: colors.text, textAlign: 'center' }}>{fresh.title}</Text>
          <Text style={{ fontSize: 14, color: colors.muted, textAlign: 'center' }}>{fresh.detail}</Text>
          <View style={{ alignSelf: 'stretch', gap: spacing.sm, marginTop: spacing.sm }}>
            <Button title="See all badges" icon="trophy-outline" onPress={() => close(true)} />
            <Button title="Nice!" variant="secondary" onPress={() => close()} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
