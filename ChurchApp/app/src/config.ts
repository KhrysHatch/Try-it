// ─── Church settings: edit these for your church ───────────────────────────
export const CHURCH = {
  name: 'St. Luke Worship & Word Church',
  /** Short name for tight spaces (the phone's home screen shows about 12 letters under the icon). */
  shortName: 'St. Luke',
  /** Shown on the Home screen under the church name. */
  tagline: 'Welcome home. We are glad you are here.',
  /** Your YouTube channel page (handle URL is fine). */
  youtubeChannelUrl: 'https://www.youtube.com/@YourChurch',
  /** YouTube's /live URL always points at the current live stream. */
  youtubeLiveUrl: 'https://www.youtube.com/@YourChurch/live',
  /** Country code assumed for phone numbers typed without "+" (1 = US/Canada). */
  defaultCountryCode: '1',
  /** Church office phone, shown on Settings for people who need help. */
  officePhone: '(555) 555-1234',
  /** Time zone used to display event times. */
  timeZone: 'America/New_York',
};

export const firebaseConfig = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ?? `${process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID}.firebasestorage.app`,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
};
