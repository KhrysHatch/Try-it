import React from 'react';
import { Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './ui';
import { useAuth } from '../services/auth';
import { useGroups } from '../services/data';

/** Always-visible bar while an admin/leader previews the member view. */
export default function PreviewBanner() {
  const { preview, setPreview } = useAuth();
  const { items: groups } = useGroups();
  const insets = useSafeAreaInsets();
  if (!preview) return null;
  const names = preview.groups.map((id) => groups.find((g) => g.id === id)?.name ?? id);
  const who =
    preview.status === 'pending'
      ? 'someone waiting for approval'
      : names.length
        ? `a member of ${names.join(', ')}`
        : 'a member in no groups';
  return (
    <Pressable
      onPress={() => setPreview(null)}
      accessibilityRole="button"
      accessibilityLabel="Exit preview"
      style={{ backgroundColor: '#5B2A86', paddingTop: insets.top + 8, paddingBottom: 10, paddingHorizontal: 16 }}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Ionicons name="eye-outline" size={26} color="#fff" />
        <View style={{ flex: 1, marginHorizontal: 10 }}>
          <AppText bold color="#fff">Previewing as {who}</AppText>
          <AppText variant="caption" color="#EEE3F7">Anything you do still counts as you.</AppText>
        </View>
        <AppText bold color="#fff">Exit ✕</AppText>
      </View>
    </Pressable>
  );
}
