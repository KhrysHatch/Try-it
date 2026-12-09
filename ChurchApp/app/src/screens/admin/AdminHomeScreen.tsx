import { showAlert } from '../../services/dialog';
import React, { useEffect, useState } from 'react';

import { doc, setDoc } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, functions } from '../../firebase';
import { colors } from '../../theme';
import { AppText, BigButton, Card, Screen, SectionTitle, ToggleRow } from '../../components/ui';
import { useDoc } from '../../services/data';
import { REMINDER_OPTIONS } from '../../services/format';

interface ReminderConfig {
  defaultMinutesBefore: number[];
}

export default function AdminHomeScreen() {
  const config = useDoc<ReminderConfig>('config/reminders');
  const [selected, setSelected] = useState<number[]>([1440, 120]);
  const [syncing, setSyncing] = useState(false);

  useEffect(() => {
    if (config?.defaultMinutesBefore) setSelected(config.defaultMinutesBefore);
  }, [config]);

  async function save(next: number[]) {
    setSelected(next);
    await setDoc(doc(db, 'config', 'reminders'), { defaultMinutesBefore: next }, { merge: true });
  }

  async function syncNow() {
    setSyncing(true);
    try {
      const res = await httpsCallable(functions, 'syncCalendarNow')();
      const r = res.data as { created: number; updated: number; removed: number };
      showAlert('Calendar updated', `${r.created} new, ${r.updated} changed, ${r.removed} removed.`);
    } catch (e: any) {
      showAlert('Sync failed', e?.message ?? '');
    } finally {
      setSyncing(false);
    }
  }

  return (
    <Screen>
      <SectionTitle>Google Calendar</SectionTitle>
      <AppText color={colors.muted}>
        The app checks the church Google Calendar every 15 minutes. Tap below to check right away.
      </AppText>
      <BigButton icon="sync-outline" label="Sync Calendar Now" onPress={syncNow} loading={syncing} />

      <SectionTitle>Automatic reminders</SectionTitle>
      <AppText color={colors.muted} style={{ marginBottom: 10 }}>
        When a new event appears on the calendar, these reminders are scheduled for it automatically.
      </AppText>
      {REMINDER_OPTIONS.map((o) => (
        <ToggleRow
          key={o.value}
          label={o.label}
          value={selected.includes(o.value)}
          onChange={(on) => save(on ? [...selected, o.value].sort((a, b) => b - a) : selected.filter((x) => x !== o.value))}
        />
      ))}

      <SectionTitle>Tips for the calendar</SectionTitle>
      <Card>
        <AppText>Add these lines to an event’s description in Google Calendar:</AppText>
        <AppText bold style={{ marginTop: 8 }}>Groups: Music Ministry, Deacons</AppText>
        <AppText color={colors.muted}>Only those groups see it and get its reminders.</AppText>
        <AppText bold style={{ marginTop: 8 }}>Reminders: 1 week, 1 day, 2 hours</AppText>
        <AppText color={colors.muted}>Use these reminders instead of the automatic ones. “Reminders: none” turns them off.</AppText>
      </Card>
    </Screen>
  );
}
