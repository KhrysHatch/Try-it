// End-to-end: when an admin hides or shows a group, the server re-flags its rooms and events.
// Runs against local emulators (see package.json "test:e2e"). Uses the Admin SDK from ../functions.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../functions/package.json', import.meta.url));
const { initializeApp } = require('firebase-admin/app');
const { getFirestore } = require('firebase-admin/firestore');

initializeApp({ projectId: 'demo-church' });
const db = getFirestore();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(check, label) {
  for (let i = 0; i < 40; i++) {
    if (await check()) return console.log('✓', label);
    await sleep(250);
  }
  assert.fail(`timed out: ${label}`);
}
const flag = async (path) => (await db.doc(path).get()).get('hidden');

await db.doc('groups/care').set({ name: 'Pastoral Care Team', visibility: 'listed' });
await db.doc('channels/care').set({ name: 'Care Team', groups: ['care'], postPolicy: 'everyone' });
await db.doc('events/careMeeting').set({ title: 'Care meeting', groups: ['care'], hidden: false });
await waitFor(async () => (await flag('channels/care')) === false, 'new room of a visible group is marked visible');

await db.doc('groups/care').update({ visibility: 'unlisted' });
await waitFor(async () => (await flag('channels/care')) === true, 'hiding the group hides its room');
await waitFor(async () => (await flag('events/careMeeting')) === true, 'hiding the group hides its events');

await db.doc('groups/care').update({ visibility: 'listed' });
await waitFor(async () => (await flag('channels/care')) === false && (await flag('events/careMeeting')) === false, 'making it visible again shows them');

await db.doc('groups/care').update({ visibility: 'unlisted' });
await waitFor(async () => (await flag('channels/care')) === true, 'hidden again');
await db.doc('groups/care').delete();
await sleep(1500);
assert.equal(await flag('channels/care'), true);
console.log('✓ deleting a hidden group keeps its content hidden');
console.log('ALL GOOD');
process.exit(0);
