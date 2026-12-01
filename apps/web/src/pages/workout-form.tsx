import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
  type UseMutationResult,
} from '@tanstack/react-query';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import type {
  Equipment,
  Exercise,
  LastExerciseSets,
  RoutineDay,
  UpdateWorkoutRequest,
  Workout,
} from '@fitness/contracts';
import {
  createWorkout,
  exercisesQuery,
  lastSetsQuery,
  meQuery,
  routinesQuery,
  updateWorkout,
  workoutQuery,
  toInputDate,
  workoutsOnDayQuery,
} from '../api/queries';
import { BarWord, DumbbellSum, Handles } from '../components/bar';
import { ExercisePreview } from '../components/exercise-images';
import { ChevronDownIcon } from '../components/icons';
import { SupersetNote, supersetPairs } from '../components/superset';
import {
  ErrorMessage,
  dayLabel,
  equipmentName,
  fixedPartCount,
  fixedPartKg,
  fixedPartOf,
  formatSessionDate,
  isDumbbell,
  parseDecimal,
  trainingExercises,
  useScrollToOnOpen,
} from '../components/ui';
import {
  WEIGHT_STEP,
  displayWeight,
  formatWeight,
  toKg,
  useWeightUnit,
  weightInputValue,
} from '../components/units';
import type { WeightUnit } from '@fitness/contracts';

const REPS_STEP = 1;

/** Next value for a −/+ tap: starts from 0 when empty, never goes below `min`. */
function stepValue(current: string, delta: number, min: number): string {
  const base = current.trim() === '' ? 0 : parseDecimal(current);
  const next = Math.max(min, (Number.isFinite(base) ? base : 0) + delta);
  return String(Math.round(next * 100) / 100);
}

interface StepperProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  step: number;
  min: number;
  /** Mobile keypad: whole numbers for reps, decimals (with "," or ".") for weight. */
  decimal?: boolean;
  required?: boolean;
  /** Marks the field when the form found a problem with it (the alert says which). */
  invalid?: boolean;
  /** Label for screen readers only: the set rows share one line of column titles. */
  hideLabel?: boolean;
}

/**
 * Number field with large −/+ buttons, built for thumbs at the gym. A text input (not
 * type=number) so iOS shows the right keypad and a decimal comma is accepted.
 */
function Stepper({
  label,
  value,
  onChange,
  step,
  min,
  decimal = false,
  required = false,
  invalid = false,
  hideLabel = false,
}: StepperProps) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className={hideLabel ? 'visually-hidden' : undefined}>
        {label}
      </label>
      <div className="stepper">
        <button
          type="button"
          className="step"
          aria-label={`${label}: decrease`}
          onClick={() => onChange(stepValue(value, -step, min))}
        >
          −
        </button>
        <input
          id={id}
          type="text"
          inputMode={decimal ? 'decimal' : 'numeric'}
          pattern={decimal ? '[0-9]+([.,][0-9]{1,2})?' : '[0-9]+'}
          autoComplete="off"
          enterKeyHint="next"
          value={value}
          // The whole number selected on focus, so typing replaces it. Deferred: iOS Safari
          // puts the caret where the finger landed right after focusing.
          onFocus={(e) => {
            const input = e.currentTarget;
            setTimeout(() => {
              if (document.activeElement === input) input.select();
            }, 0);
          }}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          aria-invalid={invalid || undefined}
        />
        <button
          type="button"
          className="step"
          aria-label={`${label}: increase`}
          onClick={() => onChange(stepValue(value, step, min))}
        >
          +
        </button>
      </div>
    </div>
  );
}

/**
 * "+ bar 27.6 lb = 47.6 lb" under a barbell set. Under a heavy dumbbell one, a row for each
 * dumbbell ("🏋 12 lb + ◎ 10 lb = 22 lb") and their total. The totals show once plates are
 * typed. `barKg` is one bar or handle.
 */
