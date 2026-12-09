import { CHURCH } from '../config';
import type { ChurchEvent } from '../types';

const tz = { timeZone: CHURCH.timeZone };

export function formatDay(d: Date) {
  const today = new Date();
  const tomorrow = new Date(Date.now() + 86400000);
  const key = (x: Date) => x.toLocaleDateString('en-US', tz);
  if (key(d) === key(today)) return 'Today';
  if (key(d) === key(tomorrow)) return 'Tomorrow';
  return d.toLocaleDateString('en-US', { ...tz, weekday: 'long', month: 'long', day: 'numeric' });
}

export function formatTime(d: Date) {
  return d.toLocaleTimeString('en-US', { ...tz, hour: 'numeric', minute: '2-digit' });
}

export function formatEventWhen(e: ChurchEvent) {
  const start = e.start.toDate();
  if (e.allDay) return `${formatDay(start)} · All day`;
  return `${formatDay(start)} · ${formatTime(start)} – ${formatTime(e.end.toDate())}`;
}

export function formatDateTime(d: Date) {
  return `${formatDay(d)} at ${formatTime(d)}`;
}

/** 90 → "1 hour 30 minutes", 1440 → "1 day". */
export function humanizeMinutes(m: number) {
  const parts: string[] = [];
  const units: [number, string][] = [
    [10080, 'week'],
    [1440, 'day'],
    [60, 'hour'],
    [1, 'minute'],
  ];
  let rest = m;
  for (const [size, name] of units) {
    const n = Math.floor(rest / size);
    if (n > 0) {
      parts.push(`${n} ${name}${n > 1 ? 's' : ''}`);
      rest -= n * size;
    }
  }
  return parts.join(' ') || '0 minutes';
}

/** Standard reminder choices, like Google Calendar's. */
export const REMINDER_OPTIONS = [
  { label: '15 minutes before', value: 15 },
  { label: '1 hour before', value: 60 },
  { label: '2 hours before', value: 120 },
  { label: '1 day before', value: 1440 },
  { label: '2 days before', value: 2880 },
  { label: '1 week before', value: 10080 },
];
