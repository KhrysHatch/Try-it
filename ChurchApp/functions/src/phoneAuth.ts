import { getAuth } from 'firebase-admin/auth';
import { Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { logger } from 'firebase-functions';
import {
  DEFAULT_COUNTRY_CODE,
  TEST_PHONE_NUMBERS,
  TWILIO_ACCOUNT_SID,
  TWILIO_AUTH_TOKEN,
  TWILIO_VERIFY_SERVICE_SID,
  db,
} from './config.js';
import { normalizePhone, parseTestNumbers } from './parse.js';

/*
 * Phone sign-in in two steps:
 *   1. startPhoneSignIn({ phone })       → Twilio texts a 6-digit code
 *   2. finishPhoneSignIn({ phone, code }) → Twilio checks it; we return a Firebase
 *      custom token and the app calls signInWithCustomToken().
 * The Firebase account is keyed by phone number, so the same person always gets
 * the same account, and an admin can later add an email to it if they like.
 *
 * Abuse protection: max 5 code requests per number per hour (below), Twilio's own
 * limits (5 wrong guesses per code, codes expire after 10 minutes) and Twilio Fraud Guard.
 */

const MAX_SENDS_PER_HOUR = 5;

function twilio(path: string, form: Record<string, string>) {
  const sid = TWILIO_ACCOUNT_SID.value();
  const auth = Buffer.from(`${sid}:${TWILIO_AUTH_TOKEN.value()}`).toString('base64');
  return fetch(`https://verify.twilio.com/v2/Services/${TWILIO_VERIFY_SERVICE_SID.value()}/${path}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${auth}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  });
}

function phoneFrom(data: unknown): string {
  const raw = (data as { phone?: unknown })?.phone;
  const phone = typeof raw === 'string' ? normalizePhone(raw, DEFAULT_COUNTRY_CODE.value()) : null;
  if (!phone) throw new HttpsError('invalid-argument', 'That phone number doesn’t look right. Please include the area code.');
  return phone;
}

/** Firestore-backed counter: refuse more than MAX_SENDS_PER_HOUR texts to one number. */
async function checkRateLimit(phone: string) {
  const ref = db.collection('phoneSignInAttempts').doc(phone);
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const hourAgo = Date.now() - 3600_000;
    const recent = ((snap.get('sentAt') as Timestamp[] | undefined) ?? []).filter((t) => t.toMillis() > hourAgo);
    if (recent.length >= MAX_SENDS_PER_HOUR) {
      throw new HttpsError('resource-exhausted', 'Too many codes were sent to this number. Please wait an hour and try again.');
    }
    tx.set(ref, { sentAt: [...recent, Timestamp.now()] });
  });
}

export const startPhoneSignIn = onCall({ secrets: [TWILIO_AUTH_TOKEN] }, async (req) => {
  const phone = phoneFrom(req.data);
  if (parseTestNumbers(TEST_PHONE_NUMBERS.value()).has(phone)) return { ok: true };
  await checkRateLimit(phone);
  const res = await twilio('Verifications', { To: phone, Channel: 'sms' });
  if (!res.ok) {
    logger.error('Twilio send failed', { status: res.status, body: await res.text() });
    throw new HttpsError('unavailable', 'We couldn’t send a text right now. Please try again in a minute.');
  }
  return { ok: true };
});

export const finishPhoneSignIn = onCall({ secrets: [TWILIO_AUTH_TOKEN] }, async (req) => {
  const phone = phoneFrom(req.data);
  const code = String((req.data as { code?: unknown })?.code ?? '').replace(/\D/g, '');
  if (code.length < 4) throw new HttpsError('invalid-argument', 'Please type the code from the text message.');

  const testCode = parseTestNumbers(TEST_PHONE_NUMBERS.value()).get(phone);
  let approved: boolean;
  if (testCode !== undefined) {
    approved = code === testCode;
  } else {
    const res = await twilio('VerificationCheck', { To: phone, Code: code });
    // 404 = code expired or too many wrong tries.
    approved = res.ok && (await res.json()).status === 'approved';
  }
  if (!approved) throw new HttpsError('permission-denied', 'That code didn’t match. Please check the text and try again, or ask for a new code.');

  const auth = getAuth();
  const user = await auth.getUserByPhoneNumber(phone).catch(async (e) => {
    if (e?.code === 'auth/user-not-found') return auth.createUser({ phoneNumber: phone });
    throw e;
  });
  if (user.disabled) throw new HttpsError('permission-denied', 'This account is turned off. Please call the church office.');
  await db.collection('phoneSignInAttempts').doc(phone).delete().catch(() => {});
  // Record the verified number privately (only the member, admins and the server can read it).
  await db.doc(`users/${user.uid}/private/info`).set({ phoneNumber: phone }, { merge: true });
  return { token: await auth.createCustomToken(user.uid), uid: user.uid };
});

