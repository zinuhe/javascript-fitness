# CLAUDE.md

Gym tracker: NestJS microservices + React/TanStack frontend in a pnpm/Turborepo monorepo.
See `README.md` for architecture, scripts and how to run it.

## Deploy

This site is published on a Raspberry Pi 5 with Docker (`docker/docker-compose.yml`).
What one `deploy-pi` run does, configured in the git-ignored `.deploy.env`:

1. `PRE_DEPLOY` on the Mac: `scripts/bump-version.sh` bumps `VERSION` (shown in the app's top
   bar; each part 0–99, carrying over).
2. rsync of the working tree to the Pi. Paths in `.deployignore` (the Pi's `.env`, build
   output, local settings) are never uploaded nor deleted there.
3. `docker compose build` on the Mac, then `docker save | ssh docker load` for the images whose
   content differs from the Pi's.
4. `docker compose up -d --no-build` on the Pi: only changed containers are recreated; Prisma
   migrations run in each service's entrypoint.
5. `POST_DEPLOY` on the Pi: `scripts/wait-healthy.sh` waits until the web app and every backend
   `/health` answer, and fails with their logs otherwise.

Steps 4–5 run on the Pi as their own process (`~/.deploy-pi/fitness.log` there). A new deploy
refuses to start while the previous one is still finishing. It needs Docker Desktop running on
the Mac, SSH key access to the Pi, and the same network (or Tailscale) until the images are
sent.

- **The only way to deploy is `deploy-pi` from the repo root on the Mac.** It bumps
  `VERSION`, rsyncs the working tree, builds the images on the Mac (`BUILD_ON="mac"`), sends
  only the changed ones to the Pi, recreates the changed containers and waits until every
  service is healthy. Never build or edit on the Pi. The final step runs on the Pi on its
  own (the Mac only follows its log); `deploy-pi --status` shows how it went.
- When a change is finished and verified locally (`pnpm lint`, `pnpm typecheck`, `pnpm test`,
  `pnpm test:e2e`), publish it with `deploy-pi`, then commit the change together with the
  bumped `VERSION`. Commit and push only when asked.
- If the change deletes or moves files, run `deploy-pi --dry-run` first and review the list.
- `deploy-pi` uploads the working tree as is, uncommitted changes included.
- Before a deploy that adds a Prisma migration, back up the Pi's databases (`pg_dump` of
  `core_db` and `auth_db` from the `postgres` container) to the Mac.
- The Dockerfiles install dependencies from the lockfile and the `package.json` files only,
  so code-only deploys reuse the cached install. When adding a workspace package, add its
  `package.json` to the `manifests` stage of `docker/Dockerfile` (and to `apps/web/Dockerfile`
  if the frontend depends on it). Dependency changes make the next build slower.
- Do not edit `.deploy.env` or `.deployignore` without asking.

## Domain notes

- Weights are always stored and exchanged in kilograms; kg/lb is only a per-user display and
  input preference (`apps/web/src/components/units.ts`).
- The exercise catalog is shared by every user; workouts and routines are per user.
- An exercise has one or more pieces of equipment (`Exercise.equipment` is a list, names are
  unique); each logged exercise records which one was used, and last sets and progress are kept
  apart per equipment.
- A set's `weightKg` is the total lifted. Barbell and heavy dumbbell (`heavy_dumbbell`, an
  adjustable handle loaded with plates) sets include a fixed part the user doesn't type: the
  bar or the handle, saved per logged exercise as `barKg` (defaults from the profile's
  `barWeightKg` / `dumbbellHandleKg`). `barKg` is one bar or one handle: heavy dumbbell sets
  include one handle per dumbbell (`weightKg = plates + barKg × dumbbells`). A plain
  `dumbbell` has a fixed weight and counts as typed. Dumbbell weights are the total of the
  dumbbells used (two 20 lb dumbbells are 40 lb); the 1/2 count only multiplies the handle.
- Exercise pictures: up to two per exercise (slot 1 is shown small, 2 is extra), each stored in Postgres
  (`exercise_images`) as a thumb and a large rendition that the browser resizes before
  uploading (`apps/web/src/components/image-resize.ts`). They are served without a token at
  `/api/media/exercises/{id}/{slot}/{size}?v={version}` (cached for good, outside the
  gateway rate limit); uploads and removals go through the JWT-protected exercise routes.
- Warm-ups: an exercise with `warmup: true` (fixed at creation; `dose` says how much, e.g.
  "10 per side") is a guide only. It is never logged (workouts reject it), never one of a
  routine day's `exerciseIds`, and only goes in a day's `warmupExerciseIds`
  (`routine_day_warmups`). The web shows them at `/exercises/warmup`, per day of the active
  routine, and leaves them out of the catalog list and the workout pickers.
- The web app is used mostly on an iPhone: design mobile-first (16px inputs, 44px targets,
  safe areas) and check it at 393×852 as well as on desktop.
