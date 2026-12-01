import { useId, useState } from 'react';
import type { RoutineDay } from '@fitness/contracts';
import { SupersetIcon } from './icons';

/** The superset each exercise of a day is part of, by id: its pair, in the day's order. */
export function supersetPairs(day: Pick<RoutineDay, 'exerciseIds' | 'supersets'>) {
  const pairs = new Map<string, [string, string]>();
  for (const position of day.supersets) {
    const [first, second] = [day.exerciseIds[position], day.exerciseIds[position + 1]];
    if (!first || !second) continue;
    pairs.set(first, [first, second]);
    pairs.set(second, [first, second]);
  }
  return pairs;
}

/**
 * "⛓ Superset with Triceps Pushdown", which a tap opens into how to do it, for the days you
 * don't remember: a set of one, straight into a set of the other, then the rest.
 */
export function SupersetNote({
  partner,
  first,
  second,
}: {
  /** The other exercise of the pair. */
  partner: string;
  /** The pair in the day's order. */
  first: string;
  second: string;
}) {
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <span className="superset-note">
      <button
        type="button"
        className="superset-badge"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((value) => !value)}
      >
        <SupersetIcon size="1.1em" /> Superset with {partner}
      </button>
      {open && (
        <span id={id} className="superset-help">
          A superset is two exercises back to back. Do a set of {first}, then go straight to a set
          of {second} without resting. Rest only after both, then repeat for each set.
        </span>
      )}
    </span>
  );
}
