import { getStorage } from 'firebase-admin/storage';
import { getFirestore } from 'firebase-admin/firestore';
import { onDocumentDeleted, onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';

/** A chat message was deleted: remove its photos/audio from Storage too. */
export const onMessageDeleted = onDocumentDeleted('channels/{channelId}/messages/{messageId}', async (event) => {
  const attachments = (event.data?.get('attachments') as unknown[] | undefined) ?? [];
  if (!attachments.length) return;
  const { channelId, messageId } = event.params;
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `channels/${channelId}/${messageId}/` })
    .catch((err) => logger.error('Could not delete message files', { channelId, messageId, err }));
});

/**
 * An announcement with photos was cancelled (or deleted) before it ever went out:
 * remove its photos. Once one copy has been sent, the photos stay with it.
 */
export const onAnnouncementCancelled = onDocumentWritten('notifications/{id}', async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  const mediaId = before?.get('mediaId') as string | undefined;
  if (!mediaId) return;
  const gone = !after?.exists || (after.get('status') === 'cancelled' && before?.get('status') !== 'cancelled');
  if (!gone) return;
  const db = getFirestore();
  if ((await db.doc(`announcements/${mediaId}`).get()).exists) return; // already sent at least once
  const stillWaiting = await db
    .collection('notifications')
    .where('mediaId', '==', mediaId)
    .where('status', 'in', ['scheduled', 'sending'])
    .limit(1)
    .get();
  if (!stillWaiting.empty) return;
  await getStorage()
    .bucket()
    .deleteFiles({ prefix: `announcements/${mediaId}/` })
    .catch((err) => logger.error('Could not delete announcement photos', { mediaId, err }));
});
