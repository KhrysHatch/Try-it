// End-to-end: photos/audio in Storage follow their chat message or announcement.
// Runs against local emulators (see package.json "test:e2e"). Uses the Admin SDK from ../functions.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');
const { getStorage } = require('firebase-admin/storage');

initializeApp({ projectId: 'demo-church', storageBucket: 'demo-church.appspot.com' });
const db = getFirestore();
const bucket = getStorage().bucket();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check, label) {
  for (let i = 0; i < 40; i++) {
    if (await check()) return console.log('✓', label);
    await sleep(250);
  }
  assert.fail(`timed out: ${label}`);
}
const filesUnder = async (prefix) => (await bucket.getFiles({ prefix }))[0].map((f) => f.name);

const msg = 'channels/media/messages/m1';
await bucket.file('channels/media/m1/0-flyer.jpg').save(Buffer.from('jpg'), { contentType: 'image/jpeg' });
await bucket.file('channels/media/m1/1-song.m4a').save(Buffer.from('m4a'), { contentType: 'audio/mp4' });
await bucket.file('channels/media/m2/0-keep.jpg').save(Buffer.from('jpg'), { contentType: 'image/jpeg' });
await db.doc(msg).set({
  text: '', uid: 'admin', authorName: 'Pastor', createdAt: new Date(),
  attachments: [
    { type: 'image', path: 'channels/media/m1/0-flyer.jpg', name: 'flyer.jpg', contentType: 'image/jpeg' },
    { type: 'audio', path: 'channels/media/m1/1-song.m4a', name: 'song.m4a', contentType: 'audio/mp4' },
  ],
});
assert.equal((await filesUnder('channels/media/m1/')).length, 2);

await db.doc(msg).delete();
await waitFor(async () => (await filesUnder('channels/media/m1/')).length === 0, "deleting a message deletes its files");
assert.deepEqual(await filesUnder('channels/media/m2/'), ['channels/media/m2/0-keep.jpg']);
console.log("✓ other messages' files are kept");

// ── Announcements with photos ──
// Call the real sending code directly (the every-minute schedule doesn't run in the emulators).
const { sendDueNotifications } = await import('../functions/lib/notify.js');
const { Timestamp } = require('firebase-admin/firestore');
const photo = (id) => [{ type: 'image', path: `announcements/${id}/1-flyer.jpg`, name: 'flyer.jpg', contentType: 'image/jpeg' }];
const put = (path) => bucket.file(path).save(Buffer.from('jpg'), { contentType: 'image/jpeg' });
const announcement = (id, extra = {}) => db.doc(`notifications/${id}`).set({
  kind: 'announcement', title: 'Christmas Eve', body: 'Candlelight at 7', audience: { type: 'all' },
  sendAt: Timestamp.fromDate(new Date(Date.now() - 1000)), status: 'scheduled', repeat: 'none',
  createdBy: 'admin', attachments: photo(id), mediaId: id, ...extra,
});

await put('announcements/weekly/1-flyer.jpg');
await announcement('weekly', { repeat: 'weekly' });
await sendDueNotifications();
const sent = (await db.doc('announcements/weekly').get()).data();
assert.deepEqual(sent.attachments, photo('weekly'));
assert.equal(sent.mediaId, 'weekly');
console.log('✓ the sent announcement carries its photo');
const next = (await db.collection('notifications').where('mediaId', '==', 'weekly').where('status', '==', 'scheduled').get()).docs;
assert.equal(next.length, 1);
assert.deepEqual(next[0].get('attachments'), photo('weekly'));
console.log('✓ next week\'s repeat reuses the same photo');
await next[0].ref.update({ status: 'cancelled' });
await sleep(2500);
assert.equal((await filesUnder('announcements/weekly/')).length, 1);
console.log('✓ stopping the repeats keeps the photo of the one already sent');

await put('announcements/oops/1-flyer.jpg');
await announcement('oops', { sendAt: Timestamp.fromDate(new Date(Date.now() + 86400000)) });
await db.doc('notifications/oops').update({ status: 'cancelled' });
await waitFor(async () => (await filesUnder('announcements/oops/')).length === 0, 'cancelling an unsent announcement deletes its photo');

console.log('ALL GOOD');
process.exit(0);
