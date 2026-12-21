const { withAndroidManifest } = require('expo/config-plugins');

// Android 11+ hides other apps unless declared: lets Report a bug find email apps (Gmail, Outlook…).
module.exports = (config) =>
  withAndroidManifest(config, (c) => {
    const manifest = c.modResults.manifest;
    const queries = (manifest.queries ??= []);
    const has = queries.some((q) => (q.intent ?? []).some((i) => (i.data ?? []).some((d) => d.$?.['android:scheme'] === 'mailto')));
    if (!has) queries.push({ intent: [{ action: [{ $: { 'android:name': 'android.intent.action.SENDTO' } }], data: [{ $: { 'android:scheme': 'mailto' } }] }] });
    return c;
  });
