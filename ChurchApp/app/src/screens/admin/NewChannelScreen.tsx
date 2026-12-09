import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';

import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { BigButton, Choice, Field, Screen, SectionTitle } from '../../components/ui';
import type { RootStackParamList } from '../../navigation';
import AudiencePicker from './AudiencePicker';
import { useGroups } from '../../services/data';

type Props = NativeStackScreenProps<RootStackParamList, 'NewChannel'>;

export default function NewChannelScreen({ navigation }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groups, setGroups] = useState<string[] | null>(null);
  const { items: allGroups } = useGroups();
  const [postPolicy, setPostPolicy] = useState<'everyone' | 'leaders'>('everyone');

  async function create() {
    if (!name.trim()) return showAlert('Name needed', 'e.g. “Prayer Requests” or “Fellowship & Fun”.');
    if (groups !== null && groups.length === 0) return showAlert('Who can join?', 'Pick at least one group.');
    await addDoc(collection(db, 'channels'), {
      name: name.trim(),
      description: description.trim(),
      groups: groups ?? [],
      postPolicy,
      // Rooms of hidden groups are hidden too (the server double-checks this).
      hidden: (groups ?? []).some((id) => allGroups.find((g) => g.id === id)?.visibility === 'unlisted'),
      createdAt: serverTimestamp(),
    });
    navigation.goBack();
  }

  return (
    <Screen>
      <Field label="Chat room name" value={name} onChangeText={setName} placeholder="e.g. Prayer Requests" />
      <Field label="What is it for?" value={description} onChangeText={setDescription} placeholder="A short description" />
      <SectionTitle>Who can see it</SectionTitle>
      <AudiencePicker groups={groups} onChange={setGroups} everyoneLabel="All members" />
      <SectionTitle>Who can post</SectionTitle>
      <Choice
        options={[
          { label: 'Everyone who can see it', value: 'everyone' as const },
          { label: 'Only leaders & admins', value: 'leaders' as const },
        ]}
        value={postPolicy}
        onChange={setPostPolicy}
      />
      <BigButton icon="add-circle-outline" label="Create Chat Room" onPress={create} />
    </Screen>
  );
}
