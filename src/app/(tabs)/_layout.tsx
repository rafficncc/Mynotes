import { DemoStrip } from '../../components/DemoBanner';
import { Redirect } from 'expo-router';
import { PillTabBar } from '../../components/PillTabBar';
import { Tour } from '../../components/Tour';
import { t } from '../../i18n';
import { Tabs } from 'expo-router/js-tabs';
import { useQuickActionRouting } from 'expo-quick-actions/router';
import { useNotificationRouting } from '../../services/notifications';
import { useMemo } from 'react';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { ColorValue } from 'react-native';
import { Icon } from '../../components/ui';
import { generateActions, pendingCount } from '../../logic/actions';
import { useAllData } from '../../store/hooks';
import { viewCodes, viewFor } from '../../logic/currencyView';
import { useHydrated } from '../../store/useHydrated';
import { colors } from '../../theme';

const tab = (icon: string, title: string) => ({
  title,
  tabBarIcon: ({ color, size }: { color: ColorValue; size: number }) => <Icon name={icon} color={String(color)} size={size} />,
});

export default function TabsLayout() {
  // App-icon shortcuts (long-press the icon) open these screens.
  useQuickActionRouting();
  // Tapping a reminder or summary notification opens its screen.
  useNotificationRouting();
  const hydrated = useHydrated();
  const data = useAllData();
  // Count what's due in both currencies, whichever one is being shown
  const pending = useMemo(() => {
    const items = new Map(viewCodes(data.settings).flatMap((c) => generateActions(viewFor(data, c))).map((a) => [a.id, a]));
    return pendingCount([...items.values()]);
  }, [data]);
  const insets = useSafeAreaInsets();
  if (!hydrated) return null;
  if (!data.settings.onboarded) return <Redirect href="/welcome" />;
  return (
    <>
      <Tabs
        tabBar={(props) => (
          <>
            <DemoStrip />
            <PillTabBar {...props} />
          </>
        )}
        screenOptions={{
          tabBarActiveTintColor: colors.primary,
          tabBarInactiveTintColor: colors.muted,
          // Slim title bar: just tall enough for the title and the phone's status bar.
          headerStyle: { backgroundColor: colors.card, height: insets.top + 46 },
          headerTitleStyle: { fontWeight: '800', fontSize: 17 },
        }}
      >
        {/* Home has no title bar: the greeting is its heading, and the space goes to content. */}
        <Tabs.Screen name="index" options={{ ...tab('home-outline', t('Home')), headerShown: false }} />
        <Tabs.Screen name="transactions" options={tab('list-outline', t('Transactions'))} />
        <Tabs.Screen name="actions" options={{ ...tab('checkbox-outline', t('Actions')), tabBarBadge: pending > 0 ? pending : undefined }} />
        <Tabs.Screen name="insights" options={tab('bulb-outline', t('Insights'))} />
        <Tabs.Screen name="cards" options={tab('card-outline', t('Cards'))} />
        <Tabs.Screen name="more" options={tab('grid-outline', t('More'))} />
      </Tabs>
      <Tour />
    </>
  );
}
