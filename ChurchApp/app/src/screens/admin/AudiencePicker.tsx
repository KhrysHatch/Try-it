import React from 'react';
import { AppText, Choice, ToggleRow } from '../../components/ui';
import { useGroups } from '../../services/data';
import { colors } from '../../theme';

/** "Everyone" or a set of groups (e.g. just Music Ministry + Deacons). */
export default function AudiencePicker({
  groups,
  onChange,
  everyoneLabel = 'Everyone',
}: {
  groups: string[] | null; // null = everyone
  onChange: (g: string[] | null) => void;
  everyoneLabel?: string;
}) {
  const { items } = useGroups();
  return (
    <>
      <Choice
        options={[
          { label: everyoneLabel, value: 'all' },
          { label: 'Only certain groups', value: 'groups' },
        ]}
        value={groups === null ? 'all' : 'groups'}
        onChange={(v) => onChange(v === 'all' ? null : [])}
      />
      {groups !== null &&
        (items.length === 0 ? (
          <AppText color={colors.muted}>No groups yet. Create them under Groups & Members.</AppText>
        ) : (
          items.map((g) => (
            <ToggleRow
              key={g.id}
              label={g.name}
              value={groups.includes(g.id)}
              onChange={(on) => onChange(on ? [...groups, g.id] : groups.filter((x) => x !== g.id))}
            />
          ))
        ))}
    </>
  );
}
