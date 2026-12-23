import React from 'react';
import { Linking, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { CHURCH } from '../config';
import { colors } from '../theme';
import { AppText, BigButton, Card, EmptyState, Screen, SectionTitle } from '../components/ui';
import { isForMe, useRecentAnnouncements, useUpcomingEvents, useVideos } from '../services/data';
import { useAuth } from '../services/auth';
import { formatDateTime, formatEventWhen } from '../services/format';
import type { RootStackParamList } from '../navigation';
import Attachments from '../components/Attachments';
import InstallBanner from '../components/InstallBanner';
import WebPushCard from '../components/WebPushCard';

export default function HomeScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { profile, isAdmin, myGroups } = useAuth();
  const { items: events } = useUpcomingEvents(30);
  const { items: announcements } = useRecentAnnouncements();
  const { items: videos } = useVideos();

  const now = Date.now();
  const nextEvents = events
    .filter((e) => e.end.toMillis() >= now && isForMe(e.groups, myGroups, isAdmin))
    .slice(0, 3);
  const myAnnouncements = announcements
    .filter((a) => a.audience.type === 'all' || isForMe(a.audience.groups, myGroups, isAdmin))
    .slice(0, 3);
  const latest = videos[0];
  const firstName = profile?.displayName?.split(' ')[0];

  return (
    <Screen>
      <AppText variant="title" color={colors.primary}>
        {firstName ? `Hello, ${firstName}` : CHURCH.name}
      </AppText>
      <AppText color={colors.muted}>{CHURCH.tagline}</AppText>

      {profile?.status === 'pending' && (
        <Card style={{ backgroundColor: colors.highlight, marginTop: 14, borderColor: colors.accent, borderWidth: 2 }}>
          <AppText bold>Your account is waiting for approval</AppText>
          <AppText style={{ marginTop: 4 }}>
            The church office will approve you soon. Until then you can see the calendar, sermons and announcements.
            Chat rooms open once you’re approved.
          </AppText>
        </Card>
      )}
      <InstallBanner />
      <WebPushCard compact />

      <View style={{ marginTop: 16 }}>
        <BigButton icon="radio-outline" label="Watch Live Service" onPress={() => Linking.openURL(CHURCH.youtubeLiveUrl)} />
        {latest && (
          <BigButton
            variant="secondary"
            icon="play-circle-outline"
            label="Watch Latest Sermon"
            onPress={() => Linking.openURL(latest.url)}
          />
        )}
      </View>

      <SectionTitle>Announcements</SectionTitle>
      {myAnnouncements.length === 0 ? (
        <EmptyState text="No announcements right now." />
      ) : (
        myAnnouncements.map((a) => (
          <Card key={a.id} style={{ backgroundColor: colors.highlight }}>
            <AppText bold>{a.title}</AppText>
            <AppText style={{ marginTop: 4 }}>{a.body}</AppText>
            {a.attachments?.length ? <Attachments items={a.attachments} /> : null}
            {a.sentAt && (
              <AppText variant="caption" color={colors.muted} style={{ marginTop: 6 }}>
                {formatDateTime(a.sentAt.toDate())}
              </AppText>
            )}
          </Card>
        ))
      )}

      <SectionTitle>Coming Up</SectionTitle>
      {nextEvents.length === 0 ? (
        <EmptyState text="No upcoming events on the calendar." />
      ) : (
        nextEvents.map((e) => (
          <Card key={e.id} onPress={() => nav.navigate('EventDetail', { eventId: e.id })} accessibilityLabel={e.title}>
            <AppText bold>{e.title}</AppText>
            <AppText color={colors.muted}>{formatEventWhen(e)}</AppText>
            {e.location ? <AppText color={colors.muted}>{e.location}</AppText> : null}
          </Card>
        ))
      )}
    </Screen>
  );
}
