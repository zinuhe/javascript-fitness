import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Equipment, Muscle, MuscleGroup } from '@fitness/contracts';
import { apiState, seedExercise, seedRoutine, seedWorkout } from '../test/api';
import { currentUrl, renderApp, signedInAs } from '../test/render';

/** The chart's tooltip (a session's sets), not the Best est. 1RM explanation. */
const SESSION_TIP = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) /;
const chartTip = () => screen.getByRole('tooltip', { name: SESSION_TIP });

describe('exercise catalog', () => {
  it('lists exercises alphabetically with readable labels', async () => {
    signedInAs();
    seedExercise({
      name: 'Pull-up',
      muscleGroup: MuscleGroup.Back,
      equipment: [Equipment.Bodyweight],
    });
    seedExercise({
      name: 'Burpee',
      muscleGroup: MuscleGroup.FullBody,
      equipment: [Equipment.Bodyweight],
    });

    renderApp('/exercises');

    const list = await screen.findByRole('list', { name: 'Exercise catalog' });
    const rows = within(list)
      .getAllByRole('link')
      .map((link) =>
        [...link.querySelectorAll('.list-row-title, .list-row-meta')].map((p) => p.textContent),
      );
    expect(rows).toEqual([
      ['Burpee', 'Full body · Bodyweight'],
      ['Pull-up', 'Back · Bodyweight'],
    ]);
  });

  it('shows in how many of your workouts each exercise was done', async () => {
    const me = signedInAs();
    const squat = seedExercise({ name: 'Squat' });
    seedExercise({ name: 'Plank' });
    for (const day of ['01', '02']) {
      seedWorkout(me.id, {
        performedAt: `2026-07-${day}T16:00:00.000Z`,
        exercises: [{ exerciseId: squat.id, sets: [{ reps: 5, weightKg: 100 }] }],
      });
    }

    renderApp('/exercises');

    const list = await screen.findByRole('list', { name: 'Exercise catalog' });
    const count = (name: string) =>
      within(within(list).getByRole('link', { name: new RegExp(`^${name}`) })).getByLabelText(
        /sessions$/,
      );
    expect(count('Squat')).toHaveAccessibleName('2 sessions');
    expect(count('Plank')).toHaveAccessibleName('0 sessions');
  });

  it('sorts by name or by sessions, either way, and remembers the choice', async () => {
    const me = signedInAs();
    const [, plank, squat] = ['Bench', 'Plank', 'Squat'].map((name) => seedExercise({ name }));
    const log = (day: string, ids: string[]) =>
      seedWorkout(me.id, {
        performedAt: `2026-07-${day}T16:00:00.000Z`,
        exercises: ids.map((exerciseId) => ({ exerciseId, sets: [{ reps: 5, weightKg: 50 }] })),
      });
    log('01', [squat.id, plank.id]);
    log('02', [squat.id]);
    const { user, router } = renderApp('/exercises');

    const names = () =>
      [...within(screen.getByRole('list', { name: 'Exercise catalog' })).getAllByRole('link')].map(
        (link) => link.querySelector('.list-row-title')?.textContent,
      );

    await screen.findByRole('list', { name: 'Exercise catalog' });
    expect(names()).toEqual(['Bench', 'Plank', 'Squat']); // by name by default
    await user.click(screen.getByRole('radio', { name: 'Name' }));
    expect(names()).toEqual(['Squat', 'Plank', 'Bench']); // a second tap: Z–A
    await user.click(screen.getByRole('radio', { name: 'Name' }));
    expect(names()).toEqual(['Bench', 'Plank', 'Squat']);

    await user.click(screen.getByRole('radio', { name: 'Sessions' }));
    expect(names()).toEqual(['Squat', 'Plank', 'Bench']); // most first: 2, 1, 0
    await user.click(screen.getByRole('radio', { name: 'Sessions' }));
    expect(names()).toEqual(['Bench', 'Plank', 'Squat']); // then fewest first
    await user.click(screen.getByRole('radio', { name: 'Sessions' }));
    expect(names()).toEqual(['Squat', 'Plank', 'Bench']);

    // Kept when coming back to the page.
    await router.navigate({ to: '/workouts' });
    await router.navigate({ to: '/exercises' });
    await screen.findByRole('list', { name: 'Exercise catalog' });
    expect(screen.getByRole('radio', { name: 'Sessions' })).toBeChecked();
    expect(names()).toEqual(['Squat', 'Plank', 'Bench']);
  });

  it('hides the exercises never done, on demand', async () => {
    const me = signedInAs();
    const squat = seedExercise({ name: 'Squat' });
    seedExercise({ name: 'Plank' });
    seedWorkout(me.id, {
      exercises: [{ exerciseId: squat.id, sets: [{ reps: 5, weightKg: 50 }] }],
    });
    const { user } = renderApp('/exercises');

    const list = await screen.findByRole('list', { name: 'Exercise catalog' });
    expect(within(list).getAllByRole('link')).toHaveLength(2);
    await user.click(screen.getByRole('checkbox', { name: 'Hide 0 sessions' }));
    const left = within(screen.getByRole('list', { name: 'Exercise catalog' })).getAllByRole(
      'link',
    );
    expect(left.map((l) => l.querySelector('.list-row-title')?.textContent)).toEqual(['Squat']);

    // A search that only finds hidden ones says so.
    await user.type(screen.getByRole('searchbox', { name: 'Search exercises' }), 'plank');
    expect(screen.getByText('No exercises with sessions yet.')).toBeInTheDocument();
  });

  it('filters the catalog by name, muscle group or equipment', async () => {
    signedInAs();
    seedExercise({
      name: 'Pull-up',
      muscleGroup: MuscleGroup.Back,
      equipment: [Equipment.Bodyweight],
    });
    seedExercise({
      name: 'Leg Press',
      muscleGroup: MuscleGroup.Legs,
      equipment: [Equipment.Machine],
    });
    const { user } = renderApp('/exercises');
    const search = await screen.findByRole('searchbox', { name: 'Search exercises' });
    const names = () =>
      within(screen.getByRole('list', { name: 'Exercise catalog' }))
        .getAllByRole('link')
        .map((link) => link.querySelector('.list-row-title')?.textContent);

    await user.type(search, 'PRESS');
    expect(names()).toEqual(['Leg Press']);

    await user.clear(search);
    await user.type(search, 'bodyweight');
    expect(names()).toEqual(['Pull-up']);

    await user.clear(search);
    await user.type(search, 'zzz');
    expect(screen.getByText('No exercises match “zzz”.')).toBeInTheDocument();
  });

  it('adds an exercise, refreshes the list and resets the form', async () => {
    signedInAs();
    const { user } = renderApp('/exercises');

    await user.type(await screen.findByLabelText('Name'), 'Goblet Squat');
    await user.selectOptions(screen.getByLabelText('Muscle group'), 'Legs');
    expect(screen.getByRole('checkbox', { name: 'Plate' })).toBeInTheDocument();
    const kettlebell = screen.getByRole('checkbox', { name: 'Kettlebell' });
    // Until one is ticked the browser asks for at least one equipment.
    expect(kettlebell).toBeRequired();
    await user.click(kettlebell);
    expect(kettlebell).not.toBeRequired();
    await user.type(screen.getByLabelText('Description'), '  Hold the bell at chest height  ');
    await user.click(screen.getByRole('button', { name: 'Add exercise' }));

    expect(await screen.findByRole('link', { name: /^Goblet Squat/ })).toBeInTheDocument();
    expect(apiState.exercises[0]).toMatchObject({
      name: 'Goblet Squat',
      muscleGroup: MuscleGroup.Legs,
      equipment: [Equipment.Kettlebell],
      description: 'Hold the bell at chest height',
    });
    expect(screen.getByLabelText('Name')).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: 'Kettlebell' })).not.toBeChecked();
  });

  it('adds an exercise done with several pieces of equipment', async () => {
    signedInAs();
    const { user } = renderApp('/exercises');

    await user.type(await screen.findByLabelText('Name'), 'Bench Press');
    await user.selectOptions(screen.getByLabelText('Muscle group'), 'Chest');
    // Ticked out of order; saved in catalog order.
    await user.click(screen.getByRole('checkbox', { name: 'Dumbbell' }));
    await user.click(screen.getByRole('checkbox', { name: 'Barbell' }));
    await user.click(screen.getByRole('button', { name: 'Add exercise' }));

    expect(await screen.findByText('Chest · Barbell · Dumbbell')).toBeInTheDocument();
    expect(apiState.exercises[0].equipment).toEqual([Equipment.Barbell, Equipment.Dumbbell]);
  });

  it('shows the conflict message for a duplicate name', async () => {
    signedInAs();
    seedExercise({
      name: 'Plank',
      muscleGroup: MuscleGroup.Core,
      equipment: [Equipment.Bodyweight],
    });
    const { user } = renderApp('/exercises');

    await user.type(await screen.findByLabelText('Name'), 'Plank');
    await user.selectOptions(screen.getByLabelText('Muscle group'), 'Core');
    await user.click(screen.getByRole('checkbox', { name: 'Bodyweight' }));
    await user.click(screen.getByRole('button', { name: 'Add exercise' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'An exercise with this name already exists',
    );
    expect(apiState.exercises).toHaveLength(1);
    // The form keeps what was typed so it can be corrected.
    expect(screen.getByLabelText('Name')).toHaveValue('Plank');
  });
});

