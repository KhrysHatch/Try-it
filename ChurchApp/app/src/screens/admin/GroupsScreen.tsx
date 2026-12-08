import React, { useState } from 'react';
import { Alert } from 'react-native';
import { deleteDoc, doc, setDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Field, Screen, SectionTitle } from '../../components/ui';
import { useGroups } from '../../services/data';

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Admins create and remove groups. People are added to groups from Members. */
export default function GroupsScreen() {
  const { items: groups } = useGroups();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');

  async function create() {
    const id = slug(name);
    if (!id) return Alert.alert('Name needed', 'Give the group a name, like “Music Ministry”.');
    if (groups.some((g) => g.id === id)) return Alert.alert('Already exists', 'There is already a group with that name.');
    await setDoc(doc(db, 'groups', id), { name: name.trim(), description: description.trim() });
    setName('');
    setDescription('');
  }

  return (
    <Screen>
      <AppText color={colors.muted}>
        Only admins and group leaders put people in groups (from Members). Members can’t add themselves.
      </AppText>

      <SectionTitle>Groups</SectionTitle>
      {groups.map((g) => (
        <Card key={g.id}>
          <AppText bold>{g.name}</AppText>
          {g.description ? <AppText color={colors.muted}>{g.description}</AppText> : null}
          <AppText variant="caption" color={colors.muted}>
            In Google Calendar, write “Groups: {g.name}” in an event’s description to send it to this group.
          </AppText>
          <BigButton
            variant="secondary"
            label="Delete group"
            onPress={() =>
              Alert.alert(`Delete ${g.name}?`, 'People stay in the app; the group just goes away.', [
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
      <BigButton icon="add-circle-outline" label="Create Group" onPress={create} />
    </Screen>
  );
}
