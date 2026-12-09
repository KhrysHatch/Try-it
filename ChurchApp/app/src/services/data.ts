import { useEffect, useMemo, useState } from 'react';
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
import { useAuth } from './auth';
import type { Channel, ChurchEvent, Group, Message, ScheduledNotification, Video } from '../types';

/** Live-updating Firestore query → array of {id, ...data}. Pass path = null to turn it off. */
export function useCollection<T extends { id: string }>(
  path: string | null,
  constraints: QueryConstraint[],
  deps: unknown[] = [],
) {
  const [items, setItems] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    if (!path) {
      setItems([]);
      setLoading(false);
      return;
    }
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
    return onSnapshot(
      doc(db, path),
      (s) => setData(s.exists() ? (s.data() as T) : null),
      () => setData(null),
    );
  }, [path]);
  return data;
}

/**
 * Events, rooms and announcements tied to a hidden group are readable only by that
 * group (see firestore.rules). So members load two lists and merge them:
 *   1. everything not hidden, and
 *   2. everything for the groups they're in or lead (even if hidden).
 * Admins can read everything, so they use one plain query.
 */
function useVisible<T extends { id: string }>(
  path: string,
  constraints: QueryConstraint[],
  sort: (a: T, b: T) => number,
  enabled = true,
) {
  const { isAdmin, myGroups } = useAuth();
  const groupsKey = myGroups.slice(0, 30).join(',');
  const deps = [isAdmin, groupsKey, enabled];
  const all = useCollection<T>(enabled && isAdmin ? path : null, constraints, deps);
  const listed = useCollection<T>(enabled && !isAdmin ? path : null, [where('hidden', '==', false), ...constraints], deps);
  const mine = useCollection<T>(
    enabled && !isAdmin && groupsKey ? path : null,
    [where('groups', 'array-contains-any', myGroups.slice(0, 30)), ...constraints],
    deps,
  );
  const items = useMemo(() => {
    if (isAdmin) return all.items;
    const byId = new Map<string, T>();
    for (const x of [...listed.items, ...mine.items]) byId.set(x.id, x);
    return [...byId.values()].sort(sort);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, all.items, listed.items, mine.items]);
  return { items, loading: isAdmin ? all.loading : listed.loading };
}

/** Events from yesterday onward, soonest first. */
export function useUpcomingEvents(max = 200) {
  const since = useMemo(() => Timestamp.fromMillis(Date.now() - 24 * 3600 * 1000), []);
  return useVisible<ChurchEvent>(
    'events',
    [where('end', '>=', since), orderBy('end'), limit(max)],
    (a, b) => a.end.toMillis() - b.end.toMillis(),
  );
}

export const useChannels = (enabled = true) =>
  useVisible<Channel>('channels', [], (a, b) => a.name.localeCompare(b.name), enabled);

export const useRecentAnnouncements = () =>
  useVisible<ScheduledNotification>(
    'announcements',
    [orderBy('sentAt', 'desc'), limit(10)],
    (a, b) => (b.sentAt?.toMillis() ?? 0) - (a.sentAt?.toMillis() ?? 0),
  );

/**
 * Groups this person may see: admins see all; everyone else sees the listed
 * groups plus their own groups, hidden or not.
 */
export function useGroups() {
  const { isAdmin, myGroups } = useAuth();
  const all = useCollection<Group>(isAdmin ? 'groups' : null, [orderBy('name')], [isAdmin]);
  const listed = useCollection<Group>(!isAdmin ? 'groups' : null, [where('visibility', '==', 'listed')], [isAdmin]);
  const [own, setOwn] = useState<Record<string, Group>>({});
  const key = myGroups.join(',');
  useEffect(() => {
    if (isAdmin) return;
    setOwn({});
    const subs = myGroups.map((id) =>
      onSnapshot(
        doc(db, 'groups', id),
        (s) =>
          setOwn((prev) => {
            const next = { ...prev };
            if (s.exists()) next[id] = { id, ...(s.data() as Omit<Group, 'id'>) };
            else delete next[id];
            return next;
          }),
        () => {},
      ),
    );
    return () => subs.forEach((u) => u());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, key]);
  const items = useMemo(() => {
    if (isAdmin) return all.items;
    const byId = new Map<string, Group>();
    for (const g of [...listed.items, ...Object.values(own)]) byId.set(g.id, g);
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [isAdmin, all.items, listed.items, own]);
  return { items, loading: isAdmin ? all.loading : listed.loading };
}

export const useMessages = (channelId: string) =>
  useCollection<Message>(`channels/${channelId}/messages`, [orderBy('createdAt', 'desc'), limit(150)], [channelId]);

export const useVideos = () =>
  useCollection<Video>('videos', [orderBy('publishedAt', 'desc'), limit(50)]);

/** Is this event / channel / announcement for this member? Empty group list = everyone. */
export function isForMe(groups: string[] | undefined, myGroups: string[], isAdmin = false) {
  if (!groups || groups.length === 0 || isAdmin) return true;
  return groups.some((g) => myGroups.includes(g));
}
