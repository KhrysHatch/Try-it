import React from 'react';
import { useNavigation } from '@react-navigation/native';
import type { NativeStackNavigationProp } from '@react-navigation/native-stack';
import { colors } from '../theme';
import { AppText, BigButton, EmptyState, Loading, MenuRow, Screen } from '../components/ui';
import { isForMe, useChannels } from '../services/data';
import { useAuth } from '../services/auth';
import type { RootStackParamList } from '../navigation';

export default function CommunityScreen() {
  const nav = useNavigation<NativeStackNavigationProp<RootStackParamList>>();
  const { profile, isAdmin, isActive, myGroups } = useAuth();
  const { items, loading } = useChannels(isActive);
  const visible = items.filter((c) => isForMe(c.groups, myGroups, isAdmin));

  if (!isActive) {
    return (
      <Screen>
        <EmptyState
          text={
            profile?.status === 'suspended'
              ? 'Your account is turned off. Please call the church office.'
              : 'Chat rooms open once the church office approves your account. Thank you for your patience!'
          }
        />
      </Screen>
    );
  }
  if (loading) return <Loading />;
  return (
    <Screen>
      <AppText color={colors.muted} style={{ marginBottom: 14 }}>
        Pick a topic to read and join the conversation.
      </AppText>
      {visible.length === 0 && <EmptyState text="No chat rooms yet." />}
      {visible.map((c) => (
        <MenuRow
          key={c.id}
          icon={c.postPolicy === 'leaders' ? 'megaphone-outline' : c.groups.length ? 'lock-closed-outline' : 'chatbubbles-outline'}
          label={c.name}
          detail={c.lastMessageText ? `Latest: ${c.lastMessageText}` : c.description}
          onPress={() => nav.navigate('Channel', { channelId: c.id, name: c.name })}
        />
      ))}
      {isAdmin && (
        <BigButton variant="secondary" icon="add-circle-outline" label="New Chat Room" onPress={() => nav.navigate('NewChannel')} />
      )}
    </Screen>
  );
}
