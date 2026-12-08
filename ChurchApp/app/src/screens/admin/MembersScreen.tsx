import React, { useState } from 'react';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { orderBy } from 'firebase/firestore';
import { Field, MenuRow, Screen } from '../../components/ui';
import { useCollection } from '../../services/data';
import type { RootStackParamList } from '../../navigation';
import type { UserProfile } from '../../types';

type Props = NativeStackScreenProps<RootStackParamList, 'Members'>;

export default function MembersScreen({ navigation }: Props) {
  const { items } = useCollection<UserProfile & { id: string }>('users', [orderBy('displayName')]);
  const [search, setSearch] = useState('');
  const q = search.toLowerCase();
  const list = items.filter((u) => !q || u.displayName?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q));
  return (
    <Screen>
      <Field label="Search by name or email" value={search} onChangeText={setSearch} autoCapitalize="none" />
      {list.map((u) => (
        <MenuRow
          key={u.id}
          icon={u.role === 'admin' ? 'shield-checkmark-outline' : 'person-outline'}
          label={u.displayName}
          detail={u.email}
          onPress={() => navigation.navigate('MemberDetail', { uid: u.id })}
        />
      ))}
    </Screen>
  );
}
