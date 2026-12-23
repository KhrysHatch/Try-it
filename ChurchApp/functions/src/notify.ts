import { Expo, ExpoPushMessage } from 'expo-server-sdk';
import { randomUUID } from 'node:crypto';
import { getMessaging } from 'firebase-admin/messaging';
import { getStorage } from 'firebase-admin/storage';
import { DocumentSnapshot, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { db } from './config.js';
import { nextOccurrence, Repeat } from './parse.js';
import { isHidden, unlistedGroupIds } from './visibility.js';

const expo = new Expo();

interface Audience {
  type: 'all' | 'groups' | 'users';
  groups?: string[];
  uids?: string[];
}

/** Find every notification whose time has come and push it to phones. */
export async function sendDueNotifications() {
  const due = await db
    .collection('notifications')
    .where('status', '==', 'scheduled')
    .where('sendAt', '<=', Timestamp.now())
    .orderBy('sendAt')
    .limit(100)
    .get();

  for (const doc of due.docs) {
    // Claim it first so two overlapping runs never send the same thing twice.
    const claimed = await db.runTransaction(async (tx) => {
      const fresh = await tx.get(doc.ref);
      if (fresh.get('status') !== 'scheduled') return false;
      tx.update(doc.ref, { status: 'sending' });
      return true;
    });
    if (!claimed) continue;

    try {
      const count = await deliver(doc);
      await doc.ref.update({ status: 'sent', sentAt: FieldValue.serverTimestamp(), recipientCount: count });
      await afterSend(doc);
    } catch (err) {
      logger.error('Send failed', { id: doc.id, err });
      await doc.ref.update({ status: 'failed', error: String(err) });
    }
  }
}

async function deliver(doc: DocumentSnapshot): Promise<number> {
  const n = doc.data()!;
  const audience = n.audience as Audience;
  // A member who switched reminders off still gets announcements and
  // reminders they set for themselves.
  const respectMute = n.kind === 'reminder' && audience.type !== 'users';
  const recipients = await resolveRecipients(audience);

  const eligible = recipients.filter(
    (u) => u.get('status') !== 'suspended' && !(respectMute && u.get('remindersEnabled') === false),
  );
  // Push tokens live in each member's private doc (only they, admins and the server can read it).
  const privateDocs = eligible.length
    ? await db.getAll(...eligible.map((u) => db.doc(`users/${u.id}/private/info`)))
    : [];
  const tokenOwner = new Map<string, string>();
  const webOwner = new Map<string, string>(); // installed website ("PWA") on a phone or computer
  for (const p of privateDocs) {
    const uid = p.ref.parent.parent!.id;
    for (const t of (p.get('pushTokens') as string[] | undefined) ?? []) {
      if (Expo.isExpoPushToken(t)) tokenOwner.set(t, uid);
    }
    for (const t of (p.get('webPushTokens') as string[] | undefined) ?? []) {
      if (typeof t === 'string' && t) webOwner.set(t, uid);
    }
  }

  const image = await firstPhotoUrl(n.attachments);
  const messages: ExpoPushMessage[] = [...tokenOwner.keys()].map((to) => ({
    to,
    title: n.title,
    body: n.body,
    sound: 'default',
    priority: 'high',
    channelId: 'default',
    data: { notificationId: doc.id, ...(n.eventId ? { eventId: n.eventId } : {}) },
    // Shown as a picture in the notification on most Android phones.
    ...(image ? { richContent: { image }, mutableContent: true } : {}),
  }));

  for (const chunk of expo.chunkPushNotifications(messages)) {
    const tickets = await expo.sendPushNotificationsAsync(chunk);
    tickets.forEach((t, i) => {
      if (t.status === 'error' && t.details?.error === 'DeviceNotRegistered') {
        // App was deleted from that phone: forget the token.
        const token = chunk[i].to as string;
        const uid = tokenOwner.get(token);
        if (uid) db.doc(`users/${uid}/private/info`).update({ pushTokens: FieldValue.arrayRemove(token) }).catch(() => {});
      }
    });
  }
  const webSent = await sendWeb(n, doc.id, image, webOwner);
  return messages.length + webSent;
}

/** Errors meaning the browser token is gone for good (site uninstalled, permission revoked). */
const DEAD_WEB_TOKEN = new Set(['messaging/registration-token-not-registered', 'messaging/invalid-registration-token']);

/**
 * Website notifications go through Firebase Cloud Messaging as data messages; the site's
 * helper (app/public/sw.js) shows them and opens the event when tapped.
 */
async function sendWeb(n: FirebaseFirestore.DocumentData, id: string, image: string | undefined, owners: Map<string, string>) {
  const tokens = [...owners.keys()];
  if (!tokens.length) return 0;
  const data: Record<string, string> = {
    title: String(n.title ?? ''),
    body: String(n.body ?? ''),
    url: n.eventId ? `/?event=${encodeURIComponent(String(n.eventId))}` : '/',
    tag: id,
  };
  if (image) data.image = image;
  let sent = 0;
  for (let i = 0; i < tokens.length; i += 500) {
    const chunk = tokens.slice(i, i + 500);
    try {
      const res = await getMessaging().sendEachForMulticast({
        tokens: chunk,
        webpush: { data, headers: { Urgency: 'high', TTL: String(24 * 3600) } },
      });
      res.responses.forEach((r, j) => {
        if (r.success) return void sent++;
        if (DEAD_WEB_TOKEN.has(r.error?.code ?? '')) {
          const uid = owners.get(chunk[j]);
          if (uid) db.doc(`users/${uid}/private/info`).update({ webPushTokens: FieldValue.arrayRemove(chunk[j]) }).catch(() => {});
        }
      });
    } catch (err) {
      // Phone-app pushes already went out; don't fail the whole send over the website.
      logger.error('Web push failed', { id, err });
    }
  }
  return sent;
}

/**
 * A link to the announcement's first photo for the phone notification (none if anything goes wrong).
 * Uses the file's download token, the same kind of link the app itself uses.
 */
export async function firstPhotoUrl(attachments: { type: string; path: string }[] | undefined) {
  const photo = attachments?.find((a) => a.type === 'image');
  if (!photo) return undefined;
  try {
    const file = getStorage().bucket().file(photo.path);
    const [meta] = await file.getMetadata();
    let token = String(meta.metadata?.firebaseStorageDownloadTokens ?? '').split(',')[0];
    if (!token) {
      token = randomUUID();
      await file.setMetadata({ metadata: { firebaseStorageDownloadTokens: token } });
    }
    const emulator = process.env.FIREBASE_STORAGE_EMULATOR_HOST || process.env.STORAGE_EMULATOR_HOST;
    const base = emulator ? (emulator.startsWith('http') ? emulator : `http://${emulator}`) : 'https://firebasestorage.googleapis.com';
    return `${base}/v0/b/${file.bucket.name}/o/${encodeURIComponent(photo.path)}?alt=media&token=${token}`;
  } catch (err) {
    logger.warn('No photo link for notification', { path: photo.path, err });
    return undefined;
  }
}

async function resolveRecipients(a: Audience): Promise<DocumentSnapshot[]> {
  const users = db.collection('users');
  if (a.type === 'all') return (await users.get()).docs;
  if (a.type === 'users') {
    const refs = (a.uids ?? []).map((u) => users.doc(u));
    return refs.length ? (await db.getAll(...refs)).filter((d) => d.exists) : [];
  }
  // Groups: array-contains-any takes at most 30 values per query.
  const groups = a.groups ?? [];
  const byId = new Map<string, DocumentSnapshot>();
  for (let i = 0; i < groups.length; i += 30) {
    const snap = await users.where('groups', 'array-contains-any', groups.slice(i, i + 30)).get();
    snap.docs.forEach((d) => byId.set(d.id, d));
  }
  return [...byId.values()];
}

async function afterSend(doc: DocumentSnapshot) {
  const n = doc.data()!;
  if (n.kind === 'announcement' && !n.internal) {
    // Keep a copy for the Home screen feed. `groups` + `hidden` let the rules keep
    // announcements for hidden groups away from everyone outside them.
    const groups: string[] = n.audience?.type === 'groups' ? n.audience.groups ?? [] : [];
    await db.collection('announcements').doc(doc.id).set({
      title: n.title,
      body: n.body,
      audience: n.audience,
      ...(n.attachments ? { attachments: n.attachments, mediaId: n.mediaId } : {}),
      groups,
      hidden: isHidden(groups, await unlistedGroupIds()),
      sentAt: FieldValue.serverTimestamp(),
    });
  }
  const next = nextOccurrence((n.sendAt as Timestamp).toDate(), (n.repeat ?? 'none') as Repeat);
  if (next) {
    const { sentAt, recipientCount, status, ...rest } = n;
    await db.collection('notifications').add({ ...rest, status: 'scheduled', sendAt: Timestamp.fromDate(next) });
  }
}