function BarTotal({
  plates,
  barKg,
  kind,
  count,
  unit,
}: {
  plates: string;
  barKg: number | undefined;
  kind: 'bar' | 'handle';
  count: number;
  unit: WeightUnit;
}) {
  if (barKg === undefined) return null;
  const typed = parseDecimal(plates);
  const fixedKg = barKg * count;
  // Added in the user's unit, as typed, so "20 + 24" never shows as 43.9.
  const totalKg =
    plates.trim() !== '' && Number.isFinite(typed)
      ? toKg(typed + displayWeight(fixedKg, unit), unit)
      : undefined;
  if (kind === 'handle') {
    return (
      <p className="hint">
        {totalKg === undefined ? (
          <>
            + <Handles handleKg={barKg} count={count} unit={unit} />
          </>
        ) : (
          <DumbbellSum
            handleKg={barKg}
            platesKg={toKg(typed, unit)}
            totalKg={totalKg}
            count={count}
            unit={unit}
          />
        )}
      </p>
    );
  }
  return (
    <p className="hint">
      + <BarWord barKg={barKg} /> {formatWeight(fixedKg, unit)}
      {totalKg === undefined ? '' : ` = ${formatWeight(totalKg, unit)}`}
    </p>
  );
}

// Inputs hold strings while editing; they are converted once on submit. RPE and rest are
// not editable in this form, but are carried through so editing a workout keeps them.
interface SetDraft {
  reps: string;
  /**
   * In the user's unit (kg or lb), as typed; for a barbell or heavy dumbbell, the plates only.
   */
  weight: string;
  rpe?: number;
  restSeconds?: number;
}

interface ExerciseDraft {
  key: number;
  /** When editing: the saved workout exercise this entry came from. */
  savedId?: string;
  exerciseId: string;
  /** Which of the exercise's equipment is used; '' until an exercise is chosen. */
  equipment: Equipment | '';
  /**
   * The bar or handle saved with this exercise, and the equipment it belongs to: it applies
   * only while that equipment is chosen. Otherwise the user's current bar or handle is used.
   */
  barKg?: number;
  barFor?: Equipment | '';
  /** How many dumbbells (1 or 2); used only while the equipment is dumbbell. */
  dumbbells: number;
  sets: SetDraft[];
  /**
   * The sets are still as pre-filled (not typed over), so switching the equipment may swap
   * them for the last ones done with it.
   */
  pristine: boolean;
}

interface WorkoutDraft {
  /** Day only, `YYYY-MM-DD`: the time of day is not asked for. */
  performedAt: string;
  /** The saved date and time, kept as is when an edit leaves the day unchanged. */
  savedPerformedAt?: string;
  notes: string;
  entries: ExerciseDraft[];
}

const API_FIELDS: Record<string, string> = {
  reps: 'reps',
  weightKg: 'weight',
  rpe: 'RPE',
  restSeconds: 'rest',
  equipment: 'equipment',
  exerciseId: 'exercise',
};

/**
 * Rewrites an API validation detail such as "exercises.4.sets.0.reps must not be less
 * than 1" as "Exercise 5 · Split Squat, set 1: reps must not be less than 1".
 */
function describeApiDetail(detail: string, sentLabels: string[]): string {
  const match = /^exercises\.(\d+)(?:\.sets\.(\d+))?\.(\w+) (.*)$/.exec(detail);
  if (!match) return detail;
  const [, exercise, set, field, rest] = match;
  const label = sentLabels[Number(exercise)] ?? `Exercise ${Number(exercise) + 1}`;
  const where = set === undefined ? label : `${label}, set ${Number(set) + 1}`;
  return `${where}: ${API_FIELDS[field] ?? field} ${rest}`;
}

/** A problem with a typed set, found before sending: names the exercise, set and field. */
interface SetProblem {
  key: number;
  setIndex: number;
  field: 'reps' | 'weight';
  message: string;
}

const MAX_REPS = 1000;
const MAX_WEIGHT_KG = 9999.99;

// A set with neither reps nor weight was not done; an exercise with only such sets was
// skipped (a tired day), and neither is saved.
const isBlankSet = (set: SetDraft) => set.reps.trim() === '' && set.weight.trim() === '';
const isSkipped = (entry: ExerciseDraft) => entry.sets.every(isBlankSet);

let nextKey = 0;
const emptySet = (): SetDraft => ({ reps: '', weight: '' });
const emptyExercise = (): ExerciseDraft => ({
  key: nextKey++,
  exerciseId: '',
  equipment: '',
  dumbbells: 2,
  sets: [emptySet()],
  pristine: true,
});

/** How many dumbbells the last time with this exercise and kind of dumbbell, else two. */
const lastDumbbells = (
  lastSets: LastExerciseSets[],
  exerciseId: string,
  equipment: Equipment | '' | undefined,
) =>
  (isDumbbell(equipment)
    ? lastSets.find((e) => e.exerciseId === exerciseId && e.equipment === equipment)?.dumbbells
    : undefined) ?? 2;

