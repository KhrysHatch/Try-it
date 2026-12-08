import React, { useState } from 'react';
import { Alert } from 'react-native';
import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { BigButton, Field, Screen, SectionTitle } from '../../components/ui';
import type { RootStackParamList } from '../../navigation';
import AudiencePicker from './AudiencePicker';

type Props = NativeStackScreenProps<RootStackParamList, 'NewChannel'>;

export default function NewChannelScreen({ navigation }: Props) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [groups, setGroups] = useState<string[] | null>(null);

  async function create() {
    if (!name.trim()) return Alert.alert('Name needed', 'e.g. “Prayer Requests” or “Fellowship & Fun”.');
    if (groups !== null && groups.length === 0) return Alert.alert('Who can join?', 'Pick at least one group.');
    await addDoc(collection(db, 'channels'), {
      name: name.trim(),
      description: description.trim(),
      groups: groups ?? [],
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
      <BigButton icon="add-circle-outline" label="Create Chat Room" onPress={create} />
    </Screen>
  );
}
