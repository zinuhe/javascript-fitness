import { useId, useState, useTransition, type ChangeEvent, type FormEvent } from 'react';
import { useMutation, useQueryClient, useSuspenseQuery } from '@tanstack/react-query';
import { Link, getRouteApi, useNavigate } from '@tanstack/react-router';
import {
  EXERCISE_IMAGE_SLOTS,
  Equipment,
  Muscle,
  MuscleGroup,
  type CreateExerciseRequest,
  type Exercise,
  type ExerciseImageSlot,
  type ExerciseProgressPoint,
  type WeightUnit,
} from '@fitness/contracts';
import { ApiError } from '../api/client';
import {
  createExercise,
  deleteExercise,
  deleteExerciseImage,
  exerciseCountsQuery,
  exerciseQuery,
  exercisesQuery,
  progressQuery,
  updateExercise,
  uploadExerciseImage,
} from '../api/queries';
import {
  ErrorMessage,
  equipmentLabel,
  equipmentName,
  fixedPartCount,
  fixedPartKg,
  fixedPartOf,
  formatSessionDate,
  formatShortDate,
  labelize,
  trainingExercises,
} from '../components/ui';
import { MuscleMap, MusclesWorked } from '../components/muscle-map';
import { SetParts } from '../components/bar';
import { BarIcon, DumbbellIcon, PlateIcon } from '../components/icons';
import {
  ExerciseGallery,
  ExerciseThumb,
  SLOT_LABELS,
  exerciseImageUrl,
} from '../components/exercise-images';
import { prepareExerciseImage } from '../components/image-resize';
import {
  formatTableVolume,
  formatWeight,
  formatWholeInOtherUnit,
  useWeightUnit,
} from '../components/units';

/**
 * One or more pieces of equipment as toggle chips. While none is checked every box is
 * `required`, so the browser itself asks for at least one before submitting.
 */
