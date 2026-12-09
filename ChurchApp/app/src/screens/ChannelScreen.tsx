import React, { useMemo, useState } from 'react';
import { FlatList, Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, TextInput, View } from 'react-native';
import { collection, deleteDoc, doc, serverTimestamp, setDoc, updateDoc, where } from 'firebase/firestore';
import { Ionicons } from '@expo/vector-icons';
import { useHeaderHeight } from '@react-navigation/elements';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../firebase';
import { colors, MIN_TAP, useFontSize } from '../theme';
import { AppText, BigButton, EmptyState } from '../components/ui';
import ActionMenu, { MenuAction } from '../components/ActionMenu';
import Attachments from '../components/Attachments';
import { showAlert } from '../services/dialog';
import { useAuth } from '../services/auth';
import { useCollection, useDoc, useMessages } from '../services/data';
import { formatDateTime } from '../services/format';
import { pickAudio, pickPhotos, PendingFile, uploadAttachments } from '../services/media';
import type { RootStackParamList } from '../navigation';
import type { Channel, Message } from '../types';

type Props = NativeStackScreenProps<RootStackParamList, 'Channel'>;

export default function ChannelScreen({ route }: Props) {
  const { channelId } = route.params;
  const { user, profile, isAdmin, myGroups, ledGroups } = useAuth();
  const { items } = useMessages(channelId);
  const channel = useDoc<Channel>(`channels/${channelId}`);
  const { items: pinnedRaw } = useCollection<Message>(`channels/${channelId}/messages`, [where('pinned', '==', true)], [channelId]);
  const pinned = useMemo(
    () => [...pinnedRaw].sort((a, b) => (b.pinnedAt?.toMillis() ?? 0) - (a.pinnedAt?.toMillis() ?? 0)),
    [pinnedRaw],
  );
  const [text, setText] = useState('');
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [progress, setProgress] = useState<number | null>(null);
  const [menuFor, setMenuFor] = useState<Message | null>(null);
  const [showAllPinned, setShowAllPinned] = useState(false);
  const fontSize = useFontSize('body');
  const headerHeight = useHeaderHeight();

  const roomGroups = channel?.groups ?? [];
  const leadsRoom = roomGroups.some((g) => ledGroups.includes(g));
  const canSee = roomGroups.length === 0 || isAdmin || roomGroups.some((g) => myGroups.includes(g));
  // Mirrors firestore.rules / storage.rules.
  const canPost = canSee && (channel?.postPolicy !== 'leaders' || isAdmin || leadsRoom);
  const canModerate = isAdmin || leadsRoom;
  const canAttach = isAdmin;

  async function addFiles(pick: () => Promise<PendingFile[]>) {
    try {
      const picked = await pick();
      setFiles((f) => [...f, ...picked].slice(0, 6));
    } catch (e: any) {
      showAlert('Could not open that file', e?.message ?? '');
    }
  }

  async function send() {
    const body = text.trim();
    if ((!body && files.length === 0) || !user || progress !== null) return;
    const ref = doc(collection(db, 'channels', channelId, 'messages'));
    try {
      let attachments;
      if (files.length) {
        setProgress(0);
        attachments = await uploadAttachments(channelId, ref.id, files, setProgress);
      }
      await setDoc(ref, {
        text: body,
        uid: user.uid,
        authorName: profile?.displayName ?? 'Member',
        createdAt: serverTimestamp(),
        ...(attachments ? { attachments } : {}),
      });
      const preview = body || (files.some((f) => f.type === 'image') ? '📷 Photo' : '🎵 Audio');
      setText('');
      setFiles([]);
      // Only open rooms show a preview of the latest message in the room list;
      // private group rooms never expose message text there.
      const isOpen = roomGroups.length === 0;
      await updateDoc(doc(db, 'channels', channelId), {
        lastMessageAt: serverTimestamp(),
        ...(isOpen ? { lastMessageText: `${profile?.displayName?.split(' ')[0] ?? ''}: ${preview}`.slice(0, 80) } : {}),
      }).catch(() => {});
    } catch (e: any) {
      showAlert('Message not sent', e?.message ?? 'Please try again.');
    } finally {
      setProgress(null);
    }
  }

  function actionsFor(m: Message): MenuAction[] {
    const out: MenuAction[] = [];
    if (canModerate) {
      out.push(
        m.pinned
          ? { label: 'Unpin from top', icon: 'pin-outline', onPress: () => setPin(m, false) }
          : { label: 'Pin to top of room', icon: 'pin', onPress: () => setPin(m, true) },
      );
    }
    if (m.uid === user?.uid || canModerate) {
      out.push({
        label: 'Delete message',
        icon: 'trash-outline',
        danger: true,
        onPress: () =>
          showAlert('Delete this message?', m.text || 'This message and its photos/audio will be removed.', [
            { text: 'Keep it', style: 'cancel' },
            { text: 'Delete', style: 'destructive', onPress: () => deleteDoc(doc(db, 'channels', channelId, 'messages', m.id)) },
          ]),
      });
    }
    return out;
  }

  function setPin(m: Message, on: boolean) {
    updateDoc(doc(db, 'channels', channelId, 'messages', m.id), {
      pinned: on,
      pinnedAt: serverTimestamp(),
      pinnedBy: user!.uid,
    }).catch((e) => showAlert('Not allowed', e?.message ?? ''));
  }

  const renderMessage = (m: Message, inPinnedBar = false) => {
    const mine = m.uid === user?.uid && !inPinnedBar;
    const hasMenu = actionsFor(m).length > 0;
    return (
      <View
        key={m.id}
        accessibilityLabel={`${m.authorName} said ${m.text}`}
        style={{
          alignSelf: inPinnedBar ? 'stretch' : mine ? 'flex-end' : 'flex-start',
          maxWidth: inPinnedBar ? undefined : '88%',
          backgroundColor: mine ? colors.primary : colors.card,
          borderWidth: mine ? 0 : 1,
          borderColor: m.pinned && !inPinnedBar ? colors.accent : colors.border,
          borderRadius: 16,
          padding: 14,
          marginVertical: 6,
        }}
      >
        <View style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
          <View style={{ flexShrink: 1, flexGrow: 1 }}>
            {(!mine || m.pinned) && (
              <AppText bold color={mine ? '#FFE3C2' : colors.accent}>
                {m.pinned && !inPinnedBar ? '📌 ' : ''}
                {mine ? 'You' : m.authorName}
              </AppText>
            )}
            {m.text ? <AppText color={mine ? colors.primaryText : colors.text}>{m.text}</AppText> : null}
          </View>
          {hasMenu && (
            <Pressable
              onPress={() => setMenuFor(m)}
              accessibilityRole="button"
              accessibilityLabel="Message options"
              hitSlop={12}
              style={{ marginLeft: 8, minWidth: 44, minHeight: 36, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name="ellipsis-horizontal-circle" size={fontSize + 10} color={mine ? '#fff' : colors.muted} />
            </Pressable>
          )}
        </View>
        {m.attachments?.length ? <Attachments items={m.attachments} onDark={mine} /> : null}
        {m.createdAt && (
          <AppText variant="caption" color={mine ? '#DCE6F2' : colors.muted}>
            {formatDateTime(m.createdAt.toDate())}
          </AppText>
        )}
      </View>
    );
  };

  const visiblePinned = showAllPinned ? pinned : pinned.slice(0, 1);

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      {pinned.length > 0 && (
        <View style={{ backgroundColor: colors.highlight, borderBottomWidth: 2, borderColor: colors.accent, paddingHorizontal: 14, paddingTop: 10, maxHeight: '45%' }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
            <AppText bold>📌 Pinned{pinned.length > 1 ? ` (${pinned.length})` : ''}</AppText>
            {pinned.length > 1 && (
              <Pressable onPress={() => setShowAllPinned(!showAllPinned)} accessibilityRole="button" style={{ padding: 8 }}>
                <AppText bold color={colors.primary}>
                  {showAllPinned ? 'Show less' : `Show all ${pinned.length}`}
                </AppText>
              </Pressable>
            )}
          </View>
          <ScrollView>{visiblePinned.map((m) => renderMessage(m, true))}</ScrollView>
        </View>
      )}

      <FlatList
        inverted
        data={items}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 14 }}
        ListEmptyComponent={<EmptyState text="No messages yet. Say hello!" />}
        renderItem={({ item }) => renderMessage(item)}
      />

      {!canPost ? (
        <View style={{ padding: 16, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          <AppText color={colors.muted} style={{ textAlign: 'center' }}>
            Only church leaders post in this room. You can read everything here.
          </AppText>
        </View>
      ) : (
        <View style={{ borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card, padding: 10 }}>
          {files.length > 0 && (
            <ScrollView horizontal style={{ marginBottom: 8 }} contentContainerStyle={{ gap: 8 }}>
              {files.map((f, i) => (
                <View key={`${f.uri}-${i}`} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 6, alignItems: 'center', width: 110 }}>
                  {f.type === 'image' ? (
                    <Image source={{ uri: f.uri }} style={{ width: 96, height: 72, borderRadius: 6 }} />
                  ) : (
                    <View style={{ width: 96, height: 72, alignItems: 'center', justifyContent: 'center' }}>
                      <Ionicons name="musical-notes" size={34} color={colors.primary} />
                      <AppText variant="caption" numberOfLines={1}>{f.name}</AppText>
                    </View>
                  )}
                  <Pressable
                    onPress={() => setFiles(files.filter((_, j) => j !== i))}
                    accessibilityLabel={`Remove ${f.name}`}
                    style={{ marginTop: 4, padding: 4 }}
                  >
                    <AppText bold color={colors.danger}>Remove</AppText>
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
          {progress !== null && (
            <AppText bold color={colors.primary} style={{ marginBottom: 6 }}>
              Uploading… {Math.round(progress * 100)}%
            </AppText>
          )}
          {canAttach && (
            <View style={{ flexDirection: 'row', gap: 10, marginBottom: 6 }}>
              <BigButton variant="secondary" icon="image-outline" label="Photo" onPress={() => addFiles(pickPhotos)} style={{ flex: 1, marginVertical: 0 }} disabled={progress !== null} />
              <BigButton variant="secondary" icon="musical-notes-outline" label="Audio" onPress={() => addFiles(pickAudio)} style={{ flex: 1, marginVertical: 0 }} disabled={progress !== null} />
            </View>
          )}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end' }}>
            <TextInput
              value={text}
              onChangeText={setText}
              placeholder={files.length ? 'Add a caption (optional)…' : 'Type a message…'}
              placeholderTextColor={colors.muted}
              multiline
              accessibilityLabel="Type a message"
              style={{
                flex: 1,
                fontSize,
                minHeight: MIN_TAP,
                maxHeight: 160,
                borderWidth: 2,
                borderColor: colors.border,
                borderRadius: 14,
                paddingHorizontal: 14,
                paddingTop: 14,
                color: colors.text,
              }}
            />
            <Pressable
              onPress={send}
              disabled={progress !== null}
              accessibilityRole="button"
              accessibilityLabel="Send message"
              style={{
                marginLeft: 10,
                height: MIN_TAP,
                paddingHorizontal: 18,
                borderRadius: 14,
                backgroundColor: colors.primary,
                opacity: progress !== null ? 0.5 : 1,
                flexDirection: 'row',
                alignItems: 'center',
              }}
            >
              <Ionicons name="send" size={fontSize} color="#fff" />
              <AppText bold color="#fff" style={{ marginLeft: 8 }}>
                Send
              </AppText>
            </Pressable>
          </View>
        </View>
      )}

      <ActionMenu
        visible={!!menuFor}
        title={menuFor ? `${menuFor.authorName}: ${menuFor.text || (menuFor.attachments?.[0]?.type === 'audio' ? '🎵 Audio' : '📷 Photo')}` : ''}
        actions={menuFor ? actionsFor(menuFor) : []}
        onClose={() => setMenuFor(null)}
      />
    </KeyboardAvoidingView>
  );
}
