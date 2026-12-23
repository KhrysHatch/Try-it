// Security-rules tests: run with `npm test` (needs Java for the Firestore emulator).
import { test, before, after, beforeEach } from 'node:test';
import { readFileSync } from 'node:fs';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import {
  addDoc, arrayRemove, arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, query,
  serverTimestamp, setDoc, Timestamp, updateDoc, where, writeBatch,
} from 'firebase/firestore';

let env;
const db = (uid, token) => (uid ? env.authenticatedContext(uid, token) : env.unauthenticatedContext()).firestore();

const people = {
  admin:   { displayName: 'Pastor', role: 'admin',  status: 'active',    groups: [],          leaderOf: [] },
  leader:  { displayName: 'Lee',    role: 'member', status: 'active',    groups: ['music'],   leaderOf: ['music'] },
  singer:  { displayName: 'Sam',    role: 'member', status: 'active',    groups: ['music'],   leaderOf: [] },
  deacon:  { displayName: 'Dee',    role: 'member', status: 'active',    groups: ['deacons'], leaderOf: [] },
  member:  { displayName: 'Mo',     role: 'member', status: 'active',    groups: [],          leaderOf: [] },
  pending: { displayName: 'Pat',    role: 'member', status: 'pending',   groups: [],          leaderOf: [] },
  banned:  { displayName: 'Bo',     role: 'member', status: 'suspended', groups: [],          leaderOf: [] },
};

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
    for (const [uid, p] of Object.entries(people)) {
      await setDoc(doc(d, `users/${uid}`), p);
      await setDoc(doc(d, `users/${uid}/private/info`), { phoneNumber: '+15555550000', pushTokens: [] });
    }
    await setDoc(doc(d, 'groups/music'), { name: 'Music Ministry', visibility: 'listed' });
    await setDoc(doc(d, 'groups/deacons'), { name: 'Deacons', visibility: 'listed' });
    await setDoc(doc(d, 'groups/care'), { name: 'Pastoral Care Team', visibility: 'unlisted' });
    await setDoc(doc(d, 'users/carer'), { displayName: 'Cy', role: 'member', status: 'active', groups: ['care'], leaderOf: [] });
    await setDoc(doc(d, 'events/e1'), { title: 'Service', groups: [], hidden: false });
    await setDoc(doc(d, 'events/careMeeting'), { title: 'Care team meeting', groups: ['care'], hidden: true });
    await setDoc(doc(d, 'announcements/a1'), { title: 'Care rota', groups: ['care'], hidden: true });
    await setDoc(doc(d, 'channels/open'), { name: 'Fellowship', groups: [], postPolicy: 'everyone', hidden: false });
    await setDoc(doc(d, 'channels/news'), { name: 'Church News', groups: [], postPolicy: 'leaders', hidden: false });
    await setDoc(doc(d, 'channels/music'), { name: 'Music', groups: ['music'], postPolicy: 'everyone', hidden: false });
    await setDoc(doc(d, 'channels/deacons'), { name: 'Deacons', groups: ['deacons'], postPolicy: 'everyone', hidden: false });
    await setDoc(doc(d, 'channels/care'), { name: 'Care Team', groups: ['care'], postPolicy: 'everyone', hidden: true });
    await setDoc(doc(d, 'channels/music/messages/m1'), { text: 'rehearsal 7pm', uid: 'singer', authorName: 'Sam' });
    await setDoc(doc(d, 'channels/deacons/messages/m1'), { text: 'private', uid: 'deacon', authorName: 'Dee' });
  });
});

const msg = (uid, extra = {}) => ({ text: 'hello', uid, authorName: people[uid]?.displayName, createdAt: serverTimestamp(), ...extra });
const note = (uid, extra) => ({ status: 'scheduled', repeat: 'none', sendAt: Timestamp.now(), title: 't', body: 'b', createdBy: uid, ...extra });

// ── Sign-up & approval ──

