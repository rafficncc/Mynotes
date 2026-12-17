import * as StoreReview from 'expo-store-review';
import { Linking, Platform } from 'react-native';
import { canAskReview } from '../logic/reviewAsk';
import { useStore } from '../store/useStore';

const PLAY_ID = 'com.familyfin.app';
const APPLE_ID = '6848238406'; // App Store Connect → App Information → Apple ID

/** Shows Google Play's in-app review popup if the 60-day / 3-times rules allow it. Google may still choose not to show it. */
export async function maybeAskReview() {
  const st = useStore.getState();
  if (!canAskReview(st.settings, Date.now(), !!st.demo)) return;
  if (!(await StoreReview.isAvailableAsync().catch(() => false))) return;
  st.updateSettings({ reviewAsks: [...(st.settings.reviewAsks ?? []), new Date().toISOString()] });
  await StoreReview.requestReview().catch(() => undefined);
}

/** "Rate FamilyFin" in Settings: opens the app's page in the App Store (iPhone) or Play Store (Android). */
export function openStoreListing() {
  if (Platform.OS === 'ios') {
    Linking.openURL(`itms-apps://apps.apple.com/app/id${APPLE_ID}?action=write-review`).catch(() => Linking.openURL(`https://apps.apple.com/app/id${APPLE_ID}?action=write-review`));
    return;
  }
  Linking.openURL(`market://details?id=${PLAY_ID}`).catch(() => Linking.openURL(`https://play.google.com/store/apps/details?id=${PLAY_ID}`));
}
