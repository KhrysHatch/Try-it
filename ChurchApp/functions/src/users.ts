import { FieldValue } from 'firebase-admin/firestore';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { BOOTSTRAP_ADMINS, DEFAULT_COUNTRY_CODE, db } from './config.js';
import { normalizePhone } from './parse.js';

/**
 * When someone signs up:
 *  - if their phone/email is in BOOTSTRAP_ADMINS, make them an active admin;
 *  - otherwise they wait as "pending", and every admin gets a push saying so.
 */
export const onUserCreated = onDocumentCreated('users/{uid}', async (event) => {
  const uid = event.params.uid;
  const info = (await db.doc(`users/${uid}/private/info`).get()).data() ?? {};
  const cc = DEFAULT_COUNTRY_CODE.value();
  const bootstrap = BOOTSTRAP_ADMINS.value()
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => (s.includes('@') ? s : normalizePhone(s, cc) ?? s));
  const ids = [info.phoneNumber, String(info.email ?? '').toLowerCase()].filter(Boolean);

  if (ids.some((id) => bootstrap.includes(id))) {
    await event.data!.ref.update({ role: 'admin', status: 'active' });
    return;
  }

  const admins = await db.collection('users').where('role', '==', 'admin').where('status', '==', 'active').get();
  if (admins.empty) return;
  const name = event.data!.get('displayName') || info.phoneNumber || info.email || 'Someone';
  await db.collection('notifications').add({
    kind: 'announcement',
    title: 'New member waiting for approval',
    body: `${name} signed up. Open Me → Members to approve them.`,
    audience: { type: 'users', uids: admins.docs.map((d) => d.id) },
    sendAt: FieldValue.serverTimestamp(),
    status: 'scheduled',
    repeat: 'none',
    createdBy: 'system',
    internal: true, // not shown in the Home-screen announcement feed
  });
});
