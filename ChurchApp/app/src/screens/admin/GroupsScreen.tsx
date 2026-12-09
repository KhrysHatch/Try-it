import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';

import { deleteDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Choice, Field, Screen, SectionTitle } from '../../components/ui';
import { useGroups } from '../../services/data';
import type { Group } from '../../types';

const slug = (s: string) => s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
type Visibility = Group['visibility'];

const VISIBILITY_OPTIONS = [
  { label: 'Visible to everyone', value: 'listed' as Visibility },
  { label: 'Hidden', value: 'unlisted' as Visibility },
];

function explain(v: Visibility) {
  return v === 'unlisted'
    ? 'Hidden: only its members, its leaders and admins know it exists — including its events, chat room and announcements.'
    : 'Visible: every member can see this group exists. Its private chat room stays private.';
}

/** Admins create and remove groups and choose who can see them. People are added from Members. */
export default function GroupsScreen() {
  const { items: groups } = useGroups();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [visibility, setVisibility] = useState<Visibility>('listed');

  async function create() {
    const id = slug(name);
    if (!id) return showAlert('Name needed', 'Give the group a name, like “Music Ministry”.');
    if (groups.some((g) => g.id === id)) return showAlert('Already exists', 'There is already a group with that name.');
    await setDoc(doc(db, 'groups', id), { name: name.trim(), description: description.trim(), visibility });
    setName('');
    setDescription('');
    setVisibility('listed');
  }

  function changeVisibility(g: Group, v: Visibility) {
    if (v === (g.visibility ?? 'listed')) return;
    showAlert(v === 'unlisted' ? `Hide ${g.name}?` : `Make ${g.name} visible?`, explain(v), [
      { text: 'Cancel', style: 'cancel' },
      { text: v === 'unlisted' ? 'Hide it' : 'Make visible', onPress: () => updateDoc(doc(db, 'groups', g.id), { visibility: v }) },
    ]);
  }

  return (
    <Screen>
      <AppText color={colors.muted}>
        Only admins and group leaders put people in groups (from Members). Members can’t add themselves.
      </AppText>

      <SectionTitle>Groups</SectionTitle>
      {groups.map((g) => (
        <Card key={g.id}>
          <AppText bold>
            {g.visibility === 'unlisted' ? '🔒 ' : ''}
            {g.name}
          </AppText>
          {g.description ? <AppText color={colors.muted}>{g.description}</AppText> : null}
          <AppText bold style={{ marginTop: 10 }}>Who can see this group</AppText>
          <Choice options={VISIBILITY_OPTIONS} value={g.visibility ?? 'listed'} onChange={(v) => changeVisibility(g, v)} />
          <AppText variant="caption" color={colors.muted}>
            {explain(g.visibility ?? 'listed')} In Google Calendar, write “Groups: {g.name}” in an event’s description to send it to this group.
          </AppText>
          <BigButton
            variant="secondary"
            label="Delete group"
            onPress={() =>
              showAlert(`Delete ${g.name}?`, 'People stay in the app; the group just goes away.', [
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
      <AppText bold>Who can see this group</AppText>
      <Choice options={VISIBILITY_OPTIONS} value={visibility} onChange={setVisibility} />
      <AppText variant="caption" color={colors.muted} style={{ marginBottom: 10 }}>
        {explain(visibility)}
      </AppText>
      <BigButton icon="add-circle-outline" label="Create Group" onPress={create} />
    </Screen>
  );
}
