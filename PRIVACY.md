# Privacy

ClashChat is a student portfolio project, not a commercial service. This page describes what the app stores and where it goes.

## What is stored

- **Account.** Your email address and, if you sign up with a password, that password (held by Firebase Authentication, never visible to the author in readable form). If you use Google sign-in, Google shares your email address and name with the app.
- **Profile.** The display name, bio and avatar you choose, your rank points, and a daily usage counter.
- **Debates.** The topics you pick, the messages you and the AI exchange, and the scores for each round, so you can review past debates and see your statistics.

All of this is held in Google Firebase (Authentication and Firestore).

## What is sent to the AI provider

To generate the AI's replies and score a round, the text of the debate is sent to Groq through a server-side proxy run by the author. Your email address and password are not sent. Do not put personal or sensitive information in debate messages.

## What is not collected

- No analytics, advertising or tracking libraries.
- No contacts, location, photos or files from your device.
- Nothing is sold or shared beyond the services named above.

## Deleting your data

Open an issue at https://github.com/Nobody243/Clashchat/issues asking for deletion (do not post your password), or contact the author through https://github.com/Nobody243. Your account, profile and debate history will be removed.

## Children

ClashChat is not aimed at children under 13.

Last updated: 10 December 2026.
