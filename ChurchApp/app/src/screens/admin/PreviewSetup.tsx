import React, { useState } from 'react';
import { useNavigation } from '@react-navigation/native';
import { AppText, BigButton, Card, Choice, ToggleRow } from '../../components/ui';
import { colors } from '../../theme';
import { useAuth } from '../../services/auth';
import { useGroups } from '../../services/data';

/** Lets an admin or leader see the app as a regular member would. */
export default function PreviewSetup() {
  const { setPreview } = useAuth();
  const { items: groups } = useGroups();
  const nav = useNavigation();
  const [kind, setKind] = useState<'member' | 'pending'>('member');
  const [chosen, setChosen] = useState<string[]>([]);

  function start() {
    setPreview({ status: kind === 'pending' ? 'pending' : 'active', groups: kind === 'pending' ? [] : chosen });
    nav.navigate('Tabs' as never);
  }

  return (
    <Card>
      <AppText color={colors.muted} style={{ marginBottom: 10 }}>
        See exactly what members see — no admin tools, only the groups you pick.
      </AppText>
      <Choice
        options={[
          { label: 'An approved member', value: 'member' as const },
          { label: 'Someone waiting for approval', value: 'pending' as const },
        ]}
        value={kind}
        onChange={setKind}
      />
      {kind === 'member' && (
        <>
          <AppText bold>In these groups:</AppText>
          {groups.map((g) => (
            <ToggleRow
              key={g.id}
              label={`${g.visibility === 'unlisted' ? '🔒 ' : ''}${g.name}`}
              value={chosen.includes(g.id)}
              onChange={(on) => setChosen(on ? [...chosen, g.id] : chosen.filter((x) => x !== g.id))}
            />
          ))}
        </>
      )}
      <BigButton icon="eye-outline" label="Start Preview" onPress={start} />
    </Card>
  );
}