describe('exercise progress', () => {
  it('shows an empty state before any set is logged', async () => {
    signedInAs();
    const squat = seedExercise({ name: 'Barbell Back Squat', muscleGroup: MuscleGroup.Legs });

    renderApp(`/exercises/${squat.id}`);

    expect(await screen.findByRole('heading', { name: 'Barbell Back Squat' })).toBeInTheDocument();
    expect(screen.getByText(/No sets logged for this exercise yet/)).toBeInTheDocument();
    expect(screen.getByText('Legs')).toBeInTheDocument();
  });

  it('shows both units, what the heaviest set was made of, and explains the 1RM', async () => {
    const me = signedInAs({ weightUnit: 'lb' });
    const curl = seedExercise({ name: 'EZ Bar Curl', equipment: [Equipment.Barbell] });
    // 80 lb of plates on an 8 lb bar (36.29 + 3.63 kg), 6 reps; then 70 lb of plates × 12.
    seedWorkout(me.id, {
      performedAt: '2026-11-08T15:00:00.000Z',
      exercises: [{ exerciseId: curl.id, barKg: 3.63, sets: [{ reps: 6, weightKg: 39.92 }] }],
    });
    seedWorkout(me.id, {
      performedAt: '2026-11-15T15:00:00.000Z',
      exercises: [{ exerciseId: curl.id, barKg: 3.63, sets: [{ reps: 12, weightKg: 35.38 }] }],
    });
    const { user } = renderApp(`/exercises/${curl.id}`);

    const stat = async (label: string) => (await screen.findByText(label)).closest('div')!;
    // The heaviest set in both units, then its plates and its bar.
    const heaviest = await stat('Heaviest set');
    expect(heaviest).toHaveTextContent('88 lb (40 kg)');
    expect(heaviest).toHaveTextContent('Plates 80 lb (36 kg)Bar 8 lb (4 kg)');

    // 78 lb × (1 + 12/30) = 109.2 lb beats 88 lb × (1 + 6/30) = 105.6 lb.
    const oneRm = await stat('Best est. 1RM');
    expect(oneRm).toHaveTextContent('109.2 lb (50 kg)');
    // Explained on hover, tap or focus: what it means, and the set it comes from.
    const tip = screen.getByRole('tooltip', { name: /^Estimated one-rep max/ });
    expect(oneRm).toHaveAttribute('aria-describedby', tip.id);
    expect(tip).toHaveTextContent('the most you could lift for a single rep');
    expect(tip).toHaveTextContent('Epley: weight × (1 + reps ÷ 30)');
    expect(tip).toHaveTextContent('From 78 lb × 12 reps on Sun 15 Nov 2026.');
    // A tap focuses the tile, which shows the tooltip on phones.
    await user.click(oneRm);
    expect(oneRm).toHaveFocus();

    // Each session's top set, then its plates over its bar.
    const topSets = screen
      .getAllByRole('row')
      .slice(1)
      .map((row) => within(row).getAllByRole('cell')[3]);
    expect(topSets.map((cell) => cell.textContent)).toEqual([
      '78 lb (35 kg)70 lb (32 kg)8 lb (4 kg)',
      '88 lb (40 kg)80 lb (36 kg)8 lb (4 kg)',
    ]);
    expect(
      within(topSets[0]).getByRole('img', { name: 'Plates, 70 lb (31.75 kg)' }),
    ).toHaveAttribute('data-tip', 'Plates: 70 lb (31.75 kg)');
    expect(
      within(topSets[0]).getByRole('img', { name: 'Bar, 8 lb (3.63 kg)' }),
    ).toBeInTheDocument();
  });

  it('lists sessions newest first with volume, heaviest set and estimated 1RM', async () => {
    const me = signedInAs();
    const squat = seedExercise({ name: 'Barbell Back Squat', muscleGroup: MuscleGroup.Legs });
    seedWorkout(me.id, {
      performedAt: '2026-10-01T09:00:00.000Z',
      exercises: [{ exerciseId: squat.id, sets: [{ reps: 5, weightKg: 100 }] }],
    });
    seedWorkout(me.id, {
      performedAt: '2026-10-08T09:00:00.000Z',
      exercises: [
        {
          exerciseId: squat.id,
          sets: [
            { reps: 5, weightKg: 100 },
            { reps: 5, weightKg: 110 },
          ],
        },
      ],
    });

    const { user } = renderApp(`/exercises/${squat.id}`);

    const rows = (await screen.findAllByRole('row')).slice(1);
    const cells = rows.map((r) =>
      within(r)
        .getAllByRole('cell')
        .map((c) => c.textContent),
    );
    // Session number (oldest is 1), the day with weekday and year, and the volume and top set
    // in the other unit too.
    expect(cells).toEqual([
      [
        '2',
        'Thu 8 Oct 2026',
        '1050 kg (2315 lb)',
        '110 kg (243 lb)',
        '128.33 kg', // 110 × (1 + 5/30)
      ],
      ['1', 'Thu 1 Oct 2026', '500 kg (1102 lb)', '100 kg (220 lb)', '116.67 kg'],
    ]);
    const stat = (label: string) => screen.getByText(label).closest('div');
    expect(stat('Best est. 1RM')).toHaveTextContent('128.33 kg');
    expect(stat('Heaviest set')).toHaveTextContent('110 kg');
    expect(stat('Sessions')).toHaveTextContent('2');
    expect(
      screen.getByRole('img', { name: 'Estimated 1RM from 116.67 kg to 128.33 kg' }),
    ).toBeInTheDocument();
    // Each session's date links to its workout.
    expect(screen.getByRole('link', { name: 'Thu 8 Oct 2026' })).toHaveAttribute(
      'href',
      `/workouts/${apiState.workouts[1].id}`,
    );

    // Hovering a session's point shows its day and every set.
    await user.hover(screen.getByRole('button', { name: /^Thu 8 Oct 2026: / }));
    const tip = chartTip();
    expect(tip).toHaveTextContent('Thu 8 Oct 2026');
    expect(
      within(tip)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['5 reps · 100 kg (220 lb)', '5 reps · 110 kg (243 lb)']);
    await user.unhover(screen.getByRole('button', { name: /^Thu 8 Oct 2026: / }));
    expect(screen.queryByRole('tooltip', { name: SESSION_TIP })).not.toBeInTheDocument();

    // A session whose sets were all the same: sets × reps, then the weight.
    await user.hover(screen.getByRole('button', { name: 'Thu 1 Oct 2026: 1 × 5 — 100 kg' }));
    expect(chartTip()).toHaveTextContent('Thu 1 Oct 20261 × 5 reps100 kg (220 lb)');
    await user.unhover(screen.getByRole('button', { name: 'Thu 1 Oct 2026: 1 × 5 — 100 kg' }));

    // A second chart draws each session's volume, the total lifted; each says what it is.
    expect(screen.getByRole('img', { name: 'Volume from 500 kg to 1050 kg' })).toBeInTheDocument();
    expect(screen.getByText('Strength · estimated 1RM')).toBeInTheDocument();
    expect(screen.getByText('Total lifted · volume')).toBeInTheDocument();
    const volumePoint = screen.getByRole('button', {
      name: 'Thu 8 Oct 2026, volume 1050 kg (2315 lb)',
    });
    await user.hover(volumePoint);
    expect(chartTip()).toHaveTextContent('Volume 1050 kg (2315 lb)');
    expect(
      within(chartTip())
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['5 reps · 100 kg (220 lb)', '5 reps · 110 kg (243 lb)']);
  });
});

