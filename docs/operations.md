# Operating the Card Portal

How the portal is built, shipped, watched and recovered. Written for whoever looks after it.

## 1. How a change reaches production

```
 push / pull request ──► CI (ci.yml)
                          ├─ lint, type-check, build every package
                          ├─ unit tests + integration tests on a real PostgreSQL 17
                          ├─ npm audit (fails on HIGH / CRITICAL in shipped code)
                          └─ builds the 3 images, starts the WHOLE stack with Docker Compose,
                             then runs the smoke test and the browser test against it
 tag v1.2.3 ───────────► Release (release.yml)
                          ├─ builds + pushes ghcr.io/<owner>/kode-card-portal-{api,worker,web}:v1.2.3
                          └─ (if DEPLOY_ENABLED) backs up, pulls, restarts, smoke-tests,
                             and puts the previous version back if the check fails
```

Weekly, Dependabot opens pull requests for npm, Docker and Actions updates, and CodeQL scans the code.

### Turning on automatic deployment (one time, on the PC that runs the portal)

1. GitHub repository → Settings → Actions → Runners → **New self-hosted runner** (Windows). Follow the
   steps it shows and give it the label `card-portal`. Run it as a service. It only makes outgoing
   connections to GitHub; nothing from the internet reaches the PC.
2. Settings → Secrets and variables → Actions → **Variables**:
   `DEPLOY_ENABLED=true`, `PORTAL_DIR=D:/local disk 2/new User/Desktop/card id` (the folder with `.env`
   and the compose file; it must be a git clone), `PORTAL_URL=https://cards.kodesportsclub.local`.
3. Settings → Environments → **production** → add yourself as a required reviewer if you want a
   manual "approve" click before each deployment.
4. Packages: after the first release, make the three packages readable by the repository
   (Package settings → Manage Actions access).

Until step 2 is done the deploy job is skipped, and `docker compose up -d --build` keeps working exactly
as before.

### Rolling back

The deploy job rolls back by itself when the live check fails. To go back by hand:

```
set API_IMAGE=ghcr.io/<owner>/kode-card-portal-api:v1.0.0
set WORKER_IMAGE=ghcr.io/<owner>/kode-card-portal-worker:v1.0.0
set WEB_IMAGE=ghcr.io/<owner>/kode-card-portal-web:v1.0.0
docker compose up -d --no-build
```

Database migrations only ever add; a rollback does not need a restore unless a release says so.

## 2. Health and monitoring

| Address | Meaning |
|---|---|
| `/health`, `/healthz` | the API process answers |
| `/readyz` | the API **and** the database answer (503 otherwise) |

Every container has a Docker health check (`docker compose ps` shows `healthy`). The worker proves it
is alive by touching `/tmp/worker-heartbeat`; if its loop hangs, Docker restarts it. The Admin
dashboard shows queue ages and email failures. Logs are JSON, one object per line, with a request id;
Docker keeps at most 3 × 10 MB per container, so logs can no longer fill the disk.

Quick check at any time (no sign-in needed):
`BASE_URL=https://cards.kodesportsclub.local npm run test:smoke`

## 3. Backups and restore

The `backup` container writes, once a day (and at start-up), into `BACKUP_DIR` (default: a Docker
volume; set it in `.env` to a folder on a roomy drive, e.g. `D:/card-portal-backups`):

* `db-YYYYMMDD-HHMMSS.dump` – the whole database (PostgreSQL custom format)
* `uploads-YYYYMMDD-HHMMSS.tar.gz` – every staff photo

Files older than `BACKUP_KEEP_DAYS` (14) are removed. **Copy the folder off the PC now and then**; a
backup on the same machine does not survive that machine.

Restore the database (stops the portal for a minute):

```
docker compose stop api worker
docker compose exec -T postgres dropdb -U kode kode_cards
docker compose exec -T postgres createdb -U kode kode_cards
docker compose exec -T postgres pg_restore -U kode -d kode_cards --no-owner < db-20261215-020000.dump
docker compose start api worker
```

Restore the photos (the volume is `kode-card-portal_uploads`):

```
docker run --rm -v kode-card-portal_uploads:/uploads -v "D:/card-portal-backups":/b alpine tar -xzf /b/uploads-20261215-020000.tar.gz -C /uploads
```

## 4. Disk space

Docker Desktop keeps images, volumes and its disk image on the system drive by default. If the drive
fills, Docker stops starting. Move it: Docker Desktop → Settings → Resources → **Disk image location**.
`docker system df` shows what uses space; `docker image prune -f` removes unused images.

## 5. Known limits worth knowing

* The API and worker images run as root inside the container (as before). Moving to a non-root user
  needs the existing `uploads` volume's ownership changed, so it is a planned maintenance step, not
  part of a routine release.
* Email depends on n8n and SMTP outside this repository; the outbox retries for about a day and the
  Admin dashboard shows anything that gave up.
