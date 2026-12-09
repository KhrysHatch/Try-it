import { calendar, auth as gauth } from '@googleapis/calendar';
import { FieldValue, Timestamp, WriteBatch } from 'firebase-admin/firestore';
import { logger } from 'firebase-functions';
import { CALENDAR_ID, DEFAULT_REMINDERS, TIME_ZONE, db } from './config.js';
import { formatWhen, humanizeMinutes, parseDescription, slug, zonedMidnight } from './parse.js';
import { isHidden } from './visibility.js';

interface EventDoc {
  title: string;
  description: string;
  location: string;
  start: Timestamp;
  end: Timestamp;
  allDay: boolean;
  groups: string[];
  /** True when any of its groups is hidden (unlisted): only those groups can see it. */
  hidden: boolean;
  /** Reminders from a "Reminders:" line in the description; null = church defaults. */
  reminderOverride: number[] | null;
  htmlLink: string;
}

const PAST_DAYS = 1;
const FUTURE_DAYS = 180;

/**
 * Mirror the church Google Calendar into Firestore and keep reminders in step:
 *  - new event        → schedule its automatic reminders
 *  - moved / renamed  → move or reword every pending reminder for it
 *  - deleted          → cancel its reminders
 *
 * The calendar must be shared ("See all event details") with the Cloud
 * Functions service account; see README.
 */
