import React, { useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, View } from 'react-native';
import { useAudioPlayer, useAudioPlayerStatus } from 'expo-audio';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AppText, BigButton } from './ui';
import { colors, MIN_TAP, useFontSize } from '../theme';
import { useFileUrl } from '../services/media';
import type { Attachment } from '../types';

/** Photos and audio attached to a chat message. */
export default function Attachments({ items, onDark }: { items: Attachment[]; onDark?: boolean }) {
  return (
    <View style={{ gap: 8, marginVertical: 6 }}>
      {items.map((a) =>
        a.type === 'image' ? <Photo key={a.path} a={a} /> : <AudioFile key={a.path} a={a} onDark={onDark} />,
      )}
    </View>
  );
}

function Photo({ a }: { a: Attachment }) {
  const { url, failed } = useFileUrl(a.path);
  const [open, setOpen] = useState(false);
  const ratio = a.width && a.height ? a.width / a.height : 4 / 3;
  if (failed) return <AppText color={colors.muted}>Photo unavailable</AppText>;
  return (
    <>
      <Pressable onPress={() => url && setOpen(true)} accessibilityRole="imagebutton" accessibilityLabel="Photo. Tap to see it full screen.">
        <View style={{ width: 280, maxWidth: '100%', aspectRatio: ratio, borderRadius: 12, overflow: 'hidden', backgroundColor: '#ddd', justifyContent: 'center' }}>
          {url ? (
            <Image source={{ uri: url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" accessibilityIgnoresInvertColors />
          ) : (
            <ActivityIndicator color={colors.primary} />
          )}
        </View>
      </Pressable>
      <Modal visible={open} animationType="fade" onRequestClose={() => setOpen(false)}>
        <SafeAreaView style={{ flex: 1, backgroundColor: '#000' }}>
          <View style={{ padding: 12 }}>
            <BigButton icon="close" label="Close Photo" onPress={() => setOpen(false)} />
          </View>
          {url && <Image source={{ uri: url }} style={{ flex: 1 }} resizeMode="contain" accessibilityLabel="Photo" />}
        </SafeAreaView>
      </Modal>
    </>
  );
}

function AudioFile({ a, onDark }: { a: Attachment; onDark?: boolean }) {
  const { url, failed } = useFileUrl(a.path);
  if (failed) return <AppText color={colors.muted}>Audio unavailable</AppText>;
  return (
    <View style={{ backgroundColor: onDark ? 'rgba(255,255,255,0.15)' : colors.highlight, borderRadius: 12, padding: 12, minWidth: 260 }}>
      <AppText bold numberOfLines={2} color={onDark ? '#fff' : colors.text}>
        🎵 {a.name}
      </AppText>
      {url ? <Player url={url} onDark={onDark} /> : <ActivityIndicator color={colors.primary} style={{ marginTop: 8 }} />}
    </View>
  );
}

const clock = (s: number) => {
  const t = Math.max(0, Math.floor(s || 0));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = String(t % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
};

/** One big Play/Pause button, plus "back 15 s" / "ahead 15 s" for sermons. */
function Player({ url, onDark }: { url: string; onDark?: boolean }) {
  const player = useAudioPlayer({ uri: url });
  const status = useAudioPlayerStatus(player);
  const size = useFontSize('body');
  const fg = onDark ? '#fff' : colors.primary;
  const skip = (d: number) => player.seekTo(Math.max(0, Math.min(status.duration || 0, status.currentTime + d)));
  const toggle = () => {
    if (status.playing) return player.pause();
    if (status.duration && status.currentTime >= status.duration - 0.5) player.seekTo(0);
    player.play();
  };
  const btn = { height: MIN_TAP, minWidth: MIN_TAP, borderRadius: 30, alignItems: 'center' as const, justifyContent: 'center' as const };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 8 }}>
      <Pressable onPress={() => skip(-15)} accessibilityLabel="Back 15 seconds" style={btn}>
        <Ionicons name="play-back" size={size + 4} color={fg} />
        <AppText variant="caption" color={fg}>15s</AppText>
      </Pressable>
      <Pressable
        onPress={toggle}
        accessibilityRole="button"
        accessibilityLabel={status.playing ? 'Pause' : 'Play'}
        style={{ ...btn, backgroundColor: onDark ? '#fff' : colors.primary, paddingHorizontal: 18, flexDirection: 'row', gap: 6 }}
      >
        <Ionicons name={status.playing ? 'pause' : 'play'} size={size + 6} color={onDark ? colors.primary : '#fff'} />
        <AppText bold color={onDark ? colors.primary : '#fff'}>{status.playing ? 'Pause' : 'Play'}</AppText>
      </Pressable>
      <Pressable onPress={() => skip(15)} accessibilityLabel="Ahead 15 seconds" style={btn}>
        <Ionicons name="play-forward" size={size + 4} color={fg} />
        <AppText variant="caption" color={fg}>15s</AppText>
      </Pressable>
      <AppText variant="caption" color={onDark ? '#fff' : colors.muted}>
        {status.isLoaded ? `${clock(status.currentTime)} / ${clock(status.duration)}` : 'Loading…'}
      </AppText>
    </View>
  );
}