/**
 * Saved sets as form drafts; with a bar or handles (`fixedKg`, all of them), the weight
 * field shows the plates only.
 */
const toSetDrafts = (sets: LastExerciseSets['sets'], unit: WeightUnit, fixedKg = 0): SetDraft[] =>
  sets.map((set) => ({
    reps: String(set.reps),
    weight: weightInputValue(set.weightKg - fixedKg, unit),
    rpe: set.rpe,
    restSeconds: set.restSeconds,
  }));

/** The last sets done with this exercise and equipment, or one empty set the first time. */
function lastSetsFor(
  lastSets: LastExerciseSets[],
  exerciseId: string,
  equipment: Equipment | '',
  unit: WeightUnit,
): SetDraft[] {
  const previous = lastSets.find((e) => e.exerciseId === exerciseId && e.equipment === equipment);
  return previous?.sets.length
    ? toSetDrafts(
        previous.sets,
        unit,
        fixedPartKg(previous.barKg, previous.equipment, previous.dumbbells),
      )
    : [emptySet()];
}

/**
 * The instant to store for a chosen day. Only the day matters, but the routine rotation
 * orders workouts by it: today is now (after anything logged earlier today), an unchanged
 * day keeps its saved time, and any other day is noon there (safe from time-zone shifts).
 */
function performedAtFor(day: string, saved?: string): string {
  if (saved && toInputDate(new Date(saved)) === day) return saved;
  if (day === toInputDate(new Date())) return new Date().toISOString();
  return new Date(`${day}T12:00`).toISOString();
}

function draftFromWorkout(workout: Workout, unit: WeightUnit): WorkoutDraft {
  return {
    performedAt: toInputDate(new Date(workout.performedAt)),
    savedPerformedAt: workout.performedAt,
    notes: workout.notes ?? '',
    entries: workout.exercises.map((entry) => ({
      key: nextKey++,
      savedId: entry.id,
      exerciseId: entry.exerciseId,
      equipment: entry.equipment ?? '',
      barKg: entry.barKg,
      barFor: entry.equipment ?? '',
      dumbbells: entry.dumbbells ?? 2,
      sets: toSetDrafts(
        entry.sets,
        unit,
        fixedPartKg(entry.barKg, entry.equipment, entry.dumbbells),
      ),
      // Logged sets are never swapped behind the user's back.
      pristine: false,
    })),
  };
}

/**
 * A routine day as a ready-to-log draft: its exercises in order, each with the equipment and
 * sets of the last time the user did it (its first equipment and one empty set the first
 * time).
 */
function draftFromRoutineDay(
  day: RoutineDay,
  catalog: Exercise[],
  lastSets: LastExerciseSets[],
  unit: WeightUnit,
): WorkoutDraft {
  return {
    performedAt: toInputDate(new Date()),
    notes: '',
    entries: day.exerciseIds.map((exerciseId) => {
      const options = catalog.find((e) => e.id === exerciseId)?.equipment ?? [];
      // last-sets lists the most recent equipment first.
      const latest = lastSets.find(
        (e) => e.exerciseId === exerciseId && e.equipment && options.includes(e.equipment),
      );
      const equipment = latest?.equipment ?? options[0] ?? '';
      return {
        key: nextKey++,
        exerciseId,
        equipment,
        dumbbells: lastDumbbells(lastSets, exerciseId, equipment),
        sets: lastSetsFor(lastSets, exerciseId, equipment, unit),
        pristine: true,
      };
    }),
  };
}

function useSaveWorkout(mutationFn: (input: UpdateWorkoutRequest) => Promise<Workout>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async (workout) => {
      queryClient.setQueryData(workoutQuery(workout.id).queryKey, workout);
      await queryClient.invalidateQueries({ queryKey: ['workouts'] });
      await queryClient.invalidateQueries({ queryKey: ['progress'] });
      // The routine rotation and the "last time" pre-fill both moved on.
      await queryClient.invalidateQueries({ queryKey: ['routines'] });
      await queryClient.invalidateQueries({ queryKey: ['last-sets'] });
      // The form then opens the saved workout (see onSubmit): only it knows which exercise
      // to land on.
    },
  });
}

const newRoute = getRouteApi('/_app/workouts/new');

/** The routine day `routineDayId` points to, with its routine; null when it is gone. */
function useRoutineDay(routineDayId: string | undefined) {
  const { data: routines } = useSuspenseQuery(routinesQuery);
  for (const routine of routines) {
    const day = routine.days.find((d) => d.id === routineDayId);
    if (day) return { routine, day };
  }
  return null;
}

