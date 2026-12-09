import { onSchedule } from 'firebase-functions/v2/scheduler';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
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

// Phone sign-in and new-member approval.
export { startPhoneSignIn, finishPhoneSignIn } from './phoneAuth.js';
export { onUserCreated } from './users.js';
// Hidden (unlisted) groups.
export { onGroupWritten, onChannelWritten } from './visibility.js';
// Requests to join a group.
export { onJoinRequestWritten } from './joinRequests.js';
// Photos/audio in chat.
export { onAnnouncementCancelled, onMessageDeleted } from './media.js';
