import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';

import { addDoc, collection, Timestamp } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Choice, Field, Screen, SectionTitle } from '../../components/ui';
import { useAuth } from '../../services/auth';
import { useGroups } from '../../services/data';
import { formatDateTime } from '../../services/format';
import type { RootStackParamList } from '../../navigation';
import type { Repeat } from '../../types';
import AudiencePicker from './AudiencePicker';
import DateTimeField from './DateTimeField';

type Props = NativeStackScreenProps<RootStackParamList, 'Announce'>;

export default function AnnounceScreen({ navigation }: Props) {
  const { user, isAdmin, ledGroups } = useAuth();
  const { items: allGroups } = useGroups();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  // Leaders can only send to groups they lead, so they start in group mode.
  const [groups, setGroups] = useState<string[] | null>(isAdmin ? null : ledGroups.length === 1 ? [...ledGroups] : []);
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [sendAt, setSendAt] = useState(() => new Date(Date.now() + 3600000));
  const [repeat, setRepeat] = useState<Repeat>('none');
  const [busy, setBusy] = useState(false);

  const audienceText =
    groups === null ? 'everyone' : groups.map((g) => allGroups.find((x) => x.id === g)?.name ?? g).join(', ');

  function confirm() {
    if (!title.trim() || !body.trim()) return showAlert('Missing words', 'Please add a title and a message.');
    if (groups !== null && groups.length === 0) return showAlert('Who is it for?', 'Pick at least one group.');
    if (when === 'later' && sendAt.getTime() < Date.now()) return showAlert('That time has passed', 'Pick a time in the future.');
    const whenText = when === 'now' ? 'right now' : formatDateTime(sendAt);
    showAlert('Send this announcement?', `To ${audienceText}, ${whenText}.`, [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Send', onPress: send },
    ]);
  }

  async function send() {
    setBusy(true);
    try {
      await addDoc(collection(db, 'notifications'), {
        kind: 'announcement',
        title: title.trim(),
        body: body.trim(),
        audience: groups === null ? { type: 'all' } : { type: 'groups', groups },
        // "Now" is picked up by the server within about a minute.
        sendAt: Timestamp.fromDate(when === 'now' ? new Date() : sendAt),
        status: 'scheduled',
        repeat: when === 'now' ? 'none' : repeat,
        createdBy: user!.uid,
      });
      showAlert(when === 'now' ? 'Sending now' : 'Scheduled', 'Your announcement is on its way.');
      navigation.goBack();
    } catch (e: any) {
      showAlert('Could not send', e?.message ?? '');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Screen>
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Choir rehearsal moved" maxLength={65} />
      <Field label="Message" value={body} onChangeText={setBody} multiline placeholder="What would you like to say?" maxLength={1000} />

      <SectionTitle>Send to</SectionTitle>
      <AudiencePicker groups={groups} onChange={setGroups} everyoneLabel="Whole church" limitTo={isAdmin ? undefined : ledGroups} />

      <SectionTitle>When</SectionTitle>
      <Choice
        options={[
          { label: 'Right now', value: 'now' },
          { label: 'Schedule for later', value: 'later' },
        ]}
        value={when}
        onChange={setWhen}
      />
      {when === 'later' && (
        <>
          <DateTimeField value={sendAt} onChange={setSendAt} />
          <AppText bold>Repeat</AppText>
          <Choice
            options={[
              { label: 'Just once', value: 'none' },
              { label: 'Every day', value: 'daily' },
              { label: 'Every week', value: 'weekly' },
              { label: 'Every month', value: 'monthly' },
            ]}
            value={repeat}
            onChange={setRepeat}
          />
        </>
      )}

      <AppText color={colors.muted} style={{ marginVertical: 10 }}>
        This will appear as a phone notification and on everyone’s Home screen.
      </AppText>
      <BigButton icon="send-outline" label={when === 'now' ? 'Send Announcement' : 'Schedule Announcement'} onPress={confirm} loading={busy} />
    </Screen>
  );
}