export function NewWorkoutPage() {
  const { routineDayId } = newRoute.useSearch();
  const found = useRoutineDay(routineDayId);
  const { data: lastSets } = useSuspenseQuery(lastSetsQuery(found?.day.exerciseIds ?? []));
  const { data: catalog } = useSuspenseQuery(exercisesQuery);
  // A new workout never sends null: "no routine day" is simply left out.
  const save = useSaveWorkout(({ routineDayId: dayId, ...input }) =>
    createWorkout({ ...input, ...(dayId ? { routineDayId: dayId } : {}) }),
  );
  const unit = useWeightUnit();

  return (
    <WorkoutForm
      // A different day from Next up / Other days (same route) starts from its own draft.
      key={found?.day.id ?? 'empty'}
      title="Log workout"
      submitLabel="Save workout"
      dayFillsExercises
      initial={() =>
        found
          ? draftFromRoutineDay(found.day, catalog.items, lastSets, unit)
          : { performedAt: toInputDate(new Date()), notes: '', entries: [emptyExercise()] }
      }
      initialRoutineDayId={found?.day.id}
      lastSets={lastSets}
      save={save}
      back={
        <Link to="/workouts" className="muted">
          ← Workouts
        </Link>
      }
      cancel={
        <Link to="/workouts" className="button secondary">
          Cancel
        </Link>
      }
    />
  );
}

const editRoute = getRouteApi('/_app/workouts/$workoutId/edit');

export function EditWorkoutPage() {
  const { workoutId } = editRoute.useParams();
  // Opened from an exercise's pencil: start there, and go back there when leaving.
  const { exercise: openAt } = editRoute.useSearch();
  const { data: workout } = useSuspenseQuery(workoutQuery(workoutId));
  const save = useSaveWorkout((input) => updateWorkout(workoutId, input));
  const unit = useWeightUnit();
  const back = (
    <Link
      to="/workouts/$workoutId"
      params={{ workoutId }}
      search={{ exercise: openAt }}
      className="muted"
    >
      ← Workout
    </Link>
  );
  const cancel = (
    <Link
      to="/workouts/$workoutId"
      params={{ workoutId }}
      search={{ exercise: openAt }}
      className="button secondary"
    >
      Cancel
    </Link>
  );

  return (
    <WorkoutForm
      title="Edit workout"
      submitLabel="Save changes"
      initial={() => draftFromWorkout(workout, unit)}
      initialRoutineDayId={workout.routineDay?.id}
      editingId={workout.id}
      openAt={openAt}
      save={save}
      back={back}
      cancel={cancel}
    />
  );
}

interface WorkoutFormProps {
  /** Heading; a new workout shows its routine day instead once one is chosen. */
  title: string;
  submitLabel: string;
  /**
   * Choosing a routine day loads its exercises (new workouts). Otherwise it only relabels
   * the workout (editing never swaps logged exercises).
   */
  dayFillsExercises?: boolean;
  /** Routine day the session follows; sent with the workout so the rotation advances. */
  initialRoutineDayId?: string;
  /** The workout being edited, which may of course keep its own date. */
  editingId?: string;
  /** Saved workout exercise to open the form at (and return to after saving). */
  openAt?: string;
  /** Lazy initial state: read once, when the form mounts. */
  initial: () => WorkoutDraft;
  /** The last sets per exercise and equipment, to re-fill when the equipment changes. */
  lastSets?: LastExerciseSets[];
  save: UseMutationResult<Workout, Error, UpdateWorkoutRequest>;
  back: ReactNode;
  cancel: ReactNode;
}

