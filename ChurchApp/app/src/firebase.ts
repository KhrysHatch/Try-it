import { Platform } from 'react-native';
import { initializeApp, getApps, getApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { connectFirestoreEmulator, getFirestore } from 'firebase/firestore';
import { connectFunctionsEmulator, getFunctions } from 'firebase/functions';
import { connectStorageEmulator, getStorage } from 'firebase/storage';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { firebaseConfig } from './config';

export const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// Keep people signed in between visits — important for members who struggle with logins.
// Phones: AsyncStorage (getReactNativePersistence ships in Firebase's React Native build
// but not in its web type definitions, so reach it untyped). Web: the browser's storage.
const getRNPersistence = (FirebaseAuth as any).getReactNativePersistence;

export const auth = (() => {
  try {
    return FirebaseAuth.initializeAuth(app, {
      persistence:
        Platform.OS === 'web'
          ? [FirebaseAuth.indexedDBLocalPersistence, FirebaseAuth.browserLocalPersistence]
          : getRNPersistence(AsyncStorage),
    });
  } catch {
    return FirebaseAuth.getAuth(app); // already initialized (fast refresh)
  }
})();

export const db = getFirestore(app);
export const functions = getFunctions(app);
export const storage = getStorage(app);

// Local development against `firebase emulators:start` (set EXPO_PUBLIC_USE_EMULATORS=1).
if (process.env.EXPO_PUBLIC_USE_EMULATORS === '1') {
  const host = process.env.EXPO_PUBLIC_EMULATOR_HOST ?? '127.0.0.1';
  FirebaseAuth.connectAuthEmulator(auth, `http://${host}:9099`, { disableWarnings: true });
  connectFirestoreEmulator(db, host, 8080);
  connectFunctionsEmulator(functions, host, 5001);
  connectStorageEmulator(storage, host, 9199);
}
