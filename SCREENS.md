# ClashChat — Screen Design Descriptions

This document describes all active user screens in the ClashChat Flutter application, detailing their layout, file locations, routing behavior, and features.

---

## 1. Splash Screen
**File:** `lib/screens/splash_screen.dart`

The entry point of the application. The brand animation (~3.2 s, skipped under reduce-motion): the two bubbles of the mark fly in and clash with a ring and sparks, then the wordmark cascades letter by letter, "Clash" in ink, "Chat" in the accent, followed by a short accent rule and the tagline "Argue better." Once the reveal completes:
- It checks `AuthService.isLoggedIn`, validates the user session via `SessionService.isSessionValid()` (24 h), and confirms the user document still exists via `AuthService.userAccountExists()`.
- If all three pass, routes to the **Home Screen**.
- Otherwise, signs out, clears the session and routes to the **Login Screen**.

---

## 2. Login Screen
**File:** `lib/screens/login_screen.dart`

The authentication screen. Follows the app theme (light or dark). A left-aligned heading, a Login / Sign up segmented control, labelled fields and a single primary button; on desktop a brand panel sits beside the form. Tabs:
- **Login**: Email and password fields with a submission button.
- **Sign Up**: Display name, email, and password fields (all required; the password hint says "At least 8 characters" but only Firebase's own minimum is enforced here).
- **Social Sign-In**: a secondary "Continue with Google" button (popup on web, `google_sign_in` on mobile).
- **Forgot password**: sends a Firebase reset email to the address in the email field.
Upon successful auth, creates the 24-hour session and routes to the **Home Screen**.

---

## 3. Home Screen (Shell & Dashboard)
**File:** `lib/screens/home_screen.dart`

The primary navigation shell of the application. It wraps `AppShell` (`lib/core/responsive_layout.dart`), which keeps four tabs alive in an `IndexedStack` and switches chrome by width: a blurred bottom navigation bar under 600 px, a navigation rail from 600 px, and a sidebar with a "Start a debate" button from 900 px:
- **Home (Dashboard)** (`_HomeBody`): Displays the main game portal.
- **History**: The list of past debates.
- **Profile**: Displays user rank, stats, and account actions.
- **Settings**: App preferences and appearance.

On phones (< 600 px) the **Home Dashboard** is a single column:
- **Top line**: Dicebear avatar ringed in the rank color (tap opens Profile), display name, "RANK · points", and either the current day streak or today's usage (`used/40 today`).
- **Today's match card**: the daily motion from `Motions.forDay()` (same for every user that day) with Opponent Medium, Clock 5:00, Mode Casual and a "Start today's debate" button that opens the **Stance Screen** in quick-match mode (straight into a 5-minute Medium casual debate after the side is picked). Shows "Daily limit reached" when the quota is used up.
- **Four doors**: Casual, Ranked, Learning and "Own topic" (also casual), each opening the **Topic Screen** in that mode; disabled when the quota is locked.
- **Rank line**: rank name, points to the next rank, a thin progress bar and the point total.
- **Recent**: the last three debates as plain rows (score, topic, stance · mode, when); "See all" switches to History.

On wider screens the dashboard is a bento grid with:
- **Header**: time-of-day greeting, display name and the Dicebear avatar ringed in the rank color.
- **Rank card**: rank icon, title, points (monospace) and progress to the next rank.
- **Usage card**: debates used today out of the daily quota of 40, with a progress bar and a lock state.
- **Game Modes**: three tiles (one grouped list under 700 px of content width) routing to the start of a debate:
  1. **Casual Mode**: Free practice with custom difficulty and timer constraints.
  2. **Ranked Mode**: Competitive match with points on the line, difficulty matched to user rank, and a quick 5-minute or a full 10–30-minute clock.
  3. **Learning Mode**: Coached mode providing constructive real-time debate analysis.
- **Recent** debates and a **Tip of the day** card.

---

## 4. Topic Screen
**File:** `lib/screens/topic_screen.dart`

First step in setting up a debate. Users choose a category or input a custom topic:
- Displays 8 preset categories (Technology, Education, Society, Health, Politics, Environment, Economy, Culture) as a grid of selectable icon cards (plain hairline rows on phones).
- Provides a custom text input field; typing clears the category and the custom text wins. A topic must contain at least one letter.
- Navigates to the **Stance Screen** on confirmation.

---

## 5. Stance Screen
**File:** `lib/screens/stance_screen.dart`

Second step in setup. Users select their argument stance:
- Two large selectable cards, **For** (sage) and **Against** (terracotta).
- **Routing Logic**:
  - **Quick match** (from Home's "Start today's debate"): Navigates directly to the **Chat Screen** as a Casual debate with Medium difficulty and a 5-minute timer.
  - **Learning Mode**: Navigates directly to the **Chat Screen** (with "Adaptable" difficulty and no timer).
  - **Casual Mode**: Pushes to the **Debate Setup Screen**.
  - **Ranked Mode**: Pushes to the **Ranked Setup Screen**.

---

## 6. Debate Setup Screen
**File:** `lib/screens/debate_setup_screen.dart`

Casual Mode setup. Allows players to configure details of their practice session:
- **Difficulty Selection**: a grouped list of Easy, Medium and Hard rows with radio-style selection (default Medium).
- **Timer**: off by default. On wide layouts a switch reveals a 1–60 minute slider with 5 / 10 / 15 quick picks (10 when first enabled); on phones, Off / 5 / 10 / 15 chips plus the same slider.
Tapping the action button launches the **Chat Screen**.

---

## 7. Ranked Setup Screen
**File:** `lib/screens/ranked_setup_screen.dart`

Ranked Mode setup. Displays competitive match parameters:
- States plainly that the opponent is calibrated to the player's current rank (no fake matchmaking); the rank name is passed to the chat as the difficulty.
- **Clock**: ranked is always timed. "Quick · 5 min" or "Full match", which reveals a 10–30 minute slider with 10 / 20 / 30 picks (default 10).
- Lists the rules (timer, difficulty, topic, stance) and previews the points at stake: up to +50 for a win, down to −20 for a loss; a score of 50 or more counts as a win.
Tapping start launches the **Chat Screen**.

---

## 8. Chat Screen
**File:** `lib/screens/chat_screen.dart`

The interactive debate interface:
- **Header**: on phones "topic · stance" over "mode · difficulty", the timer arc (when a timer is set) and a quiet "End" link; on wide layouts a glass bar with the same information, and from 900 px a sticky side panel with the debate summary and, in Learning mode, the latest coach tip.
- **Message List**: user messages are right-aligned accent bubbles; AI replies are left-ruled text blocks labelled CLASHBOT (bubbles with avatars on wide layouts). The chat avatar seed comes from `AvatarPreferences` (SharedPreferences, default `Felix`). Timestamps appear once per run of messages.
- **Typing Indicator**: Shows bouncing dots while the AI endpoint processes.
- **Auto-save**: once you have sent a message, the debate is saved to History after every message and reply (status `active`, with a rough estimated score). If the tab closes or the app dies, the debate stays in History, marked "Left unfinished · estimated score", and it counts in the History, Home and Profile numbers with that estimate (no rank points). When the debate is scored normally, the same record is updated with the judge's result, so there are no duplicates.
- **Quota**: the first message of a debate spends one of the 40 daily uses; later messages cost nothing. A debate that is abandoned still counts. At the limit, the first message is refused with a snackbar and the Home screen blocks new debates.
- **Learning Mode**: Underneath the AI counter-argument, a separate card highlights the AI debate coach's tips and feedback on the user's last message.
- **Timer**: when it expires the debate ends automatically.
Tapping **"End"** (after a confirmation dialog) consumes one of the 40 daily uses, scores the debate, awards ranked points, saves the record to `debates/{uid}/history` (if saving fails, a snackbar says so and the result still opens) and routes to the **Results Screen**.

---

## 9. Results Screen
**File:** `lib/screens/results_screen.dart`

The review page displayed after scoring completes:
- **Score**: on phones a 96 px monospace numeral counting up from zero with a band label and verdict; on wide layouts a score ring. Ranked results show the points earned (e.g. "+25 pts"); a score of 70+ or positive points triggers a particle burst.
- **Stat Cards**: messages exchanged, duration and difficulty.
- **Feedback Lists**: "What worked" and "What to sharpen" as hairline-divided rows, plus a collapsible transcript.
- **Actions**: a primary "Debate again" and a secondary "Back to home" button (a single back action when opened from History).

---

## 10. History Screen
**File:** `lib/screens/history_screen.dart`

Accessed from navigation. Displays past debate history:
- **Summary Metrics**: Top strip listing total debates, average score, and wins (score ≥ 70) for the filtered set.
- **Mode Tabs**: All · Casual · Ranked · Learning.
- **History Rows**: grouped by day, displaying topic, stance, score, and date. Tapping a row opens its details in the **Results Screen** in read-only history mode; from 1200 px the row is shown instead in a detail pane beside the list (`DebateReviewBody`).
- **Filter**: Bottom sheet (dialog from 900 px) to filter debates by stance and minimum score.

---

## 11. Profile Screen
**File:** `lib/screens/profile_screen.dart`

Accessed from navigation. Displays user account info and credentials setup:
- Displays circular Dicebear avatar (Firestore `avatarSeed`, fallback `Debater`), display name, email, and bio.
- **Stats**: total debates, average score and wins. Note: Profile counts a win as score ≥ 50 (the ranked threshold), whereas History counts score ≥ 70.
- **Edit Mode**: Allows updating display name and bio directly in Firestore (Firestore rules cap them at 60 and 300 characters).
- **Password Check**: Clicking "Change Password" checks if `isGoogleSignIn` is true. If true, routes to **Create Password Screen**; if false, routes to **Change Password Screen**.
- **Sign out**: logs out and clears the session.

---

## 12. Avatar Picker Screen
**File:** `lib/screens/avatar_picker_screen.dart`

Accessed by tapping the avatar on the Profile screen:
- Shows the 16 preset Dicebear "thumbs" avatars from `kAvatars` (Felix, Aneka, Milo, Luna, ...) as a responsive grid of SVG preview cards; "Shuffle" picks a random preset. There is no free-text seed input.
- "Use this avatar" returns the seed; Profile writes it to `avatarSeed` on the user document and to `AvatarPreferences`.

---

## 13. Create Password Screen
**File:** `lib/screens/create_password_screen.dart`

Allows Google Sign-In users who have not yet configured a password to add credentials for email logins:
- Validates password guidelines (minimum 8 characters, 1 uppercase letter, 1 number).
- Updates password in Firebase Auth and flips the `isGoogleSignIn` Firestore flag to false.

---

## 14. Change Password Screen
**File:** `lib/screens/change_password_screen.dart`

Allows standard email/password users to change passwords:
- Validates current password via Firebase reauthentication.
- Validates the new password (minimum 8 characters, 1 uppercase letter, 1 number) and updates it.

---

## 15. Settings Screen
**File:** `lib/screens/settings_screen.dart`

Accessed from navigation. Features options for:
- **Appearance**: a System / Light / Dark segmented control, applied and persisted via `ThemeProvider`.
- **Preferences**: Notifications and Sound effects rows marked "Coming soon" (no switches; not functional).
- **About**: Displays the app version (`1.2.1`) and Privacy policy / Terms of service rows that currently do nothing.

---

## Unrouted screens

- `lib/screens/difficulty_screen.dart` (`DifficultyScreen`): a standalone casual opponent picker. Not imported or routed from any screen; the Debate Setup Screen covers this step.
- `lib/screens/debate_review_screen.dart`: `DebateReviewScreen` is never pushed, but its `DebateReviewBody` is used by the History Screen's detail pane on layouts ≥ 1200 px.
