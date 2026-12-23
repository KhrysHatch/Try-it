/**
 * Website only: installing St. Luke on a home screen ("PWA") and browser notifications.
 * The phone apps use expo-notifications instead (see notifications.ts); webPush.ts is
 * their do-nothing twin so shared screens can call these freely.
 */
import { arrayUnion, doc, setDoc } from 'firebase/firestore';
import { getMessaging, getToken, isSupported } from 'firebase/messaging';
import { app, db } from '../firebase';

export type DeviceKind = 'iphone' | 'android' | 'computer';
/** on: notifications arrive · off: not asked yet · blocked: refused in browser settings ·
 *  needs-install: iPhone must add the app to the Home Screen first · unsupported: this browser can't. */
export type PushState = 'on' | 'off' | 'blocked' | 'needs-install' | 'unsupported';

// Firebase console → Project settings → Cloud Messaging → Web Push certificates.
const VAPID_KEY = process.env.EXPO_PUBLIC_FIREBASE_VAPID_KEY;

export function deviceKind(): DeviceKind {
  const ua = navigator.userAgent;
  const iPadOS = navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1;
  if (/iPhone|iPad|iPod/.test(ua) || iPadOS) return 'iphone';
  if (/Android/.test(ua)) return 'android';
  return 'computer';
}

/** True when opened from the home screen icon rather than in a browser tab. */
export function isInstalled(): boolean {
  return window.matchMedia?.('(display-mode: standalone)').matches || (navigator as any).standalone === true;
}

// Android/desktop Chrome offer a one-tap install; keep the offer for our own button.
let installOffer: any = null;
const installListeners = new Set<() => void>();
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installOffer = e;
  installListeners.forEach((f) => f());
});
window.addEventListener('appinstalled', () => {
  installOffer = null;
  installListeners.forEach((f) => f());
});
export const canPromptInstall = () => !!installOffer;
export function onInstallChange(f: () => void) {
  installListeners.add(f);
  return () => {
    installListeners.delete(f);
  };
}
export async function promptInstall(): Promise<boolean> {
  if (!installOffer) return false;
  const offer = installOffer;
  offer.prompt();
  const choice = await offer.userChoice;
  installOffer = null;
  installListeners.forEach((f) => f());
  return choice?.outcome === 'accepted';
}

let registration: Promise<ServiceWorkerRegistration | null> | null = null;
export function registerServiceWorker() {
  if (!registration) {
    registration =
      'serviceWorker' in navigator
        ? navigator.serviceWorker.register('/sw.js').catch((e) => {
            console.warn('Service worker not registered', e);
            return null;
          })
        : Promise.resolve(null);
  }
  return registration;
}

export async function pushState(): Promise<PushState> {
  // iPhones only allow web notifications for apps added to the Home Screen.
  if (deviceKind() === 'iphone' && !isInstalled()) return 'needs-install';
  const basics = typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
  if (!basics || !VAPID_KEY || !(await isSupported().catch(() => false))) return 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' ? 'on' : 'off';
}

async function saveToken(uid: string) {
  const reg = await registerServiceWorker();
  if (!reg) throw new Error('This browser can’t receive notifications.');
  const token = await getToken(getMessaging(app), { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
  // Stored privately, like phone push tokens: only this member, admins and the server read it.
  if (token) await setDoc(doc(db, 'users', uid, 'private', 'info'), { webPushTokens: arrayUnion(token) }, { merge: true });
  return token;
}

/** Call from a button tap: browsers (iPhones especially) only ask permission after a tap. */
export async function enableWebPush(uid: string): Promise<PushState> {
  const state = await pushState();
  if (state !== 'off' && state !== 'on') return state;
  const answer = await Notification.requestPermission();
  if (answer !== 'granted') return answer === 'denied' ? 'blocked' : 'off';
  await saveToken(uid);
  return 'on';
}

/** On each visit: browsers sometimes replace the token, so save the current one. */
export async function refreshWebPush(uid: string) {
  if ((await pushState()) === 'on') await saveToken(uid).catch((e) => console.warn('Web push refresh failed', e));
}

/** The helper asks an open app to show a screen when a notification is tapped. */
export function onOpenRequest(f: (url: string) => void) {
  if (!('serviceWorker' in navigator)) return () => {};
  const handler = (e: MessageEvent) => {
    if (e.data?.type === 'open' && typeof e.data.url === 'string') f(e.data.url);
  };
  navigator.serviceWorker.addEventListener('message', handler);
  return () => navigator.serviceWorker.removeEventListener('message', handler);
}
