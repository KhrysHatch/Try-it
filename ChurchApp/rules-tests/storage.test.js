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
    await setDoc(doc(d, 'users/leader'), { role: 'member', status: 'active', groups: ['music'], leaderOf: ['music'] });
    await setDoc(doc(d, 'channels/music'), { groups: ['music'] });
    await setDoc(doc(d, 'channels/news'), { groups: [], postPolicy: 'leaders' });
    await setDoc(doc(d, 'users/member'), { role: 'member', status: 'active', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'users/pending'), { role: 'member', status: 'pending', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'channels/open'), { groups: [] });
    await setDoc(doc(d, 'channels/deacons'), { groups: ['deacons'] });
    await setDoc(doc(d, 'users/banned'), { role: 'member', status: 'suspended', groups: [], leaderOf: [] });
    await setDoc(doc(d, 'announcements/a1'), { hidden: false, groups: [] });
    await setDoc(doc(d, 'announcements/a2'), { hidden: true, groups: ['deacons'] });
    const s = ctx.storage();
    await s.ref('channels/deacons/m1/agenda.jpg').put(new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' });
    for (const id of ['a1', 'a2', 'later']) {
      await s.ref(`announcements/${id}/1-flyer.jpg`).put(new Uint8Array([1, 2, 3]), { contentType: 'image/jpeg' });
    }
    await s.ref('channels/open/m2/hymn.mp3').put(new Uint8Array([1, 2, 3]), { contentType: 'audio/mpeg' });
  });
});
after(() => env.cleanup());

const st = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).storage();
const bytes = new Uint8Array([1, 2, 3, 4]);

test('group leaders upload in rooms they may post in', async () => {
  const up = (path) => st('leader').ref(path).put(bytes, { contentType: 'image/jpeg' });
  await assertSucceeds(up('channels/music/m5/practice.jpg'));
  await assertSucceeds(up('channels/open/m5/picnic.jpg'));
  await assertFails(up('channels/deacons/m5/x.jpg'));
  await assertFails(up('channels/news/m5/x.jpg'));
  await assertSucceeds(up('announcements/fromLeader/1-flyer.jpg'));
});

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

test('announcement photos: admins (and leaders) upload photos only', async () => {
  await assertSucceeds(st('admin').ref('announcements/new/1-flyer.jpg').put(bytes, { contentType: 'image/jpeg' }));
  await assertFails(st('admin').ref('announcements/new/2-song.mp3').put(bytes, { contentType: 'audio/mpeg' }));
  await assertFails(st('deacon').ref('announcements/new/1-flyer.jpg').put(bytes, { contentType: 'image/jpeg' }));
});

test('announcement photos are seen by whoever can read the announcement', async () => {
  const see = (uid, id) => st(uid).ref(`announcements/${id}/1-flyer.jpg`).getMetadata();
  await assertSucceeds(see('member', 'a1'));
  await assertSucceeds(see('pending', 'a1')); // waiting members see church-wide announcements too
  await assertFails(see('banned', 'a1'));
  await assertFails(see(null, 'a1'));
  await assertSucceeds(see('deacon', 'a2')); // hidden group: its members only
  await assertFails(see('member', 'a2'));
  await assertFails(see('member', 'later')); // not sent yet
  await assertSucceeds(see('admin', 'later'));
});
