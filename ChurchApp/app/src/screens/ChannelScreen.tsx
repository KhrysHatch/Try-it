import { showAlert } from '../services/dialog';
import React, { useState } from 'react';
import { FlatList, KeyboardAvoidingView, Platform, Pressable, TextInput, View } from 'react-native';
import { addDoc, collection, deleteDoc, doc, serverTimestamp, updateDoc } from 'firebase/firestore';
import { Ionicons } from '@expo/vector-icons';
import { useHeaderHeight } from '@react-navigation/elements';
import type { NativeStackScreenProps } from '@react-navigation/native-stack';
import { db } from '../firebase';
import { colors, MIN_TAP, useFontSize } from '../theme';
import { AppText, EmptyState } from '../components/ui';
import { useAuth } from '../services/auth';
import { useDoc, useMessages } from '../services/data';
import { formatDateTime } from '../services/format';
import type { RootStackParamList } from '../navigation';
import type { Channel, Message } from '../types';

type Props = NativeStackScreenProps<RootStackParamList, 'Channel'>;

export default function ChannelScreen({ route }: Props) {
  const { channelId } = route.params;
  const { user, profile, isAdmin, myGroups, ledGroups } = useAuth();
  const { items } = useMessages(channelId);
  const channel = useDoc<Channel>(`channels/${channelId}`);
  const [text, setText] = useState('');
  const fontSize = useFontSize('body');
  const headerHeight = useHeaderHeight();

  const roomGroups = channel?.groups ?? [];
  const leadsRoom = roomGroups.some((g) => ledGroups.includes(g));
  const canSee = roomGroups.length === 0 || isAdmin || roomGroups.some((g) => myGroups.includes(g));
  // Mirrors firestore.rules: who may post and who may remove others' messages.
  const canPost = canSee && (channel?.postPolicy !== 'leaders' || isAdmin || leadsRoom);
  const canModerate = isAdmin || leadsRoom;

  async function send() {
    const body = text.trim();
    if (!body || !user) return;
    setText('');
    try {
      await addDoc(collection(db, 'channels', channelId, 'messages'), {
        text: body,
        uid: user.uid,
        authorName: profile?.displayName ?? 'Member',
        createdAt: serverTimestamp(),
      });
      // Only open rooms show a preview of the latest message in the room list;
      // private group rooms (e.g. Deacons) never expose message text there.
      const isOpen = (channel?.groups ?? []).length === 0;
      await updateDoc(doc(db, 'channels', channelId), {
        lastMessageAt: serverTimestamp(),
        ...(isOpen ? { lastMessageText: `${profile?.displayName?.split(' ')[0] ?? ''}: ${body}`.slice(0, 80) } : {}),
      }).catch(() => {});
    } catch (e: any) {
      setText(body);
      showAlert('Message not sent', e?.message ?? 'Please try again.');
    }
  }

  function onLongPress(m: Message) {
    if (m.uid !== user?.uid && !canModerate) return;
    showAlert('Delete this message?', m.text, [
      { text: 'Keep it', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteDoc(doc(db, 'channels', channelId, 'messages', m.id)) },
    ]);
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      keyboardVerticalOffset={headerHeight}
    >
      <FlatList
        inverted
        data={items}
        keyExtractor={(m) => m.id}
        contentContainerStyle={{ padding: 14 }}
        ListEmptyComponent={<EmptyState text="No messages yet. Say hello!" />}
        renderItem={({ item: m }) => {
          const mineMsg = m.uid === user?.uid;
          return (
            <Pressable
              onLongPress={() => onLongPress(m)}
              accessibilityLabel={`${m.authorName} said ${m.text}`}
              style={{
                alignSelf: mineMsg ? 'flex-end' : 'flex-start',
                maxWidth: '88%',
                backgroundColor: mineMsg ? colors.primary : colors.card,
                borderWidth: mineMsg ? 0 : 1,
                borderColor: colors.border,
                borderRadius: 16,
                padding: 14,
                marginVertical: 6,
              }}
            >
              {!mineMsg && (
                <AppText bold color={colors.accent}>
                  {m.authorName}
                </AppText>
              )}
              <AppText color={mineMsg ? colors.primaryText : colors.text}>{m.text}</AppText>
              {m.createdAt && (
                <AppText variant="caption" color={mineMsg ? '#DCE6F2' : colors.muted}>
                  {formatDateTime(m.createdAt.toDate())}
                </AppText>
              )}
            </Pressable>
          );
        }}
      />
      {!canPost ? (
        <View style={{ padding: 16, borderTopWidth: 1, borderColor: colors.border, backgroundColor: colors.card }}>
          <AppText color={colors.muted} style={{ textAlign: 'center' }}>
            Only church leaders post in this room. You can read everything here.
          </AppText>
        </View>
      ) : (
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'flex-end',
          padding: 10,
          borderTopWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.card,
        }}
      >
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder="Type a message…"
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
          accessibilityRole="button"
          accessibilityLabel="Send message"
          style={{
            marginLeft: 10,
            height: MIN_TAP,
            paddingHorizontal: 18,
            borderRadius: 14,
            backgroundColor: colors.primary,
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
      )}
    </KeyboardAvoidingView>
  );
}
