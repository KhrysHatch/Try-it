import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { logger } from 'firebase-functions';
import { db } from './config.js';

/*
 * Hidden (unlisted) groups. Anything tied to a hidden group — events, chat rooms,
 * announcements — carries `hidden: true`, and firestore.rules only lets that group's
 * members, its leaders and admins read it. These helpers keep the flag right.
 */

export async function unlistedGroupIds(): Promise<Set<string>> {
  const snap = await db.collection('groups').where('visibility', '==', 'unlisted').get();
  return new Set(snap.docs.map((d) => d.id));
}

export const isHidden = (groups: string[] | undefined, unlisted: Set<string>) =>
  (groups ?? []).some((g) => unlisted.has(g));

const COLLECTIONS = ['events', 'channels', 'announcements'];

/** An admin made a group visible or hidden: re-flag everything tied to it. */
export const onGroupWritten = onDocumentWritten('groups/{groupId}', async (event) => {
  const before = event.data?.before;
  const after = event.data?.after;
  // On delete, leave existing flags alone: content of a deleted hidden group stays hidden.
  if (!after?.exists) return;
  if (before?.exists && before.get('visibility') === after.get('visibility')) return;

  const groupId = event.params.groupId;
  const unlisted = await unlistedGroupIds();
  let changed = 0;
  for (const coll of COLLECTIONS) {
    const snap = await db.collection(coll).where('groups', 'array-contains', groupId).get();
    const batch = db.batch();
    for (const d of snap.docs) {
      const hidden = isHidden(d.get('groups'), unlisted);
      if (d.get('hidden') !== hidden) {
        batch.update(d.ref, { hidden });
        changed++;
      }
    }
    if (!snap.empty) await batch.commit();
  }
  logger.info(`Group ${groupId} is now ${after.get('visibility')}; re-flagged ${changed} items`);
});

/** A room was created or its groups changed: set its flag. */
export const onChannelWritten = onDocumentWritten('channels/{channelId}', async (event) => {
  const after = event.data?.after;
  if (!after?.exists) return;
  const before = event.data?.before;
  const groupsChanged = !before?.exists || JSON.stringify(before.get('groups')) !== JSON.stringify(after.get('groups'));
  if (!groupsChanged && typeof after.get('hidden') === 'boolean') return; // e.g. a new message: nothing to do
  const hidden = isHidden(after.get('groups'), await unlistedGroupIds());
  if (after.get('hidden') !== hidden) await after.ref.update({ hidden });
});
