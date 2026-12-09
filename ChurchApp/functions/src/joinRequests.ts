import { FieldValue } from 'firebase-admin/firestore';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { db } from './config.js';

/** Push a private notice to specific people (not shown in the Home announcement feed). */
async function notify(uids: string[], title: string, body: string) {
  const unique = [...new Set(uids)];
  if (!unique.length) return;
  await db.collection('notifications').add({
    kind: 'announcement',
    title,
    body,
    audience: { type: 'users', uids: unique },
    sendAt: FieldValue.serverTimestamp(),
    status: 'scheduled',
    repeat: 'none',
    createdBy: 'system',
    internal: true,
  });
}

/**
 * - New (or renewed) request → tell that group's leaders and the admins.
 * - Approved → tell the member they're in. (Declines are not pushed; the app shows them gently.)
 */
export const onJoinRequestWritten = onDocumentWritten('joinRequests/{requestId}', async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  if (!after?.exists) return;
  const was = before?.exists ? before.get('status') : null;
  const now = after.get('status');
  if (was === now) return;

  const groupId: string = after.get('groupId');
  const groupName: string = (await db.doc(`groups/${groupId}`).get()).get('name') ?? after.get('groupName') ?? 'a group';

  if (now === 'pending') {
    const [leaders, admins] = await Promise.all([
      db.collection('users').where('leaderOf', 'array-contains', groupId).where('status', '==', 'active').get(),
      db.collection('users').where('role', '==', 'admin').where('status', '==', 'active').get(),
    ]);
    await notify(
      [...leaders.docs, ...admins.docs].map((d) => d.id),
      `Request to join ${groupName}`,
      `${after.get('displayName') || 'A member'} would like to join ${groupName}. Open Me → Join Requests.`,
    );
  } else if (now === 'approved') {
    await notify([after.get('uid')], `Welcome to ${groupName}!`, `You’ve been added to ${groupName}. Earlier messages and announcements are waiting for you.`);
  }
});
