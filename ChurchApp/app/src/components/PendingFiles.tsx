import React from 'react';
import { Image, Pressable, ScrollView, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText } from './ui';
import { colors } from '../theme';
import type { PendingFile } from '../services/media';

/** Photos/audio chosen but not yet sent, each with a big "Remove" button. */
export default function PendingFiles({ files, onChange }: { files: PendingFile[]; onChange: (f: PendingFile[]) => void }) {
  if (files.length === 0) return null;
  return (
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
          <Pressable onPress={() => onChange(files.filter((_, j) => j !== i))} accessibilityLabel={`Remove ${f.name}`} style={{ marginTop: 4, padding: 4 }}>
            <AppText bold color={colors.danger}>Remove</AppText>
          </Pressable>
        </View>
      ))}
    </ScrollView>
  );
}
