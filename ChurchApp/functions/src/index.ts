import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { FieldValue } from 'firebase-admin/firestore';
import { db, TIME_ZONE } from './config.js';
import { syncCalendar } from './calendar.js';
import { sendDueNotifications } from './notify.js';
import { refreshVideos } from './youtube.js';

/** Every minute: push any reminders/announcements whose time has come. */
export const sendNotifications = onSchedule({ schedule: 'every 1 minutes', timeoutSeconds: 120 }, async () => {
  await sendDueNotifications();
});

/** Every 15 minutes: pull changes from the church Google Calendar. */
export const syncCalendarJob = onSchedule({ schedule: 'every 15 minutes', timeoutSeconds: 300 }, async () => {
  await syncCalendar();
});

/** Hourly: import new sermon videos from YouTube. */
export const refreshVideosJob = onSchedule(
  { schedule: 'every 60 minutes', timeZone: TIME_ZONE },
  async () => {
    await refreshVideos();
  },
);

async function requireAdmin(uid: string | undefined) {
  if (!uid) throw new HttpsError('unauthenticated', 'Please sign in.');
  const me = await db.doc(`users/${uid}`).get();
  if (me.get('role') !== 'admin') throw new HttpsError('permission-denied', 'Admins only.');
}

/** Admin "Sync Calendar Now" button. */
export const syncCalendarNow = onCall({ timeoutSeconds: 300 }, async (req) => {
  await requireAdmin(req.auth?.uid);
  return syncCalendar();
});

/**
 * Members join/leave groups through here so the server can enforce that
 * invite-only groups (e.g. Deacons) are only changed by admins.
 */
export const updateMyGroups = onCall(async (req) => {
  const uid = req.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Please sign in.');
  const { groupId, join } = req.data as { groupId?: string; join?: boolean };
  if (typeof groupId !== 'string' || typeof join !== 'boolean') {
    throw new HttpsError('invalid-argument', 'groupId and join are required.');
  }
  const group = await db.doc(`groups/${groupId}`).get();
  if (!group.exists) throw new HttpsError('not-found', 'That group no longer exists.');
  const me = await db.doc(`users/${uid}`).get();
  if (join && !group.get('selfJoin') && me.get('role') !== 'admin') {
    throw new HttpsError('permission-denied', 'Please ask the church office to add you to this group.');
  }
  await me.ref.update({ groups: join ? FieldValue.arrayUnion(groupId) : FieldValue.arrayRemove(groupId) });
  return { ok: true };
});
