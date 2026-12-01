import { Fragment, useState, type FormEvent } from 'react';
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
  type UseMutationResult,
} from '@tanstack/react-query';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import type { CreateRoutineRequest, Exercise, Routine } from '@fitness/contracts';
import {
  activateRoutine,
  createRoutine,
  deleteRoutine,
  exercisesQuery,
  routineQuery,
  routinesQuery,
  updateRoutine,
} from '../api/queries';
import {
  ErrorMessage,
  dayLabel,
  exerciseNames,
  trainingExercises,
  warmupExercises,
} from '../components/ui';
import { SupersetIcon } from '../components/icons';
import { SupersetNote, supersetPairs } from '../components/superset';

/** Routines changed: every routine query, including "next day", is stale. */
const refreshRoutines = (queryClient: ReturnType<typeof useQueryClient>) =>
  queryClient.invalidateQueries({ queryKey: ['routines'] });

// ── List ──────────────────────────────────────────────────────────────────────

export function RoutinesPage() {
  const { data: routines } = useSuspenseQuery(routinesQuery);

  return (
    <section className="stack">
      <div className="page-header">
        <h1>Routines</h1>
        <Link to="/routines/new" className="button">
          New routine
        </Link>
      </div>

      {routines.length === 0 ? (
        <div className="card empty">
          <p>No routines yet.</p>
          <p className="muted">
            A routine is a cycle of days — for example Push, Pull and Legs — that repeats in order.
            Logging a day moves you to the next one.
          </p>
          <Link to="/routines/new">Create your first routine</Link>
        </div>
      ) : (
        <ul className="list">
          {routines.map((routine) => (
            <li key={routine.id}>
              <Link
                to="/routines/$routineId"
                params={{ routineId: routine.id }}
                className="card link-card"
              >
                <div className="row between">
                  <strong>{routine.name}</strong>
                  {routine.isActive && <span className="badge">Active</span>}
                </div>
                <p className="card-meta">
                  {routine.days.length} {routine.days.length === 1 ? 'day' : 'days'}
                </p>
                <p className="muted">{routine.days.map((day) => dayLabel(day)).join(' · ')}</p>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ── Detail ────────────────────────────────────────────────────────────────────

const detailRoute = getRouteApi('/_app/routines/$routineId');

export function RoutineDetailPage() {
  const { routineId } = detailRoute.useParams();
  const { data: routine } = useSuspenseQuery(routineQuery(routineId));
  const { data: catalog } = useSuspenseQuery(exercisesQuery);
  const names = exerciseNames(catalog.items);
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const activate = useMutation({
    mutationFn: () => activateRoutine(routineId),
    onSuccess: () => refreshRoutines(queryClient),
  });
  const remove = useMutation({
    mutationFn: () => deleteRoutine(routineId),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: routineQuery(routineId).queryKey });
      await refreshRoutines(queryClient);
      // Workouts lose their routine label.
      await queryClient.invalidateQueries({ queryKey: ['workouts'] });
      await navigate({ to: '/routines' });
    },
  });

  return (
    <section className="stack">
      <div className="detail-header">
        <div>
          <Link to="/routines" className="muted back-link">
            ← Routines
          </Link>
          <h1>{routine.name}</h1>
          <p className="muted">
            {routine.days.length} {routine.days.length === 1 ? 'day' : 'days'}, repeated in order
            {routine.isActive && ' · Active'}
          </p>
        </div>
        <div className="detail-actions">
          <Link to="/routines/$routineId/edit" params={{ routineId }} className="button secondary">
            Edit
          </Link>
          <button
            type="button"
            className="button danger"
            disabled={remove.isPending}
            onClick={() => {
              if (confirm('Delete this routine? Your logged workouts are kept.')) remove.mutate();
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {!routine.isActive && (
        <button
          type="button"
          className="button"
          disabled={activate.isPending}
          onClick={() => activate.mutate()}
        >
          {activate.isPending ? 'Activating…' : 'Follow this routine'}
        </button>
      )}
      <ErrorMessage error={activate.error ?? remove.error} />

      {routine.days.map((day) => (
        <article key={day.id} className="card stack-tight">
          <h2>{dayLabel(day)}</h2>
          <ol className="exercise-list">
            {day.exerciseIds.map((exerciseId, index) => {
              const pair = supersetPairs(day).get(exerciseId);
              const name = (id: string) => names.get(id) ?? 'Unknown exercise';
              return (
                <li key={`${exerciseId}-${index}`}>
                  <Link to="/exercises/$exerciseId" params={{ exerciseId }}>
                    {names.get(exerciseId) ?? 'Unknown exercise'}
                  </Link>
                  {pair && (
                    <SupersetNote
                      partner={name(pair[0] === exerciseId ? pair[1] : pair[0])}
                      first={name(pair[0])}
                      second={name(pair[1])}
                    />
                  )}
                </li>
              );
            })}
          </ol>
          {day.warmupExerciseIds.length > 0 && (
            <p className="muted">
              Warm-up:{' '}
              {day.warmupExerciseIds.map((exerciseId, index) => (
                <Fragment key={`${exerciseId}-${index}`}>
                  {index > 0 && ' · '}
                  <Link to="/exercises/$exerciseId" params={{ exerciseId }}>
                    {names.get(exerciseId) ?? 'Unknown exercise'}
                  </Link>
                </Fragment>
              ))}
            </p>
          )}
        </article>
      ))}
    </section>
  );
}

// ── Editor (new / edit) ───────────────────────────────────────────────────────

interface DayDraft {
  key: number;
  /** Set for days that already exist, so the API keeps them (and their history). */
  id?: string;
  name: string;
  exerciseIds: string[];
  /** Per exercise: done as a superset with the next one. */
  supersets: boolean[];
  warmupExerciseIds: string[];
}

let nextKey = 0;
const emptyDay = (): DayDraft => ({
  key: nextKey++,
  name: '',
  exerciseIds: [],
  supersets: [],
  warmupExerciseIds: [],
});

/** Moves the item at `index` by `delta` positions (no-op at the ends). */
function move<T>(items: T[], index: number, delta: number): T[] {
  const target = index + delta;
  if (target < 0 || target >= items.length) return items;
  const copy = [...items];
  [copy[index], copy[target]] = [copy[target], copy[index]];
  return copy;
}

export function NewRoutinePage() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: createRoutine,
    onSuccess: async (routine) => {
      await refreshRoutines(queryClient);
      await navigate({ to: '/routines/$routineId', params: { routineId: routine.id } });
    },
  });

  return (
    <RoutineForm
      title="New routine"
      submitLabel="Create routine"
      initialName=""
      initialDays={() => [emptyDay()]}
      save={save}
      cancelTo={null}
    />
  );
}

const editRoute = getRouteApi('/_app/routines/$routineId/edit');

export function EditRoutinePage() {
  const { routineId } = editRoute.useParams();
  const { data: routine } = useSuspenseQuery(routineQuery(routineId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const save = useMutation({
    mutationFn: (input: CreateRoutineRequest) => updateRoutine(routineId, input),
    onSuccess: async (updated) => {
      queryClient.setQueryData(routineQuery(routineId).queryKey, updated);
      await refreshRoutines(queryClient);
      await queryClient.invalidateQueries({ queryKey: ['workouts'] });
      await navigate({ to: '/routines/$routineId', params: { routineId } });
    },
  });

  return (
    <RoutineForm
      title="Edit routine"
      submitLabel="Save changes"
      initialName={routine.name}
      initialDays={() =>
        routine.days.map((day) => ({
          key: nextKey++,
          id: day.id,
          name: day.name ?? '',
          exerciseIds: [...day.exerciseIds],
          supersets: day.exerciseIds.map((_, index) => day.supersets.includes(index)),
          warmupExerciseIds: [...day.warmupExerciseIds],
        }))
      }
      save={save}
      cancelTo={routineId}
    />
  );
}

/**
 * A day's exercises, or its warm-up: in order, each one movable and removable, and a picker
 * that adds one at the end. With `supersets`, each exercise but the last can be joined to the
 * next one (a superset); the flag moves with its exercise.
 */
function DayExerciseList({
  ids,
  onChange,
  supersets,
  names,
  options,
  listLabel,
  addLabel,
  addPrompt,
  empty,
}: {
  ids: string[];
  onChange: (ids: string[], supersets: boolean[]) => void;
  supersets?: boolean[];
  names: Map<string, string>;
  options: Exercise[];
  listLabel: string;
  addLabel: string;
  addPrompt: string;
  empty: string;
}) {
  const flags = ids.map((_, index) => supersets?.[index] ?? false);
  const linked = (index: number) => index < ids.length - 1 && flags[index];
  return (
    <>
      {ids.length === 0 ? (
        <p className="muted">{empty}</p>
      ) : (
        <ol className="edit-list" aria-label={listLabel}>
          {ids.map((exerciseId, index) => {
            const exerciseName = names.get(exerciseId) ?? 'Unknown exercise';
            return (
              <li
                key={`${exerciseId}-${index}`}
                className={
                  [
                    linked(index) && 'superset-first',
                    index > 0 && linked(index - 1) && 'superset-second',
                  ]
                    .filter(Boolean)
                    .join(' ') || undefined
                }
              >
                <span className="edit-list-name">{exerciseName}</span>
                {supersets && index < ids.length - 1 && (
                  <button
                    type="button"
                    className="icon-button superset-toggle"
                    aria-pressed={flags[index]}
                    aria-label={`Superset ${exerciseName} with ${names.get(ids[index + 1]) ?? 'the next exercise'}`}
                    title="Superset with the next exercise"
                    onClick={() =>
                      onChange(
                        ids,
                        flags.map((flag, i) => (i === index ? !flag : flag)),
                      )
                    }
                  >
                    <SupersetIcon />
                  </button>
                )}
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${exerciseName} up`}
                  disabled={index === 0}
                  onClick={() => onChange(move(ids, index, -1), move(flags, index, -1))}
                >
                  ↑
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Move ${exerciseName} down`}
                  disabled={index === ids.length - 1}
                  onClick={() => onChange(move(ids, index, 1), move(flags, index, 1))}
                >
                  ↓
                </button>
                <button
                  type="button"
                  className="icon-button"
                  aria-label={`Remove ${exerciseName}`}
                  onClick={() =>
                    onChange(
                      ids.filter((_, i) => i !== index),
                      flags.filter((_, i) => i !== index),
                    )
                  }
                >
                  ✕
                </button>
              </li>
            );
          })}
        </ol>
      )}

      {/* Picking an option adds it right away and resets the picker (fast on a phone). */}
      <select
        aria-label={addLabel}
        value=""
        onChange={(e) => {
          if (e.target.value) onChange([...ids, e.target.value], [...flags, false]);
        }}
      >
        <option value="">{addPrompt}</option>
        {options.map((exercise) => (
          <option key={exercise.id} value={exercise.id}>
            {exercise.name}
          </option>
        ))}
      </select>
    </>
  );
}

interface RoutineFormProps {
  title: string;
  submitLabel: string;
  initialName: string;
  initialDays: () => DayDraft[];
  save: UseMutationResult<Routine, Error, CreateRoutineRequest>;
  /** Routine to return to on cancel; null goes back to the list. */
  cancelTo: string | null;
}

function RoutineForm({
  title,
  submitLabel,
  initialName,
  initialDays,
  save,
  cancelTo,
}: RoutineFormProps) {
  const { data: catalog } = useSuspenseQuery(exercisesQuery);
  const names = exerciseNames(catalog.items);
  const training = trainingExercises(catalog.items);
  const warmups = warmupExercises(catalog.items);
  const [name, setName] = useState(initialName);
  const [days, setDays] = useState<DayDraft[]>(initialDays);
  const [problem, setProblem] = useState<string | null>(null);

  const updateDay = (key: number, change: (day: DayDraft) => DayDraft) =>
    setDays((all) => all.map((day) => (day.key === key ? change(day) : day)));

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    const empty = days.findIndex((day) => day.exerciseIds.length === 0);
    if (empty !== -1) {
      setProblem(`Day ${empty + 1} needs at least one exercise.`);
      return;
    }
    setProblem(null);
    save.mutate({
      name: name.trim(),
      days: days.map((day) => ({
        ...(day.id ? { id: day.id } : {}),
        ...(day.name.trim() ? { name: day.name.trim() } : {}),
        exerciseIds: day.exerciseIds,
        // The last exercise has no next one to pair with.
        supersets: day.supersets.flatMap((flag, index) =>
          flag && index < day.exerciseIds.length - 1 ? [index] : [],
        ),
        warmupExerciseIds: day.warmupExerciseIds,
      })),
    });
  };

  if (training.length === 0) {
    return (
      <section className="card empty">
        <p>The exercise catalog is empty.</p>
        <Link to="/exercises">Add an exercise first</Link>
      </section>
    );
  }

  const cancel =
    cancelTo === null ? (
      <Link to="/routines" className="button secondary">
        Cancel
      </Link>
    ) : (
      <Link to="/routines/$routineId" params={{ routineId: cancelTo }} className="button secondary">
        Cancel
      </Link>
    );

  return (
    <form className="stack" onSubmit={onSubmit}>
      <div className="page-header">
        <div>
          <Link to="/routines" className="muted back-link">
            ← Routines
          </Link>
          <h1>{title}</h1>
        </div>
      </div>

      <div className="card">
        <label>
          Routine name
          <input
            value={name}
            maxLength={80}
            placeholder="e.g. Push / Pull / Legs"
            autoCapitalize="words"
            onChange={(e) => setName(e.target.value)}
            required
          />
        </label>
      </div>

      {days.map((day, dayIndex) => (
        <fieldset key={day.key} className="card stack" aria-labelledby={`day-${day.key}-title`}>
          <div className="row between">
            <span id={`day-${day.key}-title`} className="legend">
              Day {dayIndex + 1}
            </span>
            <div className="toolbar">
              <button
                type="button"
                className="icon-button"
                aria-label={`Move day ${dayIndex + 1} up`}
                disabled={dayIndex === 0}
                onClick={() => setDays((all) => move(all, dayIndex, -1))}
              >
                ↑
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Move day ${dayIndex + 1} down`}
                disabled={dayIndex === days.length - 1}
                onClick={() => setDays((all) => move(all, dayIndex, 1))}
              >
                ↓
              </button>
              <button
                type="button"
                className="icon-button"
                aria-label={`Remove day ${dayIndex + 1}`}
                disabled={days.length === 1}
                onClick={() => setDays((all) => all.filter((d) => d.key !== day.key))}
              >
                ✕
              </button>
            </div>
          </div>
          <label>
            Day name
            <input
              value={day.name}
              maxLength={60}
              placeholder="Optional, e.g. Push"
              autoCapitalize="words"
              onChange={(e) => updateDay(day.key, (d) => ({ ...d, name: e.target.value }))}
            />
          </label>

          <DayExerciseList
            ids={day.exerciseIds}
            supersets={day.supersets}
            onChange={(exerciseIds, supersets) =>
              updateDay(day.key, (d) => ({ ...d, exerciseIds, supersets }))
            }
            names={names}
            options={training}
            listLabel={`Exercises of day ${dayIndex + 1}`}
            addLabel={`Add exercise to day ${dayIndex + 1}`}
            addPrompt="+ Add exercise…"
            empty="No exercises yet."
          />
          {/* Once there are warm-up exercises (Exercises → Warm-up), each day picks its own. */}
          {(warmups.length > 0 || day.warmupExerciseIds.length > 0) && (
            <div className="stack-tight day-warmup">
              <span className="legend">Warm-up</span>
              <DayExerciseList
                ids={day.warmupExerciseIds}
                onChange={(warmupExerciseIds) =>
                  updateDay(day.key, (d) => ({ ...d, warmupExerciseIds }))
                }
                names={names}
                options={warmups}
                listLabel={`Warm-up of day ${dayIndex + 1}`}
                addLabel={`Add warm-up to day ${dayIndex + 1}`}
                addPrompt="+ Add warm-up…"
                empty="No warm-up."
              />
            </div>
          )}
        </fieldset>
      ))}

      <button
        type="button"
        className="button secondary"
        onClick={() => setDays((all) => [...all, emptyDay()])}
      >
        + Add day
      </button>

      {problem && (
        <div className="alert" role="alert">
          <p>{problem}</p>
        </div>
      )}
      <ErrorMessage error={save.error} />
      <div className="form-actions">
        <button className="button" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : submitLabel}
        </button>
        {cancel}
      </div>
    </form>
  );
}
