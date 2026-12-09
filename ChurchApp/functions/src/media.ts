import { getStorage } from 'firebase-admin/storage';
import { onDocumentDeleted } from 'firebase-functions/v2/firestore';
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
