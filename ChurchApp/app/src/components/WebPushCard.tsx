import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { AppText, BigButton, Card } from './ui';
import { colors } from '../theme';
import { useAuth } from '../services/auth';
import { showAlert } from '../services/dialog';
import { enableWebPush, pushState, PushState } from '../services/webPush';
import type { RootStackParamList } from '../navigation';

/**
 * Website only: turn on notifications for this device.
 * compact (Home screen) shows only while notifications haven't been asked for yet.
 */
export default function WebPushCard({ compact }: { compact?: boolean }) {
  const { user } = useAuth();
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (Platform.OS === 'web') pushState().then(setState);
  }, []);

  if (Platform.OS !== 'web' || !state) return null;
  if (compact && state !== 'off') return null;

  async function turnOn() {
    if (!user) return;
    setBusy(true);
    try {
      const s = await enableWebPush(user.uid);
      setState(s);
      if (s === 'on') showAlert('Notifications are on', 'You’ll get reminders and announcements on this device.');
    } catch (e: any) {
      showAlert('Couldn’t turn on notifications', e?.message ?? 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const box = { backgroundColor: compact ? colors.highlight : colors.card, marginTop: compact ? 14 : 0 };
  if (state === 'on') {
    return (
      <Card style={box}>
        <AppText bold>Notifications are on for this device ✓</AppText>
        <AppText color={colors.muted}>Reminders and announcements will pop up here.</AppText>
      </Card>
    );
  }
  if (state === 'needs-install') {
    return (
      <Card style={box}>
        <AppText bold>Want notifications on this iPhone?</AppText>
        <AppText color={colors.muted}>iPhones only send them once St. Luke is on your Home Screen.</AppText>
        <BigButton icon="phone-portrait-outline" label="Show Me How" onPress={() => nav.navigate('InstallHelp')} style={{ marginBottom: 0 }} />
      </Card>
    );
  }
  if (state === 'blocked') {
    return (
      <Card style={box}>
        <AppText bold>Notifications are blocked</AppText>
        <AppText color={colors.muted}>
          This device was told not to allow them. To change that, open your phone or browser settings, find St. Luke (or this website) and allow notifications.
        </AppText>
      </Card>
    );
  }
  if (state === 'unsupported') {
    return (
      <Card style={box}>
        <AppText bold>No notifications in this browser</AppText>
        <AppText color={colors.muted}>Announcements still show on the Home screen. For reminders, add St. Luke to your phone.</AppText>
      </Card>
    );
  }
  return (
    <Card style={box}>
      <AppText bold>Get reminders on this device</AppText>
      <AppText color={colors.muted}>Event reminders and church announcements, even when St. Luke is closed.</AppText>
      <BigButton icon="notifications-outline" label="Turn On Notifications" onPress={turnOn} loading={busy} style={{ marginBottom: 0 }} />
    </Card>
  );
}
