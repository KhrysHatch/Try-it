import React, { useMemo, useState } from 'react';
import { SectionList, View } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors } from '../theme';
import { AppText, Card, Choice, EmptyState, Loading } from '../components/ui';
import { isForMe, useGroups, useUpcomingEvents } from '../services/data';
import { useAuth } from '../services/auth';
import { formatDay, formatTime } from '../services/format';
import type { RootStackParamList } from '../navigation';
import type { ChurchEvent } from '../types';

/**
 * A simple day-by-day list ("agenda") rather than a month grid: it is far
 * easier to read and tap for people who are not used to calendar apps.
 */
export default function CalendarScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { isAdmin, myGroups } = useAuth();
  const { items, loading } = useUpcomingEvents();
  const { items: groups } = useGroups();
  const [filter, setFilter] = useState<'all' | 'mine'>('all');
  // Unknown = a hidden group this member isn't in: don't name it.
  const groupNames = (ids: string[]) => ids.map((id) => groups.find((g) => g.id === id)?.name).filter(Boolean).join(', ');

  const sections = useMemo(() => {
    const now = Date.now();
    const visible = items.filter(
      (e) =>
        e.end.toMillis() >= now &&
        (filter === 'all' ? isForMe(e.groups, myGroups, isAdmin) : e.groups.some((g) => myGroups.includes(g))),
    );
    const byDay = new Map<string, ChurchEvent[]>();
    for (const e of visible) {
      const day = formatDay(e.start.toDate());
      byDay.set(day, [...(byDay.get(day) ?? []), e]);
    }
    return [...byDay.entries()].map(([title, data]) => ({ title, data }));
  }, [items, filter, myGroups, isAdmin]);

  if (loading) return <Loading />;

  return (
    <SectionList
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 18, paddingBottom: 48 }}
      sections={sections}
      keyExtractor={(e) => e.id}
      stickySectionHeadersEnabled
      ListHeaderComponent={
        <Choice
          options={[
            { label: 'All events', value: 'all' },
            { label: 'My groups', value: 'mine' },
          ]}
          value={filter}
          onChange={setFilter}
        />
      }
      ListEmptyComponent={
        <EmptyState text={filter === 'mine' ? 'Nothing coming up for your groups.' : 'No upcoming events.'} />
      }
      renderSectionHeader={({ section }) => (
        <View style={{ backgroundColor: colors.background, paddingVertical: 8 }}>
          <AppText variant="heading" color={colors.primary}>
            {section.title}
          </AppText>
        </View>
      )}
      renderItem={({ item: e }) => (
        <Card onPress={() => nav.navigate('EventDetail', { eventId: e.id })} accessibilityLabel={e.title}>
          <AppText bold color={colors.accent}>
            {e.allDay ? 'All day' : formatTime(e.start.toDate())}
          </AppText>
          <AppText variant="heading">
            {e.title}
          </AppText>
          {e.location ? <AppText color={colors.muted}>{e.location}</AppText> : null}
          {groupNames(e.groups) ? (
            <AppText variant="caption" color={colors.muted}>
              For: {groupNames(e.groups)}
            </AppText>
          ) : null}
        </Card>
      )}
    />
  );
}
