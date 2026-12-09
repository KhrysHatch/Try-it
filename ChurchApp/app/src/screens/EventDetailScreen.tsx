import { showAlert } from '../services/dialog';
import React, { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { addDoc, collection, doc, orderBy, Timestamp, updateDoc, where } from 'firebase/firestore';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../firebase';
import { colors } from '../theme';
import { AppText, BigButton, Card, Choice, Loading, Screen, SectionTitle } from '../components/ui';
import { useAuth } from '../services/auth';
import { useCollection, useDoc, useGroups } from '../services/data';
import { formatDateTime, formatEventWhen, humanizeMinutes, REMINDER_OPTIONS } from '../services/format';
import type { RootStackParamList } from '../navigation';
import type { ChurchEvent, ScheduledNotification } from '../types';

type Props = NativeStackScreenProps<RootStackParamList, 'EventDetail'>;

export default function EventDetailScreen({ route }: Props) {
  const { eventId } = route.params;
  const { user, isAdmin, ledGroups } = useAuth();
  const data = useDoc<Omit<ChurchEvent, 'id'>>(`events/${eventId}`);
  const { items: groups } = useGroups();

  // Your own reminders for this event.
  const { items: mine } = useCollection<ScheduledNotification>(
    user ? 'notifications' : null,
    [where('eventId', '==', eventId), where('createdBy', '==', user?.uid ?? ''), where('status', '==', 'scheduled')],
    [eventId, user?.uid],
  );
  // Reminders going to everyone who is invited (admins only can see/edit these).
  const { items: allReminders } = useCollection<ScheduledNotification>(
    isAdmin ? 'notifications' : null,
    [where('eventId', '==', eventId), orderBy('sendAt')],
    [eventId, isAdmin],
  );
  const personal = mine.filter((n) => n.audience.type === 'users');
  // Admins see every group reminder; a leader sees the ones they created.
  const groupReminders = (isAdmin ? allReminders : mine).filter(
    (n) => n.audience.type !== 'users' && n.status === 'scheduled',
  );

  const [minutes, setMinutes] = useState(60);
  const [adminMinutes, setAdminMinutes] = useState(1440);
  const [saving, setSaving] = useState(false);

  if (!data) return <Loading />;
  const event: ChurchEvent = { id: eventId, ...data };
  const start = event.start.toMillis();
  // Unknown = a hidden group this member isn't in: don't name it.
  const groupNames = (ids: string[]) => ids.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean).join(', ');

  async function addReminder(forEveryone: boolean) {
    if (!user) return;
    const m = forEveryone ? adminMinutes : minutes;
    const sendAt = start - m * 60000;
    if (sendAt < Date.now()) {
      showAlert('Too late for that one', 'That reminder time has already passed. Try a shorter reminder.');
      return;
    }
    setSaving(true);
    try {
      await addDoc(collection(db, 'notifications'), {
        kind: 'reminder',
        title: `Reminder: ${event.title}`,
        body: `${formatEventWhen(event)}${event.location ? ` · ${event.location}` : ''}`,
        audience: forEveryone
          ? event.groups.length
            ? { type: 'groups', groups: event.groups }
            : { type: 'all' }
          : { type: 'users', uids: [user.uid] },
        sendAt: Timestamp.fromMillis(sendAt),
        status: 'scheduled',
        repeat: 'none',
        createdBy: user.uid,
        eventId,
        minutesBefore: m,
        auto: false,
      });
      if (!forEveryone) showAlert('Reminder set', `We’ll remind you ${humanizeMinutes(m)} before.`);
    } catch (e: any) {
      showAlert('Could not save the reminder', e?.message ?? '');
    } finally {
      setSaving(false);
    }
  }

  function remove(n: ScheduledNotification) {
    showAlert('Remove this reminder?', `${humanizeMinutes(n.minutesBefore ?? 0)} before`, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => updateDoc(doc(db, 'notifications', n.id), { status: 'cancelled' }) },
    ]);
  }

  function directions() {
    const q = encodeURIComponent(event.location);
    Linking.openURL(
      Platform.OS === 'ios'
        ? `http://maps.apple.com/?q=${q}`
        : Platform.OS === 'web'
          ? `https://www.google.com/maps/search/?api=1&query=${q}`
          : `geo:0,0?q=${q}`,
    );
  }

  const upcoming = start > Date.now();
  // Leaders may remind everyone invited when the event is only for groups they lead (mirrors firestore.rules).
  const canRemindEveryone =
    isAdmin || (event.groups.length > 0 && event.groups.every((g) => ledGroups.includes(g)));

  return (
    <Screen>
      <AppText variant="title">{event.title}</AppText>
      <AppText variant="heading" color={colors.primary} style={{ marginTop: 8 }}>
        {formatEventWhen(event)}
      </AppText>
      {event.location ? (
        <>
          <AppText style={{ marginTop: 8 }}>{event.location}</AppText>
          <BigButton variant="secondary" icon="navigate-outline" label="Get Directions" onPress={directions} />
        </>
      ) : null}
      {groupNames(event.groups) ? (
        <AppText color={colors.muted} style={{ marginTop: 8 }}>
          For: {groupNames(event.groups)}
        </AppText>
      ) : null}
      {event.description ? (
        <Card style={{ marginTop: 16 }}>
          <AppText>{event.description}</AppText>
        </Card>
      ) : null}

      {upcoming && (
        <>
          <SectionTitle>Remind me</SectionTitle>
          {personal.map((n) => (
            <Card key={n.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <AppText style={{ flex: 1 }}>🔔 {humanizeMinutes(n.minutesBefore ?? 0)} before</AppText>
              <BigButton variant="secondary" label="Remove" onPress={() => remove(n)} style={{ marginVertical: 0 }} />
            </Card>
          ))}
          <Choice options={REMINDER_OPTIONS} value={minutes} onChange={setMinutes} />
          <BigButton icon="notifications-outline" label="Add My Reminder" onPress={() => addReminder(false)} loading={saving} />
        </>
      )}

      {canRemindEveryone && upcoming && (
        <View style={{ marginTop: 12 }}>
          <SectionTitle>Reminders for everyone invited</SectionTitle>
          <AppText variant="caption" color={colors.muted} style={{ marginBottom: 10 }}>
            For church leaders. These go to {event.groups.length ? groupNames(event.groups) : 'the whole church'}.
          </AppText>
          {groupReminders.map((n) => (
            <Card key={n.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ flex: 1 }}>
                <AppText>
                  {humanizeMinutes(n.minutesBefore ?? 0)} before {n.auto ? '(automatic)' : ''}
                </AppText>
                <AppText variant="caption" color={colors.muted}>
                  Sends {formatDateTime(n.sendAt.toDate())}
                </AppText>
              </View>
              <BigButton variant="secondary" label="Remove" onPress={() => remove(n)} style={{ marginVertical: 0 }} />
            </Card>
          ))}
          <Choice options={REMINDER_OPTIONS} value={adminMinutes} onChange={setAdminMinutes} />
          <BigButton icon="megaphone-outline" label="Add Reminder for Everyone" onPress={() => addReminder(true)} loading={saving} />
        </View>
      )}
    </Screen>
  );
}