test('new accounts start pending, in no groups, never admin', async () => {
  const base = { displayName: 'New', role: 'member', status: 'pending', groups: [], leaderOf: [], remindersEnabled: true };
  await assertFails(setDoc(doc(db('n1'), 'users/n1'), { ...base, role: 'admin' }));
  await assertFails(setDoc(doc(db('n1'), 'users/n1'), { ...base, status: 'active' }));
  await assertFails(setDoc(doc(db('n1'), 'users/n1'), { ...base, groups: ['deacons'] }));
  await assertFails(setDoc(doc(db('n1'), 'users/n1'), { ...base, leaderOf: ['music'] }));
  await assertSucceeds(setDoc(doc(db('n1'), 'users/n1'), base));
});

test('only admins approve members, set roles and make leaders', async () => {
  await assertFails(updateDoc(doc(db('leader'), 'users/pending'), { status: 'active' }));
  await assertFails(updateDoc(doc(db('pending'), 'users/pending'), { status: 'active' }));
  await assertSucceeds(updateDoc(doc(db('admin'), 'users/pending'), { status: 'active' }));
  await assertFails(updateDoc(doc(db('leader'), 'users/singer'), { leaderOf: ['music'] }));
  await assertSucceeds(updateDoc(doc(db('admin'), 'users/singer'), { leaderOf: ['music'], role: 'admin' }));
});

test('admins cannot demote or suspend themselves', async () => {
  await assertFails(updateDoc(doc(db('admin'), 'users/admin'), { role: 'member' }));
  await assertFails(updateDoc(doc(db('admin'), 'users/admin'), { status: 'suspended' }));
});

test('pending members see the calendar but not chat rooms or the directory', async () => {
  await assertSucceeds(getDoc(doc(db('pending'), 'events/e1')));
  await assertFails(getDoc(doc(db('pending'), 'channels/open')));
  await assertFails(getDocs(collection(db('pending'), 'users')));
});

test('suspended people are locked out of everything', async () => {
  await assertFails(getDoc(doc(db('banned'), 'events/e1')));
  await assertFails(addDoc(collection(db('banned'), 'channels/open/messages'), msg('banned')));
  await assertFails(updateDoc(doc(db('banned'), 'users/banned'), { displayName: 'Changed' }));
});

// ── Group membership ──

test('members cannot add or remove themselves from groups', async () => {
  await assertFails(updateDoc(doc(db('member'), 'users/member'), { groups: ['music'] }));
  await assertFails(updateDoc(doc(db('singer'), 'users/singer'), { groups: [] }));
  await assertSucceeds(updateDoc(doc(db('member'), 'users/member'), { displayName: 'Maureen', remindersEnabled: false }));
});

test('leaders manage membership of their own group only', async () => {
  await assertSucceeds(updateDoc(doc(db('leader'), 'users/member'), { groups: arrayUnion('music') }));
  await assertSucceeds(updateDoc(doc(db('leader'), 'users/singer'), { groups: arrayRemove('music') }));
  await assertFails(updateDoc(doc(db('leader'), 'users/member'), { groups: arrayUnion('deacons') }));
  await assertFails(updateDoc(doc(db('leader'), 'users/deacon'), { groups: arrayRemove('deacons') }));
  await assertFails(updateDoc(doc(db('leader'), 'users/pending'), { groups: arrayUnion('music') })); // approve first
  await assertFails(updateDoc(doc(db('leader'), 'users/member'), { groups: arrayUnion('music'), role: 'admin' }));
});

test('admins manage any group', async () => {
  await assertSucceeds(updateDoc(doc(db('admin'), 'users/member'), { groups: ['deacons', 'music'] }));
  await assertFails(setDoc(doc(db('leader'), 'groups/new'), { name: 'New', visibility: 'listed' }));
  await assertSucceeds(setDoc(doc(db('admin'), 'groups/new'), { name: 'New', visibility: 'listed' }));
  await assertFails(setDoc(doc(db('admin'), 'groups/new2'), { name: 'No visibility set' }));
});

