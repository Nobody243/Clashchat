# ClashChat

**Debate an AI opponent, get scored on every argument, and climb the ranks.**

ClashChat is a Flutter app (Android and web from one codebase). You pick a topic and a side, an AI opponent argues the other side, and a judge returns a score, strengths, weaknesses and a rank. It was built for the Mobile Application Development lab at Bahria University Islamabad.

| Login | Topic | Side | Setup | Result |
|---|---|---|---|---|
| ![Login](docs/screenshots/login.png) | ![Topic](docs/screenshots/topic.png) | ![Side](docs/screenshots/stance.png) | ![Setup](docs/screenshots/setup.png) | ![Result](docs/screenshots/results.png) |

## Try it

- **Android**: download the APK from the [latest release](https://github.com/Nobody243/ClashChat/releases/latest). Android may show a Play Protect warning because the app is not on the Play Store.
- **Web**: <https://clashchat-54dc0.web.app>

## What is in this repository

```
ClashChat/
├── lib/                 Flutter app (Dart)
│   ├── core/            theme, design tokens, ThemeProvider, responsive AppShell
│   ├── ui/              design-system component kit (buttons, cards, inputs, ...)
│   ├── widgets/         screen-specific widgets (chat bubble, timer, rank badge, ...)
│   ├── screens/         the app's screens
│   ├── services/        backend access: auth, AI, daily quota, session, timer
│   └── models/          plain data classes: messages, debate records, ranks, motions
├── proxy/               Cloudflare Worker that fronts the Groq AI API (JavaScript)
├── firestore.rules      Firestore security rules
├── firebase.json        Firebase Hosting + Firestore config
├── test/                Flutter unit and widget tests
├── docs/                architecture, setup guide, screenshots, project report
├── scripts/setup.ps1    one-command local setup check (Windows)
└── .github/workflows/   CI (tests) and release pipeline (APK + web build)
```

The **frontend** is `lib/`. The **backend** is three parts: Firebase Authentication and Cloud Firestore (called from `lib/services`, protected by `firestore.rules`) and the AI proxy in `proxy/`.

## Features

- Email/password and Google sign-in (Firebase Authentication)
- Three modes: **Casual**, **Ranked** (points and five ranks, Newcomer to Grandmaster) and **Learning** (a coaching tip after every reply)
- AI opponent, coach and judge using Groq-hosted models, with a three-model fallback
- Debate history with transcripts and filters, profile with avatars, daily motion
- A daily limit of 40 debates per user (one use is spent when the first message is sent, so an abandoned debate still counts), plus per-user rate limiting in the proxy
- Light and dark themes, layouts that adapt from phone to desktop browser

## Run it on your computer

You need the [Flutter SDK](https://docs.flutter.dev/get-started/install) **3.47.2** (the version the project is built and tested with; newer releases may need a newer Gradle) and Git. For Android also the Android SDK.

```powershell
git clone https://github.com/Nobody243/ClashChat.git
cd ClashChat
powershell -ExecutionPolicy Bypass -File scripts/setup.ps1
flutter run -d chrome
```

**One-step alternative:** `scripts/bootstrap.ps1` does all of this for you. It clones the repo, restores your private config zip if it sits next to the script, installs dependencies and starts the app in Chrome.

The app needs three local files that are **not** in git because they belong to the Firebase project: `env`, `lib/firebase_options.dart` and `android/app/google-services.json`. The setup script tells you which are missing. Copy them from the machine where the project already runs, or generate them with `flutterfire configure`. [docs/SETUP.md](docs/SETUP.md) has every step, including Android sign-in, the proxy and releases.

## Tests

```powershell
flutter analyze
flutter test                 # app tests
cd proxy; npm ci; npm test   # proxy tests (24 cases)
```

## Documentation

| Document | Contents |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Run locally, Firebase, proxy deployment, Android signing, releases |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | Layers, data model, security rules, AI flow, ranking |
| [DESIGN.md](DESIGN.md) | The "Ink and Paper" design system: colours, type, components |
| [SCREENS.md](SCREENS.md) | Every screen and how it behaves |
| [PRIVACY.md](PRIVACY.md) | What is stored and what is sent to the AI provider |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Working on the code, keeping secrets out of git |
| [docs/report](docs/report) | Project report (Word) |

## Security notes

This is a learning project, not a hardened product.

- The Groq key lives only in the Worker; the app never sees it.
- The Worker verifies the user's Firebase ID token and rate-limits per user. `APP_SHARED_SECRET` ships inside the app, so it only deters casual abuse.
- Scoring, rank points and the daily quota are calculated on the device. The Firestore rules limit how far a modified client can change them (one debate's worth of points per write), but moving scoring to the server is the next step.
- `env`, `lib/firebase_options.dart`, `google-services.json`, keystores and `key.properties` are git-ignored. Never commit them.

## License

MIT. See [LICENSE](LICENSE).
