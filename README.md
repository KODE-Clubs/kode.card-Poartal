# KODE Staff ID Card Portal

An internal portal for one controlled staff ID card workflow:

**Coordinator** files the request and the photo → **HR** reviews it → **Marketing** prepares the
photo → **IT** prints the card. The Admin stands in for every role at every stage.

Employee details are entered once. Each move sends one email to the address configured for the
stage that has to act, with a button that opens the request in the portal. The card PDF is rendered
by the portal itself when IT asks for it, so nothing is stored that can go stale.

## Requirements

- Node.js 24 and npm 11
- Docker Desktop with Docker Compose
- A copy of `.env.example` named `.env`, with the values filled in (the template is blank: set the secrets
  and addresses marked REQUIRED in it, using the command shown at its top to generate random ones)

## Run the full stack with Docker

```powershell
Copy-Item .env.example .env
docker compose up --build -d
```

The stack is PostgreSQL, the API, the outbox worker, the web app, nginx and Gotenberg. It joins the
existing n8n container over the shared automation network; set `N8N_BASE_URL_DOCKER` in `.env` to
that container's hostname. Caddy publishes the portal at `https://cards.kodesportsclub.local`
(see `infra/caddy/card-portal.caddy`).

The web app bakes its base path in at build time, so a change to `VITE_BASE_PATH` or
`PUBLIC_BASE_URL` needs `docker compose up -d --build`, not just a restart.

## Run locally

```powershell
Copy-Item .env.example .env
npm install
docker compose up -d postgres
npm run db:migrate
npm run db:seed
npm run dev
```

`npm run dev` starts the API, the web app and the worker together. The web app is at
`http://localhost:5173` and proxies `/api` to `http://localhost:3000`.

`npm run db:seed` creates the departments and the first Admin from `INITIAL_ADMIN_EMAIL` and
`INITIAL_ADMIN_PASSWORD`. It never overwrites an existing password; to set one again, use
`npm run db:reset-admin -- admin@example.com 'new-password'`.

## Accounts and passwords

- The Admin adds an account in the Admin console. Leaving the password box empty gives it
  `DEFAULT_USER_PASSWORD`, which the console then shows once so it can be passed on.
- **Which departments a Coordinator may open requests for.** The single "Department" box stays the
  person's home department. For a Coordinator the Admin can also tick an **Allowed departments**
  checklist, and that list decides where they may open requests (the New request form offers only
  those). With nothing ticked, the home department is used, as before, so existing accounts are
  unchanged. The Admin may always file for any department.
- A new account, and any account whose password the Admin resets, must choose its own password at
  the next sign-in. Until then the API refuses every other call, so the rule cannot be skipped by
  calling the API directly.
- Anyone changes their own password from **Settings**. A change signs the account out of every
  other device.
- A password must be at least **6 characters** (`PASSWORD_MIN_LENGTH` in `packages/shared`).
- Five wrong passwords lock an account for `ACCOUNT_LOCK_MINUTES`, on top of the per-account and
  per-address sign-in limits.

## Useful commands

```powershell
npm run build
npm run lint
npm test
npm run test:unit
npm run test:integration
npm run db:generate
npm run db:migrate
npm run db:seed
```

## Tests

Everything is in `tests/`:

```text
tests/unit/                no database, no network: validation contracts, the password policy,
                           the staff-ID rules, photo normalization, the transition policy, the
                           path and network guards, and the n8n email templates
tests/integration/         the real Express app and a real PostgreSQL: the workflow from submit to
                           printed, the permission matrix, the password flows, optimistic-lock
                           conflicts, audit rows, session timeouts and the outbox retry rules
tests/integration-limits/  the sign-in and upload rate limits, which need the real limits
```

`npm run test:unit` runs on a fresh clone with no setup. The integration tests need
`TEST_DATABASE_URL` pointing at an **empty** database they may wipe, for example:

```powershell
$env:TEST_DATABASE_URL='postgresql://kode:password@localhost:5432/kode_cards_test'
npm run test:integration
```

Without it they are skipped with a message. They apply the migrations themselves and never touch
`DATABASE_URL`.

## Project map

```text
apps/api/            Express API: config, middleware, and one folder per feature, each split into
                     routes / controller / validation / service / repository
apps/worker/         the outbox worker that delivers notifications to n8n
apps/web/            React/Vite portal: queues per role, Admin console, English and Arabic
packages/shared/     Zod contracts shared by the API and the browser (requests, settings, passwords)
packages/card-template/  the card artwork: SVG layout, colours, fonts, print document
infra/nginx/         same-origin reverse proxy for the web app and the API
infra/caddy/         the portal's site block for the Caddy that fronts the machine
infra/n8n/           the three workflow definitions and how to import them
tests/               unit and integration tests
```

Prisma's generated client is not in the repository. `npm install` and the Docker build create it;
after a fresh clone run `npm run db:generate` before `npm run build`.

## Email and automation

The three n8n workflows live in `infra/n8n/workflows/`:

- **WF1 event router** takes each signed event from the portal outbox and sends one email to that
  stage's address.
- **WF2 reminders** asks the portal every morning for requests that have waited longer than the
  Admin's reminder interval, chases each stage at its own address, and escalates anything over five
  days to the Admin.
- **WF3 error handler** emails the Admin when WF1 or WF2 fails.

The stage addresses, the sender, the public portal URL and the reminder interval are set in the
portal Admin console and travel in every signed payload. Mail credentials stay in n8n. Import and
configure the workflows with `infra/n8n/README.md`.

## Notes

- Photos are stored at full resolution in two versions per request (ORIGINAL from the coordinator,
  EDITED from Marketing) and scaled down only when a print PDF is built. Below 556 x 591 px, which
  is 300 DPI for the 47 x 50 mm photo area, the portal warns that the card may print soft but still
  accepts the photo.
- `.env` holds real secrets and is never committed. Rotate the session secret, webhook secret,
  internal key, database password and the initial Admin password before any shared deployment.
- One request per employee can be open at a time; printed cards stay searchable in the Archive.
