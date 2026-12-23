import { showAlert } from '../services/dialog';
import React from 'react';
import { Linking, Platform, View } from 'react-native';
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
import { useMyRequests, usePendingRequests } from '../services/joinRequests';
import JoinButton from './JoinButton';
import PreviewSetup from './admin/PreviewSetup';
import WebPushCard from '../components/WebPushCard';
import { isInstalled } from '../services/webPush';
import type { RootStackParamList } from '../navigation';

export default function SettingsScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { user, profile, isAdmin, isLeader, ledGroups, canPreview, preview } = useAuth();
  const myRequests = useMyRequests();
  const { items: pendingRequests } = usePendingRequests();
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
      <WebPushCard />
      {Platform.OS === 'web' && !isInstalled() && (
        <MenuRow icon="phone-portrait-outline" label="Add St. Luke to Your Phone" detail="Open it like an app, with its own icon" onPress={() => nav.navigate('InstallHelp')} />
      )}
      <ToggleRow
        label="Event reminders"
        detail="Announcements from the church always come through."
        value={profile?.remindersEnabled ?? true}
        onChange={(v) => user && updateDoc(doc(db, 'users', user.uid), { remindersEnabled: v })}
      />

      <SectionTitle>My groups & ministries</SectionTitle>
      <View>
        {myGroups.length === 0 ? (
          <Card>
            <AppText>You’re not in any groups yet.</AppText>
          </Card>
        ) : (
          myGroups.map((g) => (
            <MenuRow
              key={g}
              icon={hiddenGroup(g) ? 'lock-closed-outline' : 'people-outline'}
              label={name(g)}
              detail={hiddenGroup(g) ? 'Private group · chat, events & announcements' : 'Chat, events & announcements'}
              onPress={() => nav.navigate('Group', { groupId: g })}
            />
          ))
        )}
        {myGroups.length > 0 && (
          <AppText variant="caption" color={colors.muted} style={{ marginTop: 8 }}>
            To leave a group, ask the church office or the group’s leader.
          </AppText>
        )}
      </View>

      {otherGroups.length > 0 && (
        <>
          <SectionTitle>Other groups & ministries</SectionTitle>
          {otherGroups.map((g) => (
            <Card key={g.id}>
              <AppText bold>{g.name}</AppText>
              {g.description ? <AppText color={colors.muted}>{g.description}</AppText> : null}
              <JoinButton group={g} request={myRequests[g.id]} />
            </Card>
          ))}
        </>
      )}

      {isLeader && !isAdmin && (
        <>
          <SectionTitle>Leader tools</SectionTitle>
          <MenuRow
            icon="hand-right-outline"
            label={`Join Requests${pendingRequests.length ? ` (${pendingRequests.length})` : ''}`}
            onPress={() => nav.navigate('JoinRequests')}
          />
          <MenuRow icon="megaphone-outline" label="Send to My Group" onPress={() => nav.navigate('Announce')} />
          <MenuRow icon="time-outline" label="My Scheduled Notifications" onPress={() => nav.navigate('Scheduled')} />
          <MenuRow icon="people-outline" label="My Group’s Members" onPress={() => nav.navigate('Members')} />
        </>
      )}

      {isAdmin && (
        <>
          <SectionTitle>Church admin</SectionTitle>
          <MenuRow icon="person-add-outline" label="Members & Approvals" onPress={() => nav.navigate('Members')} />
          <MenuRow
            icon="hand-right-outline"
            label={`Join Requests${pendingRequests.length ? ` (${pendingRequests.length})` : ''}`}
            onPress={() => nav.navigate('JoinRequests')}
          />
          <MenuRow icon="megaphone-outline" label="Send an Announcement" onPress={() => nav.navigate('Announce')} />
          <MenuRow icon="time-outline" label="Scheduled Notifications" onPress={() => nav.navigate('Scheduled')} />
          <MenuRow icon="people-outline" label="Groups" onPress={() => nav.navigate('Groups')} />
          <MenuRow icon="settings-outline" label="Calendar & Reminder Settings" onPress={() => nav.navigate('AdminHome')} />
        </>
      )}

      {canPreview && !preview && (
        <>
          <SectionTitle>Preview as a member</SectionTitle>
          <PreviewSetup />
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
          showAlert('Sign out?', 'You can sign back in any time with your phone number.', [
            { text: 'Stay signed in', style: 'cancel' },
            { text: 'Sign out', style: 'destructive', onPress: () => signOut(auth) },
          ])
        }
      />
    </Screen>
  );
}
