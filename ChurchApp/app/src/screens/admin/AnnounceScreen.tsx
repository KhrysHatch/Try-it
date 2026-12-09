import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';

import { collection, doc, setDoc, Timestamp } from 'firebase/firestore';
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
import PendingFiles from '../../components/PendingFiles';
import { pickPhotos, PendingFile, uploadAttachments } from '../../services/media';

const MAX_PHOTOS = 4;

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
  const [photos, setPhotos] = useState<PendingFile[]>([]);
  const [progress, setProgress] = useState<number | null>(null);

  async function addPhotos() {
    try {
      const picked = await pickPhotos();
      setPhotos((p) => [...p, ...picked].slice(0, MAX_PHOTOS));
    } catch (e: any) {
      showAlert('Could not open that photo', e?.message ?? '');
    }
  }

  const audienceText =
    groups === null ? 'everyone' : groups.map((g) => allGroups.find((x) => x.id === g)?.name ?? g).join(', ');

  function confirm() {
    if (!title.trim() || !body.trim()) return showAlert('Missing words', 'Please add a title and a message.');
    if (groups !== null && groups.length === 0) return showAlert('Who is it for?', 'Pick at least one group.');
    if (when === 'later' && sendAt.getTime() < Date.now()) return showAlert('That time has passed', 'Pick a time in the future.');
    const whenText = when === 'now' ? 'right now' : formatDateTime(sendAt);
    const photoText = photos.length ? ` With ${photos.length} photo${photos.length > 1 ? 's' : ''}.` : '';
    showAlert('Send this announcement?', `To ${audienceText}, ${whenText}.${photoText}`, [
      { text: 'Not yet', style: 'cancel' },
      { text: 'Send', onPress: send },
    ]);
  }

  async function send() {
    setBusy(true);
    try {
      // Pick the id first so the photos can be stored under it.
      const ref = doc(collection(db, 'notifications'));
      let attachments;
      if (photos.length) {
        setProgress(0);
        attachments = await uploadAttachments(`announcements/${ref.id}`, photos, setProgress);
      }
      await setDoc(ref, {
        kind: 'announcement',
        title: title.trim(),
        body: body.trim(),
        audience: groups === null ? { type: 'all' } : { type: 'groups', groups },
        // "Now" is picked up by the server within about a minute.
        sendAt: Timestamp.fromDate(when === 'now' ? new Date() : sendAt),
        status: 'scheduled',
        repeat: when === 'now' ? 'none' : repeat,
        createdBy: user!.uid,
        ...(attachments ? { attachments, mediaId: ref.id } : {}),
      });
      showAlert(when === 'now' ? 'Sending now' : 'Scheduled', 'Your announcement is on its way.');
      navigation.goBack();
    } catch (e: any) {
      showAlert('Could not send', e?.message ?? '');
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  return (
    <Screen>
      <Field label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Choir rehearsal moved" maxLength={65} />
      <Field label="Message" value={body} onChangeText={setBody} multiline placeholder="What would you like to say?" maxLength={1000} />

      {(isAdmin || ledGroups.length > 0) && (
        <>
          <SectionTitle>Photos (optional)</SectionTitle>
          <PendingFiles files={photos} onChange={setPhotos} />
          {photos.length < MAX_PHOTOS && (
            <BigButton
              variant="secondary"
              icon="image-outline"
              label={photos.length ? 'Add Another Photo' : 'Add a Photo'}
              onPress={addPhotos}
              disabled={busy}
            />
          )}
          {photos.length > 0 && (
            <AppText variant="caption" color={colors.muted}>
              The first photo also shows in the phone notification on most Android phones.
            </AppText>
          )}
        </>
      )}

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
      {progress !== null && (
        <AppText bold color={colors.primary} style={{ marginBottom: 6 }}>
          Uploading photos… {Math.round(progress * 100)}%
        </AppText>
      )}
      <BigButton icon="send-outline" label={when === 'now' ? 'Send Announcement' : 'Schedule Announcement'} onPress={confirm} loading={busy} />
    </Screen>
  );
}
