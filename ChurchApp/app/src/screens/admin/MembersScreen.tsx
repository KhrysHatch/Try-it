import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';
import { View } from 'react-native';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { doc, orderBy, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Choice, EmptyState, Field, MenuRow, Screen } from '../../components/ui';
import { useAuth } from '../../services/auth';
import { useCollection, useGroups } from '../../services/data';
import type { RootStackParamList } from '../../navigation';
import type { Status, UserProfile } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'Members'>;
type Row = UserProfile & { id: string };

export default function MembersScreen({ navigation }: Props) {
  const { isAdmin, ledGroups } = useAuth();
  const { items } = useCollection<Row>('users', [orderBy('displayName')]);
  const { items: groups } = useGroups();
  const [tab, setTab] = useState<Status>(isAdmin ? 'pending' : 'active');
  const [search, setSearch] = useState('');
  // Only name groups this viewer may see (a leader doesn't learn about hidden groups they're not in).
  const name = (id: string) => groups.find((g) => g.id === id)?.name;
  const names = (ids: string[] = []) => ids.map(name).filter(Boolean).join(', ');

  const status = (u: Row) => u.status ?? 'pending';
  const waiting = items.filter((u) => status(u) === 'pending');
  const q = search.toLowerCase();
  const list = items.filter((u) => status(u) === tab && (!q || u.displayName?.toLowerCase().includes(q)));

  function approve(u: Row, ok: boolean) {
    showAlert(
      ok ? `Approve ${u.displayName || 'this person'}?` : `Decline ${u.displayName || 'this person'}?`,
      ok ? 'They will be able to see chat rooms and post.' : 'Their account will be turned off. You can change this later.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: ok ? 'Approve' : 'Decline', style: ok ? 'default' : 'destructive', onPress: () => updateDoc(doc(db, 'users', u.id), { status: ok ? 'active' : 'suspended' }) },
      ],
    );
  }

  return (
    <Screen>
      {isAdmin ? (
        <Choice
          options={[
            { label: `Waiting (${waiting.length})`, value: 'pending' as Status },
            { label: 'Members', value: 'active' as Status },
            { label: 'Turned off', value: 'suspended' as Status },
          ]}
          value={tab}
          onChange={setTab}
        />
      ) : (
        <AppText color={colors.muted} style={{ marginBottom: 12 }}>
          Tap a person to add them to or remove them from {names(ledGroups)}.
        </AppText>
      )}
      <Field label="Search by name" value={search} onChangeText={setSearch} />

      {list.length === 0 && <EmptyState text={tab === 'pending' ? 'Nobody is waiting. 🎉' : 'No one here.'} />}

      {list.map((u) =>
        tab === 'pending' ? (
          <Card key={u.id}>
            <AppText bold>{u.displayName || '(No name yet)'}</AppText>
            <AppText variant="caption" color={colors.muted}>Tap “Details” to see their phone or email.</AppText>
            <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
              <BigButton label="Approve" icon="checkmark" onPress={() => approve(u, true)} style={{ flex: 1 }} />
              <BigButton variant="secondary" label="Decline" onPress={() => approve(u, false)} style={{ flex: 1 }} />
            </View>
            <BigButton variant="secondary" label="Details" onPress={() => navigation.navigate('MemberDetail', { uid: u.id })} />
          </Card>
        ) : (
          <MenuRow
            key={u.id}
            icon={u.role === 'admin' ? 'shield-checkmark-outline' : u.leaderOf?.length ? 'star-outline' : 'person-outline'}
            label={u.displayName || '(No name yet)'}
            detail={[
              u.role === 'admin' ? 'Admin' : '',
              names(u.leaderOf) ? `Leads ${names(u.leaderOf)}` : '',
              names(u.groups) || (isAdmin ? 'No groups' : ''),
            ]
              .filter(Boolean)
              .join(' · ')}
            onPress={() => navigation.navigate('MemberDetail', { uid: u.id })}
          />
        ),
      )}
    </Screen>
  );
}
