import React from 'react';
import { Alert } from 'react-native';
import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, Card, Loading, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { useAuth } from '../../services/auth';
import { useDoc, useGroups } from '../../services/data';
import type { RootStackParamList } from '../../navigation';
import type { UserProfile } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'MemberDetail'>;

export default function MemberDetailScreen({ route }: Props) {
  const { uid } = route.params;
  const { user } = useAuth();
  const member = useDoc<UserProfile>(`users/${uid}`);
  const { items: groups } = useGroups();
  if (!member) return <Loading />;
  const ref = doc(db, 'users', uid);

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{member.displayName}</AppText>
        <AppText color={colors.muted}>{member.email}</AppText>
        <AppText variant="caption" color={colors.muted}>
          {member.pushTokens?.length ? `Notifications on (${member.pushTokens.length} device)` : 'Has not turned on notifications'}
        </AppText>
      </Card>

      <SectionTitle>Groups</SectionTitle>
      {groups.map((g) => (
        <ToggleRow
          key={g.id}
          label={g.name}
          value={member.groups?.includes(g.id) ?? false}
          onChange={(on) => updateDoc(ref, { groups: on ? arrayUnion(g.id) : arrayRemove(g.id) })}
        />
      ))}

      <SectionTitle>Permissions</SectionTitle>
      <ToggleRow
        label="Church administrator"
        detail="Can send announcements, manage groups, chat rooms and reminders."
        value={member.role === 'admin'}
        disabled={uid === user?.uid}
        onChange={(on) =>
          Alert.alert(on ? 'Make this person an admin?' : 'Remove admin rights?', member.displayName, [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Yes', onPress: () => updateDoc(ref, { role: on ? 'admin' : 'member' }) },
          ])
        }
      />
    </Screen>
  );
}
