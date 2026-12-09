import { showAlert } from '../../services/dialog';
import React, { useState } from 'react';
import { View } from 'react-native';
import { doc, orderBy, updateDoc, where } from 'firebase/firestore';
import { db } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Choice, EmptyState, Screen } from '../../components/ui';
import { useCollection, useGroups } from '../../services/data';
import { useAuth } from '../../services/auth';
import { formatDateTime } from '../../services/format';
import type { ScheduledNotification } from '../../types';

export default function ScheduledScreen() {
  const [tab, setTab] = useState<'scheduled' | 'sent'>('scheduled');
  const { user, isAdmin } = useAuth();
  const { items: groups } = useGroups();
  // Admins see everything; leaders see what they created.
  const mineOnly = isAdmin ? [] : [where('createdBy', '==', user?.uid ?? '')];
  const { items } = useCollection<ScheduledNotification>(
    'notifications',
    tab === 'scheduled'
      ? [...mineOnly, where('status', '==', 'scheduled'), orderBy('sendAt')]
      : [...mineOnly, where('status', '==', 'sent'), orderBy('sendAt', 'desc')],
    [tab, isAdmin],
  );
  // Personal reminders are private to each member; hide them here.
  const list = items.filter((n) => n.audience.type !== 'users').slice(0, 100);

  const audience = (n: ScheduledNotification) =>
    n.audience.type === 'all'
      ? 'Everyone'
      : (n.audience.groups ?? []).map((g) => groups.find((x) => x.id === g)?.name ?? g).join(', ');

  return (
    <Screen>
      <Choice
        options={[
          { label: 'Coming up', value: 'scheduled' },
          { label: 'Already sent', value: 'sent' },
        ]}
        value={tab}
        onChange={setTab}
      />
      {list.length === 0 && <EmptyState text="Nothing here." />}
      {list.map((n) => (
        <Card key={n.id}>
          <AppText variant="caption" bold color={colors.accent}>
            {n.kind === 'announcement' ? 'ANNOUNCEMENT' : n.auto ? 'AUTOMATIC REMINDER' : 'REMINDER'}
            {n.repeat !== 'none' ? ` · repeats ${n.repeat}` : ''}
          </AppText>
          <AppText bold>{n.title}</AppText>
          <AppText>{n.body}</AppText>
          {n.attachments?.length ? <AppText color={colors.muted}>📷 {n.attachments.length} photo{n.attachments.length > 1 ? 's' : ''}</AppText> : null}
          <AppText variant="caption" color={colors.muted}>
            To {audience(n)} · {formatDateTime((n.sentAt ?? n.sendAt).toDate())}
            {n.recipientCount != null ? ` · ${n.recipientCount} phones` : ''}
          </AppText>
          {tab === 'scheduled' && (
            <View style={{ marginTop: 8 }}>
              <BigButton
                variant="secondary"
                label="Cancel this"
                onPress={() =>
                  showAlert('Cancel this notification?', n.title, [
                    { text: 'Keep it', style: 'cancel' },
                    { text: 'Cancel it', style: 'destructive', onPress: () => updateDoc(doc(db, 'notifications', n.id), { status: 'cancelled' }) },
                  ])
                }
              />
            </View>
          )}
        </Card>
      ))}
    </Screen>
  );
}
