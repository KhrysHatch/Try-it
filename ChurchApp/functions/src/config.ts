import { defineString } from 'firebase-functions/params';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';

if (!getApps().length) initializeApp();
export const db = getFirestore();

/** The church Google Calendar id (Calendar settings → "Integrate calendar" → Calendar ID). */
export const CALENDAR_ID = defineString('CALENDAR_ID');
/** YouTube channel id, starts with "UC" (YouTube Studio → Settings → Channel → Advanced). */
export const YOUTUBE_CHANNEL_ID = defineString('YOUTUBE_CHANNEL_ID', { default: '' });
export const TIME_ZONE = defineString('TIME_ZONE', { default: 'America/New_York' });

export const DEFAULT_REMINDERS = [1440, 120]; // 1 day and 2 hours before
