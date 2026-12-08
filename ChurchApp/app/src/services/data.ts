import { useEffect, useState } from 'react';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  QueryConstraint,
  Timestamp,
  where,
} from 'firebase/firestore';
import { db } from '../firebase';
import type { Channel, ChurchEvent, Group, Message, ScheduledNotification, Video } from '../types';

/** Live-updating Firestore query → array of {id, ...data}. */
export function useCollection<T extends { id: string }>(
  path: string | null,
  constraints: QueryConstraint[],
  deps: unknown[] = [],
) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!path) return;
    const q = query(collection(db, path), ...constraints);
    return onSnapshot(
      q,
      (snap) => {
        setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }) as T));
        setLoading(false);
      },
      (err) => {
        console.warn(`Query ${path} failed`, err);
        setLoading(false);
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ...deps]);
  return { items, loading };
}

export function useDoc<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  useEffect(() => {
    if (!path) return;
    return onSnapshot(doc(db, path), (s) => setData(s.exists() ? (s.data() as T) : null));
  }, [path]);
  return data;
}

/** Events from yesterday onward, soonest first. */
export function useUpcomingEvents(max = 200) {
  const since = Timestamp.fromMillis(Date.now() - 24 * 3600 * 1000);
  return useCollection<ChurchEvent>('events', [where('end', '>=', since), orderBy('end'), limit(max)]);
}

export const useGroups = () => useCollection<Group>('groups', [orderBy('name')]);

export const useChannels = (enabled = true) =>
  useCollection<Channel>(enabled ? 'channels' : null, [orderBy('name')], [enabled]);

export const useMessages = (channelId: string) =>
  useCollection<Message>(`channels/${channelId}/messages`, [orderBy('createdAt', 'desc'), limit(150)], [channelId]);

export const useVideos = () =>
  useCollection<Video>('videos', [orderBy('publishedAt', 'desc'), limit(50)]);

export const useRecentAnnouncements = () =>
  useCollection<ScheduledNotification>('announcements', [orderBy('sentAt', 'desc'), limit(10)]);

/** Is this event / channel / announcement for this member? Empty group list = everyone. */
export function isForMe(groups: string[] | undefined, myGroups: string[], isAdmin = false) {
  if (!groups || groups.length === 0 || isAdmin) return true;
  return groups.some((g) => myGroups.includes(g));
}
