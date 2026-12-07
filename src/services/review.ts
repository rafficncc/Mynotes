import * as StoreReview from 'expo-store-review';
import { Linking } from 'react-native';
import { canAskReview } from '../logic/reviewAsk';
import { useStore } from '../store/useStore';

const PLAY_ID = 'com.familyfin.app';

/** Shows Google Play's in-app review popup if the 60-day / 3-times rules allow it. Google may still choose not to show it. */
export async function maybeAskReview() {
  const st = useStore.getState();
  if (!canAskReview(st.settings, Date.now(), !!st.demo)) return;
  if (!(await StoreReview.isAvailableAsync().catch(() => false))) return;
  st.updateSettings({ reviewAsks: [...(st.settings.reviewAsks ?? []), new Date().toISOString()] });
  await StoreReview.requestReview().catch(() => undefined);
}

/** "Rate FamilyFin" in Settings: always opens the Play Store page. */
export function openStoreListing() {
  Linking.openURL(`market://details?id=${PLAY_ID}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${PLAY_ID}`));
}
