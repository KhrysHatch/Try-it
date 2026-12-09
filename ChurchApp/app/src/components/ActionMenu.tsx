import React from 'react';
import { Modal, Pressable, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { AppText, BigButton } from './ui';
import { colors } from '../theme';

export interface MenuAction {
  label: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  onPress: () => void;
  danger?: boolean;
}

/** A large, plain list of choices (instead of small pop-up menus or long-press tricks). */
export default function ActionMenu({
  visible,
  title,
  actions,
  onClose,
}: {
  visible: boolean;
  title?: string;
  actions: MenuAction[];
  onClose: () => void;
}) {
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable
        onPress={onClose}
        accessibilityLabel="Close menu"
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end', alignItems: 'center' }}
      >
        <Pressable
          onPress={() => {}}
          style={{ width: '100%', maxWidth: 820, backgroundColor: colors.background, padding: 18, paddingBottom: 34, borderTopLeftRadius: 20, borderTopRightRadius: 20 }}
        >
          {title ? (
            <AppText bold numberOfLines={2} style={{ marginBottom: 10 }}>
              {title}
            </AppText>
          ) : null}
          {actions.map((a) => (
            <BigButton
              key={a.label}
              icon={a.icon}
              label={a.label}
              variant={a.danger ? 'danger' : 'secondary'}
              onPress={() => {
                onClose();
                a.onPress();
              }}
            />
          ))}
          <View style={{ height: 6 }} />
          <BigButton label="Cancel" onPress={onClose} />
        </Pressable>
      </Pressable>
    </Modal>
  );
}
