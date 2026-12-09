import React from 'react';
import { FlatList, Image, Linking, View } from 'react-native';
import { CHURCH } from '../config';
import { colors } from '../theme';
import { AppText, BigButton, Card, EmptyState } from '../components/ui';
import { useVideos } from '../services/data';
import { formatDay } from '../services/format';

/**
 * Past services and sermons from the church YouTube channel. Tapping one opens
 * it in the YouTube app (or browser), which members already know how to use:
 * big play button, full screen, captions, Chromecast/TV casting.
 */
export default function SermonsScreen() {
  const { items, loading } = useVideos();
  return (
    <FlatList
      style={{ flex: 1, backgroundColor: colors.background }}
      contentContainerStyle={{ padding: 18, paddingBottom: 48 }}
      data={items}
      keyExtractor={(v) => v.id}
      ListHeaderComponent={
        <View style={{ marginBottom: 12 }}>
          <BigButton icon="radio-outline" label="Watch Live Now" onPress={() => Linking.openURL(CHURCH.youtubeLiveUrl)} />
          <BigButton
            variant="secondary"
            icon="logo-youtube"
            label="Open Our YouTube Channel"
            onPress={() => Linking.openURL(CHURCH.youtubeChannelUrl)}
          />
        </View>
      }
      ListEmptyComponent={loading ? undefined : <EmptyState text="Sermons will appear here soon." />}
      renderItem={({ item: v }) => (
        <Card onPress={() => Linking.openURL(v.url)} accessibilityLabel={`Watch ${v.title}`} style={{ padding: 0, overflow: 'hidden' }}>
          <Image source={{ uri: v.thumbnail }} style={{ width: '100%', aspectRatio: 16 / 9 }} accessibilityIgnoresInvertColors />
          <View style={{ padding: 16 }}>
            <AppText bold>{v.title}</AppText>
            <AppText color={colors.muted}>{formatDay(v.publishedAt.toDate())}</AppText>
            <AppText bold color={colors.primary} style={{ marginTop: 6 }}>
              ▶ Tap to watch
            </AppText>
          </View>
        </Card>
      )}
    />
  );
}
