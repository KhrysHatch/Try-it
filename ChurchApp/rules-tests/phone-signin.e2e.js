import { initializeApp } from 'firebase/app';
import { connectAuthEmulator, getAuth, signInWithCustomToken, signOut } from 'firebase/auth';
import { connectFirestoreEmulator, doc, getDoc, getFirestore, serverTimestamp, writeBatch } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions, httpsCallable } from 'firebase/functions';
import assert from 'node:assert/strict';
// End-to-end phone sign-in against local emulators, using the fake numbers in functions/.env.demo-church.

const app = initializeApp({ projectId: 'demo-church', apiKey: 'fake' });
const auth = getAuth(app); connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 8080);
const fns = getFunctions(app); connectFunctionsEmulator(fns, '127.0.0.1', 5001);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function signInByPhone(typed, code) {
  await httpsCallable(fns, 'startPhoneSignIn')({ phone: typed });
  const res = await httpsCallable(fns, 'finishPhoneSignIn')({ phone: typed, code });
  const cred = await signInWithCustomToken(auth, res.data.token);
  // Same as the app's first-sign-in profile creation:
  const b = writeBatch(db);
  b.set(doc(db, 'users', cred.user.uid), { displayName: '', role: 'member', status: 'pending', groups: [], leaderOf: [], remindersEnabled: true, createdAt: serverTimestamp() });
  await b.commit();
  return cred.user;
}

// Wrong code is refused.
await assert.rejects(httpsCallable(fns, 'finishPhoneSignIn')({ phone: '555-555-0100', code: '000000' }), /didn’t match/);
console.log('✓ wrong code refused');
await assert.rejects(httpsCallable(fns, 'startPhoneSignIn')({ phone: '555-0100' }), /area code/);
console.log('✓ incomplete number refused');

// Bootstrap admin: typed in a different format from BOOTSTRAP_ADMINS.
const pastor = await signInByPhone('555.555.0100', '123456');
const priv = await getDoc(doc(db, 'users', pastor.uid, 'private', 'info'));
assert.equal(priv.data().phoneNumber, '+15555550100');
console.log('✓ phone sign-in works; verified number stored privately:', priv.data().phoneNumber);
await sleep(4000);
let me = (await getDoc(doc(db, 'users', pastor.uid))).data();
assert.equal(me.role, 'admin'); assert.equal(me.status, 'active');
console.log('✓ bootstrap admin promoted automatically');

// Same number again → same account.
await signOut(auth);
const again = await httpsCallable(fns, 'finishPhoneSignIn')({ phone: '+1 555 555 0100', code: '123456' });
assert.equal(again.data.uid, pastor.uid);
console.log('✓ signing in again returns the same account');

// Ordinary newcomer stays pending.
await signOut(auth);
const newbie = await signInByPhone('(555) 555-0101', '654321');
await sleep(4000);
me = (await getDoc(doc(db, 'users', newbie.uid))).data();
assert.equal(me.status, 'pending'); assert.equal(me.role, 'member');
console.log('✓ newcomer stays pending');
console.log('ALL GOOD');
process.exit(0);
