# Architecture

ClashChat is a Flutter client with a serverless backend: Firebase for accounts and data, and a small Cloudflare Worker for the AI.

![System architecture](diagrams/architecture.png)

The app talks to Firebase directly through its SDKs. It reaches the AI only through the Worker, which is the one place the Groq API key exists.

## App layers (`lib/`)

| Folder | Role |
|---|---|
| `screens/` | One file per screen. UI only; no networking. |
| `ui/` | Design-system kit: `AppButton`, `AppCard`, `AppTextField`, `ScoreRing`, `GlassCard`, `AppBackdrop`, `AppIcons` and more. |
| `widgets/` | Widgets that belong to one feature: message bubble, chat input, timer, avatar, rank badge. |
| `services/` | All business logic and backend access: `AuthService`, `AiService`, `UsageQuotaService`, `SessionService`, `DebateTimerService`, `AvatarPreferences`. |
| `models/` | Plain data classes: `ChatMessage`, `DebateRecord`, `DebateMode`, `RankModel`, `AvatarOption`, `Motions`. |
| `core/` | Theme and tokens (`AppColorsExt`, typography, spacing), `ThemeProvider`, and `AppShell`, the responsive navigation. |

Screens never hard-code colours, font sizes or icons. They read tokens through `context.colors` and `context.text`. See [DESIGN.md](../DESIGN.md).

State is deliberately simple: `ThemeProvider` (via `provider`) is the only app-wide state; screens use `setState`, and live data (profile, quota) comes from Firestore snapshot streams.

## A debate, step by step

![Debate flow](diagrams/debate-flow.png)

1. The user picks a topic, a side and (for Casual) a difficulty and timer.
2. `AiService` sends the last 10 messages to the Worker with the user's Firebase ID token. The Worker forwards the request to Groq and streams the answer back.
3. The first message spends one of the 40 daily uses (`UsageQuotaService.consume`, a Firestore transaction), so an abandoned debate still counts. Each message and reply is then auto-saved to `debates/{uid}/history/{id}` with `status: active` and an estimated score.
4. When the debate ends (user taps End or the timer runs out), the transcript goes to the AI again with a judge prompt. The score (10 to 100), strengths, weaknesses and summary come back as JSON.
5. The same history document is updated to `status: completed` with the judge's result. In Ranked mode the rank points change in a transaction. A debate that is never ended stays `active` with its estimated score and gives no rank points.

If a model fails or times out (8 s), `AiService` tries the next: `openai/gpt-oss-120b`, `openai/gpt-oss-20b`, `groq/compound`. If the judge's answer cannot be parsed the score falls back to 65, so a finished debate is never lost.

## Data model (Cloud Firestore)

```
users/{uid}                          one profile per user
debates/{uid}/history/{debateId}     one document per finished debate (with transcript)
debates/{uid}/session/{sessionId}    bookkeeping for the active debate
```

`users/{uid}` holds `displayName`, `email`, `bio`, `role`, `avatarSeed`, `rankPoints`, `dailyUsageLimit`, `dailyUsageUsed`, `dailyUsageDayKey` and timestamps. A history document holds topic, stance, difficulty, mode, score, points earned, the judge's feedback and the full message list.

## Security rules (`firestore.rules`)

- Everything not listed is denied.
- Only the owner can read or write their debates; only the owner can edit their profile.
- `email`, `role` and `createdAt` cannot change after creation; new accounts must start at 0 points.
- One write can raise `rankPoints` by at most 50 or lower it by at most 20.
- Name (60), bio (300), quota and score fields are type- and range-checked.

## The AI proxy (`proxy/`)

```
[Flutter app] --(X-App-Secret + Firebase ID token)--> [Cloudflare Worker] --(GROQ_API_KEY)--> [Groq]
```

In order, the Worker: checks the shared secret (timing-safe), verifies the Firebase ID token (signature, issuer, audience, expiry), applies a limit of 20 requests per minute per user, validates the body (model allow-list, `max_tokens` capped at 1024, at most 40 messages, 64 KB), then adds the Groq key and forwards. Details: [proxy/README.md](../proxy/README.md).

## Ranking

| Debate score | Ranked points | | Rank | Points |
|---|---|---|---|---|
| 90 to 100 | +50 | | Newcomer | 0 |
| 80 to 89 | +35 | | Challenger | 200 |
| 70 to 79 | +25 | | Debater | 500 |
| 60 to 69 | +15 | | Orator | 1000 |
| 50 to 59 | +10 | | Grandmaster | 2000 |
| 30 to 49 | -10 | | | |
| 10 to 29 | -20 | | | |

Casual and Learning debates do not change points.

## Responsive layout

| Width | Navigation |
|---|---|
| under 600 px | bottom bar |
| 600 to 899 px | navigation rail |
| 900 px and up | sidebar (History gets a detail pane from 1200 px) |
