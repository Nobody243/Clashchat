# Setup guide

This guide takes you from a fresh `git clone` to a running app, and covers the backend, Android sign-in and releases.

## 1. What you need

| Tool | Version | Used for |
|---|---|---|
| Flutter SDK | 3.47.2 (stable) | building and running the app |
| Git | any | cloning |
| Android SDK | latest | Android builds only (set `ANDROID_HOME` or let Android Studio install it) |
| Node.js | 20 or newer | proxy tests and deployment only |
| Firebase CLI + FlutterFire CLI | latest | generating Firebase config, deploying rules and hosting |

## 2. Run the app

```powershell
git clone https://github.com/Nobody243/ClashChat.git
cd ClashChat
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
flutter run -d chrome
```

### The three local files

These are git-ignored on purpose. The app will not compile without `firebase_options.dart`.

| File | What it is | How to get it |
|---|---|---|
| `lib/firebase_options.dart` | Firebase project identifiers | `flutterfire configure --project clashchat-54dc0`, or copy it from the machine where the project already runs |
| `android/app/google-services.json` | Android Firebase config (Android builds only) | Firebase Console, Project settings, Your apps, Android; or `firebase apps:sdkconfig android <appId>` |
| `env` | `APP_SHARED_SECRET` for the AI proxy | copy `env.example` to `env` and paste the secret that is set on the Worker |

The file is named `env`, not `.env`: it is declared as an asset in `pubspec.yaml` and loaded in `lib/main.dart`.

`flutter run -d chrome` works from any `localhost` port. The Worker only accepts browser requests from origins listed in its `ALLOWED_ORIGINS`, and always allows `localhost` and `127.0.0.1`.

## 3. Use your own Firebase project

If you are not using the original project:

1. Create a project in the [Firebase Console](https://console.firebase.google.com).
2. Enable **Authentication** (Email/Password and Google) and **Cloud Firestore**.
3. Run `flutterfire configure` and choose your project. This writes `lib/firebase_options.dart`.
4. Deploy the security rules: `firebase deploy --only firestore:rules`.
5. Change `FIREBASE_PROJECT_ID` in `proxy/wrangler.jsonc` and `.firebaserc` to your project id.

## 4. The AI proxy (`proxy/`)

The app never calls Groq directly. It calls a Cloudflare Worker that holds the Groq key.

```powershell
cd proxy
npm ci
npm test                                 # 24 tests, no network needed
npx wrangler secret put GROQ_API_KEY     # from console.groq.com
npx wrangler secret put APP_SHARED_SECRET
npx wrangler deploy
```

Then point `_apiEndpoint` in `lib/services/ai_service.dart` at your Worker URL and put the same secret in the app's `env` file. Details of what the Worker enforces are in [proxy/README.md](../proxy/README.md).

To develop the Worker locally, copy `proxy/.dev.vars.example` to `proxy/.dev.vars`, fill it in and run `npx wrangler dev`.

## 5. Android and Google sign-in

Google sign-in on Android only works when the SHA-1 fingerprint of the key that signed the app is registered in Firebase (Project settings, your Android app, Add fingerprint).

- **Debug builds** (`flutter run` on a phone or emulator) are signed with your local debug key. Print its fingerprint and add it to Firebase:

  ```powershell
  keytool -list -v -keystore $env:USERPROFILE\.android\debug.keystore -storepass android
  ```

- **Release builds from GitHub** are signed with the upload key stored in repository secrets (section 6). Its fingerprint is already registered.
- Google sign-in on the **web** needs no fingerprint; `localhost` and the Firebase Hosting domain are authorised by default.

## 6. Releases

Pushing to `main` (when app files change) runs `.github/workflows/release.yml`, which builds the web bundle and the signed Android APK and publishes them as a GitHub Release named after the version in `pubspec.yaml`.

Repository secrets used by the workflow:

| Secret | Contents |
|---|---|
| `APP_SHARED_SECRET` | same value as on the Worker |
| `FIREBASE_OPTIONS_B64` | base64 of `lib/firebase_options.dart` |
| `GOOGLE_SERVICES_B64` | base64 of `android/app/google-services.json` |
| `ANDROID_KEYSTORE_BASE64` | base64 of the upload keystore (`.jks`) |
| `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` | keystore details |

To publish a new version, raise `version:` in `pubspec.yaml` (and `_version` in `lib/screens/settings_screen.dart`) and push.

The workflow pins Flutter 3.47.2 because the newest stable Flutter requires a newer Gradle than the project uses. Move to a newer Flutter and Gradle together.

To publish the web app: `flutter build web --release` then `firebase deploy --only hosting`.

## 7. Troubleshooting

| Problem | Likely cause |
|---|---|
| `lib/firebase_options.dart` not found | run step 2 / `flutterfire configure` |
| `Unable to load asset: env` | create the `env` file from `env.example` |
| Google sign-in fails on an Android debug build | add your debug SHA-1 to Firebase (section 5) |
| AI replies fail from the browser | origin not in the Worker's `ALLOWED_ORIGINS`, or the secret in `env` does not match the Worker |
| "Daily usage exhausted" | the 40 debates per day are spent (a debate counts from its first message); they reset at UTC midnight |
| `flutter run` fails downloading from `storage.flutter-io.cn` (HTTP 522) | a China mirror is set in your environment. Remove it: `[Environment]::SetEnvironmentVariable('FLUTTER_STORAGE_BASE_URL', $null, 'User')` and the same for `PUB_HOSTED_URL`, then open a new terminal |
