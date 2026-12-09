import React from 'react';
import { AppText, BigButton } from '../components/ui';
import { colors } from '../theme';
import { showAlert } from '../services/dialog';
import { useAuth } from '../services/auth';
import { askToJoin, withdrawRequest } from '../services/joinRequests';
import type { Group, JoinRequest } from '../types';

/** "Ask to Join" / "Request sent" / "Talk to the office", depending on the member's request. */
export default function JoinButton({ group, request }: { group: Group; request?: JoinRequest }) {
  const { profile, isActive } = useAuth();
  if (!profile || !isActive || group.visibility === 'unlisted') return null;

  if (request?.status === 'pending') {
    return (
      <>
        <AppText bold color={colors.success} style={{ marginTop: 8 }}>
          ✓ Request sent. The group’s leader will be in touch.
        </AppText>
        <BigButton variant="secondary" label="Withdraw request" onPress={() => withdrawRequest(request)} />
      </>
    );
  }
  if (request?.status === 'declined') {
    return (
      <AppText color={colors.muted} style={{ marginTop: 8 }}>
        To join this group, please talk with the church office or the group’s leader.
      </AppText>
    );
  }
  return (
    <BigButton
      icon="hand-right-outline"
      label="Ask to Join"
      onPress={() =>
        showAlert(`Ask to join ${group.name}?`, 'The group’s leader and the church office will get your request.', [
          { text: 'Not now', style: 'cancel' },
          {
            text: 'Ask to Join',
            onPress: () =>
              askToJoin(group, profile, request).catch((e) => showAlert('Could not send the request', e?.message ?? '')),
          },
        ])
      }
    />
  );
}
