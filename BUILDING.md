# Building the Play Store file (.aab)

Release builds are made in a Claude Code cloud session, signed with the **upload key**.

**The upload key is never in this repository.** The owner keeps `familyfin-upload.jks` and its password
privately (password manager + private cloud folder) and attaches it to the session when a build is needed.
Alias `upload`, key password = store password.
Upload key SHA-1 `AF:8A:E3:63:9E:21:79:08:F9:95:C0:26:46:75:D9:8B:C6:E6:69:09`:
check every build against it before upload. If the key is ever lost, use Play Console →
App signing → Request upload key reset. Never make a new key without the owner's say-so.

## Steps

1. The environment's setup script installs Java 17 and the Android SDK tools.
   Network needs `dl.google.com` and `repo.reactnative.dev` (React Native's Android library).
2. Bump `version` and `android.versionCode` in `app.json`, commit, push.
3. Generate the native project (never committed, `/android` is git-ignored):
   `EXPO_OFFLINE=1 CI=1 npx expo prebuild -p android --no-install --clean`, then `git checkout package.json`
   (prebuild rewrites two scripts there).
4. In `android/app/build.gradle`, add a signing config that reads the key from the environment and use it for `release`:
   ```gradle
   upload {
       storeFile file(System.getenv('FF_KEYSTORE'))
       storePassword System.getenv('FF_KEY_PASS')
       keyAlias 'upload'
       keyPassword System.getenv('FF_KEY_PASS')
   }
   ```
5. Build (keep the key outside the repo, e.g. the session scratchpad):
   ```bash
   cd android && echo "sdk.dir=/opt/android-sdk" > local.properties
   JAVA_HOME=/usr/lib/jvm/java-17-openjdk-amd64 ANDROID_HOME=/opt/android-sdk \
   FF_KEYSTORE=<path to .jks> FF_KEY_PASS=<password> NODE_ENV=production EAS_BUILD_PROFILE=production \
   ./gradlew :app:bundleRelease --no-daemon -Dorg.gradle.java.installations.paths=/usr/lib/jvm/java-17-openjdk-amd64
   ```
   `EAS_BUILD_PROFILE=production` hides "Unlock for testing" (see `app.config.js`).
6. Check before handing over:
   - `keytool -printcert -jarfile android/app/build/outputs/bundle/release/app-release.aab` shows the SHA-1 above
   - the merged manifest has the new versionCode / versionName
   - `allowTestUnlock` is `false` in `android/app/build/intermediates/assets/release/mergeReleaseAssets/app.config`
7. Each production build gets a new developer code: only its SHA-256 goes in `src/logic/premium.ts`.
