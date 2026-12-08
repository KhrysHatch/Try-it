import { test } from 'node:test';
import assert from 'node:assert/strict';
import { nextOccurrence, parseDescription, parseReminderList, parseYouTubeFeed, zonedMidnight } from './parse.js';

test('parses reminder lists', () => {
  assert.deepEqual(parseReminderList('1 week, 1 day, 2 hours, 30 min'), [10080, 1440, 120, 30]);
  assert.deepEqual(parseReminderList('none'), []);
  assert.deepEqual(parseReminderList('2h, 1d'), [1440, 120]);
});

test('pulls control lines out of a Google Calendar description', () => {
  const p = parseDescription('Bring your music folder.<br>Groups: Music Ministry, Deacons<br>Reminders: 1 day, 1 hour');
  assert.equal(p.description, 'Bring your music folder.');
  assert.deepEqual(p.groupNames, ['Music Ministry', 'Deacons']);
  assert.deepEqual(p.reminders, [1440, 60]);
  assert.equal(parseDescription('Just a note').reminders, null);
});

test('all-day events start at local midnight', () => {
  assert.equal(zonedMidnight('2026-12-13', 'America/New_York').toISOString(), '2026-12-13T05:00:00.000Z');
  assert.equal(zonedMidnight('2026-07-04', 'America/New_York').toISOString(), '2026-07-04T04:00:00.000Z');
});

test('repeating announcements roll forward past now', () => {
  const now = new Date('2026-12-08T12:00:00Z');
  assert.equal(nextOccurrence(new Date('2026-12-01T15:00:00Z'), 'weekly', now)?.toISOString(), '2026-12-08T15:00:00.000Z');
  assert.equal(nextOccurrence(new Date('2026-12-07T11:00:00Z'), 'daily', now)?.toISOString(), '2026-12-09T11:00:00.000Z');
  assert.equal(nextOccurrence(new Date(), 'none', now), null);
});

test('reads a YouTube feed', () => {
  const xml = `<feed><entry><yt:videoId>abc123</yt:videoId><title>Sunday Service &amp; Sermon</title><published>2026-12-06T16:00:00+00:00</published></entry></feed>`;
  const [v] = parseYouTubeFeed(xml);
  assert.equal(v.id, 'abc123');
  assert.equal(v.title, 'Sunday Service & Sermon');
  assert.equal(v.url, 'https://www.youtube.com/watch?v=abc123');
});
