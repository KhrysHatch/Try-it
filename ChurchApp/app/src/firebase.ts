import { initializeApp, getApps, getApp } from 'firebase/app';
import * as FirebaseAuth from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import { getFunctions } from 'firebase/functions';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { firebaseConfig } from './config';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// getReactNativePersistence ships in Firebase's React Native build but is
// missing from its web type definitions, so reach it untyped. It keeps people
// signed in between app launches — important for members who struggle with logins.
const getRNPersistence = (FirebaseAuth as any).getReactNativePersistence;

export const auth = (() => {
  try {
    return FirebaseAuth.initializeAuth(app, {
      persistence: getRNPersistence(AsyncStorage),
    });
  } catch {
    return FirebaseAuth.getAuth(app); // already initialized (fast refresh)
  }
})();

export const db = getFirestore(app);
export const functions = getFunctions(app);