function WorkoutForm({
  title,
  submitLabel,
  dayFillsExercises = false,
  initialRoutineDayId,
  editingId,
  openAt,
  initial,
  lastSets: initialLastSets = [],
  save,
  back,
  cancel,
}: WorkoutFormProps) {
  const { data: catalog } = useSuspenseQuery(exercisesQuery);
  const { data: routines } = useSuspenseQuery(routinesQuery);
  const { data: me } = useSuspenseQuery(meQuery);
  const queryClient = useQueryClient();
  const unit = useWeightUnit();
  /**
   * What is added to the plates: the bar of a barbell, the handle of a heavy dumbbell;
   * undefined for other equipment. A saved workout keeps its own bar or handle.
   */
  const barOf = (entry: ExerciseDraft) => {
    const part = fixedPartOf(entry.equipment);
    if (!part) return undefined;
    if (entry.barKg !== undefined && entry.barFor === entry.equipment) return entry.barKg;
    return part === 'bar' ? me.barWeightKg : me.dumbbellHandleKg;
  };
  /** All that is added to each set's plates: the bar once, or one handle per dumbbell. */
  const fixedOf = (entry: ExerciseDraft) => {
    const bar = barOf(entry);
    return bar === undefined ? undefined : bar * fixedPartCount(entry.equipment, entry.dumbbells);
  };
  /** "Plates (lb)" when a bar or handle is added to what is typed, else "Weight (lb)". */
  const weightLabel = (entry: ExerciseDraft) =>
    `${barOf(entry) !== undefined ? 'Plates' : 'Weight'} (${unit})`;
  const navigate = useNavigate();
  const [draft] = useState(initial);
  /** The entry the form opened at; followed by key, so it survives reordering/removals. */
  const openKey = draft.entries.find((e) => e.savedId !== undefined && e.savedId === openAt)?.key;
  useScrollToOnOpen(openKey !== undefined ? `entry-${openKey}` : undefined);
  const [performedAt, setPerformedAt] = useState(draft.performedAt);
  const [notes, setNotes] = useState(draft.notes);
  const [entries, setEntries] = useState<ExerciseDraft[]>(draft.entries);
  const [lastSets, setLastSets] = useState(initialLastSets);
  // '' is "no routine day"; a day that no longer exists shows as none.
  const [routineDayId, setRoutineDayId] = useState(initialRoutineDayId ?? '');
  const selected = routines
    .flatMap((routine) => routine.days.map((day) => ({ routine, day })))
    .find(({ day }) => day.id === routineDayId);
  // The routine day's supersets: each exercise's partner, shown when both are in the form.
  const pairs = selected ? supersetPairs(selected.day) : new Map<string, [string, string]>();
  const exerciseName = (id: string) => catalog.items.find((e) => e.id === id)?.name ?? '';
  // Date, notes and routine day: one line for a routine day's workout (they're set already,
  // and the exercises come first on a phone); tapping it shows the fields.
  const [showDetails, setShowDetails] = useState(!selected);

  const chooseRoutineDay = async (dayId: string) => {
    setRoutineDayId(dayId);
    const day = routines.flatMap((r) => r.days).find((d) => d.id === dayId);
    if (!dayFillsExercises || !day) return;
    // Sets the user typed are only thrown away with their OK.
    const typed = entries.some((e) => !e.pristine);
    if (typed && !confirm(`Replace the exercises with those of ${dayLabel(day)}?`)) return;
    const dayLastSets = await queryClient.fetchQuery(lastSetsQuery(day.exerciseIds));
    setLastSets(dayLastSets);
    setEntries(draftFromRoutineDay(day, catalog.items, dayLastSets, unit).entries);
  };

  const updateEntry = (key: number, change: (entry: ExerciseDraft) => ExerciseDraft) =>
    setEntries((all) => all.map((e) => (e.key === key ? change(e) : e)));

  const updateSet = (key: number, index: number, patch: Partial<SetDraft>) =>
    updateEntry(key, (e) => ({
      ...e,
      sets: e.sets.map((s, i) => (i === index ? { ...s, ...patch } : s)),
      pristine: false,
    }));

  const equipmentOf = (exerciseId: string): Equipment[] =>
    catalog.items.find((e) => e.id === exerciseId)?.equipment ?? [];

  const [nothingDone, setNothingDone] = useState(false);
  const [problems, setProblems] = useState<SetProblem[]>([]);
  // What each sent exercise was, to explain API errors that point at "exercises.4…".
  const [sentLabels, setSentLabels] = useState<string[]>([]);

  /** "Exercise 5 · Split Squat (Dumbbell)", as the user sees it in the form. */
  const entryLabel = (entry: ExerciseDraft) => {
    const exercise = catalog.items.find((e) => e.id === entry.exerciseId);
    const index = entries.findIndex((e) => e.key === entry.key);
    const equipment =
      entry.equipment && (exercise?.equipment.length ?? 0) > 1
        ? ` (${equipmentName(entry.equipment)})`
        : '';
    return `Exercise ${index + 1} · ${exercise?.name ?? 'Unknown exercise'}${equipment}`;
  };

  /** Problems the API would reject, explained in the user's terms before sending. */
  const findProblems = (done: ExerciseDraft[]): SetProblem[] =>
    done.flatMap((entry) =>
      entry.sets.flatMap((set, setIndex): SetProblem[] => {
        if (isBlankSet(set)) return [];
        const where = `${entryLabel(entry)}, set ${setIndex + 1}`;
        const found: SetProblem[] = [];
        const reps = parseDecimal(set.reps);
        if (!Number.isInteger(reps) || reps < 1 || reps > MAX_REPS) {
          found.push({
            key: entry.key,
            setIndex,
            field: 'reps',
            message: `${where}: reps must be a whole number from 1 to ${MAX_REPS} (it says "${set.reps}"). Leave reps and weight empty to skip the set.`,
          });
        }
        const weight = parseDecimal(set.weight);
        if (!Number.isFinite(weight) || weight < 0 || toKg(weight, unit) > MAX_WEIGHT_KG) {
          found.push({
            key: entry.key,
            setIndex,
            field: 'weight',
            message: `${where}: weight must be a number of 0 ${unit} or more (it says "${set.weight}"). Use 0 for bodyweight.`,
          });
        }
        return found;
      }),
    );

  // One workout per date: warn as soon as the chosen day already has another one.
  const dateRef = useRef<HTMLInputElement>(null);
  const { data: sameDay } = useQuery({
    ...workoutsOnDayQuery(performedAt),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(performedAt),
  });
  const taken = sameDay?.items.find((w) => w.id !== editingId);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (taken) {
      // The warning is already under the date: take the user back to it.
      dateRef.current?.focus();
      dateRef.current?.scrollIntoView({ block: 'center' });
      return;
    }
    const done = entries.filter((e) => e.exerciseId !== '' && !isSkipped(e));
    setNothingDone(done.length === 0);
    if (done.length === 0) return;
    const found = findProblems(done);
    setProblems(found);
    if (found.length > 0) return;
    setSentLabels(done.map(entryLabel));
    const request: UpdateWorkoutRequest = {
      performedAt: performedAtFor(performedAt, draft.savedPerformedAt),
      notes: notes.trim() || undefined,
      // null takes an edited workout out of its routine day.
      routineDayId: routineDayId || null,
      exercises: done.map((e) => {
        const bar = barOf(e);
        const fixed = fixedOf(e) ?? 0;
        return {
          exerciseId: e.exerciseId,
          ...(e.equipment ? { equipment: e.equipment } : {}),
          ...(bar !== undefined ? { barKg: bar } : {}),
          ...(isDumbbell(e.equipment) ? { dumbbells: e.dumbbells } : {}),
          sets: e.sets
            .filter((s) => !isBlankSet(s))
            .map((s) => ({
              reps: parseDecimal(s.reps),
              // Sets store the total lifted: the plates typed plus the bar, or plus one
              // handle per dumbbell (the API keeps the weight of one in barKg).
              weightKg: Math.round((toKg(parseDecimal(s.weight), unit) + fixed) * 100) / 100,
              ...(s.rpe !== undefined ? { rpe: s.rpe } : {}),
              ...(s.restSeconds !== undefined ? { restSeconds: s.restSeconds } : {}),
            })),
        };
      }),
    };
    save.mutate(request, {
      // Saved exercises get new ids: find the one the form opened at by its position.
      onSuccess: (workout) => {
        const index = done.findIndex((e) => e.key === openKey);
        const exercise = index === -1 ? undefined : workout.exercises[index]?.id;
        void navigate({
          to: '/workouts/$workoutId',
          params: { workoutId: workout.id },
          search: { exercise },
        });
      },
    });
  };

  // Warm-ups are a guide, never logged.
  const loggable = trainingExercises(catalog.items);
  if (loggable.length === 0) {
    return (
      <section className="card empty">
        <p>The exercise catalog is empty.</p>
        <Link to="/exercises">Add an exercise first</Link>
      </section>
    );
  }

  return (
    <form className="stack" onSubmit={onSubmit}>
      <div className="page-header">
        <div>
          {back}
          {dayFillsExercises && selected ? (
            <>
              <h1>{dayLabel(selected.day)}</h1>
              <p className="muted">{selected.routine.name}</p>
            </>
          ) : (
            <h1>{title}</h1>
          )}
        </div>
      </div>

      {!showDetails && !taken ? (
        <button
          type="button"
          className="card details-summary"
          aria-expanded={false}
          onClick={() => setShowDetails(true)}
        >
          <span className="details-summary-text">
            {[
              /^\d{4}-\d{2}-\d{2}$/.test(performedAt)
                ? formatSessionDate(new Date(`${performedAt}T00:00`).toISOString())
                : performedAt,
              selected ? dayLabel(selected.day) : 'No routine day',
              notes.trim(),
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
          <span className="visually-hidden">: change date, notes or routine day</span>
          <span className="details-summary-chevron">
            <ChevronDownIcon />
          </span>
        </button>
      ) : (
        <div className="card grid-2">
          <label>
            Date
            <input
              ref={dateRef}
              type="date"
              value={performedAt}
              onChange={(e) => setPerformedAt(e.target.value)}
              aria-invalid={taken ? true : undefined}
              aria-describedby={taken ? 'date-taken' : undefined}
              required
            />
            {taken && (
              <span id="date-taken" className="field-error" role="alert">
                You already logged a workout on {formatSessionDate(taken.performedAt)}
                {taken.routineDay ? ` (${dayLabel(taken.routineDay)})` : ''}.{' '}
                <Link to="/workouts/$workoutId/edit" params={{ workoutId: taken.id }}>
                  Edit that one
                </Link>{' '}
                or pick another date.
              </span>
            )}
          </label>
          <label>
            Notes
            <input
              value={notes}
              maxLength={1000}
              placeholder="Optional"
              onChange={(e) => setNotes(e.target.value)}
            />
          </label>
          {routines.length > 0 && (
            <label>
              Routine day
              <select value={routineDayId} onChange={(e) => void chooseRoutineDay(e.target.value)}>
                <option value="">No routine day</option>
                {routines.map((routine) => (
                  <optgroup key={routine.id} label={routine.name}>
                    {routine.days.map((day) => (
                      <option key={day.id} value={day.id}>
                        {dayLabel(day)}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {entries.map((entry, entryIndex) => (
        // Named via aria-labelledby: a <legend> only names its fieldset as the first child,
        // and here the title shares a row with the remove button.
        <fieldset
          key={entry.key}
          id={`entry-${entry.key}`}
          className="card stack scroll-target"
          aria-labelledby={`exercise-${entry.key}-title`}
        >
          <div className="row between">
            <div className="row">
              {/* The chosen exercise's picture (tap: large); its muscle figure without one. */}
              <ExercisePreview exercise={catalog.items.find((e) => e.id === entry.exerciseId)} />
              <span id={`exercise-${entry.key}-title`} className="legend">
                Exercise {entryIndex + 1}
              </span>
            </div>
            {entries.length > 1 && (
              <button
                type="button"
                className="button secondary small"
                aria-label={`Remove exercise ${entryIndex + 1}`}
                onClick={() => setEntries((all) => all.filter((e) => e.key !== entry.key))}
              >
                Remove
              </button>
            )}
          </div>
          <select
            aria-label="Exercise"
            value={entry.exerciseId}
            onChange={(e) =>
              updateEntry(entry.key, (d) => ({
                ...d,
                exerciseId: e.target.value,
                equipment: equipmentOf(e.target.value)[0] ?? '',
                dumbbells: lastDumbbells(lastSets, e.target.value, equipmentOf(e.target.value)[0]),
              }))
            }
            // Only an exercise with sets needs choosing; an empty one is just skipped.
            required={!isSkipped(entry)}
          >
            <option value="">Choose an exercise…</option>
            {loggable.map((exercise) => (
              <option key={exercise.id} value={exercise.id}>
                {exercise.name}
              </option>
            ))}
          </select>
          {(() => {
            const pair = pairs.get(entry.exerciseId);
            const partner = pair && (pair[0] === entry.exerciseId ? pair[1] : pair[0]);
            return (
              pair &&
              partner &&
              entries.some((e) => e.exerciseId === partner) && (
                <SupersetNote
                  partner={exerciseName(partner)}
                  first={exerciseName(pair[0])}
                  second={exerciseName(pair[1])}
                />
              )
            );
          })()}
          {equipmentOf(entry.exerciseId).length > 1 && (
            <div
              className="segmented"
              role="radiogroup"
              aria-label={`Equipment for exercise ${entryIndex + 1}`}
            >
              {equipmentOf(entry.exerciseId).map((value) => (
                <label key={value}>
                  <input
                    type="radio"
                    name={`equipment-${entry.key}`}
                    value={value}
                    checked={entry.equipment === value}
                    onChange={() =>
                      updateEntry(entry.key, (d) => ({
                        ...d,
                        equipment: value,
                        sets: d.pristine
                          ? lastSetsFor(lastSets, d.exerciseId, value, unit)
                          : d.sets,
                        dumbbells: d.pristine
                          ? lastDumbbells(lastSets, d.exerciseId, value)
                          : d.dumbbells,
                      }))
                    }
                  />
                  <span>{equipmentName(value)}</span>
                </label>
              ))}
            </div>
          )}
          {isDumbbell(entry.equipment) && (
            <div
              className="segmented"
              role="radiogroup"
              aria-label={`Dumbbells for exercise ${entryIndex + 1}`}
            >
              {[1, 2].map((count) => (
                <label key={count}>
                  <input
                    type="radio"
                    name={`dumbbells-${entry.key}`}
                    value={count}
                    checked={entry.dumbbells === count}
                    onChange={() => updateEntry(entry.key, (d) => ({ ...d, dumbbells: count }))}
                  />
                  <span>{count === 1 ? '1 dumbbell' : '2 dumbbells'}</span>
                </label>
              ))}
            </div>
          )}

          {entry.exerciseId !== '' && isSkipped(entry) && (
            <p className="hint">Left empty: skipped, not saved.</p>
          )}
          {/* One line of column titles, then a row per set: number, reps, weight, remove. */}
          <div className="set-labels" aria-hidden="true">
            <span>#</span>
            <span>Reps</span>
            <span>{weightLabel(entry)}</span>
          </div>
          {entry.sets.map((set, setIndex) => (
            <div key={setIndex} className="set" role="group" aria-label={`Set ${setIndex + 1}`}>
              <span className="set-number" aria-hidden="true">
                {setIndex + 1}
              </span>
              <Stepper
                label="Reps"
                hideLabel
                value={set.reps}
                step={REPS_STEP}
                min={1}
                required={!isBlankSet(set)}
                invalid={problems.some(
                  (p) => p.key === entry.key && p.setIndex === setIndex && p.field === 'reps',
                )}
                onChange={(reps) => updateSet(entry.key, setIndex, { reps })}
              />
              <Stepper
                label={weightLabel(entry)}
                hideLabel
                value={set.weight}
                step={WEIGHT_STEP[unit]}
                min={0}
                required={!isBlankSet(set)}
                invalid={problems.some(
                  (p) => p.key === entry.key && p.setIndex === setIndex && p.field === 'weight',
                )}
                decimal
                onChange={(weight) => updateSet(entry.key, setIndex, { weight })}
              />
              <button
                type="button"
                className="icon-button set-remove"
                aria-label={`Remove set ${setIndex + 1}`}
                disabled={entry.sets.length === 1}
                onClick={() =>
                  updateEntry(entry.key, (d) => ({
                    ...d,
                    sets: d.sets.filter((_, i) => i !== setIndex),
                    pristine: false,
                  }))
                }
              >
                ✕
              </button>
              <BarTotal
                plates={set.weight}
                barKg={barOf(entry)}
                kind={fixedPartOf(entry.equipment) ?? 'bar'}
                count={fixedPartCount(entry.equipment, entry.dumbbells)}
                unit={unit}
              />
            </div>
          ))}
          <button
            type="button"
            className="button secondary small"
            onClick={() =>
              updateEntry(entry.key, (d) => {
                // Pre-fill from the previous set: most sets repeat reps and weight.
                const last = d.sets[d.sets.length - 1];
                return {
                  ...d,
                  sets: [...d.sets, last ? { ...last } : emptySet()],
                  pristine: false,
                };
              })
            }
          >
            + Add set
          </button>
        </fieldset>
      ))}

      <button
        type="button"
        className="button secondary"
        onClick={() => setEntries((all) => [...all, emptyExercise()])}
      >
        + Add exercise
      </button>

      {nothingDone && (
        <div className="alert" role="alert">
          <p>Fill in at least one set to save the workout.</p>
        </div>
      )}
      {problems.length > 0 && (
        <div className="alert" role="alert">
          <p>Some sets need fixing before saving:</p>
          <ul>
            {problems.map((p) => (
              <li key={`${p.key}-${p.setIndex}-${p.field}`}>{p.message}</li>
            ))}
          </ul>
        </div>
      )}
      <ErrorMessage
        error={save.error}
        describe={(detail) => describeApiDetail(detail, sentLabels)}
      />
      {/* Sticky on phones: Save stays under the thumb however long the session gets. */}
      <div className="form-actions">
        <button className="button" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : submitLabel}
        </button>
        {cancel}
      </div>
    </form>
  );
}
