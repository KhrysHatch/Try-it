import { defineSecret, defineString } from 'firebase-functions/params';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) initializeApp();
export const db = getFirestore();

/** The church Google Calendar id (Calendar settings → "Integrate calendar" → Calendar ID). */
export const CALENDAR_ID = defineString('CALENDAR_ID');
/** YouTube channel id, starts with "UC" (YouTube Studio → Settings → Channel → Advanced). */
export const YOUTUBE_CHANNEL_ID = defineString('YOUTUBE_CHANNEL_ID', { default: '' });
export const TIME_ZONE = defineString('TIME_ZONE', { default: 'America/New_York' });

// ── Phone sign-in (Twilio Verify) ──────────────────────────────────────────
export const TWILIO_ACCOUNT_SID = defineString('TWILIO_ACCOUNT_SID', { default: '' });
export const TWILIO_VERIFY_SERVICE_SID = defineString('TWILIO_VERIFY_SERVICE_SID', { default: '' });
/** Stored in Google Secret Manager: `firebase functions:secrets:set TWILIO_AUTH_TOKEN`. */
export const TWILIO_AUTH_TOKEN = defineSecret('TWILIO_AUTH_TOKEN');
/** Country code assumed when someone types a number without "+" (1 = US/Canada). */
export const DEFAULT_COUNTRY_CODE = defineString('DEFAULT_COUNTRY_CODE', { default: '1' });
/**
 * Fixed numbers + codes that skip texting, e.g. "+15555550100:123456".
 * Apple/Google app reviewers need one to sign in. Never use a real person's number.
 */
export const TEST_PHONE_NUMBERS = defineString('TEST_PHONE_NUMBERS', { default: '' });
/**
 * Phone numbers / emails that become admins automatically when they first sign in,
 * so the pastor or office manager doesn't need the database console. Comma-separated.
 */
export const BOOTSTRAP_ADMINS = defineString('BOOTSTRAP_ADMINS', { default: '' });

export const DEFAULT_REMINDERS = [1440, 120]; // 1 day and 2 hours before
