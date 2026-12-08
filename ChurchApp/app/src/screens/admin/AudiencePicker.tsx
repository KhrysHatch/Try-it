import React from 'react';
import { AppText, Choice, ToggleRow } from '../../components/ui';
import { useGroups } from '../../services/data';
import { colors } from '../../theme';

/**
 * "Everyone" or a set of groups (e.g. just Music Ministry + Deacons).
 * Leaders get `limitTo` = the groups they lead and no "Everyone" option.
 */
export default function AudiencePicker({
  groups,
  onChange,
  everyoneLabel = 'Everyone',
  limitTo,
}: {
  groups: string[] | null; // null = everyone
  onChange: (g: string[] | null) => void;
  everyoneLabel?: string;
  limitTo?: string[];
}) {
  const { items } = useGroups();
  const choices = limitTo ? items.filter((g) => limitTo.includes(g.id)) : items;
  return (
    <>
      {!limitTo && (
        <Choice
          options={[
            { label: everyoneLabel, value: 'all' },
            { label: 'Only certain groups', value: 'groups' },
          ]}
          value={groups === null ? 'all' : 'groups'}
          onChange={(v) => onChange(v === 'all' ? null : [])}
        />
      )}
      {groups !== null &&
        (choices.length === 0 ? (
          <AppText color={colors.muted}>No groups yet. Create them under Groups.</AppText>
        ) : (
          choices.map((g) => (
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
