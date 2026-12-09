import React from 'react';
import { View } from 'react-native';
import { colors } from '../../theme';
import { AppText, BigButton, Card, EmptyState, Screen } from '../../components/ui';
import { useAuth } from '../../services/auth';
import { showAlert } from '../../services/dialog';
import { formatDateTime } from '../../services/format';
import { decide, usePendingRequests } from '../../services/joinRequests';
import type { JoinRequest } from '../../types';

/** Leaders see requests for their groups; admins see all. */
export default function JoinRequestsScreen() {
  const { user } = useAuth();
  const { items } = usePendingRequests();
  const sorted = [...items].sort((a, b) => (a.createdAt?.toMillis() ?? 0) - (b.createdAt?.toMillis() ?? 0));

  function act(r: JoinRequest, approve: boolean) {
    showAlert(
      approve ? `Add ${r.displayName} to ${r.groupName}?` : `Decline ${r.displayName}’s request?`,
      approve
        ? 'They’ll see the group’s chat, earlier announcements and events right away.'
        : 'They won’t get a notification. The app will suggest they talk with you or the church office.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: approve ? 'Add them' : 'Decline',
          style: approve ? 'default' : 'destructive',
          onPress: () => decide(r, approve, user!.uid).catch((e) => showAlert('Not allowed', e?.message ?? '')),
        },
      ],
    );
  }

  return (
    <Screen>
      {sorted.length === 0 && <EmptyState text="No one is waiting to join. 🎉" />}
      {sorted.map((r) => (
        <Card key={r.id}>
          <AppText bold>{r.displayName}</AppText>
          <AppText>would like to join {r.groupName}</AppText>
          {r.createdAt && (
            <AppText variant="caption" color={colors.muted}>
              Asked {formatDateTime(r.createdAt.toDate())}
            </AppText>
          )}
          <View style={{ flexDirection: 'row', gap: 10, marginTop: 8 }}>
            <BigButton label="Add" icon="checkmark" onPress={() => act(r, true)} style={{ flex: 1 }} />
            <BigButton variant="secondary" label="Decline" onPress={() => act(r, false)} style={{ flex: 1 }} />
          </View>
        </Card>
      ))}
    </Screen>
  );
}
