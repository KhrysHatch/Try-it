import React, { useState } from 'react';
import { Platform, View } from 'react-native';
import DateTimePicker, { DateTimePickerEvent } from '@react-native-community/datetimepicker';
import { AppText, BigButton } from '../../components/ui';
import { formatDateTime } from '../../services/format';

/** Two big buttons ("Pick date", "Pick time") instead of a tiny inline control. */
export default function DateTimeField({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const [mode, setMode] = useState<'date' | 'time' | null>(null);

  function handle(e: DateTimePickerEvent, picked?: Date) {
    if (Platform.OS === 'android') setMode(null);
    if (e.type === 'dismissed' || !picked) return;
    const next = new Date(value);
    if (mode === 'date') next.setFullYear(picked.getFullYear(), picked.getMonth(), picked.getDate());
    else next.setHours(picked.getHours(), picked.getMinutes(), 0, 0);
    onChange(next);
  }

  return (
    <View style={{ marginBottom: 12 }}>
      <AppText bold>{formatDateTime(value)}</AppText>
      <View style={{ flexDirection: 'row', gap: 10 }}>
        <BigButton variant="secondary" icon="calendar-outline" label="Date" onPress={() => setMode('date')} style={{ flex: 1 }} />
        <BigButton variant="secondary" icon="time-outline" label="Time" onPress={() => setMode('time')} style={{ flex: 1 }} />
      </View>
      {mode && (
        <>
          <DateTimePicker
            value={value}
            mode={mode}
            minimumDate={mode === 'date' ? new Date() : undefined}
            display={Platform.OS === 'ios' ? 'spinner' : 'default'}
            onChange={handle}
          />
          {Platform.OS === 'ios' && <BigButton label="Done" onPress={() => setMode(null)} />}
        </>
      )}
    </View>
  );
}