export async function syncCalendar() {
  const timeZone = TIME_ZONE.value();
  const api = calendar({
    version: 'v3',
    auth: new gauth.GoogleAuth({ scopes: ['https://www.googleapis.com/auth/calendar.readonly'] }),
  });

  const windowStart = new Date(Date.now() - PAST_DAYS * 86400000);
  const windowEnd = new Date(Date.now() + FUTURE_DAYS * 86400000);

  const items = [];
  let pageToken: string | undefined;
  do {
    const res = await api.events.list({
      calendarId: CALENDAR_ID.value(),
      timeMin: windowStart.toISOString(),
      timeMax: windowEnd.toISOString(),
      singleEvents: true, // expand repeating events into individual dates
      maxResults: 250,
      pageToken,
    });
    items.push(...(res.data.items ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);

  // Group lookup: accept either the group's name or its id in "Groups:" lines.
  const groupIds = new Map<string, string>();
  const unlisted = new Set<string>();
  for (const g of (await db.collection('groups').get()).docs) {
    if (g.get('visibility') === 'unlisted') unlisted.add(g.id);
    groupIds.set(slug(g.id), g.id);
    groupIds.set(slug(String(g.get('name') ?? '')), g.id);
  }
  const defaults: number[] =
    (await db.doc('config/reminders').get()).get('defaultMinutesBefore') ?? DEFAULT_REMINDERS;

  const existing = new Map<string, EventDoc>();
  const snap = await db.collection('events').where('end', '>=', Timestamp.fromDate(windowStart)).get();
  for (const d of snap.docs) existing.set(d.id, d.data() as EventDoc);

  const seen = new Set<string>();
  let created = 0;
  let updated = 0;

  for (const ev of items) {
    if (!ev.id || ev.status === 'cancelled') continue;
    const allDay = !ev.start?.dateTime;
    const start = allDay ? zonedMidnight(ev.start!.date!, timeZone) : new Date(ev.start!.dateTime!);
    const end = allDay ? zonedMidnight(ev.end!.date!, timeZone) : new Date(ev.end!.dateTime!);
    const parsed = parseDescription(ev.description);
    const groups = parsed.groupNames
      .map((n) => {
        const id = groupIds.get(slug(n));
        if (!id) logger.warn(`Event "${ev.summary}" names unknown group "${n}"`);
        return id;
      })
      .filter((x): x is string => !!x);

    const next: EventDoc = {
      title: ev.summary ?? '(No title)',
      description: parsed.description,
      location: ev.location ?? '',
      start: Timestamp.fromDate(start),
      end: Timestamp.fromDate(end),
      allDay,
      groups: [...new Set(groups)],
      hidden: isHidden(groups, unlisted),
      reminderOverride: parsed.reminders,
      htmlLink: ev.htmlLink ?? '',
    };
    seen.add(ev.id);

    const prev = existing.get(ev.id);
    const ref = db.collection('events').doc(ev.id);
    if (!prev) {
      await ref.set(next);
      await scheduleAutoReminders(ev.id, next, next.reminderOverride ?? defaults);
      created++;
    } else if (changed(prev, next)) {
      await ref.set(next);
      if (JSON.stringify(prev.reminderOverride ?? null) !== JSON.stringify(next.reminderOverride)) {
        await cancelReminders(ev.id, { autoOnly: true });
        await scheduleAutoReminders(ev.id, next, next.reminderOverride ?? defaults);
      }
      await rescheduleReminders(ev.id, next);
      updated++;
    }
  }

  // Anything we stored for this window that Google no longer returns was deleted.
  let removed = 0;
  for (const [id, prev] of existing) {
    if (seen.has(id) || prev.start.toDate() > windowEnd) continue;
    await cancelReminders(id);
    await db.collection('events').doc(id).delete();
    removed++;
  }

  logger.info('Calendar sync done', { fetched: items.length, created, updated, removed });
  return { created, updated, removed };
}

function changed(a: EventDoc, b: EventDoc) {
  return (
    a.title !== b.title ||
    a.description !== b.description ||
    a.location !== b.location ||
    !a.start.isEqual(b.start) ||
    !a.end.isEqual(b.end) ||
    a.allDay !== b.allDay ||
    a.hidden !== b.hidden ||
    a.htmlLink !== b.htmlLink ||
    JSON.stringify(a.groups) !== JSON.stringify(b.groups) ||
    JSON.stringify(a.reminderOverride ?? null) !== JSON.stringify(b.reminderOverride)
  );
}

function audienceFor(e: EventDoc) {
  return e.groups.length ? { type: 'groups', groups: e.groups } : { type: 'all' };
}

function reminderText(e: EventDoc, minutesBefore: number) {
  const when = formatWhen(e.start.toDate(), e.allDay, TIME_ZONE.value());
  return {
    title: `Reminder: ${e.title}`,
    body: `Starts in ${humanizeMinutes(minutesBefore)} — ${when}${e.location ? ` · ${e.location}` : ''}`,
  };
}

async function scheduleAutoReminders(eventId: string, e: EventDoc, minutesList: number[]) {
  const batch = db.batch();
  const now = Date.now();
  for (const minutesBefore of minutesList) {
    const sendAt = e.start.toMillis() - minutesBefore * 60000;
    if (sendAt <= now) continue; // too late for this one
    batch.create(db.collection('notifications').doc(), {
      kind: 'reminder',
      ...reminderText(e, minutesBefore),
      audience: audienceFor(e),
      sendAt: Timestamp.fromMillis(sendAt),
      status: 'scheduled',
      repeat: 'none',
      createdBy: 'system',
      eventId,
      minutesBefore,
      auto: true,
      createdAt: FieldValue.serverTimestamp(),
    });
  }
  await batch.commit();
}

/** Event moved, renamed, or its groups changed: update every pending reminder for it. */
async function rescheduleReminders(eventId: string, e: EventDoc) {
  const pending = await db
    .collection('notifications')
    .where('eventId', '==', eventId)
    .where('status', '==', 'scheduled')
    .get();
  const batch = db.batch();
  for (const d of pending.docs) {
    const minutesBefore: number = d.get('minutesBefore') ?? 0;
    const sendAt = e.start.toMillis() - minutesBefore * 60000;
    const personal = d.get('audience.type') === 'users';
    if (sendAt <= Date.now()) {
      batch.update(d.ref, { status: 'cancelled', cancelledReason: 'event moved earlier' });
      continue;
    }
    batch.update(d.ref, {
      ...reminderText(e, minutesBefore),
      sendAt: Timestamp.fromMillis(sendAt),
      ...(personal ? {} : { audience: audienceFor(e) }),
    });
  }
  await commit(batch, pending.size);
}

async function cancelReminders(eventId: string, opts: { autoOnly?: boolean } = {}) {
  let q = db.collection('notifications').where('eventId', '==', eventId).where('status', '==', 'scheduled');
  if (opts.autoOnly) q = q.where('auto', '==', true);
  const pending = await q.get();
  const batch = db.batch();
  pending.docs.forEach((d) => batch.update(d.ref, { status: 'cancelled' }));
  await commit(batch, pending.size);
}

async function commit(batch: WriteBatch, n: number) {
  if (n > 0) await batch.commit();
}