describe('editing and deleting exercises', () => {
  it('edits an exercise from its page', async () => {
    signedInAs();
    const curl = seedExercise({ name: 'Curl', muscleGroup: MuscleGroup.Biceps });
    const { user, router } = renderApp(`/exercises/${curl.id}`);

    await user.click(await screen.findByRole('link', { name: 'Edit' }));
    const name = await screen.findByLabelText('Name');
    expect(name).toHaveValue('Curl');
    expect(screen.getByLabelText('Muscle group')).toHaveValue('biceps');
    await user.clear(name);
    await user.type(name, 'Lying Dumbbell Biceps Curl');
    expect(screen.getByRole('checkbox', { name: 'Machine' })).toBeChecked();
    await user.click(screen.getByRole('checkbox', { name: 'Machine' }));
    await user.click(screen.getByRole('checkbox', { name: 'Dumbbell' }));
    await user.type(screen.getByLabelText('Description'), 'Curl tumbado');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(
      await screen.findByRole('heading', { name: 'Lying Dumbbell Biceps Curl' }),
    ).toBeInTheDocument();
    expect(currentUrl(router)).toBe(`/exercises/${curl.id}`);
    expect(screen.getByText('Curl tumbado')).toBeInTheDocument();
    expect(apiState.exercises[0]).toMatchObject({
      name: 'Lying Dumbbell Biceps Curl',
      equipment: [Equipment.Dumbbell],
      description: 'Curl tumbado',
    });
  });

  it('picks main and secondary muscles, drawn on the map', async () => {
    signedInAs();
    const thrust = seedExercise({ name: 'Hip Thrust', muscleGroup: MuscleGroup.Glutes });
    const { user } = renderApp(`/exercises/${thrust.id}/edit`);

    const main = await screen.findByRole('group', { name: 'Main muscles' });
    const also = screen.getByRole('group', { name: 'Also works' });
    await user.click(within(main).getByRole('checkbox', { name: 'Glutes' }));
    // A main muscle can't also be secondary.
    expect(within(also).getByRole('checkbox', { name: 'Glutes' })).toBeDisabled();
    await user.click(within(also).getByRole('checkbox', { name: 'Hamstrings' }));
    await user.click(within(also).getByRole('checkbox', { name: 'Adductors' }));
    expect(
      screen.getByRole('img', { name: 'Works: Glutes (main), Hamstrings, Adductors' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    await screen.findByRole('heading', { name: 'Hip Thrust' });
    expect(apiState.exercises[0]).toMatchObject({
      primaryMuscles: [Muscle.Glutes],
      secondaryMuscles: [Muscle.Hamstrings, Muscle.Adductors],
    });
    expect(
      screen.getByRole('img', { name: 'Works: Glutes (main), Hamstrings, Adductors' }),
    ).toBeInTheDocument();
    // Phones show a one-line summary first; it opens and closes the large map.
    const toggle = screen.getByRole('button', { name: 'Show the muscle map' });
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(toggle).toHaveTextContent('GlutesHamstrings, Adductors');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide the muscle map' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
  });

  it('shows the conflict when the new name already exists', async () => {
    signedInAs();
    seedExercise({ name: 'Bench' });
    const other = seedExercise({ name: 'Incline Bench' });
    const { user } = renderApp(`/exercises/${other.id}/edit`);

    const name = await screen.findByLabelText('Name');
    await user.clear(name);
    await user.type(name, 'bench');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('already exists');
    expect(apiState.exercises[1].name).toBe('Incline Bench');
  });

  it('refuses to remove equipment that logged workouts used', async () => {
    const me = signedInAs();
    const press = seedExercise({
      name: 'Bench Press',
      equipment: [Equipment.Barbell, Equipment.Dumbbell],
    });
    seedWorkout(me.id, {
      exercises: [
        { exerciseId: press.id, equipment: Equipment.Dumbbell, sets: [{ reps: 8, weightKg: 30 }] },
      ],
    });
    const { user } = renderApp(`/exercises/${press.id}/edit`);

    await user.click(await screen.findByRole('checkbox', { name: 'Dumbbell' }));
    await user.click(screen.getByRole('button', { name: 'Save changes' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Logged workouts use this exercise with dumbbell',
    );
    expect(apiState.exercises[0].equipment).toEqual([Equipment.Barbell, Equipment.Dumbbell]);
  });

  it('deletes an unused exercise after confirmation', async () => {
    signedInAs();
    const unused = seedExercise({ name: 'Old Exercise' });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user, router } = renderApp(`/exercises/${unused.id}`);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    await screen.findByRole('heading', { name: 'Exercises' });
    expect(currentUrl(router)).toBe('/exercises');
    expect(apiState.exercises).toHaveLength(0);
  });

  it('explains why an exercise used by a routine cannot be deleted', async () => {
    const me = signedInAs();
    const squat = seedExercise({ name: 'Squat' });
    seedRoutine(me.id, { name: 'Legs', days: [{ exerciseIds: [squat.id] }] });
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const { user } = renderApp(`/exercises/${squat.id}`);

    await user.click(await screen.findByRole('button', { name: 'Delete' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'used by logged workouts or routines',
    );
    expect(apiState.exercises).toHaveLength(1);
  });

  it('keeps the edit unsaved when cancelled', async () => {
    signedInAs();
    const curl = seedExercise({ name: 'Curl' });
    const { user, router } = renderApp(`/exercises/${curl.id}/edit`);

    await user.type(await screen.findByLabelText('Name'), ' changed');
    await user.click(screen.getByRole('link', { name: 'Cancel' }));

    expect(await screen.findByRole('heading', { name: 'Curl' })).toBeInTheDocument();
    expect(currentUrl(router)).toBe(`/exercises/${curl.id}`);
  });
});

describe('progress with several pieces of equipment', () => {
  it('opens on All, every session with its equipment, and filters with the tabs', async () => {
    const me = signedInAs();
    const press = seedExercise({
      name: 'Bench Press',
      equipment: [Equipment.Barbell, Equipment.Dumbbell],
    });
    seedWorkout(me.id, {
      performedAt: '2026-10-01T09:00:00.000Z',
      exercises: [
        { exerciseId: press.id, equipment: Equipment.Barbell, sets: [{ reps: 1, weightKg: 80 }] },
      ],
    });
    seedWorkout(me.id, {
      performedAt: '2026-10-08T09:00:00.000Z',
      exercises: [
        { exerciseId: press.id, equipment: Equipment.Dumbbell, sets: [{ reps: 1, weightKg: 30 }] },
      ],
    });
    const { user } = renderApp(`/exercises/${press.id}`);

    const tabs = await screen.findByRole('radiogroup', { name: 'Progress with' });
    const stat = (label: string) => screen.getByText(label).closest('div');
    expect(
      within(tabs)
        .getAllByRole('radio')
        .map((r) => r.closest('label')?.textContent),
    ).toEqual(['All', 'Barbell', 'Dumbbell']);
    expect(within(tabs).getByRole('radio', { name: 'All' })).toBeChecked();
    expect(stat('Sessions')).toHaveTextContent('2');
    expect(stat('Heaviest set')).toHaveTextContent('80 kg');
    // Each session says what it was done with.
    const rows = screen.getAllByRole('row').slice(1);
    expect(rows.map((r) => r.querySelector('.cell-note')?.textContent)).toEqual([
      'Dumbbell ×2',
      'Barbell',
    ]);

    await user.click(within(tabs).getByRole('radio', { name: 'Barbell' }));
    await waitFor(() => expect(stat('Sessions')).toHaveTextContent('1'));
    expect(stat('Heaviest set')).toHaveTextContent('80 kg');
    expect(screen.queryByText('Dumbbell ×2')).not.toBeInTheDocument();

    await user.click(within(tabs).getByRole('radio', { name: 'Dumbbell' }));

    await waitFor(() => expect(stat('Heaviest set')).toHaveTextContent('30 kg'));
    expect(stat('Sessions')).toHaveTextContent('1');
  });

  it('has no tabs for an exercise with a single equipment', async () => {
    signedInAs();
    const squat = seedExercise({ name: 'Squat' });
    renderApp(`/exercises/${squat.id}`);

    expect(await screen.findByRole('heading', { name: 'Squat' })).toBeInTheDocument();
    expect(screen.queryByRole('radiogroup')).not.toBeInTheDocument();
  });
});
