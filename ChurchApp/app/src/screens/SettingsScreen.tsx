import React from 'react';
import { Alert, Linking } from 'react-native';
import { signOut } from 'firebase/auth';
import { doc, updateDoc } from 'firebase/firestore';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { auth, db } from '../firebase';
import { CHURCH } from '../config';
import { colors, TEXT_SCALES, useTextScale } from '../theme';
import { AppText, BigButton, Card, Choice, MenuRow, Screen, SectionTitle, ToggleRow } from '../components/ui';
import { useAuth } from '../services/auth';
import { useGroups } from '../services/data';
import type { RootStackParamList } from '../navigation';

export default function SettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, profile, isAdmin, isLeader, ledGroups } = useAuth();
  const { scale, setScale } = useTextScale();
  const { items: groups } = useGroups();
  const name = (id: string) => groups.find((g) => g.id === id)?.name ?? id;
  const myGroups = profile?.groups ?? [];
  const hiddenGroup = (id: string) => groups.find((g) => g.id === id)?.visibility === 'unlisted';
  // Other groups this person may see (hidden groups never appear here unless you're in them).
  const otherGroups = groups.filter((g) => !myGroups.includes(g.id) && g.visibility !== 'unlisted');

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{profile?.displayName}</AppText>
        {isAdmin && <AppText bold color={colors.accent}>Church administrator</AppText>}
        {ledGroups.length > 0 && (
          <AppText bold color={colors.accent}>Leader of {ledGroups.map(name).join(', ')}</AppText>
        )}
        {profile?.status === 'pending' && <AppText color={colors.muted}>Waiting for approval by the church office</AppText>}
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
      <Card>
        {myGroups.length === 0 ? (
          <AppText>You’re not in any groups yet.</AppText>
        ) : (
          myGroups.map((g) => (
            <AppText key={g} bold style={{ marginVertical: 2 }}>
              • {name(g)}
              {hiddenGroup(g) ? <AppText variant="caption" color={colors.muted}>  (private group)</AppText> : null}
            </AppText>
          ))
        )}
        <AppText variant="caption" color={colors.muted} style={{ marginTop: 8 }}>
          To join or leave a group, ask the church office or the group’s leader.
        </AppText>
      </Card>

      {otherGroups.length > 0 && (
        <>
          <SectionTitle>Other groups & ministries</SectionTitle>
          {otherGroups.map((g) => (
            <Card key={g.id}>
              <AppText bold>{g.name}</AppText>
              {g.description ? <AppText color={colors.muted}>{g.description}</AppText> : null}
            </Card>
          ))}
          <AppText variant="caption" color={colors.muted}>
            Interested in one of these? Ask the church office or the group’s leader to add you.
          </AppText>
        </>
      )}

      {isLeader && !isAdmin && (
        <>
          <SectionTitle>Leader tools</SectionTitle>
          <MenuRow icon="megaphone-outline" label="Send to My Group" onPress={() => nav.navigate('Announce')} />
          <MenuRow icon="time-outline" label="My Scheduled Notifications" onPress={() => nav.navigate('Scheduled')} />
          <MenuRow icon="people-outline" label="My Group’s Members" onPress={() => nav.navigate('Members')} />
        </>
      )}

      {isAdmin && (
        <>
          <SectionTitle>Church admin</SectionTitle>
          <MenuRow icon="person-add-outline" label="Members & Approvals" onPress={() => nav.navigate('Members')} />
          <MenuRow icon="megaphone-outline" label="Send an Announcement" onPress={() => nav.navigate('Announce')} />
          <MenuRow icon="time-outline" label="Scheduled Notifications" onPress={() => nav.navigate('Scheduled')} />
          <MenuRow icon="people-outline" label="Groups" onPress={() => nav.navigate('Groups')} />
          <MenuRow icon="settings-outline" label="Calendar & Reminder Settings" onPress={() => nav.navigate('AdminHome')} />
        </>
      )}

      <SectionTitle>Help</SectionTitle>
      <BigButton
        variant="secondary"
        icon="call-outline"
        label="Call the Church Office"
        onPress={() => Linking.openURL(`tel:${CHURCH.officePhone.replace(/[^0-9+]/g, '')}`)}
      />
      <BigButton
        variant="danger"
        icon="log-out-outline"
        label="Sign Out"
        onPress={() =>
          Alert.alert('Sign out?', 'You can sign back in any time with your phone number.', [
            { text: 'Stay signed in', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => signOut(auth) },
          ])
        }
      />
    </Screen>
  );
}
