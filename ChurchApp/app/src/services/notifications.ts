import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import * as Device from 'expo-device';
import Constants from 'expo-constants';
import { arrayUnion, doc, setDoc } from 'firebase/firestore';
import { db } from '../firebase';

// Show notifications as a banner + sound even while the app is open.
if (Platform.OS !== 'web') Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowBanner: true,
    shouldShowList: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
  }),
});

/** Ask permission, get this phone's Expo push token, and save it on the member's profile. */
export async function registerForPush(uid: string): Promise<string | null> {
  // The website shows announcements in the app itself; push goes to the phone app.
  if (Platform.OS === 'web') return null;
  if (!Device.isDevice) return null; // simulators can't receive push

  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync('default', {
      name: 'Church announcements & reminders',
      importance: Notifications.AndroidImportance.HIGH,
      sound: 'default',
    });
  }

  const existing = await Notifications.getPermissionsAsync();
  let granted = existing.granted;
  if (!granted) {
    granted = (await Notifications.requestPermissionsAsync()).granted;
  }
  if (!granted) return null;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
  // Stored privately: only this member, admins and the server can read push tokens.
  await setDoc(doc(db, 'users', uid, 'private', 'info'), { pushTokens: arrayUnion(token) }, { merge: true });
  return token;
}