// ── Privacy ──

test('directory: members see only themselves; admins and leaders see others', async () => {
  await assertSucceeds(getDoc(doc(db('member'), 'users/member')));
  await assertFails(getDoc(doc(db('member'), 'users/singer')));
  await assertSucceeds(getDoc(doc(db('leader'), 'users/member')));
  await assertSucceeds(getDocs(collection(db('admin'), 'users')));
});

test('phone numbers and push tokens are private to the person and admins', async () => {
  await assertSucceeds(getDoc(doc(db('member'), 'users/member/private/info')));
  await assertFails(getDoc(doc(db('leader'), 'users/member/private/info')));
  await assertSucceeds(getDoc(doc(db('admin'), 'users/member/private/info')));
  // A member can add a push token but cannot change their verified phone number.
  await assertSucceeds(setDoc(doc(db('member'), 'users/member/private/info'), { pushTokens: ['ExponentPushToken[x]'] }, { merge: true }));
  await assertFails(setDoc(doc(db('member'), 'users/member/private/info'), { phoneNumber: '+15550001111' }, { merge: true }));
  // Website notifications: the installed site saves its browser token the same way, only on its own profile.
  await assertSucceeds(setDoc(doc(db('member'), 'users/member/private/info'), { webPushTokens: ['browser-token-1'] }, { merge: true }));
  await assertFails(setDoc(doc(db('member'), 'users/singer/private/info'), { webPushTokens: ['browser-token-2'] }, { merge: true }));
});

// ── Chat ──

test('private group rooms are readable only by that group, its leaders and admins', async () => {
  await assertFails(getDoc(doc(db('member'), 'channels/music/messages/m1')));
  await assertSucceeds(getDoc(doc(db('singer'), 'channels/music/messages/m1')));
  await assertFails(getDoc(doc(db('leader'), 'channels/deacons/messages/m1')));
  await assertSucceeds(getDoc(doc(db('admin'), 'channels/deacons/messages/m1')));
});

test('members post as themselves, only where they belong', async () => {
  await assertSucceeds(addDoc(collection(db('member'), 'channels/open/messages'), msg('member')));
  await assertFails(addDoc(collection(db('member'), 'channels/open/messages'), msg('member', { authorName: 'Pastor' })));
  await assertFails(addDoc(collection(db('member'), 'channels/open/messages'), msg('member', { uid: 'admin' })));
  await assertFails(addDoc(collection(db('member'), 'channels/music/messages'), msg('member')));
  await assertFails(addDoc(collection(db('pending'), 'channels/open/messages'), msg('pending')));
});

test('leader-only rooms: members read, only admins/leaders post', async () => {
  await assertFails(addDoc(collection(db('member'), 'channels/news/messages'), msg('member')));
  await assertSucceeds(addDoc(collection(db('admin'), 'channels/news/messages'), msg('admin')));
});

test('moderation: authors, admins and the group leader can delete messages', async () => {
  await assertFails(deleteDoc(doc(db('member'), 'channels/music/messages/m1')));
  await assertFails(deleteDoc(doc(db('deacon'), 'channels/music/messages/m1')));
  await assertSucceeds(deleteDoc(doc(db('leader'), 'channels/music/messages/m1')));
  await assertFails(deleteDoc(doc(db('leader'), 'channels/deacons/messages/m1')));
  await assertSucceeds(deleteDoc(doc(db('deacon'), 'channels/deacons/messages/m1')));
});

test('only admins create or delete rooms', async () => {
  await assertFails(addDoc(collection(db('leader'), 'channels'), { name: 'x', groups: ['music'] }));
  await assertSucceeds(addDoc(collection(db('admin'), 'channels'), { name: 'x', groups: [] }));
});

