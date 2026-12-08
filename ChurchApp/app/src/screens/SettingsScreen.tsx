import React from 'react';
import { Alert, Linking } from 'react-native';
import { signOut } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { auth, db, functions } from '../firebase';
import { CHURCH } from '../config';
import { colors, TEXT_SCALES, useTextScale } from '../theme';
import { AppText, BigButton, Card, Choice, MenuRow, Screen, SectionTitle, ToggleRow } from '../components/ui';
import { useAuth } from '../services/auth';
import { useGroups } from '../services/data';
import type { RootStackParamList } from '../navigation';

export default function SettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, profile, isAdmin } = useAuth();
  const { scale, setScale } = useTextScale();
  const { items: groups } = useGroups();
  const myGroups = profile?.groups ?? [];

  async function toggleGroup(groupId: string, join: boolean) {
    try {
      await httpsCallable(functions, 'updateMyGroups')({ groupId, join });
    } catch (e: any) {
      Alert.alert('Could not change that group', e?.message ?? '');
    }
  }

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{profile?.displayName}</AppText>
        <AppText color={colors.muted}>{profile?.email}</AppText>
        {isAdmin && <AppText bold color={colors.accent}>Church administrator</AppText>}
      </Card>

      <SectionTitle>Text size</SectionTitle>
      <Choice options={TEXT_SCALES} value={scale} onChange={setScale} />
      <AppText color={colors.muted}>This is how big the words will look.</AppText>

      <SectionTitle>Notifications</SectionTitle>
      <ToggleRow
        label="Event reminders"
        detail="Announcements from the church always come through."
        value={profile?.remindersEnabled ?? true}
        onChange={(v) => user && updateDoc(doc(db, 'users', user.uid), { remindersEnabled: v })}
      />

      <SectionTitle>My groups & ministries</SectionTitle>
      <AppText color={colors.muted} style={{ marginBottom: 10 }}>
        You’ll get news and reminders for the groups you are in.
      </AppText>
      {groups.map((g) => {
        const member = myGroups.includes(g.id);
        const locked = !g.selfJoin && !isAdmin;
        return (
          <ToggleRow
            key={g.id}
            label={g.name}
            detail={locked ? (member ? 'Added by the church office' : 'Ask the church office to join') : g.description}
            value={member}
            disabled={locked}
            onChange={(v) => toggleGroup(g.id, v)}
          />
        );
      })}

      {isAdmin && (
        <>
          <SectionTitle>Church admin</SectionTitle>
          <MenuRow icon="megaphone-outline" label="Send an Announcement" onPress={() => nav.navigate('Announce')} />
          <MenuRow icon="time-outline" label="Scheduled Notifications" onPress={() => nav.navigate('Scheduled')} />
          <MenuRow icon="people-outline" label="Groups & Members" onPress={() => nav.navigate('Groups')} />
          <MenuRow icon="settings-outline" label="Calendar & Reminder Settings" onPress={() => nav.navigate('AdminHome')} />
        </>
      )}

      <SectionTitle>Help</SectionTitle>
      <BigButton
        variant="secondary"
        icon="call-outline"
        label={`Call the Church Office`}
        onPress={() => Linking.openURL(`tel:${CHURCH.officePhone.replace(/[^0-9+]/g, '')}`)}
      />
      <BigButton
        variant="danger"
        icon="log-out-outline"
        label="Sign Out"
        onPress={() =>
          Alert.alert('Sign out?', 'You will need your email and password to sign back in.', [
            { text: 'Stay signed in', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => signOut(auth) },
          ])
        }
      />
    </Screen>
  );
}
