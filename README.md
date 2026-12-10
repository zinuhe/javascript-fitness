<div align="center">

<img src="apps/web/public/favicon.svg" alt="" width="96">

# Fitness

**A self-hosted gym tracker built for the phone: log workouts in seconds, follow a rotating
routine, and see each exercise's progress, with the bar and plates worked out for you.**

[![CI](https://github.com/zinuhe/javascript-fitness/actions/workflows/ci.yml/badge.svg)](https://github.com/zinuhe/javascript-fitness/actions/workflows/ci.yml)
![Node 24](https://img.shields.io/badge/node-24-5FA04E?logo=nodedotjs&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![NestJS 11](https://img.shields.io/badge/NestJS-11-E0234E?logo=nestjs&logoColor=white)
![React 19](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=black)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-4169E1?logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-compose-2496ED?logo=docker&logoColor=white)
[![License: MIT](https://img.shields.io/badge/license-MIT-green)](LICENSE)

</div>

A NestJS microservices backend and a React web app, installable on an iPhone from Safari, that
run on a Raspberry Pi at home. Weights are stored in kilograms and shown in kg or lb, whichever
each user prefers.

## Highlights

- **Made for the gym floor.** Large steppers, a numeric keypad, one row per set and a tap that
  selects the whole number; the next routine day opens pre-filled with your last sets.
- **Rotating routines.** Days repeat in order (A, B, A, B…), each with its own warm-up and
  supersets explained in place. Switch routines at any time: each one resumes where you left it.
- **Plates, bar and handles.** Type the plates; the bar (barbell) or one handle per dumbbell
  (adjustable dumbbells) is added for you, and every weight shows its parts in both units.
- **Progress per exercise.** Estimated one-rep max (Epley) over time, heaviest set, volume and a
  session table, filtered by the equipment used.
- **Catalog with pictures.** Exercises carry their muscles (drawn on a body map), one or more
  pieces of equipment and up to two photos, resized in the browser before upload.
- **Clean backend.** Hexagonal services, one database per service, RFC 7807 errors, JWT with
  rotating refresh tokens, and about 280 tests, end-to-end ones included, on every push.

## Screenshots

| Log a routine day                                                                                                                                  | A logged workout                                                                                                                          | Progress of an exercise                                                                                                                                |
| -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| <img src="docs/images/log-workout.png" alt="The workout form: one row per set, the bar added to the plates, and a superset explained" width="260"> | <img src="docs/images/workout.png" alt="A logged workout: each set's plates and the total with the bar, in pounds and kilos" width="260"> | <img src="docs/images/progress.png" alt="An exercise's progress: best estimated 1RM, heaviest set, the 1RM chart and one row per session" width="260"> |

## How it works

```mermaid
flowchart TD
    A[iPhone / browser<br/>installable web app] --> B[web · Nginx<br/>React SPA + /api proxy]
    B --> C[gateway<br/>JWT · rate limit · CORS]
    C --> D[auth-service<br/>users, tokens, profile]
    C --> E[core-service<br/>exercises, workouts,<br/>routines, progress]
    D --> F[(auth_db)]
    E --> G[(core_db)]
```

- **Monorepo** with pnpm workspaces and Turborepo: `apps/gateway`, `apps/auth-service`,
  `apps/core-service`, `apps/web`, plus shared `packages/contracts` (API types),
  `packages/common` (errors, logging, correlation ids) and `packages/config` (env validation
  with Zod).
- **Hexagonal services.** Business logic depends on repository interfaces; Prisma lives only in
  the infrastructure adapters.
- **One database per service** (`auth_db`, `core_db`) in a single Postgres container. Prisma
  migrations run when each container starts.
- **Only the web container is published.** The API is served under `/api` through it; the
  gateway and Postgres stay inside the compose network.
- **Frontend:** React 19, TanStack Router and Query, Vite, served by Nginx. Mobile-first, with
  safe areas, 16 px inputs and 44 px touch targets.

## Quick start

You need Node 24 (`.nvmrc`), pnpm (`corepack enable`) and Docker.

```bash
git clone https://github.com/zinuhe/javascript-fitness.git
cd javascript-fitness
corepack enable && pnpm install
cp .env.example .env                # then set your own secrets
pnpm docker:up                      # Postgres, the three services and the web app
docker compose --env-file .env -f docker/docker-compose.yml exec core-service node prisma/seed.cjs
```

Open http://localhost:8080, create an account and start from the seeded exercise catalog.

## Development

```bash
pnpm docker:dev     # everything with hot reload: web on :5173, gateway on :3000 (Swagger at /docs)
pnpm dev            # or run the apps on the host, with only Postgres in Docker
```

| Command          | What it does                                                                       |
| ---------------- | ---------------------------------------------------------------------------------- |
| `pnpm build`     | Build every package and app                                                        |
| `pnpm lint`      | ESLint across the workspace                                                        |
| `pnpm typecheck` | Type-check everything                                                              |
| `pnpm test`      | Unit tests: Jest for the services, Vitest with Testing Library and MSW for the web |
| `pnpm test:e2e`  | End-to-end tests for auth and core against a throwaway Postgres (Testcontainers)   |

CI runs lint, typecheck, unit and end-to-end tests, the build and the four Docker images on
every push. Commits follow Conventional Commits, checked by commitlint.

## Configuration

Settings come from `.env` (see [`.env.example`](.env.example)), validated at startup:

| Variable                                  | Meaning                                                        |
| ----------------------------------------- | -------------------------------------------------------------- |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`      | Database credentials                                           |
| `AUTH_DATABASE_URL`, `CORE_DATABASE_URL`  | Each service's database                                        |
| `JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET` | Token signing secrets: set long random values                  |
| `JWT_ACCESS_TTL`, `JWT_REFRESH_TTL`       | Token lifetimes in seconds (15 minutes and 14 days by default) |
| `CORS_ORIGINS`                            | Origins allowed to call the gateway in development             |
| `LOG_LEVEL`                               | `debug`, `info`, `warn` or `error`                             |

<details>
<summary><b>API endpoints</b> (through the gateway, under <code>/api</code>)</summary>

| Method           | Path                                             | Description                                     |
| ---------------- | ------------------------------------------------ | ----------------------------------------------- |
| POST             | `/auth/register`, `/auth/login`, `/auth/refresh` | Sign up, sign in, rotate tokens                 |
| GET, PATCH       | `/auth/me`                                       | Profile: name, kg or lb, bar and handle weights |
| GET, POST        | `/exercises`                                     | Exercise catalog                                |
| GET, POST        | `/workouts`                                      | Workouts (`?from=` and `?to=` for a date range) |
| GET, PUT, DELETE | `/workouts/:id`                                  | One workout                                     |
| GET              | `/workouts/progress/:exerciseId`                 | Progress of an exercise (`?equipment=`)         |
| GET              | `/workouts/last-sets?exerciseIds=…`              | Last sets per exercise and equipment            |
| GET, POST        | `/routines`                                      | Routines                                        |
| GET, PUT, DELETE | `/routines/:id`                                  | One routine                                     |
| POST             | `/routines/:id/activate`                         | Follow this routine                             |
| GET              | `/routines/next`                                 | The next day of the active routine              |

Every service also answers `GET /health` (and `/ready`, which checks its database) without a
token. Errors are `application/problem+json` with a correlation id.

</details>

## Deploying to a Raspberry Pi

The app runs on a Raspberry Pi 5 with `docker/docker-compose.yml`. Images are built on a Mac
(same arm64 architecture) and only the ones that changed are sent over SSH, since building on
the Pi's microSD is far too slow:

```bash
deploy-pi --dry-run   # what would change on the Pi
deploy-pi             # bump VERSION, sync, build, send the changed images, restart, wait until healthy
deploy-pi --status    # how the last deploy went
```

`deploy-pi` reads its settings from the git-ignored `.deploy.env`. Back up both databases
(`pg_dump` from the `postgres` container) before a deploy that adds a migration.

## Troubleshooting

<details>
<summary><b>Common problems and their fixes</b></summary>

- **The app opens but the catalog is empty:** the database starts empty; run the seed command
  of the quick start once.
- **A service keeps restarting:** check `docker compose logs core-service` (or `auth-service`).
  A missing or invalid `.env` value is reported at startup by name.
- **Signed out after a while:** the access token lasts 15 minutes and is renewed with the
  refresh token; a refresh token that was already used (or older than `JWT_REFRESH_TTL`) signs
  you out by design.
- **`pnpm test:e2e` fails at once:** Docker must be running; Testcontainers starts its own
  Postgres.
- **Port 8080 already in use:** stop whatever uses it, or change the published port in
  `docker/docker-compose.yml`.

</details>

## License

[MIT](LICENSE)
