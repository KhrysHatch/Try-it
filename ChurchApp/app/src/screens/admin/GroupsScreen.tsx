import React, { useState } from 'react';
import { Alert } from 'react-native';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Field, MenuRow, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { useGroups } from '../../services/data';
import type { RootStackParamList } from '../../navigation';

type Props = NativeStackScreenProps<RootStackParamList, 'Groups'>;

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

export default function GroupsScreen({ navigation }: Props) {
  const { items: groups } = useGroups();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selfJoin, setSelfJoin] = useState(true);

  async function create() {
    const id = slug(name);
    if (!id) return Alert.alert('Name needed', 'Give the group a name, like “Music Ministry”.');
    await setDoc(doc(db, 'groups', id), { name: name.trim(), description: description.trim(), selfJoin });
    setName('');
    setDescription('');
  }

  return (
    <Screen>
      <MenuRow icon="person-outline" label="Members" detail="Put people in groups, make admins" onPress={() => navigation.navigate('Members')} />

      <SectionTitle>Groups</SectionTitle>
      {groups.map((g) => (
        <Card key={g.id}>
          <AppText bold>{g.name}</AppText>
          {g.description ? <AppText color={colors.muted}>{g.description}</AppText> : null}
          <AppText variant="caption" color={colors.muted}>
            {g.selfJoin ? 'Anyone can join' : 'Admins add members'} · tag in Google Calendar as “Groups: {g.name}”
          </AppText>
          <ToggleRow
            label="Members can join themselves"
            value={g.selfJoin}
            onChange={(v) => setDoc(doc(db, 'groups', g.id), { selfJoin: v }, { merge: true })}
          />
          <BigButton
            variant="secondary"
            label="Delete group"
            onPress={() =>
              Alert.alert(`Delete ${g.name}?`, 'Members stay in the app; they just leave this group.', [
                { text: 'Keep it', style: 'cancel' },
                { text: 'Delete', style: 'destructive', onPress: () => deleteDoc(doc(db, 'groups', g.id)) },
              ])
            }
          />
        </Card>
      ))}

      <SectionTitle>New group</SectionTitle>
      <Field label="Name" value={name} onChangeText={setName} placeholder="e.g. Deacons" />
      <Field label="Description (optional)" value={description} onChangeText={setDescription} />
      <ToggleRow
        label="Members can join themselves"
        detail="Turn off for groups like Deacons, where the office decides who is in."
        value={selfJoin}
        onChange={setSelfJoin}
      />
      <BigButton icon="add-circle-outline" label="Create Group" onPress={create} />
    </Screen>
  );
}