function EquipmentPicker({ initial = [] }: { initial?: Equipment[] }) {
  const [checked, setChecked] = useState(() => new Set(initial));
  const toggle = (value: Equipment) =>
    setChecked((current) => {
      const next = new Set(current);
      if (!next.delete(value)) next.add(value);
      return next;
    });
  return (
    <fieldset className="field-group">
      <legend>Equipment</legend>
      <div className="chips">
        {Object.values(Equipment).map((value) => (
          <label key={value}>
            <input
              type="checkbox"
              name="equipment"
              value={value}
              checked={checked.has(value)}
              required={checked.size === 0}
              onChange={() => toggle(value)}
            />
            <span>{equipmentName(value)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/**
 * Main and secondary muscles as two groups of chips, with the map drawn as they are picked.
 * A muscle is in one group at most: picking it in one disables it in the other.
 */
function MusclePicker({ initial }: { initial?: Exercise }) {
  const [primary, setPrimary] = useState(() => initial?.primaryMuscles ?? []);
  const [secondary, setSecondary] = useState(() => initial?.secondaryMuscles ?? []);
  // In catalog order, whatever order they were ticked in.
  const toggle = (list: Muscle[], muscle: Muscle) =>
    Object.values(Muscle).filter((m) => (m === muscle ? !list.includes(m) : list.includes(m)));
  const group = (
    legend: string,
    name: string,
    chosen: Muscle[],
    other: Muscle[],
    set: (next: Muscle[]) => void,
  ) => (
    <fieldset className="field-group">
      <legend>{legend}</legend>
      <div className="chips">
        {Object.values(Muscle).map((muscle) => (
          <label key={muscle}>
            <input
              type="checkbox"
              name={name}
              value={muscle}
              checked={chosen.includes(muscle)}
              disabled={other.includes(muscle)}
              onChange={() => set(toggle(chosen, muscle))}
            />
            <span>{labelize(muscle)}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
  return (
    <>
      <MuscleMap primary={primary} secondary={secondary} />
      {group('Main muscles', 'primaryMuscles', primary, secondary, setPrimary)}
      {group('Also works', 'secondaryMuscles', secondary, primary, setSecondary)}
    </>
  );
}

/**
 * Name, muscle group, equipment and description, plus "how much" for warm-ups; shared by
 * the add and edit forms (and the warm-up guide's add form).
 */
export function ExerciseFields({
  initial,
  warmup = initial?.warmup ?? false,
}: {
  initial?: Exercise;
  /** A warm-up exercise: asks how much of it to do; bodyweight unless told otherwise. */
  warmup?: boolean;
}) {
  return (
    <>
      <div className="grid-2">
        <label>
          Name
          <input
            name="name"
            maxLength={120}
            autoCapitalize="words"
            defaultValue={initial?.name}
            required
          />
        </label>
        <label>
          Muscle group
          <select name="muscleGroup" required defaultValue={initial?.muscleGroup ?? ''}>
            <option value="" disabled>
              Choose…
            </option>
            {Object.values(MuscleGroup).map((value) => (
              <option key={value} value={value}>
                {labelize(value)}
              </option>
            ))}
          </select>
        </label>
      </div>
      {warmup && (
        <label>
          How much
          <input
            name="dose"
            maxLength={40}
            placeholder="e.g. 10 per side, 30 s"
            defaultValue={initial?.dose}
          />
        </label>
      )}
      <EquipmentPicker
        initial={initial?.equipment ?? (warmup ? [Equipment.Bodyweight] : undefined)}
      />
      <MusclePicker initial={initial} />
      <label>
        Description
        {warmup ? (
          <textarea
            name="description"
            maxLength={500}
            rows={3}
            placeholder="How to do it"
            defaultValue={initial?.description}
          />
        ) : (
          <input
            name="description"
            maxLength={500}
            placeholder="Optional"
            defaultValue={initial?.description}
          />
        )}
      </label>
    </>
  );
}

/**
 * Reads {@link ExerciseFields} back; an empty description (or "how much") is sent as "" to
 * clear it.
 */
export function readExerciseFields(form: HTMLFormElement): CreateExerciseRequest {
  const data = new FormData(form);
  return {
    ...(data.has('dose') ? { dose: String(data.get('dose')).trim() } : {}),
    name: String(data.get('name')).trim(),
    muscleGroup: data.get('muscleGroup') as MuscleGroup,
    // In catalog order, whatever order they were ticked in.
    equipment: Object.values(Equipment).filter((value) => data.getAll('equipment').includes(value)),
    description: String(data.get('description')).trim(),
    primaryMuscles: data.getAll('primaryMuscles') as Muscle[],
    secondaryMuscles: data.getAll('secondaryMuscles') as Muscle[],
  };
}

type SortKey = 'name' | 'sessions';
type CatalogSort = `${SortKey}-${'asc' | 'desc'}`;
const CATALOG_SORTS: CatalogSort[] = ['name-asc', 'name-desc', 'sessions-asc', 'sessions-desc'];

/** Each key starts in its natural direction (A–Z, most done first); a second tap flips it. */
const SORTS: { key: SortKey; label: string; first: CatalogSort; arrows: Record<string, string> }[] =
  [
    { key: 'name', label: 'Name', first: 'name-asc', arrows: { asc: '↓', desc: '↑' } },
    {
      key: 'sessions',
      label: 'Sessions',
      first: 'sessions-desc',
      arrows: { asc: '↓', desc: '↑' },
    },
  ];

/**
 * A view preference kept on this device (sort order, filters). Storage can be missing or
 * throw (private mode); the page then just starts from the default.
 */
function useStoredState<T extends string>(key: string, fallback: T, allowed: readonly T[]) {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(key) as T | null;
      return saved && allowed.includes(saved) ? saved : fallback;
    } catch {
      return fallback;
    }
  });
  const update = (next: T) => {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {
      // Not remembered on this device; still applied now.
    }
  };
  return [value, update] as const;
}

/** "Exercises | Warm-up": the two halves of the catalog, each its own page. */
export function CatalogTabs() {
  // Exact, and whatever the search (`?day=`): "Exercises" is a prefix of the warm-up path.
  const activeOptions = { exact: true, includeSearch: false };
  return (
    <nav className="segmented" aria-label="Catalog">
      <Link to="/exercises" activeOptions={activeOptions}>
        Exercises
      </Link>
      <Link to="/exercises/warmup" activeOptions={activeOptions}>
        Warm-up
      </Link>
    </nav>
  );
}

export function ExercisesPage() {
  const { data: catalog } = useSuspenseQuery(exercisesQuery);
  // Warm-ups have their own page.
  const data = { items: trainingExercises(catalog.items) };
  const { data: counts } = useSuspenseQuery(exerciseCountsQuery);
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [formKey, setFormKey] = useState(0);
  const [sort, setSort] = useStoredState<CatalogSort>(
    'fitness.exercises.sort',
    'name-asc',
    CATALOG_SORTS,
  );
  const [sortKey, sortDir] = sort.split('-') as [SortKey, 'asc' | 'desc'];
  const [unused, setUnused] = useStoredState<'show' | 'hide'>('fitness.exercises.unused', 'show', [
    'show',
    'hide',
  ]);
  const sessions = (id: string) => counts.get(id) ?? 0;

  const create = useMutation({
    mutationFn: createExercise,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: exercisesQuery.queryKey }),
  });

  const needle = query.trim().toLowerCase();
  const matching = needle
    ? data.items.filter((e) =>
        [e.name, labelize(e.muscleGroup), ...e.equipment.map(equipmentName)].some((text) =>
          text.toLowerCase().includes(needle),
        ),
      )
    : data.items;
  // By name or by sessions (name breaks ties), either way; never-done ones hidden on demand.
  const order = sortDir === 'asc' ? 1 : -1;
  const visible = matching
    .filter((e) => unused === 'show' || sessions(e.id) > 0)
    .sort((a, b) =>
      sortKey === 'sessions'
        ? order * (sessions(a.id) - sessions(b.id)) || a.name.localeCompare(b.name)
        : order * a.name.localeCompare(b.name),
    );

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const { description, ...fields } = readExerciseFields(formElement);
    create.mutate(
      { ...fields, description: description || undefined },
      // A new key remounts the fields: reset() alone would not clear the equipment chips.
      { onSuccess: () => setFormKey((k) => k + 1) },
    );
  };

  return (
    <section className="stack">
      <h1>Exercises</h1>
      <CatalogTabs />

      {data.items.length > 0 && (
        <input
          type="search"
          className="search"
          placeholder="Search exercises"
          aria-label="Search exercises"
          autoComplete="off"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      )}

      {data.items.length > 1 && (
        <div className="catalog-tools">
          <div className="segmented" role="radiogroup" aria-label="Sort by">
            {SORTS.map(({ key, label, first, arrows }) => (
              <label key={key}>
                <input
                  type="radio"
                  name="catalogSort"
                  value={key}
                  checked={sortKey === key}
                  // A tap on the active option flips its direction (change doesn't fire then).
                  onClick={() =>
                    setSort(
                      sortKey !== key ? first : `${key}-${sortDir === 'asc' ? 'desc' : 'asc'}`,
                    )
                  }
                  onChange={() => undefined}
                  aria-description={
                    sortKey === key ? (sortDir === 'asc' ? 'ascending' : 'descending') : undefined
                  }
                />
                <span>
                  {label}
                  {sortKey === key && <span aria-hidden="true"> {arrows[sortDir]}</span>}
                </span>
              </label>
            ))}
          </div>
          <div className="chips">
            <label>
              <input
                type="checkbox"
                checked={unused === 'hide'}
                onChange={(e) => setUnused(e.target.checked ? 'hide' : 'show')}
              />
              <span>Hide 0 sessions</span>
            </label>
          </div>
        </div>
      )}

      {data.items.length === 0 ? (
        <p className="card muted empty">No exercises yet.</p>
      ) : visible.length === 0 ? (
        <p className="card muted empty">
          {matching.length > 0
            ? 'No exercises with sessions yet.'
            : `No exercises match “${query.trim()}”.`}
        </p>
      ) : (
        <ul className="card list-rows" aria-label="Exercise catalog">
          {visible.map((exercise) => (
            <li key={exercise.id}>
              <Link
                to="/exercises/$exerciseId"
                params={{ exerciseId: exercise.id }}
                className="list-row with-figure"
              >
                {exercise.images.length > 0 ? (
                  <ExerciseThumb exercise={exercise} />
                ) : (
                  <MuscleMap
                    primary={exercise.primaryMuscles}
                    secondary={exercise.secondaryMuscles}
                    size="small"
                    decorative
                  />
                )}
                <span className="list-row-title">{exercise.name}</span>
                <span className="list-row-meta">
                  {labelize(exercise.muscleGroup)} · {equipmentLabel(exercise.equipment)}
                </span>
                {/* How many of your workouts include it. */}
                <span className="list-row-count" aria-label={`${sessions(exercise.id)} sessions`}>
                  <strong>{sessions(exercise.id)}</strong>
                  <span>{sessions(exercise.id) === 1 ? 'session' : 'sessions'}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}

      <form className="card stack" onSubmit={onSubmit}>
        <h2>Add exercise</h2>
        <ExerciseFields key={formKey} />
        <ErrorMessage error={create.error} />
        <div className="row">
          <button className="button" disabled={create.isPending}>
            {create.isPending ? 'Adding…' : 'Add exercise'}
          </button>
        </div>
      </form>
    </section>
  );
}

/** "Dumbbell ×2": what a session was done with. */
function sessionEquipment(point: ExerciseProgressPoint): string {
  const name = equipmentName(point.equipment ?? '');
  return point.dumbbells ? `${name} ×${point.dumbbells}` : name;
}

/** What a progress chart draws: each session's estimated 1RM, or its volume (total lifted). */
type ChartMetric = 'oneRepMax' | 'volume';

const CHART_METRICS = {
  oneRepMax: {
    value: (p: ExerciseProgressPoint) => p.estimatedOneRepMaxKg,
    name: 'Estimated 1RM',
    title: 'Strength · estimated 1RM',
    hint: 'The most you could lift once, from your best set of the day',
  },
  volume: {
    value: (p: ExerciseProgressPoint) => p.totalVolumeKg,
    name: 'Volume',
    title: 'Total lifted · volume',
    hint: 'Reps × weight of every set of the day, added up',
  },
} satisfies Record<ChartMetric, unknown>;

/**
 * One value per session over time as a small line chart. Pure SVG scaled to its container, so
 * it fits a phone as well as a desktop card; values are also listed in the table below it.
 */
function ProgressChart({
  points,
  metric,
  showEquipment = false,
}: {
  points: ExerciseProgressPoint[];
  metric: ChartMetric;
  /** Name each session's equipment in the tooltip (the "All" view). */
  showEquipment?: boolean;
}) {
  const unit = useWeightUnit();
  const { value, name, title, hint } = CHART_METRICS[metric];
  /** "2416.1 lb (1096 kg)": a session's volume in the user's unit, then the other. */
  const volumeText = (kg: number) => {
    const v = formatTableVolume(kg, unit);
    return `${v.main} (${v.other})`;
  };
  // The session whose sets are shown: hovered, focused or tapped.
  const [active, setActive] = useState<number | null>(null);
  const width = 320;
  const height = 120;
  const pad = 12;
  const values = points.map(value);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const x = (i: number) => pad + (i * (width - 2 * pad)) / (points.length - 1);
  const y = (v: number) => height - pad - ((v - min) / span) * (height - 2 * pad);
  const path = points.map((p, i) => `${x(i)},${y(value(p))}`).join(' ');
  // Sets with a bar or handles show the plates, as logged; the chart and table keep the total.
  type Set = ExerciseProgressPoint['sets'][number];
  const plates = (point: ExerciseProgressPoint, set: Set) =>
    set.weightKg - fixedPartKg(set.barKg, point.equipment, point.dumbbells);
  const setLine = (point: ExerciseProgressPoint, set: Set) =>
    `${set.reps} × ${formatWeight(plates(point, set), unit)}`;
  /** "4 × 12 — 50 lb" when every set of the session was the same, else null. */
  const sameSets = (point: ExerciseProgressPoint) => {
    const [first] = point.sets;
    return point.sets.every(
      (s) => s.reps === first.reps && plates(point, s) === plates(point, first),
    )
      ? `${point.sets.length} × ${first.reps} — ${formatWeight(plates(point, first), unit)}`
      : null;
  };
  const setsSummary = (point: ExerciseProgressPoint) =>
    sameSets(point) ?? point.sets.map((set) => setLine(point, set)).join(', ');
  const shown = active === null ? null : points[active];
  /** "50 lb (23 kg)": a weight in the user's unit, then the other. */
  const both = (kg: number) => `${formatWeight(kg, unit)} (${formatWholeInOtherUnit(kg, unit)})`;
  // The bar, or one handle, of the shown session: listed after its plates.
  const shownBarKg = shown?.sets.find((s) => s.barKg !== undefined)?.barKg;
  const shownHandles = fixedPartOf(shown?.equipment) === 'handle';
  const shownCount = shown ? fixedPartCount(shown.equipment, shown.dumbbells) : 1;
  /** A set's weight: its plates (with their icon) when a bar or handles hold them. */
  const setWeight = (point: ExerciseProgressPoint, set: Set) =>
    set.barKg !== undefined ? (
      <>
        <PlateIcon size="1.1em" /> {both(plates(point, set))}
      </>
    ) : (
      both(set.weightKg)
    );

  return (
    <figure className={metric === 'volume' ? 'chart chart-volume' : 'chart'}>
      {/* What the chart draws, in its line's colour, so the two charts are told apart. */}
      <div className="chart-title">
        <span className="chart-swatch" aria-hidden="true" />
        <strong>{title}</strong>
        <span className="chart-hint">{hint}</span>
      </div>
      <div className="chart-plot">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          role="img"
          aria-label={
            metric === 'volume'
              ? `${name} from ${formatTableVolume(values[0], unit).main} to ${formatTableVolume(values[values.length - 1], unit).main}`
              : `${name} from ${formatWeight(values[0], unit)} to ${formatWeight(values[values.length - 1], unit)}`
          }
        >
          <polyline points={path} className="chart-line" />
          {points.map((p, i) => (
            <circle
              key={p.performedAt}
              cx={x(i)}
              cy={y(value(p))}
              r={3.5}
              className={i === active ? 'active' : undefined}
            />
          ))}
          {/* Larger invisible targets, easy to hover, focus or tap. */}
          {points.map((p, i) => (
            <circle
              key={`hit-${p.performedAt}`}
              cx={x(i)}
              cy={y(value(p))}
              r={12}
              className="chart-hit"
              tabIndex={0}
              role="button"
              aria-label={
                metric === 'volume'
                  ? `${formatSessionDate(p.performedAt)}, volume ${volumeText(p.totalVolumeKg)}`
                  : `${formatSessionDate(p.performedAt)}: ${setsSummary(p)}`
              }
              onMouseEnter={() => setActive(i)}
              onMouseLeave={() => setActive(null)}
              onFocus={() => setActive(i)}
              onBlur={() => setActive(null)}
              onClick={() => setActive((current) => (current === i ? null : i))}
            />
          ))}
        </svg>
        {shown && active !== null && (
          <div
            className="chart-tip"
            role="tooltip"
            style={{
              left: `${(x(active) / width) * 100}%`,
              top: `${(y(value(shown)) / height) * 100}%`,
              // Kept inside the card: points near an edge open the tip towards the middle.
              translate: `${x(active) < width / 3 ? '-12px' : x(active) > (width * 2) / 3 ? 'calc(-100% + 12px)' : '-50%'} calc(-100% - 12px)`,
            }}
          >
            <strong>{formatSessionDate(shown.performedAt)}</strong>
            {showEquipment && shown.equipment && (
              <span className="chart-tip-note">{sessionEquipment(shown)}</span>
            )}
            {metric === 'volume' && (
              <span className="chart-tip-total">Volume {volumeText(shown.totalVolumeKg)}</span>
            )}
            {/* The sets, then what holds the plates: plates first, bar (or handles) last. */}
            {sameSets(shown) ? (
              <div className="chart-tip-sets">
                <span>
                  {shown.sets.length} × {shown.sets[0].reps} reps
                </span>
                <span className="chart-tip-part">
                  {shownBarKg !== undefined ? (
                    <>
                      <PlateIcon size="1.1em" /> Plates {both(plates(shown, shown.sets[0]))}
                    </>
                  ) : (
                    both(shown.sets[0].weightKg)
                  )}
                </span>
              </div>
            ) : (
              <ol>
                {shown.sets.map((set, i) => (
                  <li key={i}>
                    {set.reps} reps · {setWeight(shown, set)}
                  </li>
                ))}
              </ol>
            )}
            {shownBarKg !== undefined && (
              <span className="chart-tip-part">
                {shownHandles ? <DumbbellIcon size="1.1em" /> : <BarIcon size="1.1em" />}{' '}
                {shownHandles ? (shownCount > 1 ? 'Handles' : 'Handle') : 'Bar'}{' '}
                {shownCount > 1 ? `${shownCount} × ` : ''}
                {both(shownBarKg)}
              </span>
            )}
          </div>
        )}
      </div>
      <figcaption className="chart-axis">
        <span>{formatShortDate(points[0].performedAt)}</span>
        <span>{formatShortDate(points[points.length - 1].performedAt)}</span>
      </figcaption>
    </figure>
  );
}

const detailRoute = getRouteApi('/_app/exercises/$exerciseId');

export function ExerciseDetailPage() {
  const { exerciseId } = detailRoute.useParams();
  const { data: exercise } = useSuspenseQuery(exerciseQuery(exerciseId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const remove = useMutation({
    mutationFn: () => deleteExercise(exerciseId),
    onSuccess: async () => {
      queryClient.removeQueries({ queryKey: exerciseQuery(exerciseId).queryKey });
      await queryClient.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      await navigate({ to: exercise.warmup ? '/exercises/warmup' : '/exercises' });
    },
  });

  return (
    <section className="stack">
      <div className="detail-header">
        <div>
          {exercise.warmup ? (
            <Link to="/exercises/warmup" className="muted back-link">
              ← Warm-up
            </Link>
          ) : (
            <Link to="/exercises" className="muted back-link">
              ← Exercises
            </Link>
          )}
          <h1>{exercise.name}</h1>
          <p className="row">
            {exercise.warmup && <span className="tag">Warm-up</span>}
            <span className="tag">{labelize(exercise.muscleGroup)}</span>
            {exercise.equipment.map((value) => (
              <span key={value} className="tag">
                {equipmentName(value)}
              </span>
            ))}
          </p>
          {exercise.dose && (
            <p className="dose">
              <span className="muted">How much:</span> <strong>{exercise.dose}</strong>
            </p>
          )}
          <ExerciseGallery exercise={exercise} />
          {exercise.description && <p className="description">{exercise.description}</p>}
          <MusclesWorked exercise={exercise} />
        </div>
        <div className="detail-actions">
          <Link
            to="/exercises/$exerciseId/edit"
            params={{ exerciseId }}
            className="button secondary"
          >
            Edit
          </Link>
          <button
            type="button"
            className="button danger"
            disabled={remove.isPending}
            onClick={() => {
              if (confirm(`Delete "${exercise.name}" from the catalog?`)) remove.mutate();
            }}
          >
            Delete
          </button>
        </div>
      </div>
      {/* 409 when workouts or routines use it: the API explains why. */}
      <ErrorMessage error={remove.error} />
      {/* Warm-ups are never logged: nothing to chart. */}
      {!exercise.warmup && <ExerciseProgress exercise={exercise} />}
    </section>
  );
}

/** A session's heaviest set (the first one, on a tie). */
const topSet = (point: ExerciseProgressPoint) =>
  point.sets.reduce((top, set) => (set.weightKg > top.weightKg ? set : top), point.sets[0]);

/** Epley estimated one-rep max, as the API computes it; a single rep is its own 1RM. */
const estimateOneRepMax = (weightKg: number, reps: number) =>
  reps <= 1 ? weightKg : weightKg * (1 + reps / 30);

type SessionSet = { point: ExerciseProgressPoint; set: ExerciseProgressPoint['sets'][number] };

/** The heaviest set and the set behind the best estimated 1RM; the latest one on a tie. */
function standoutSets(points: ExerciseProgressPoint[]) {
  let heaviest: SessionSet | undefined;
  let strongest: (SessionSet & { oneRepMaxKg: number }) | undefined;
  for (const point of points) {
    for (const set of point.sets) {
      if (!heaviest || set.weightKg >= heaviest.set.weightKg) heaviest = { point, set };
      const oneRepMaxKg = estimateOneRepMax(set.weightKg, set.reps);
      if (!strongest || oneRepMaxKg >= strongest.oneRepMaxKg) {
        strongest = { point, set, oneRepMaxKg };
      }
    }
  }
  return { heaviest, strongest };
}

/** "100 kg (220 lb)": a stat in the user's unit, with the other one small. */
function StatWeight({ kg, unit }: { kg: number; unit: WeightUnit }) {
  return (
    <>
      {formatWeight(kg, unit)} <span className="hint">({formatWholeInOtherUnit(kg, unit)})</span>
    </>
  );
}

/**
 * What the heaviest set was made of, when a bar or handles are part of its weight:
 * "Plates 80 lb (36 kg)" and "Bar 8 lb (4 kg)", or "2 handles 24 lb (11 kg)".
 */
function HeaviestSetParts({ point, set }: SessionSet) {
  const unit = useWeightUnit();
  const fixedKg = fixedPartKg(set.barKg, point.equipment, point.dumbbells);
  if (fixedKg === 0) return null;
  const count = fixedPartCount(point.equipment, point.dumbbells);
  const part = fixedPartOf(point.equipment) === 'handle' ? 'handle' : 'bar';
  const label = count > 1 ? `${count} ${part}s` : part === 'bar' ? 'Bar' : 'Handle';
  const line = (name: string, kg: number) => (
    <span>
      {name} {formatWeight(kg, unit)}{' '}
      <span className="nowrap">({formatWholeInOtherUnit(kg, unit)})</span>
    </span>
  );
  return (
    <dd className="stat-parts">
      {line('Plates', set.weightKg - fixedKg)}
      {line(label, fixedKg)}
    </dd>
  );
}

/**
 * Best est. 1RM, explained on hover, tap or focus: what the number means and the set it
 * comes from. A focusable tile, since phones have no hover.
 */
function OneRepMaxStat({ kg, from }: { kg: number; from?: SessionSet }) {
  const unit = useWeightUnit();
  const id = useId();
  return (
    <div className="stat-explained" tabIndex={0} aria-describedby={id}>
      <dt>
        Best est. 1RM{' '}
        <span className="stat-info" aria-hidden="true">
          ?
        </span>
      </dt>
      <dd>
        <StatWeight kg={kg} unit={unit} />
      </dd>
      <span id={id} role="tooltip" className="stat-tip">
        <strong>Estimated one-rep max:</strong> the most you could lift for a single rep, estimated
        from your sets with more reps (Epley: weight × (1 + reps ÷ 30)).
        {from && (
          <span className="stat-tip-source">
            {from.set.reps <= 1
              ? `From a single rep of ${formatWeight(from.set.weightKg, unit)}`
              : `From ${formatWeight(from.set.weightKg, unit)} × ${from.set.reps} reps`}{' '}
            on {formatSessionDate(from.point.performedAt)}.
          </span>
        )}
      </span>
    </div>
  );
}

/** Progress over the logged sessions: best numbers, the 1RM chart and one row per session. */
function ExerciseProgress({ exercise }: { exercise: Exercise }) {
  // undefined is "All": every session, whatever the equipment.
  const [equipment, setEquipment] = useState<Equipment | undefined>(undefined);
  const severalEquipment = exercise.equipment.length > 1;
  // A transition keeps the current numbers on screen while the other equipment loads.
  const [switching, startSwitch] = useTransition();
  const { data: progress } = useSuspenseQuery(progressQuery(exercise.id, equipment));
  const unit = useWeightUnit();
  const points = [...progress.points].reverse(); // newest first
  const best = Math.max(0, ...progress.points.map((p) => p.estimatedOneRepMaxKg));
  const heaviest = Math.max(0, ...progress.points.map((p) => p.bestSetWeightKg));
  const standout = standoutSets(progress.points);

  return (
    <div className="card stack" aria-busy={switching}>
      <h2>Your progress</h2>
      {severalEquipment && (
        <div className="segmented" role="radiogroup" aria-label="Progress with">
          {[undefined, ...exercise.equipment].map((value) => (
            <label key={value ?? 'all'}>
              <input
                type="radio"
                name="progressEquipment"
                value={value ?? 'all'}
                checked={equipment === value}
                onChange={() => startSwitch(() => setEquipment(value))}
              />
              <span>{value ? equipmentName(value) : 'All'}</span>
            </label>
          ))}
        </div>
      )}
      {points.length === 0 ? (
        <p className="muted">
          No sets logged for this exercise
          {equipment ? ` with ${equipmentName(equipment).toLowerCase()}` : ''} yet.{' '}
          <Link to="/workouts/new">Log a workout</Link>
        </p>
      ) : (
        <>
          <dl className="stats">
            <OneRepMaxStat kg={best} from={standout.strongest} />
            <div>
              <dt>Heaviest set</dt>
              <dd>
                <StatWeight kg={heaviest} unit={unit} />
              </dd>
              {standout.heaviest && <HeaviestSetParts {...standout.heaviest} />}
            </div>
            <div>
              <dt>Sessions</dt>
              <dd>{points.length}</dd>
            </div>
          </dl>
          {progress.points.length > 1 && (
            <>
              <ProgressChart
                points={progress.points}
                metric="oneRepMax"
                showEquipment={severalEquipment && !equipment}
              />
              <ProgressChart
                points={progress.points}
                metric="volume"
                showEquipment={severalEquipment && !equipment}
              />
            </>
          )}
          <table className="compact">
            <thead>
              <tr>
                <th>#</th>
                <th>Session</th>
                <th>Volume</th>
                <th className="top-set">Top set</th>
                {/* Hidden on phones: the stats above and the chart already show it. */}
                <th className="col-1rm">Est. 1RM</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point, index) => (
                <tr key={point.performedAt}>
                  {/* Session number: the oldest is 1 (rows are newest first). */}
                  <td className="muted">{points.length - index}</td>
                  <td className="wrap-on-phone">
                    <Link to="/workouts/$workoutId" params={{ workoutId: point.workoutId }}>
                      {formatSessionDate(point.performedAt)}
                    </Link>
                    {/* On "All", what each session was done with. */}
                    {severalEquipment && !equipment && point.equipment && (
                      <span className="hint cell-note session-equipment">
                        {sessionEquipment(point)}
                      </span>
                    )}
                  </td>
                  <td className="wrap-on-phone">
                    <span className="nowrap">
                      {formatTableVolume(point.totalVolumeKg, unit).main}
                    </span>{' '}
                    <span className="hint other-unit">
                      ({formatTableVolume(point.totalVolumeKg, unit).other})
                    </span>
                  </td>
                  <td className="wrap-on-phone top-set">
                    <span className="nowrap">{formatWeight(point.bestSetWeightKg, unit)}</span>{' '}
                    <span className="hint other-unit">
                      ({formatWholeInOtherUnit(point.bestSetWeightKg, unit)})
                    </span>
                    {/* What the top set was made of: its plates over its bar (or handles). */}
                    <SetParts
                      {...topSet(point)}
                      equipment={point.equipment}
                      dumbbells={point.dumbbells}
                      unit={unit}
                    />
                  </td>
                  <td className="col-1rm">{formatWeight(point.estimatedOneRepMaxKg, unit)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </div>
  );
}

/**
 * Up to two pictures. Each one is saved as soon as it is picked or removed (it
 * doesn't wait for "Save changes"): the photo is shrunk in the browser, then uploaded.
 */
function ExercisePictures({ exercise }: { exercise: Exercise }) {
  return (
    <section className="card stack" aria-labelledby="pictures-title">
      <div>
        <h2 id="pictures-title">Pictures</h2>
        <p className="muted">
          Up to two. Picture 1 is shown small while logging a workout; tap it to see them large.
          Saved as soon as you pick one.
        </p>
      </div>
      <div className="image-slots">
        {EXERCISE_IMAGE_SLOTS.map((slot) => (
          <PictureSlot key={slot} exercise={exercise} slot={slot} />
        ))}
      </div>
    </section>
  );
}

function PictureSlot({ exercise, slot }: { exercise: Exercise; slot: ExerciseImageSlot }) {
  const queryClient = useQueryClient();
  const image = exercise.images.find((i) => i.slot === slot);
  const label = SLOT_LABELS[slot];

  const saved = async (updated: Exercise) => {
    queryClient.setQueryData(exerciseQuery(exercise.id).queryKey, updated);
    await queryClient.invalidateQueries({ queryKey: exercisesQuery.queryKey });
  };
  const upload = useMutation({
    mutationFn: async (file: File) =>
      uploadExerciseImage(exercise.id, slot, await prepareExerciseImage(file)),
    onSuccess: saved,
  });
  const remove = useMutation({
    mutationFn: () => deleteExerciseImage(exercise.id, slot),
    onSuccess: saved,
  });
  const busy = upload.isPending || remove.isPending;
  const error = upload.error ?? remove.error;

  const onPick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Cleared so picking the same photo again still counts as a change.
    event.target.value = '';
    if (file) upload.mutate(file);
  };

  return (
    <div className="image-slot">
      <span className="image-slot-label">{label}</span>
      {image ? (
        <img
          className="image-slot-preview"
          src={exerciseImageUrl(exercise.id, image, 'thumb')}
          alt={label}
        />
      ) : (
        <span className="image-slot-preview empty">No picture</span>
      )}
      {upload.isPending && <span className="hint">Uploading…</span>}
      <div className="row">
        <label className={`button secondary small${busy ? ' disabled' : ''}`}>
          {image ? 'Replace' : 'Choose…'}
          <input
            type="file"
            accept="image/*"
            className="visually-hidden"
            aria-label={label}
            disabled={busy}
            onChange={onPick}
          />
        </label>
        {image && (
          <button
            type="button"
            className="button secondary small"
            aria-label={`Remove ${label.toLowerCase()}`}
            disabled={busy}
            onClick={() => {
              if (confirm(`Remove ${label.toLowerCase()}?`)) remove.mutate();
            }}
          >
            Remove
          </button>
        )}
      </div>
      {/* Errors from resizing are plain messages, not API problems. */}
      {error instanceof ApiError || !error ? (
        <ErrorMessage error={error} />
      ) : (
        <div className="alert" role="alert">
          <p>{error.message}</p>
        </div>
      )}
    </div>
  );
}

const editRoute = getRouteApi('/_app/exercises/$exerciseId/edit');

export function EditExercisePage() {
  const { exerciseId } = editRoute.useParams();
  const { data: exercise } = useSuspenseQuery(exerciseQuery(exerciseId));
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const save = useMutation({
    mutationFn: (input: CreateExerciseRequest) => updateExercise(exerciseId, input),
    onSuccess: async (updated) => {
      queryClient.setQueryData(exerciseQuery(exerciseId).queryKey, updated);
      await queryClient.invalidateQueries({ queryKey: exercisesQuery.queryKey });
      await navigate({ to: '/exercises/$exerciseId', params: { exerciseId } });
    },
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    save.mutate(readExerciseFields(event.currentTarget));
  };

  return (
    <form className="stack" onSubmit={onSubmit}>
      <div>
        <Link to="/exercises/$exerciseId" params={{ exerciseId }} className="muted back-link">
          ← {exercise.name}
        </Link>
        <h1>Edit exercise</h1>
      </div>
      <div className="card stack">
        <ExerciseFields initial={exercise} />
      </div>
      <ExercisePictures exercise={exercise} />
      <p className="muted">
        {exercise.warmup
          ? 'Changes apply to every routine day that warms up with it.'
          : 'Changes apply everywhere the exercise is used: past workouts, routines and progress.'}
      </p>
      <ErrorMessage error={save.error} />
      <div className="form-actions">
        <button className="button" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : 'Save changes'}
        </button>
        <Link to="/exercises/$exerciseId" params={{ exerciseId }} className="button secondary">
          Cancel
        </Link>
      </div>
    </form>
  );
}