test('room previews are never written for private rooms', async () => {
  await assertSucceeds(updateDoc(doc(db('singer'), 'channels/music'), { lastMessageAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(db('singer'), 'channels/music'), { lastMessageText: 'leak' }));
  await assertSucceeds(updateDoc(doc(db('member'), 'channels/open'), { lastMessageText: 'Mo: hi' }));
});

// ── Announcements & reminders ──

test('announcements: admins to anyone, leaders to their groups only, members never', async () => {
  const notes = (uid) => collection(db(uid), 'notifications');
  await assertSucceeds(addDoc(notes('admin'), note('admin', { kind: 'announcement', audience: { type: 'all' } })));
  await assertSucceeds(addDoc(notes('leader'), note('leader', { kind: 'announcement', audience: { type: 'groups', groups: ['music'] } })));
  await assertFails(addDoc(notes('leader'), note('leader', { kind: 'announcement', audience: { type: 'all' } })));
  await assertFails(addDoc(notes('leader'), note('leader', { kind: 'announcement', audience: { type: 'groups', groups: ['music', 'deacons'] } })));
  await assertFails(addDoc(notes('member'), note('member', { kind: 'announcement', audience: { type: 'all' } })));
  await assertFails(addDoc(notes('leader'), note('admin', { kind: 'announcement', audience: { type: 'groups', groups: ['music'] } })));
});

test('admins and leaders attach photos to announcements, in that announcement\'s own folder', async () => {
  const photo = (id) => [{ type: 'image', path: `announcements/${id}/1-flyer.jpg`, name: 'flyer.jpg', contentType: 'image/jpeg' }];
  const withPhoto = (uid, id, extra) => setDoc(doc(db(uid), `notifications/${id}`),
    note(uid, { kind: 'announcement', audience: { type: 'all' }, attachments: photo(id), mediaId: id, ...extra }));
  await assertSucceeds(withPhoto('admin', 'n1'));
  await assertFails(withPhoto('admin', 'n2', { mediaId: 'someoneElse' }));
  await assertFails(withPhoto('admin', 'n3', { kind: 'reminder' }));
  await assertFails(withPhoto('admin', 'n4', { attachments: [...photo('n4'), ...photo('n4'), ...photo('n4'), ...photo('n4'), ...photo('n4')] }));
  await assertSucceeds(withPhoto('leader', 'n5', { audience: { type: 'groups', groups: ['music'] } }));
  await assertFails(withPhoto('leader', 'n6', { audience: { type: 'all' } })); // still only to their own group
  await assertFails(withPhoto('member', 'n7'));
});

test('anyone may set a reminder for themselves only', async () => {
  const notes = (uid) => collection(db(uid), 'notifications');
  await assertSucceeds(addDoc(notes('pending'), note('pending', { kind: 'reminder', audience: { type: 'users', uids: ['pending'] }, eventId: 'e1' })));
  await assertFails(addDoc(notes('member'), note('member', { kind: 'reminder', audience: { type: 'users', uids: ['member', 'singer'] } })));
  await assertFails(addDoc(notes('member'), note('member', { kind: 'reminder', audience: { type: 'all' } })));
});

test('people see and cancel only what they created', async () => {
  await assertSucceeds(getDocs(query(collection(db('member'), 'notifications'), where('createdBy', '==', 'member'))));
  await assertFails(getDocs(query(collection(db('member'), 'notifications'), where('eventId', '==', 'e1'))));
});

test('signed-out visitors can read nothing', async () => {
  await assertFails(getDoc(doc(db(null), 'events/e1')));
  await assertFails(getDoc(doc(db(null), 'channels/open')));
});

// ── Hidden (unlisted) groups ──

test('only admins set a group visible or hidden', async () => {
  await assertFails(setDoc(doc(db('leader'), 'groups/music'), { visibility: 'unlisted' }, { merge: true }));
  await assertSucceeds(setDoc(doc(db('admin'), 'groups/music'), { visibility: 'unlisted' }, { merge: true }));
  await assertFails(setDoc(doc(db('admin'), 'groups/music'), { visibility: 'secret' }, { merge: true }));
});

test('hidden groups are invisible to outsiders but visible to their members', async () => {
  await assertFails(getDoc(doc(db('member'), 'groups/care')));
  await assertSucceeds(getDoc(doc(db('carer'), 'groups/care')));
  await assertSucceeds(getDoc(doc(db('admin'), 'groups/care')));
  // Members can browse the listed groups, but not ask for everything.
  await assertSucceeds(getDocs(query(collection(db('member'), 'groups'), where('visibility', '==', 'listed'))));
  await assertFails(getDocs(collection(db('member'), 'groups')));
  await assertSucceeds(getDocs(collection(db('admin'), 'groups')));
});

test('events, rooms and announcements of hidden groups are invisible to outsiders', async () => {
  for (const path of ['events/careMeeting', 'channels/care', 'announcements/a1']) {
    await assertFails(getDoc(doc(db('member'), path)));
    await assertSucceeds(getDoc(doc(db('carer'), path)));
    await assertSucceeds(getDoc(doc(db('admin'), path)));
  }
});

test('the app\'s two queries work: listed items, plus items for my groups', async () => {
  for (const coll of ['events', 'channels', 'announcements']) {
    await assertSucceeds(getDocs(query(collection(db('member'), coll), where('hidden', '==', false))));
    await assertSucceeds(getDocs(query(collection(db('carer'), coll), where('groups', 'array-contains-any', ['care']))));
    // Fishing for another group's hidden items is refused.
    await assertFails(getDocs(query(collection(db('member'), coll), where('groups', 'array-contains-any', ['care']))));
    await assertFails(getDocs(collection(db('member'), coll)));
  }
});

// ── Asking to join ──

const ask = (uid, groupId, extra = {}) =>
  setDoc(doc(db(uid), `joinRequests/${groupId}_${uid}`), {
    uid, groupId, groupName: groupId, displayName: people[uid]?.displayName ?? 'Cy', status: 'pending', createdAt: serverTimestamp(), ...extra,
  });

test('members can ask to join visible groups only, once, as themselves', async () => {
  await assertSucceeds(ask('member', 'music'));
  await assertFails(ask('member', 'care'));                      // hidden group
  await assertFails(ask('singer', 'music'));                     // already in it
  await assertFails(ask('pending', 'music'));                    // not approved yet
  await assertFails(setDoc(doc(db('member'), 'joinRequests/music_singer'), {
    uid: 'singer', groupId: 'music', groupName: 'music', displayName: 'Sam', status: 'pending', createdAt: serverTimestamp() }));
  await assertFails(ask('member', 'deacons', { status: 'approved' })); // can't approve yourself
});

test('the group leader or an admin approves; the member is added in the same step', async () => {
  await assertSucceeds(ask('member', 'music'));
  await assertFails(updateDoc(doc(db('deacon'), 'joinRequests/music_member'), { status: 'approved', decidedBy: 'deacon', decidedAt: serverTimestamp() }));
  const ldb = db('leader');
  const b = writeBatch(ldb);
  b.update(doc(ldb, 'users/member'), { groups: arrayUnion('music') });
  b.update(doc(ldb, 'joinRequests/music_member'), { status: 'approved', decidedBy: 'leader', decidedAt: serverTimestamp() });
  await assertSucceeds(b.commit());
  // Previous conversation is there for them right away.
  await assertSucceeds(getDoc(doc(db('member'), 'channels/music/messages/m1')));
});

test('a leader cannot decide requests for another group; admins can decide any', async () => {
  await assertSucceeds(ask('member', 'deacons'));
  await assertFails(updateDoc(doc(db('leader'), 'joinRequests/deacons_member'), { status: 'declined', decidedBy: 'leader', decidedAt: serverTimestamp() }));
  await assertSucceeds(updateDoc(doc(db('admin'), 'joinRequests/deacons_member'), { status: 'declined', decidedBy: 'admin', decidedAt: serverTimestamp() }));
  // Declined: the member can't simply re-ask, but an admin can still approve later.
  await assertFails(updateDoc(doc(db('member'), 'joinRequests/deacons_member'), { status: 'pending', createdAt: serverTimestamp() }));
});

test('members withdraw and re-ask; who can see requests', async () => {
  await assertSucceeds(ask('member', 'music'));
  await assertSucceeds(updateDoc(doc(db('member'), 'joinRequests/music_member'), { status: 'cancelled' }));
  await assertSucceeds(updateDoc(doc(db('member'), 'joinRequests/music_member'), { status: 'pending', createdAt: serverTimestamp() }));
  await assertSucceeds(getDocs(query(collection(db('member'), 'joinRequests'), where('uid', '==', 'member'))));
  await assertSucceeds(getDocs(query(collection(db('leader'), 'joinRequests'), where('groupId', 'in', ['music']), where('status', '==', 'pending'))));
  await assertFails(getDocs(query(collection(db('leader'), 'joinRequests'), where('groupId', 'in', ['deacons']))));
  await assertFails(getDocs(query(collection(db('singer'), 'joinRequests'), where('groupId', 'in', ['music']))));
  await assertSucceeds(getDocs(query(collection(db('admin'), 'joinRequests'), where('status', '==', 'pending'))));
});

test('new members of a group see its earlier announcements and events', async () => {
  await env.withSecurityRulesDisabled(async (c) => {
    await setDoc(doc(c.firestore(), 'users/member'), { ...people.member, groups: ['care'] });
  });
  await assertSucceeds(getDocs(query(collection(db('member'), 'announcements'), where('groups', 'array-contains', 'care'))));
  await assertSucceeds(getDoc(doc(db('member'), 'events/careMeeting')));
  await assertSucceeds(getDoc(doc(db('member'), 'channels/care')));
});

// ── Photos/audio and pinning ──

const photo = [{ type: 'image', path: 'channels/open/x/photo.jpg', name: 'photo.jpg', width: 800, height: 600 }];

test('admins and group leaders attach photos or audio, in any room they post in', async () => {
  await assertSucceeds(addDoc(collection(db('admin'), 'channels/open/messages'), msg('admin', { text: '', attachments: photo })));
  await assertSucceeds(addDoc(collection(db('leader'), 'channels/music/messages'), msg('leader', { attachments: photo })));
  await assertSucceeds(addDoc(collection(db('leader'), 'channels/open/messages'), msg('leader', { attachments: photo })));
  await assertFails(addDoc(collection(db('leader'), 'channels/deacons/messages'), msg('leader', { attachments: photo }))); // not their room
  await assertFails(addDoc(collection(db('leader'), 'channels/news/messages'), msg('leader', { attachments: photo }))); // church-wide "leaders only" room
  await assertFails(addDoc(collection(db('member'), 'channels/open/messages'), msg('member', { attachments: photo })));
  await assertFails(addDoc(collection(db('singer'), 'channels/music/messages'), msg('singer', { attachments: photo })));
  await assertFails(addDoc(collection(db('admin'), 'channels/open/messages'), msg('admin', { text: '' }))); // empty message
});

test('admins and the room’s leaders pin; nobody edits message text', async () => {
  const pin = (uid) => ({ pinned: true, pinnedAt: serverTimestamp(), pinnedBy: uid });
  await assertSucceeds(updateDoc(doc(db('admin'), 'channels/deacons/messages/m1'), pin('admin')));
  await assertSucceeds(updateDoc(doc(db('leader'), 'channels/music/messages/m1'), pin('leader')));
  await assertFails(updateDoc(doc(db('leader'), 'channels/deacons/messages/m1'), pin('leader')));
  await assertFails(updateDoc(doc(db('singer'), 'channels/music/messages/m1'), pin('singer')));
  await assertFails(updateDoc(doc(db('admin'), 'channels/music/messages/m1'), { ...pin('admin'), text: 'edited' }));
  await assertSucceeds(getDocs(query(collection(db('singer'), 'channels/music/messages'), where('pinned', '==', true))));
});
