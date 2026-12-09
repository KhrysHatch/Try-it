// Storage rules: who may upload and view photos/audio in chat rooms.
import { test, before, after } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, setDoc } from 'firebase/firestore';

let env;
before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-church',
    storage: { rules: readFileSync(new URL('../storage.rules', import.meta.url), 'utf8') },
    firestore: { rules: 'rules_version = "2"; service cloud.firestore { match /{d=**} { allow read, write: if false; } }' },
  });
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'users/admin'), { role: 'admin', status: 'active', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'users/deacon'), { role: 'member', status: 'active', groups: ['deacons'], leaderOf: [] });
    await setDoc(doc(d, 'users/member'), { role: 'member', status: 'active', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'users/pending'), { role: 'member', status: 'pending', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'channels/open'), { groups: [] });
    await setDoc(doc(d, 'channels/deacons'), { groups: ['deacons'] });
    const s = ctx.storage();
    await s.ref('channels/deacons/m1/agenda.jpg').put(new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' });
    await s.ref('channels/open/m2/hymn.mp3').put(new Uint8Array([1, 2, 3]), { contentType: 'audio/mpeg' });
  });
});
after(() => env.cleanup());

const st = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
const bytes = new Uint8Array([1, 2, 3, 4]);

test('only admins upload, and only photos or audio', async () => {
  await assertSucceeds(st('admin').ref('channels/open/m3/flyer.jpg').put(bytes, { contentType: 'image/jpeg' }));
  await assertSucceeds(st('admin').ref('channels/open/m3/sermon.m4a').put(bytes, { contentType: 'audio/mp4' }));
  await assertFails(st('admin').ref('channels/open/m3/notes.pdf').put(bytes, { contentType: 'application/pdf' }));
  await assertFails(st('member').ref('channels/open/m4/me.jpg').put(bytes, { contentType: 'image/jpeg' }));
  await assertFails(st('admin').ref('somewhere/else.jpg').put(bytes, { contentType: 'image/jpeg' }));
});

test('files in private rooms are only viewable by that room’s members', async () => {
  await assertSucceeds(st('deacon').ref('channels/deacons/m1/agenda.jpg').getMetadata());
  await assertFails(st('member').ref('channels/deacons/m1/agenda.jpg').getMetadata());
  await assertSucceeds(st('member').ref('channels/open/m2/hymn.mp3').getMetadata());
  await assertFails(st('pending').ref('channels/open/m2/hymn.mp3').getMetadata());
  await assertFails(st(null).ref('channels/open/m2/hymn.mp3').getMetadata());
});
