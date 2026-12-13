import { checkForUpdate, startUpdate } from 'expo-in-app-updates';
import { useEffect, useState } from 'react';
import { Platform } from 'react-native';

/** Newer versionCode waiting on Google Play, checked once per app start (null: none, or not a Play install). */
export function useStoreUpdate() {
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    if (__DEV__ || Platform.OS !== 'android') return;
    checkForUpdate()
      .then((r) => r.updateAvailable && r.flexibleAllowed !== false && setVersion(String(r.storeVersion ?? 'new')))
      .catch(() => {}); // sideloaded or no Play Store: just no card
  }, []);
  return version;
}

/** Background download; Google Play restarts the app into the new version once it's downloaded. */
export const startStoreUpdate = () => startUpdate(false);
