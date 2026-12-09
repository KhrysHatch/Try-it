import { showAlert } from '../../services/dialog';
import React from 'react';

import { arrayRemove, arrayUnion, doc, updateDoc } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, Card, Choice, Loading, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { useAuth } from '../../services/auth';
import { useDoc, useGroups } from '../../services/data';
import type { RootStackParamList } from '../../navigation';
import type { PrivateInfo, Status, UserProfile } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'MemberDetail'>;

/**
 * Admins: approve/turn off, make admin, put in groups, make group leader, see contact info.
 * Leaders: put active members in (or take them out of) the groups they lead. Nothing else.
 */
export default function MemberDetailScreen({ route }: Props) {
  const { uid } = route.params;
  const { user, isAdmin, ledGroups } = useAuth();
  const member = useDoc<UserProfile>(`users/${uid}`);
  const contact = useDoc<PrivateInfo>(isAdmin ? `users/${uid}/private/info` : null);
  const { items: allGroups } = useGroups();
  if (!member) return <Loading />;

  const ref = doc(db, 'users', uid);
  const isSelf = uid === user?.uid;
  const status: Status = member.status ?? 'pending';
  const groups = isAdmin ? allGroups : allGroups.filter((g) => ledGroups.includes(g.id));
  const inGroup = (id: string) => member.groups?.includes(id) ?? false;
  const leads = (id: string) => member.leaderOf?.includes(id) ?? false;

  function confirm(title: string, body: string, action: () => Promise<void>) {
    showAlert(title, body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes', onPress: () => action().catch((e) => showAlert('Not allowed', e?.message ?? '')) },
    ]);
  }

  return (
    <Screen>
      <Card>
        <AppText variant="heading">{member.displayName || '(No name yet)'}</AppText>
        {isAdmin && (
          <>
            {contact?.phoneNumber && <AppText>📱 {contact.phoneNumber}</AppText>}
            {contact?.email && <AppText>✉️ {contact.email}</AppText>}
            <AppText variant="caption" color={colors.muted}>
              {contact?.pushTokens?.length ? 'Notifications are on' : 'Has not turned on notifications'}
            </AppText>
          </>
        )}
      </Card>

      {isAdmin && (
        <>
          <SectionTitle>Account</SectionTitle>
          {isSelf ? (
            <AppText color={colors.muted}>You can’t change your own account status or role.</AppText>
          ) : (
            <Choice
              options={[
                { label: 'Waiting', value: 'pending' as Status },
                { label: 'Approved', value: 'active' as Status },
                { label: 'Turned off', value: 'suspended' as Status },
              ]}
              value={status}
              onChange={(s) =>
                confirm(
                  s === 'active' ? 'Approve this person?' : s === 'suspended' ? 'Turn off this account?' : 'Move back to waiting?',
                  member.displayName,
                  () => updateDoc(ref, { status: s }),
                )
              }
            />
          )}
        </>
      )}

      {status !== 'active' && !isAdmin ? (
        <AppText color={colors.muted}>This person hasn’t been approved yet.</AppText>
      ) : (
        <>
          <SectionTitle>Groups</SectionTitle>
          {groups.map((g) => (
            <Card key={g.id}>
              <AppText bold>{g.name}</AppText>
              <ToggleRow
                label="Member of this group"
                value={inGroup(g.id)}
                onChange={(on) =>
                  updateDoc(ref, { groups: on ? arrayUnion(g.id) : arrayRemove(g.id) }).catch((e) =>
                    showAlert('Not allowed', e?.message ?? ''),
                  )
                }
              />
              {isAdmin && (
                <ToggleRow
                  label="Leader of this group"
                  detail="Can add members, message the group and moderate its chat."
                  value={leads(g.id)}
                  onChange={(on) =>
                    confirm(
                      on ? `Make ${member.displayName} a leader of ${g.name}?` : `Remove as leader of ${g.name}?`,
                      '',
                      () => updateDoc(ref, { leaderOf: on ? arrayUnion(g.id) : arrayRemove(g.id) }),
                    )
                  }
                />
              )}
            </Card>
          ))}
        </>
      )}

      {isAdmin && !isSelf && (
        <>
          <SectionTitle>Church role</SectionTitle>
          <ToggleRow
            label="Church administrator"
            detail="Full control: approve people, manage groups and rooms, announce to everyone."
            value={member.role === 'admin'}
            onChange={(on) =>
              confirm(on ? 'Make this person an admin?' : 'Remove admin rights?', member.displayName, () =>
                updateDoc(ref, { role: on ? 'admin' : 'member' }),
              )
            }
          />
        </>
      )}
    </Screen>
  );
}
