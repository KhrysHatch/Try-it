import React from 'react';
import { View } from 'react-native';
import { AppText } from '../../components/ui';
import { colors, useFontSize } from '../../theme';
import { formatDateTime } from '../../services/format';

const pad = (n: number) => String(n).padStart(2, '0');
const toLocalInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** Web version: the browser's own date-and-time picker. */
export default function DateTimeField({ value, onChange }: { value: Date; onChange: (d: Date) => void }) {
  const fontSize = useFontSize('body');
  return (
    <View style={{ marginBottom: 12 }}>
      <AppText bold>{formatDateTime(value)}</AppText>
      {React.createElement('input', {
        type: 'datetime-local',
        value: toLocalInput(value),
        min: toLocalInput(new Date()),
        'aria-label': 'Date and time',
        onChange: (e: { target: { value: string } }) => {
          const d = new Date(e.target.value);
          if (!isNaN(d.getTime())) onChange(d);
        },
        style: {
          fontSize,
          padding: 12,
          marginTop: 6,
          borderRadius: 12,
          border: `2px solid ${colors.border}`,
          color: colors.text,
          fontFamily: 'inherit',
        },
      })}
    </View>
  );
}
