# KODE Staff ID Card Portal

An internal portal for one controlled staff ID card workflow: Coordinator → HR → Marketing → automatic card PDF → IT print. Employee details are entered once; email notifications point to work completed in the portal. The design and workflows are based on the supplied project documents.

## Status

Phase A of the review plan is complete: see `docs/architecture-addendum-v2.md` for the approved
requirement changes and `PROGRESS.md` for what is built. Phases B to D (card design and theme,
role screens, email and Admin settings) are not started.

**Before anything else:** the secrets in the `.env` and `.setup-credentials.txt` of the earlier
package were shared in a zip. Rotate the session secret, webhook secret, internal key, database
password and the initial Admin password, and never commit or zip `.env`.

## Current implementation

The first end-to-end release slice is implemented: React/Vite portal, Express API, Prisma/PostgreSQL model, role-based sessions, card request lifecycle, photo normalization, durable notification outbox, background worker, n8n event/reminder/build workflows, and an Admin console. The Admin console manages accounts, roles, departments, notification recipients, reminder rules, workflow webhook paths, and recent portal/email activity. The card renderer uses a temporary KODE layout because the source generator HTML, logo, and fonts were not included in the supplied files.

## Requirements

- Node.js 24 and npm 11 for local development
- Docker Desktop with Docker Compose for the full stack
- A copy of `.env.example` named `.env`

## Run locally

```powershell
Copy-Item .env.example .env
npm install
```

Start the database first with `docker compose up -d postgres`, then run the migrations and seed the initial administrator:

```powershell
npm run db:migrate -- --name initial
npm run db:seed
npm run dev
```

`npm run dev` starts the API, frontend, and email/build worker together; the worker and API restart on source changes. Open the frontend at `http://localhost:5173`; Vite proxies API requests to `http://localhost:3000`. The initial local Admin email/password are in `.env` and must be changed before any shared or production use.

## Run the full stack with Docker

```powershell
Copy-Item .env.example .env
docker compose up --build -d
```

After the portal stack creates its automation network, connect the existing n8n container if it is not already attached: `docker network connect kode-automation <n8n-container-name>`. Set `N8N_BASE_URL_DOCKER` in `.env` to the n8n container's network hostname.

Open `http://localhost`; `/health` is proxied to the API. Set `APP_PORT` in `.env` if host port 80 is unavailable. The starter values are only for local development. Replace session and webhook secrets before using shared environments. Add a strong `POSTGRES_PASSWORD` to `.env` for local Docker, if desired.

## Useful commands

```powershell
npm run build
npm run lint
npm test
npm run db:generate
npm run db:migrate -- --name initial
npm run db:seed
```

`npm test` runs two groups:

1. Unit tests (no database): contracts, photo rules, the transition policy and the health check.
2. Database tests: the full workflow from submit to printed, the permission matrix, optimistic-lock
   conflicts, audit rows, the one-open-request-per-employee rule, session timeouts, rate limiting
   and the outbox retry rules.

The database tests need `TEST_DATABASE_URL` pointing at an **empty** database they may wipe, for
example `postgresql://kode:password@localhost:5432/kode_cards_test`. Without it they are skipped
with a message. They apply the migrations themselves and never touch `DATABASE_URL`.

## Project map

```text
apps/api/          Express API, config, middleware, auth and domain modules
apps/worker/       Notification/build outbox worker runtime
apps/web/          React/Vite portal, workflow queues and Admin console
packages/shared/   Shared Zod request and settings contracts
infra/nginx/       Same-origin reverse proxy for frontend and API
docker-compose.yml PostgreSQL, API, worker, web, nginx and Gotenberg; joins existing n8n
```

## Workflow assets

The three live n8n workflows are in `infra/n8n/workflows/`. WF1 routes each event to that stage's recipient address, WF2 chases stale requests per stage and escalates anything over five days to the Admin, and WF3 alerts the Admin when either fails. WF4, the card builder, is retired: the portal renders the PDF when IT asks for it. Import and configure them in your existing n8n container using `infra/n8n/README.md`. Live execution requires the portal stack, the n8n container on the shared automation network, and the shared mailbox credentials.

## Known setup inputs and limits

- The card generator HTML (`kode-id-card-generator (13).html`) has now been supplied. Its layout,
  logo, fonts and colours are extracted into the shared CardRenderer in Phase B; until then the
  build flow still uses the temporary layout.
- Photos are stored at full resolution, in two versions per request (ORIGINAL from the coordinator,
  EDITED from Marketing). Minimum 556 x 591 px, which is 300 DPI for the 47 x 50 mm photo area.
- Set a real initial Admin password, session secret, webhook secret, internal key, database password, shared group mailbox, Admin email, sender, and SMTP credential before a shared deployment.
- Docker Desktop became unresponsive while extracting/building images (`EIO` write failures), so container startup, database migrations, and live SMTP/n8n processing have not been exercised here.
- n8n is an existing service supplied by the owner; the portal Compose stack connects to it over `kode-automation` and does not start a duplicate n8n container.
- Host port `80` is the default portal entry point; set `APP_PORT` when that port is already occupied.
- Employee fields and a photo content hash are stored in the request JSON snapshot; normalized staff photos and generated PDFs live in the private uploads volume.
