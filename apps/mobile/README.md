# LiveStar for Android

This Flutter Android app connects to the existing LiveStar website. An owned
Kotlin WebView fills the available screen inside Android's safe insets. The
app adds no top toolbar or bottom navigation bar; navigation and language
controls belong to the website. Flutter retains Arabic/English failure and
retry interfaces, system-back handling and studio-exit confirmation. This is a
web-integrated client, not a separate implementation of every backend or screen.

The website provides accounts, discovery, live playback, camera broadcasting,
free promotional DU gifts, profiles and authorized administration. All build
modes hide the experimental virtual-host destination by default; the
unpublished phone model has not passed its response-quality checks. Do not list
AI hosting as an available Play Store feature. The wrapper does not add a
native shortcut to the experimental route, including in development builds.

The compile-time `LIVESTAR_AI_HOST_ENABLED` flag remains disabled in normal
debug, profile and release builds. It does not create a native navigation
entry in the current full-page layout. Do not enable experimental hosting in a
delivered build until both the deployed route and model quality are verified. Local
inference also needs a capable device, sufficient storage and a visible hosting
page; it does not guarantee 24-hour operation.

## Source

- lib/main.dart: full-page Flutter host, system back and failure states.
- lib/core/browser_bridge.dart: Flutter/native controller. No web-callable
  JavaScript bridge or authentication-token transfer.
- lib/core/browser_config.dart: compile-time public HTTPS deployment origin.
- android/app/src/main/kotlin/com/livestar/live/: native WebView, lifecycle,
  origin-scoped media prompts, photo picker and URL policy.
- android/app/src/main/AndroidManifest.xml: optional camera/microphone hardware,
  required permissions and disabled cleartext/backup.
- test/ and android/app/src/test/: Flutter/configuration and native URL tests.
  Widget tests explicitly fake the platform view; they do not claim real-device
  media integration coverage.

Unused phase placeholders, the unconnected API/token client and their
Dio/secure-storage dependencies were removed. The app uses the website's
first-party WebView cookie session and ships no sample account or password.

## Build

| Component | Version |
| --- | --- |
| Flutter | 3.38.3 |
| Java | 17 |
| Gradle | 8.14 |
| Android Gradle Plugin | 8.11.1 |
| Kotlin | 2.2.20 |
| Android compile/target SDK | 36 |
| Minimum Android SDK | 26, Android 8 |
| NDK | 28.2.13676358 |
| Application ID | com.livestar.live |

From apps/mobile on Linux/macOS with Flutter and Android SDK installed:

    flutter pub get
    dart format lib test
    flutter analyze
    flutter test
    flutter build apk --debug --dart-define=LIVESTAR_WEB_URL=https://livestar-live-nitq.onrender.com
    cd android
    ./gradlew testDebugUnitTest

The media-permission lifecycle policy also has an offline JVM regression test
that needs Node.js and a JDK 17+ (no Android SDK or downloads):

    node test/run-native-security-tests.mjs

It checks rejection of late/background requests and stale permission results
after navigation, failure, pause/resume and disposal. It executes the production
Java policy, not Android WebView or an actual camera/microphone. Run the native
build and real-device permission checks separately.

The APK is build/app/outputs/flutter-apk/app-debug.apk. It uses Android's
development signing identity and is a test installation, not a Play release.
Local properties, build caches and signing keys must not be committed.

android/gradlew is a source-only bootstrap. It downloads official Gradle 8.14
over verified HTTPS, checks its fixed SHA-256 before extraction, and reuses an
owned cache. It requires curl, unzip, and sha256sum or shasum. A binary wrapper
JAR is unnecessary.

The Android workflow performs analysis, tests, compilation and artifact
inspection. Flutter/Android SDKs were not preinstalled in the shared workspace;
compilation evidence must come from that actual CI run, not source inspection.

## Google Play preparation

The release build has no signing configuration or debug-key fallback:

    flutter build appbundle --release --dart-define=LIVESTAR_WEB_URL=https://livestar-live-nitq.onrender.com
    flutter build apk --release --dart-define=LIVESTAR_WEB_URL=https://livestar-live-nitq.onrender.com

These produce unsigned artifacts for signing outside public source with the
owner's private upload identity. An unsigned AAB is not a finished Play upload.
APK and AAB signing require separate verification. Keep the same upload
identity for updates.

Version 0.5.1 uses build number 2007 so it can update the earlier ARM64 APK
(whose ABI split raised its actual version code to 2005). The delivery workflow
builds one ARM64 release APK without ABI splitting; APK and AAB therefore keep
the same version code for future updates between distribution channels.

Source or build artifacts do not publish an app to Google Play. Publication
requires the owner's verified Play Console account, Play App Signing, listing,
screenshots, content rating, privacy-policy URL and accurate Data safety
declarations. Describe the actual account/profile data, public chat, selected
photos, audio/video and service providers used by the website.

Real-device checks must cover permission denial, broadcast/playback,
backgrounding, rotation and low-memory behavior before production release.
DU remains promotional and free. This app adds no card checkout, paid coins,
cash earnings or withdrawals.

## Runtime boundaries

- Only the configured HTTPS origin stays embedded. Lookalike hosts,
  credentials, other ports and local/executable schemes are refused. External
  HTTP(S) destinations open only after a main-frame user gesture. The removed
  toolbar does not change native origin or URL validation.
- Camera/microphone grants require the exact requesting origin, current
  top-level origin, an active foreground document and actual Android OS
  permission. Stale permission results cannot survive a pause/resume cycle,
  navigation or document failure. Geolocation and unknown media resources are
  denied.
- Profile images use the document picker with a temporary read grant. No broad
  storage or photo-library permission is requested.
- TLS errors are cancelled. Mixed content and file access are disabled.
  Third-party cookies are disabled; first-party cookies persist normally.
- Leaving the foreground dispatches existing media cleanup. Returning to a
  hosting route reloads current state instead of pretending the old broadcast
  still runs. The screen stays awake only on a visible hosting route.
- No background recording service, JavaScript credential bridge, native payment
  SDK or default administrator account is installed.
