# St. Luke Worship & Word Church — church app (first pass)

An iPhone + Android app for the congregation. It covers:

| Feature | How it works |
|---|---|
| **Calendar synced with Google Calendar** | The server reads the church Google Calendar every 15 minutes (or when an admin taps *Sync Calendar Now*) and copies the events into the app. |
| **Automatic event reminders** | When a new event appears, push reminders are scheduled for it at once (default: 1 day and 2 hours before; admins choose the defaults). If the event moves, its reminders move. If it is deleted, they are cancelled. |
| **Extra reminders, like Google Calendar** | Members tap *Remind me* on any event (15 min … 1 week before). Admins can add extra reminders for **everyone invited** to an event. |
| **Announcements** | Admins send push announcements **right now** or **scheduled**, once or **repeating** (daily/weekly/monthly). They also show on everyone's Home screen. Admins and group leaders can add up to 4 photos (a flyer, a picture from the event); the first one also appears in the phone notification on most Android phones. |
| **Phone sign-in** | Type your mobile number, get a 6-digit text, type it in (phones auto-fill it). No password. Email + password remains as a fallback. |
| **Groups (segments)** | e.g. Music Ministry, Deacons. Announcements, events, reminders and chat rooms can target just those groups. Only admins and that group's leaders put people in groups. |
| **Permissions** | New sign-ups wait for approval. Church-wide **admins**, per-group **leaders**, and **members**. See [Who can do what](#who-can-do-what). |
| **Forum / chat rooms** | Admins create topic rooms (Prayer Requests, Fellowship, Bible Study…). Rooms can be open to all or private to a group, and either open for everyone to post or "leaders only" (announcement-style). |
| **Photos & audio in chat** | Admins and group leaders can attach up to 6 photos and/or audio files (choir rehearsals, sermon clips) to a message, in any room they can post in. Photos open full screen; audio plays in the app with a big Play button and 15-second skip. Photos are shrunk before upload so they're quick on slow connections. |
| **Pinned messages** | Admins (and the room's group leaders) pin important messages to the top of a room from the message's ⋯ menu. The newest pin shows first; *Show all* lists the rest. |
| **Sermons & live stream** | Past services come from the church YouTube channel automatically; *Watch Live* opens the current stream. Videos open in the YouTube app members already know. |
| **Ask to join** | Members tap *Ask to Join* on a visible group; that group's leaders and the admins get a push and approve in *Me → Join Requests*. |
| **Group pages** | Each group has a page with its chat room, upcoming events and earlier announcements. New members see everything from before they joined. |
| **Website** | The same app runs in a web browser for members and admins: same sign-in, same data, same permissions. |
| **Preview as a member** | Admins and leaders can switch to exactly what a regular member sees (optionally one in certain groups, or one still waiting for approval). |
| **Easy for seniors** | See [Design for older members](#design-for-older-members). |

Screenshots from the web version (running against local test data) are in [`docs/screenshots/`](docs/screenshots).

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

## Phone app and website: one platform

The phone app and the website are **the same code**. Expo builds it three ways: iPhone, Android and web.
The website is hosted on **Firebase Hosting** in the same Firebase project, so members and admins use the same
accounts, data and permissions everywhere. There is no separate admin site to keep in step.

* **Admins don't need a different app.** Admin and leader tools are extra menu items under *Me*, which members
  never see (and the database rules refuse members anyway). Writing announcements and managing members is
  often easier at a computer, so the website suits the church office.
* **"Preview as a member"** (*Me → Preview as a member*) shows the app as a regular member sees it, with or
  without certain groups, or as someone still waiting for approval. A purple banner stays on top until you tap
  *Exit*. It only changes what *you see*; anything you do still counts as you.
* **Web differences:** dialogs use the browser's own OK/Cancel boxes; dates use the browser's date picker.

### Installable website ("PWA") — a stand-in until the App Store

The website can be added to a phone's home screen, where it gets its own St. Luke icon, opens full-screen
like an app, and can receive the same reminders and announcements as the phone apps.

* **Add to Your Phone** guide (*Me → Add St. Luke to Your Phone*, a banner on Home, and a button on the
  sign-in screen on phones) with big numbered steps for iPhone, Android and computers. Android/desktop Chrome
  also get a one-tap *Install* button.
* **Turn On Notifications** button (Home and *Me*). Browsers only ask after a tap, so it is never automatic.
  Its card explains each case: on, blocked in settings, not supported, or (iPhone) "add to Home Screen first".
* **iPhone limits:** Apple only sends web notifications to sites added to the Home Screen, on iOS 16.4 or
  later, after the person taps Allow. The Home Screen app keeps its own sign-in, separate from Safari.
* **How it works:** `app/public/manifest.webmanifest` (name, colours, icons), `app/public/sw.js` (shows
  notifications and opens the event when tapped), `app/src/services/webPush.web.ts` (install and permission).
  Browser tokens are saved privately next to phone push tokens; the server sends to both through Firebase
  Cloud Messaging. Tapping a reminder opens that event.
* **Icons** in `app/public/icons/` are placeholders (white cross, "ST. LUKE", black background). Replace them
  with the church logo at the same sizes; keep the logo inside the middle 66% of `maskable-512.png`.

| | | | |
|---|---|---|---|
| ![](docs/screenshots/51-iphone-home-banner.png) | ![](docs/screenshots/50-iphone-signin-steps.png) | ![](docs/screenshots/53-android-install-help.png) | ![](docs/screenshots/52-iphone-me-notifications.png) |

## Who can do what

Enforced on the server by `firestore.rules` (the app only hides buttons people can't use; the rules are what actually protect the data). Tested in `rules-tests/`.

| | Waiting for approval | Member | Group leader *(of their group)* | Admin |
|---|:-:|:-:|:-:|:-:|
| See calendar, sermons, church-wide announcements | ✅ | ✅ | ✅ | ✅ |
| Set reminders for themselves | ✅ | ✅ | ✅ | ✅ |
| Change own name, turn reminders off | ✅ | ✅ | ✅ | ✅ |
| See chat rooms & post in open rooms | — | ✅ | ✅ | ✅ |
| See / post in a group's private room | — | if in group | ✅ | ✅ |
| Post in a "leaders only" room | — | — | if it's their group's room | ✅ |
| Delete own messages | — | ✅ | ✅ | ✅ |
| Delete others' messages | — | — | in their group's rooms | ✅ |
| Attach photos / audio to messages | — | — | in any room they post in | ✅ |
| Add photos to announcements | — | — | to their group | ✅ |
| Pin / unpin messages in a room | — | — | in their group's rooms | ✅ |
| Add/remove members of a group | — | — | their group only | any group |
| Send announcements & event reminders | — | — | to their group only | to anyone |
| See member list | — | — | ✅ (names & groups) | ✅ |
| See phone numbers / emails | — | own only | — | ✅ |
| Approve sign-ups, turn accounts off | — | — | — | ✅ |
| Make admins, make group leaders | — | — | — | ✅ |
| Create/delete groups & chat rooms, calendar settings | — | — | — | ✅ |
| Make a group visible or hidden | — | — | — | ✅ |
| See a **hidden** group exists (and its events, room, announcements) | — | if in group | their group | ✅ |
| See which groups they're in, hidden or not | ✅ | ✅ | ✅ | ✅ |
| Ask to join a visible group | — | ✅ | ✅ | ✅ |
| Approve / decline requests to join | — | — | their group | any group |
| See a group's earlier messages, announcements, events once added | — | ✅ | ✅ | ✅ |
| Preview the app as a member | — | — | ✅ | ✅ |

Notes on the choices:
* **Visible or hidden groups.** Admins choose per group (*Me → Groups*). *Visible* groups appear to every
  member under *Me → Other groups & ministries*, so people know what exists and whom to ask. *Hidden* groups
  (e.g. a pastoral-care or benevolence team) are invisible to anyone outside them: the group, its events,
  its chat room and its announcements. Members always see their own groups, hidden ones marked "private group".
  This is enforced by the database rules, not just the app; the server re-marks everything when an admin
  switches a group, and content of a deleted hidden group stays hidden.
* **Asking, not joining.** Members can *ask* to join a visible group, but only that group's leaders or an admin can
  say yes. Declines are quiet (no push); the app suggests talking with the leader or office. Hidden groups can't
  be asked about at all, since outsiders can't see them.
* **New members see the history.** Access is by membership, not join date, so someone added today reads the
  group's earlier chat, announcements and events (each group page says so). Removing someone removes that access.
* **Nobody joins a group by themselves.** Members see their groups read-only, with "ask the church office or the group's leader". This keeps private rooms like Deacons private.
* **Least privilege + delegation.** Instead of making the music director a full admin, make them *leader of Music Ministry*: they can run their group without seeing anyone's phone number or touching other groups.
* **Approval first.** With phone sign-in, anyone with a phone could sign up; new accounts wait until an admin taps *Approve* (admins get a push notification when someone signs up). Until then they see only public things.
* **"Turned off"** (suspended) blocks someone completely without deleting their history.
* **No impersonation.** Messages must carry the sender's own account and name.
* **No lock-outs.** Admins can't remove their own admin rights or turn off their own account; another admin has to.
* **Contact details are private.** Phone numbers, emails and push tokens are stored separately, visible only to that person and admins.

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
   * Create the project, then *Build → Authentication → Sign-in method →* enable **Email/Password**
     (phone sign-in goes through Twilio, below, so Firebase's own "Phone" provider stays off).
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
3. **Phone sign-in (Twilio Verify)**
   * Create a [Twilio](https://www.twilio.com) account, then *Verify → Services → Create* a service
     (name it after the church — it appears in the text: "Your Our Church verification code is 123456").
     Turn on **Fraud Guard** for SMS.
   * Note the *Account SID*, *Auth Token* and the Verify *Service SID*. Cost is about 5¢ per sign-in;
     members stay signed in, so most people only do it once per phone.
   * In Google Cloud console → *IAM*, give the Cloud Functions service account
     (`…-compute@developer.gserviceaccount.com`) the **Service Account Token Creator** role. This lets the
     server issue the sign-in token after the code checks out.
4. **Configure and deploy the backend**
   ```sh
   npm install -g firebase-tools
   firebase login
   firebase use --add            # pick your project
   cp functions/.env.example functions/.env   # fill it in (calendar, YouTube, Twilio, first admins)
   firebase functions:secrets:set TWILIO_AUTH_TOKEN
   (cd functions && npm install)
   firebase deploy --only firestore,functions,storage
   ```
   Before the first deploy, turn on **Storage** in the Firebase console (Build → Storage → Get started);
   it holds the photos and audio posted in chat rooms and the photos on announcements. `storage.rules` lets
   only admins and group leaders upload, and only people who can see a room (or announcement) can open its files. Deleting a
   message deletes its files; cancelling an announcement before it goes out deletes its photos.
   The YouTube channel id starts with `UC` (YouTube Studio → Settings → Channel → Advanced settings).
   Put the pastor's or office's phone number in `BOOTSTRAP_ADMINS`: they become admin the first time
   they sign in, and approve everyone else from the app.
5. **Configure the app** — edit `app/src/config.ts` (church name, YouTube URLs, office phone, time zone) and
   `app/app.json` (app name, bundle ids).
6. **Push notifications** — in `app/`, run `npx eas-cli init` to create the Expo project id (it fills
   `extra.eas.projectId`), then follow Expo's guide to add Apple push keys and Firebase Cloud Messaging
   credentials (`npx eas-cli credentials`). Push only works on real phones, not simulators.
7. **Try it**
   ```sh
   cd app && npm install && npx expo start
   ```
   Push notifications and the date picker need a *development build* (`npx eas-cli build --profile development`)
   rather than Expo Go.
8. **First admin** — sign in with a number listed in `BOOTSTRAP_ADMINS`. (Or, in the Firestore console, set
   `role` to `admin` and `status` to `active` on your `users/<id>` document.)
9. **Website notifications** — Firebase console → *Project settings → Cloud Messaging → Web Push
   certificates → Generate key pair*. Put the key in `app/.env` as `EXPO_PUBLIC_FIREBASE_VAPID_KEY=…` (it is a
   public key, safe in the app). Without it the website works but the *Turn On Notifications* card says
   notifications aren't supported.
   **Website** — `firebase deploy --only hosting` builds and publishes it (at `https://<project>.web.app`;
   you can connect your own address such as `app.yourchurch.org` under *Hosting → Add custom domain*).
   In Firebase console → *Authentication → Settings → Authorized domains*, add that custom domain if you use one.
10. **Set up groups and rooms** — *Me → Groups* to create groups; *Me → Members & Approvals* to put people in
   them and choose group leaders; *Community → New Chat Room* for topics.
11. **Publish** — `npx eas-cli build` and `npx eas-cli submit` for the App Store and Google Play. Give the
    reviewers the `TEST_PHONE_NUMBERS` number and code, and approve that test account in the app first.

**Recommended before launch:** turn on [Firebase App Check](https://firebase.google.com/docs/app-check)
for the sign-in functions, so only your real app can ask for text codes.

### Tests

```sh
cd functions && npm test         # calendar description parsing, repeats, YouTube feed, phone numbers
cd rules-tests && npm install
npm test                         # who-can-do-what: 36 permission checks in the Firestore + Storage emulators (needs Java)
npm run test:e2e                 # phone sign-in, hidden-group switching, photos/audio end to end (no texts sent)
```

To try the whole thing locally (website + test data, no real texts):

```sh
firebase emulators:start --project demo-church          # in one terminal
cd app && EXPO_PUBLIC_USE_EMULATORS=1 EXPO_PUBLIC_FIREBASE_PROJECT_ID=demo-church \
  EXPO_PUBLIC_FIREBASE_API_KEY=fake npx expo start --web
# sign in with 555-555-0100 / code 123456 (becomes admin) or 555-555-0101 / 654321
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

* **Why Twilio rather than Firebase's built-in phone sign-in?** Firebase's version needs native setup per
  platform (Apple push keys, Android SHA fingerprints, reCAPTCHA fallback) and a switch to
  `@react-native-firebase`. Twilio Verify works the same on every phone, in Expo Go, and in the emulators.
  Switching later is possible; accounts are keyed by phone number either way.
* **Chat notifications** — no push when someone posts in a room yet (easy to add as a Firestore trigger; would want a per-room mute).
* **Moderation** — admins and authors can delete messages (⋯ button on the message); no reporting/blocking yet.
* **Media** — admins and group leaders upload; regular members can't (one more small rules change if you ever want that). A push notification's
  picture shows on most Android phones; showing it on iPhones needs a notification service extension added to the app build. No recording audio inside the app yet — record with the phone's voice memo app, then attach. Very long audio (over 200 MB) is refused.
* **Announcement visibility** — group announcements only *show* on the Home screen for those groups, but any
  approved-or-waiting member could technically read them through the database. Use a private chat room for anything sensitive.
* **Leaving a group** — members can't leave a group themselves (by design); an admin or the group's leader removes them.
* **Repeating announcements** repeat on fixed 24-hour steps, so around daylight-saving changes they may shift by an hour.
* **Calendar window** — events from yesterday to 180 days ahead are synced.
* **Web push** — the website doesn't send browser notifications yet (members get push on the phone app).
  Possible later with Firebase Cloud Messaging for web.
* **Web addresses** — refreshing the website returns to Home rather than the page you were on; deep links can be added.
* **Push receipts** — dead tokens are removed when Expo reports them at send time; Expo's later delivery receipts aren't checked yet.
* **Online giving, directory, prayer-request form, sermon notes** — natural next features.
