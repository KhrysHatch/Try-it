import React from 'react';
import { orderBy, limit, where } from 'firebase/firestore';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp, NativeStackScreenProps } from '@react-navigation/native-stack';
import { colors } from '../theme';
import { AppText, Card, EmptyState, Loading, MenuRow, Screen, SectionTitle } from '../components/ui';
import { useAuth } from '../services/auth';
import { useChannels, useCollection, useGroups, useUpcomingEvents } from '../services/data';
import { formatDateTime, formatEventWhen } from '../services/format';
import { useMyRequests } from '../services/joinRequests';
import type { RootStackParamList } from '../navigation';
import type { ScheduledNotification } from '../types';
import JoinButton from './JoinButton';
import Attachments from '../components/Attachments';

type Props = NativeStackScreenProps<RootStackParamList, 'Group'>;

/**
 * One page per group. Members (including brand-new ones) see everything the group
 * has had: its chat room history, earlier announcements and upcoming events.
 * Others see the description and an "Ask to Join" button.
 */
export default function GroupScreen({ route }: Props) {
  const { groupId } = route.params;
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { isAdmin, myGroups } = useAuth();
  const { items: groups, loading } = useGroups();
  const requests = useMyRequests();
  const group = groups.find((g) => g.id === groupId);
  const inside = isAdmin || myGroups.includes(groupId);

  const { items: rooms } = useChannels(inside);
  const { items: events } = useUpcomingEvents();
  const { items: announcements } = useCollection<ScheduledNotification>(
    inside ? 'announcements' : null,
    [where('groups', 'array-contains', groupId), orderBy('sentAt', 'desc'), limit(30)],
    [groupId, inside],
  );

  if (!group) return loading ? <Loading /> : <EmptyState text="This group isn’t available." />;
  const groupRooms = rooms.filter((c) => c.groups.includes(groupId));
  const groupEvents = events.filter((e) => e.groups.includes(groupId) && e.end.toMillis() >= Date.now());

  return (
    <Screen>
      <AppText variant="title">{group.name}</AppText>
      {group.visibility === 'unlisted' && <AppText color={colors.muted}>🔒 Private group</AppText>}
      {group.description ? <AppText style={{ marginTop: 8 }}>{group.description}</AppText> : null}

      {!inside ? (
        <JoinButton group={group} request={requests[groupId]} />
      ) : (
        <>
          <SectionTitle>Chat</SectionTitle>
          {groupRooms.length === 0 ? (
            <EmptyState text="This group has no chat room yet." />
          ) : (
            groupRooms.map((c) => (
              <MenuRow
                key={c.id}
                icon="chatbubbles-outline"
                label={c.name}
                detail="All earlier messages are here too"
                onPress={() => nav.navigate('Channel', { channelId: c.id, name: c.name })}
              />
            ))
          )}

          <SectionTitle>Coming up</SectionTitle>
          {groupEvents.length === 0 ? (
            <EmptyState text="No upcoming events for this group." />
          ) : (
            groupEvents.slice(0, 10).map((e) => (
              <Card key={e.id} onPress={() => nav.navigate('EventDetail', { eventId: e.id })} accessibilityLabel={e.title}>
                <AppText bold>{e.title}</AppText>
                <AppText color={colors.muted}>{formatEventWhen(e)}</AppText>
              </Card>
            ))
          )}

          <SectionTitle>Announcements</SectionTitle>
          {announcements.length === 0 ? (
            <EmptyState text="No announcements for this group yet." />
          ) : (
            announcements.map((a) => (
              <Card key={a.id}>
                <AppText bold>{a.title}</AppText>
                <AppText>{a.body}</AppText>
                {a.attachments?.length ? <Attachments items={a.attachments} /> : null}
                {a.sentAt && (
                  <AppText variant="caption" color={colors.muted}>
                    {formatDateTime(a.sentAt.toDate())}
                  </AppText>
                )}
              </Card>
            ))
          )}
        </>
      )}
    </Screen>
  );
}
