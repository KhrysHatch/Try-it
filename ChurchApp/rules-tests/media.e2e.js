// End-to-end: deleting a chat message also deletes its photos/audio from Storage.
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
console.log('ALL GOOD');
process.exit(0);
