# Church App — first pass

An iPhone + Android app for the congregation. It covers:

| Feature | How it works |
|---|---|
| **Calendar synced with Google Calendar** | The server reads the church Google Calendar every 15 minutes (or when an admin taps *Sync Calendar Now*) and copies the events into the app. |
| **Automatic event reminders** | When a new event appears, push reminders are scheduled for it at once (default: 1 day and 2 hours before; admins choose the defaults). If the event moves, its reminders move. If it is deleted, they are cancelled. |
| **Extra reminders, like Google Calendar** | Members tap *Remind me* on any event (15 min … 1 week before). Admins can add extra reminders for **everyone invited** to an event. |
| **Announcements** | Admins send push announcements **right now** or **scheduled**, once or **repeating** (daily/weekly/monthly). They also show on everyone's Home screen. |
| **Groups (segments)** | e.g. Music Ministry, Deacons. Announcements, events, reminders and chat rooms can target just those groups. Groups are either *open* (members join themselves) or *invite-only* (the office adds people). |
| **Forum / chat rooms** | Admins create topic rooms (Prayer Requests, Fellowship, Bible Study…). Rooms can be open to all or private to a group. |
| **Sermons & live stream** | Past services come from the church YouTube channel automatically; *Watch Live* opens the current stream. Videos open in the YouTube app members already know. |
| **Easy for seniors** | See [Design for older members](#design-for-older-members). |

## How it fits together

```
 Google Calendar ──(every 15 min)──▶ Cloud Functions ──▶ Firestore ◀──live──▶ App (Expo / React Native)
 YouTube RSS     ──(hourly)──────▶       │                   ▲
                                         └──(every minute)── notifications queue ──▶ Expo Push ──▶ phones
```

* `app/` — the mobile app (Expo SDK 58, React Native, TypeScript).
* `functions/` — Firebase Cloud Functions (calendar sync, push sender, YouTube import, group joins).
* `firestore.rules` — who may read/write what. Tested in `rules-tests/`.

Every push notification — automatic reminder, personal reminder or announcement — is one document in the
`notifications` collection with a `sendAt` time and an `audience` (`all`, some `groups`, or specific `users`).
A function runs every minute and sends whatever is due. This single queue is what makes "send now",
"schedule for later", "repeat weekly" and "remind me 1 day before" all the same simple mechanism.

## Running the calendar from Google Calendar

Staff keep using Google Calendar as they do today. Two optional lines in an event's **description** steer the app:

```
Groups: Music Ministry, Deacons
Reminders: 1 week, 1 day, 2 hours
```

* `Groups:` — only those groups see the event and get its reminders. Leave it out for the whole church.
* `Reminders:` — use these instead of the church defaults. `Reminders: none` turns them off.

These lines are hidden from what members see.

## Setup

You need a Google account that can manage the church calendar, a free [Expo](https://expo.dev) account, and
a [Firebase](https://console.firebase.google.com) project on the **Blaze (pay-as-you-go)** plan — scheduled
functions require it. For a congregation-sized app the cost is typically $0–2/month.

1. **Firebase project**
   * Create the project, then *Build → Authentication → Sign-in method →* enable **Email/Password**.
   * *Build → Firestore Database →* create a database.
   * *Project settings → Your apps →* add a **Web app**; copy its config values into `app/.env`
     (start from `app/.env.example`).
2. **Share the Google Calendar with the server**
   * In Google Cloud console for the same project, *IAM*, find the service account named
     `…-compute@developer.gserviceaccount.com` (the one Cloud Functions runs as).
   * Enable the **Google Calendar API** for the project.
   * In Google Calendar → the church calendar's *Settings and sharing → Share with specific people*,
     add that service-account email with **See all event details**.
   * Copy the *Calendar ID* (same settings page, "Integrate calendar").
3. **Configure and deploy the backend**
   ```sh
   npm install -g firebase-tools
   firebase login
   firebase use --add            # pick your project
   cp functions/.env.example functions/.env   # fill in CALENDAR_ID, YOUTUBE_CHANNEL_ID, TIME_ZONE
   (cd functions && npm install)
   firebase deploy --only firestore,functions
   ```
   The YouTube channel id starts with `UC` (YouTube Studio → Settings → Channel → Advanced settings).
4. **Configure the app** — edit `app/src/config.ts` (church name, YouTube URLs, office phone, time zone) and
   `app/app.json` (app name, bundle ids).
5. **Push notifications** — in `app/`, run `npx eas-cli init` to create the Expo project id (it fills
   `extra.eas.projectId`), then follow Expo's guide to add Apple push keys and Firebase Cloud Messaging
   credentials (`npx eas-cli credentials`). Push only works on real phones, not simulators.
6. **Try it**
   ```sh
   cd app && npm install && npx expo start
   ```
   Push notifications and the date picker need a *development build* (`npx eas-cli build --profile development`)
   rather than Expo Go.
7. **Make the first admin** — sign up in the app, then in Firestore console open `users/<your id>` and change
   `role` to `admin`. After that, admins promote others from *Me → Groups & Members → Members*.
8. **Set up groups and rooms** — *Me → Groups & Members* to create groups (turn off "Members can join
   themselves" for Deacons etc.), *Community → New Chat Room* for topics.
9. **Publish** — `npx eas-cli build` and `npx eas-cli submit` for the App Store and Google Play.

### Tests

```sh
cd functions && npm test         # calendar description parsing, repeats, YouTube feed
cd rules-tests && npm install && npm test   # security rules in the Firestore emulator (needs Java)
cd app && npm run typecheck
```

## Design for older members

* **Big text everywhere** — body text starts at 20pt; *Me → Text size* scales everything up to 145%.
* **High contrast** — dark navy and near-black on white/cream; no light grey text.
* **Large tap targets** — every button and row is at least 60pt tall; switches toggle when you tap anywhere on their row.
* **Words, not just icons** — tab bar shows a large icon *and* a label; the back button says "Back".
* **Only five tabs** — Home, Calendar, Sermons, Community, Me. Admin tools live under *Me*, out of everyone else's way.
* **A list, not a grid** — the calendar is a day-by-day list ("Today", "Tomorrow", "Sunday, December 13").
* **Confirm before anything irreversible** — sending, deleting and signing out all ask first, in plain language.
* **Friendly errors** — "That email and password don't match", not error codes; the office phone number is on the sign-in and Me screens.
* **Stay signed in** — members are not asked to log in again.
* **Tapping a reminder opens that event.**

## Known gaps / next steps

* **Sign-in** is email + password. Phone-number (SMS code) sign-in would be easier for many seniors; it needs a
  development build with `@react-native-firebase/auth`.
* **Chat notifications** — no push when someone posts in a room yet (easy to add as a Firestore trigger; would want a per-room mute).
* **Moderation** — admins and authors can delete messages (long-press); no reporting/blocking yet.
* **Announcement visibility** — group announcements only *show* on the Home screen for those groups, but any
  signed-in member could technically read them through the database. Use a private chat room for anything sensitive.
* **Repeating announcements** repeat on fixed 24-hour steps, so around daylight-saving changes they may shift by an hour.
* **Calendar window** — events from yesterday to 180 days ahead are synced.
* **Push receipts** — dead tokens are removed when Expo reports them at send time; Expo's later delivery receipts aren't checked yet.
* **Online giving, directory, prayer-request form, sermon notes** — natural next features.
