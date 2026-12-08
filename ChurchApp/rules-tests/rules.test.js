// Security-rules tests. Run with: npm test (needs Java for the emulator).
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import { doc, getDoc, setDoc, updateDoc, addDoc, collection, getDocs, query, where, serverTimestamp, Timestamp } from 'firebase/firestore';

let env;
const db = (uid) => (uid ? env.authenticatedContext(uid) : env.unauthenticatedContext()).firestore();

before(async () => {
  env = await initializeTestEnvironment({
    projectId: 'demo-church',
    firestore: { rules: readFileSync(new URL('../firestore.rules', import.meta.url), 'utf8') },
  });
});
after(() => env.cleanup());

beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (ctx) => {
    const d = ctx.firestore();
    await setDoc(doc(d, 'users/admin'), { role: 'admin', groups: [], displayName: 'Pastor' });
    await setDoc(doc(d, 'users/deacon'), { role: 'member', groups: ['deacons'], displayName: 'Dee' });
    await setDoc(doc(d, 'users/member'), { role: 'member', groups: [], displayName: 'Mo' });
    await setDoc(doc(d, 'groups/deacons'), { name: 'Deacons', selfJoin: false });
    await setDoc(doc(d, 'channels/open'), { name: 'Fellowship', groups: [] });
    await setDoc(doc(d, 'channels/deacons'), { name: 'Deacons', groups: ['deacons'] });
    await setDoc(doc(d, 'channels/deacons/messages/m1'), { text: 'private', uid: 'deacon' });
  });
});

test('signed-out visitors can read nothing', async () => {
  await assertFails(getDoc(doc(db(null), 'events/e1')));
  await assertFails(getDoc(doc(db(null), 'channels/open')));
});

test('members cannot make themselves admin or join invite-only groups directly', async () => {
  await assertFails(updateDoc(doc(db('member'), 'users/member'), { role: 'admin' }));
  await assertFails(updateDoc(doc(db('member'), 'users/member'), { groups: ['deacons'] }));
  await assertSucceeds(updateDoc(doc(db('member'), 'users/member'), { remindersEnabled: false }));
});

test('new accounts must start as plain members', async () => {
  await assertFails(setDoc(doc(db('newbie'), 'users/newbie'), { role: 'admin', groups: [] }));
  await assertSucceeds(setDoc(doc(db('newbie'), 'users/newbie'), { role: 'member', groups: [], displayName: 'N' }));
});

test('private group chat is only readable by that group', async () => {
  await assertFails(getDoc(doc(db('member'), 'channels/deacons/messages/m1')));
  await assertSucceeds(getDoc(doc(db('deacon'), 'channels/deacons/messages/m1')));
  await assertSucceeds(getDoc(doc(db('admin'), 'channels/deacons/messages/m1')));
});

test('members can post as themselves only', async () => {
  const msgs = collection(db('member'), 'channels/open/messages');
  await assertSucceeds(addDoc(msgs, { text: 'hi', uid: 'member', authorName: 'Mo', createdAt: serverTimestamp() }));
  await assertFails(addDoc(msgs, { text: 'hi', uid: 'admin', authorName: 'Pastor', createdAt: serverTimestamp() }));
  await assertFails(addDoc(collection(db('member'), 'channels/deacons/messages'), { text: 'hi', uid: 'member', authorName: 'Mo', createdAt: serverTimestamp() }));
});

test('only admins send announcements; members may set reminders for themselves', async () => {
  const base = { status: 'scheduled', repeat: 'none', sendAt: Timestamp.now(), title: 't', body: 'b' };
  await assertFails(addDoc(collection(db('member'), 'notifications'), { ...base, kind: 'announcement', audience: { type: 'all' }, createdBy: 'member' }));
  await assertFails(addDoc(collection(db('member'), 'notifications'), { ...base, kind: 'reminder', audience: { type: 'all' }, createdBy: 'member' }));
  await assertSucceeds(addDoc(collection(db('member'), 'notifications'), { ...base, kind: 'reminder', audience: { type: 'users', uids: ['member'] }, createdBy: 'member', eventId: 'e1' }));
  await assertSucceeds(addDoc(collection(db('admin'), 'notifications'), { ...base, kind: 'announcement', audience: { type: 'groups', groups: ['deacons'] }, createdBy: 'admin' }));
});

test('members see only their own reminders', async () => {
  await assertSucceeds(getDocs(query(collection(db('member'), 'notifications'), where('createdBy', '==', 'member'))));
  await assertFails(getDocs(query(collection(db('member'), 'notifications'), where('eventId', '==', 'e1'))));
});

test('message previews are not written for private rooms', async () => {
  await assertSucceeds(updateDoc(doc(db('deacon'), 'channels/deacons'), { lastMessageAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('deacon'), 'channels/deacons'), { lastMessageText: 'leak' }));
  await assertSucceeds(updateDoc(doc(db('member'), 'channels/open'), { lastMessageText: 'Mo: hi' }));
});
