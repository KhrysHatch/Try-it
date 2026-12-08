// Pure helpers (no Firebase) so they can be unit-tested.

/** Google Calendar descriptions can contain HTML; turn them into plain text. */
export function htmlToText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li)>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

const UNIT_MINUTES: Record<string, number> = { w: 10080, d: 1440, h: 60, m: 1 };

/** "1 week, 1 day, 2 hours, 30 min" → [10080, 1440, 120, 30]. "none" → []. */
export function parseReminderList(text: string): number[] {
  if (/^\s*(none|off|no)\s*$/i.test(text)) return [];
  const out: number[] = [];
  for (const m of text.matchAll(/(\d+)\s*(weeks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m)\b/gi)) {
    out.push(Number(m[1]) * UNIT_MINUTES[m[2][0].toLowerCase()]);
  }
  return [...new Set(out)].sort((a, b) => b - a);
}

export interface ParsedDescription {
  description: string;
  /** Group names/ids from a "Groups:" line, as written. */
  groupNames: string[];
  /** From a "Reminders:" line; null = use the church defaults. */
  reminders: number[] | null;
}

/**
 * Admins steer the app from inside Google Calendar by adding lines to an
 * event's description:
 *   Groups: Music Ministry, Deacons
 *   Reminders: 1 day, 2 hours      (or "Reminders: none")
 * Those lines are removed from the description members see.
 */
export function parseDescription(raw: string | null | undefined): ParsedDescription {
  const text = htmlToText(raw ?? '');
  let groupNames: string[] = [];
  let reminders: number[] | null = null;
  const kept: string[] = [];
  for (const line of text.split('\n')) {
    const g = line.match(/^\s*(groups?|for|audience)\s*:\s*(.+)$/i);
    const r = line.match(/^\s*reminders?\s*:\s*(.+)$/i);
    if (g) groupNames = g[2].split(/[,;]/).map((s) => s.trim()).filter(Boolean);
    else if (r) reminders = parseReminderList(r[1]);
    else kept.push(line);
  }
  return { description: kept.join('\n').trim(), groupNames, reminders };
}

export const slug = (s: string) =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Midnight of a YYYY-MM-DD date in the given time zone (for all-day events). */
export function zonedMidnight(date: string, timeZone: string): Date {
  const utc = new Date(`${date}T00:00:00Z`);
  const inTz = new Date(utc.toLocaleString('en-US', { timeZone }));
  const inUtc = new Date(utc.toLocaleString('en-US', { timeZone: 'UTC' }));
  return new Date(utc.getTime() + (inUtc.getTime() - inTz.getTime()));
}

export function humanizeMinutes(m: number): string {
  const units: [number, string][] = [
    [10080, 'week'],
    [1440, 'day'],
    [60, 'hour'],
    [1, 'minute'],
  ];
  const parts: string[] = [];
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

/** "Sunday, December 13 at 10:30 AM" in the church's time zone. */
export function formatWhen(start: Date, allDay: boolean, timeZone: string): string {
  const day = start.toLocaleDateString('en-US', { timeZone, weekday: 'long', month: 'long', day: 'numeric' });
  if (allDay) return day;
  const time = start.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  return `${day} at ${time}`;
}

export type Repeat = 'none' | 'daily' | 'weekly' | 'monthly';

/** Next send time for a repeating announcement, always in the future. */
export function nextOccurrence(from: Date, repeat: Repeat, now = new Date()): Date | null {
  if (repeat === 'none') return null;
  const d = new Date(from);
  do {
    if (repeat === 'daily') d.setUTCDate(d.getUTCDate() + 1);
    else if (repeat === 'weekly') d.setUTCDate(d.getUTCDate() + 7);
    else d.setUTCMonth(d.getUTCMonth() + 1);
  } while (d <= now);
  return d;
}

/** Pull videos out of a YouTube channel RSS feed. */
export function parseYouTubeFeed(xml: string) {
  const decode = (s: string) =>
    s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const videos: { id: string; title: string; publishedAt: Date; thumbnail: string; url: string }[] = [];
  for (const entry of xml.split('<entry>').slice(1)) {
    const id = entry.match(/<yt:videoId>([^<]+)<\/yt:videoId>/)?.[1];
    const title = entry.match(/<title>([^<]*)<\/title>/)?.[1];
    const published = entry.match(/<published>([^<]+)<\/published>/)?.[1];
    if (!id || !title || !published) continue;
    videos.push({
      id,
      title: decode(title),
      publishedAt: new Date(published),
      thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
      url: `https://www.youtube.com/watch?v=${id}`,
    });
  }
  return videos;
}

/**
 * Turn what a person typed into E.164 ("+15555551234"), or null if it can't be a phone number.
 * Numbers without a leading "+" are assumed to be in `defaultCountryCode` (US/Canada = "1").
 */
export function normalizePhone(input: string, defaultCountryCode = '1'): string | null {
  const trimmed = input.trim();
  const digits = trimmed.replace(/\D/g, '');
  let e164: string;
  if (trimmed.startsWith('+')) e164 = `+${digits}`;
  else if (defaultCountryCode === '1' && digits.length === 11 && digits.startsWith('1')) e164 = `+${digits}`;
  else e164 = `+${defaultCountryCode}${digits}`;
  if (!/^\+[1-9]\d{7,14}$/.test(e164)) return null;
  if (defaultCountryCode === '1' && e164.startsWith('+1') && e164.length !== 12) return null;
  return e164;
}

/** "+15555550100:123456, +15555550101:654321" → Map(phone → code). Used for App Store review / testing. */
export function parseTestNumbers(spec: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const pair of spec.split(',')) {
    const [phone, code] = pair.split(':').map((s) => s?.trim());
    if (phone && code) out.set(phone, code);
  }
  return out;
}
