# Decisions

## Phase 0

- **Workspace:** npm workspaces keep frontend, API, worker, and shared contracts in one repository while preserving clear package boundaries. No extra package manager is required.
- **Database service:** PostgreSQL is included. Redis is omitted because the binding project architecture calls for PostgreSQL and does not require Redis for the Phase 0 workflow; rate-limit persistence can be revisited if multi-instance deployment needs it.
- **Same-origin deployment:** nginx serves the React app on host port 80 and proxies `/api` and `/health` to Express on the same IP and port. `APP_PORT` can change the host port. Internal n8n/Gotenberg traffic uses a private Docker network.
- **Prisma:** pin both `prisma` and `@prisma/client` to 7.10.1 and use the Prisma 7 config/adapter setup, matching the supplied project instructions.
- **UI language:** English, with responsive layout. Arabic and RTL can follow once the initial workflow is stable.
- **No inferred business API:** schemas, database domain model, and permissions are deferred to the architecture's contract/auth phases instead of guessing at the PDF details.
- **Prisma 7 dependency workarounds:** lock `signal-exit` 3.0.7 and `confbox` 0.3.1 for compatibility with the installed Prisma 7.10.1 CLI dependency tree. Keep the pins until the upstream lock resolves cleanly.
- **Prisma runtime dependency:** include `effect` 3.20.0 and `@prisma/debug` 7.10.1 because they were missing from the initial package installation for Prisma 7.10.1.
- **Development server:** use nodemon to restart the API on TypeScript file changes, as requested by the owner.
- **Password hashing:** Argon2id is used to match the authentication architecture.
- **PDF validation:** `pdf-lib` validates magic bytes, page count and card page dimensions before a generated print file is accepted.
- **Multipart uploads:** Multer handles bounded in-memory multipart requests; uploaded artifacts are written under private storage, never a public web directory.
- **Secrets:** `.env.example` contains local placeholders only; production must supply unique secrets through the deployment environment.

## Phase A (23 November 2026)

- **Two photo versions, full resolution:** `PhotoAsset` rows (ORIGINAL, EDITED) replace the single
  `photoPath` column. Uploads are re-encoded to strip EXIF but are no longer resized, because the
  old 470 x 500 output printed below 300 DPI and left Marketing without a quality original. Cropping
  happens when the card is rendered.
- **One open request per employee:** a partial unique index on `employeeId` where the status is not
  `PRINTED`. Printed cards stay in the archive, so a later card for the same person is allowed.
- **Outbox lease instead of a stuck PROCESSING row:** a claimed notification is leased for five
  minutes by moving `availableAt` forward; an expired lease is picked up again. Retry waits follow
  architecture 9.1 (1 min, 5 min, 15 min, 1 h, then 6 h) with eight attempts.
- **Editing rights:** the IT correction endpoint is removed. Only the coordinator who owns a draft
  or returned request may edit its fields, through `PATCH /requests/:id`, which runs inside
  `transition()` so the lock, the audit row and the snapshot stay consistent.
- **Rate limits in configuration:** `RATE_LIMIT_*` variables, with the architecture's values as
  defaults, so the pilot can tune them and the test suite can sign in repeatedly.
- **Sessions:** `rolling: true` with a 30-minute idle cookie plus a 12-hour absolute cap held in
  the session record (architecture 6.1).
- **Storage paths:** files are stored as keys relative to `UPLOAD_DIR` and resolved to absolute
  paths through `utils/storage.ts`, which also refuses any key that escapes the upload root. A
  relative `UPLOAD_DIR` previously broke photo and PDF downloads outside Docker.
- **Lockfile platforms:** the web workspace declares both Linux Rollup binaries
  (`@rollup/rollup-linux-x64-gnu` and `-musl`) as optional dependencies, so `npm ci` produces a
  working build on Windows, on Alpine in Docker and on a plain Linux machine.

## Phase B — the card design and the theme

- **One card renderer for the screen and the printer:** `packages/card-template` draws the card as
  an SVG and is used by the portal preview and by the print HTML that Gotenberg turns into a PDF.
  The alternative, drawing the preview in HTML and the print file separately, is how previews and
  printed cards drift apart.
- **Text stays vector:** names, job titles and the employee ID are real text in the SVG, with
  Montserrat embedded as a woff2 subset, so printing does not depend on a font being installed and
  the output does not pixelate. Text is measured with advance-width tables generated from the font
  files, which works the same in Node and in the browser without a canvas.
  The subset covers basic Latin only: it has no Arabic and no accented letters. A name outside that
  set would not print correctly, so the card fields stay in English for now.
- **Colours are a rule, not a column:** `LevelColorRule` maps each staff level to a front template
  and a back colour, with the four agreed defaults inserted by the migration. The Admin console
  edits the rules.
- **The colours travel with the request:** when a card is submitted for HR review, the resolved
  pair is copied onto the request (`frontTemplate`, `backColor`). A later rule change never repaints
  a card that is already being reviewed or printed; the test
  `apps/api/test/db/card-colors.test.ts` holds that rule in place.
- **Staff levels are an enum:** `BLUE_COLLAR`, `WHITE_COLLAR`, `SUPERVISOR_SENIOR`, `MANAGER`. The
  old free-text level is converted by the migration, so a typed level cannot reach a card.
- **One set of theme tokens:** every colour in the web app is a CSS variable defined once for light
  and once for dark. Dark mode follows the operating system and can be overridden with the switch in
  the topbar, which stores the choice in that browser. No Tailwind, no component library.
- **IPv6 and rate limits:** the login and upload limiters key through `ipKeyGenerator`, so a visitor
  with a large IPv6 range cannot walk around a limit one address at a time.

## Phase C — roles and screens

- **Job titles are rows, not free text:** `JobTitle` belongs to one department, and a request
  carries `jobTitleId` plus the title's text. The text is copied so a later rename never changes a
  card that is already printed, and the server refuses a title from another department.
- **The coordinator's four steps:** HR Review, Marketing Review, Sent to Print, Printed, shown as a
  tracker and a coloured pill. Draft, Returned and the retired build statuses are shown as what
  they mean for the coordinator rather than as database names.
- **HR edits behind a switch:** `hrMayEdit` in the Admin settings. With it on, HR corrects a
  request in place through `PATCH /requests/:id/hr` (audited as `HR_EDITED`, no status change);
  with it off, the only way back is a return. The owner can decide later which they keep, without
  a code change.
- **Marketing's Send is its own click:** uploading the retouched photo and sending the card on are
  separate actions, so a photo can be replaced as often as needed. Send is refused until an edited
  photo exists.
- **The PDF is built when IT asks for it:** `POST /requests/print-file` takes up to 50 card ids and
  returns one PDF; `GET /requests/:id/print` returns one card. Nothing is stored, so the file
  always matches the data in the portal and the database keeps employee data only, as the owner
  asked. The old build pipeline is retired with it: no `CARD_BUILDING` or `BUILD_FAILED`, no
  internal `build-data`/`card-file` endpoints, no WF4, and no stored `finalPdfPath`.
- **Gotenberg stays the renderer:** the API posts the print HTML to Gotenberg (headless Chromium)
  and validates the result with pdf-lib before it reaches the browser: two pages per card, each the
  size of a card with bleed. A bad render is a 502, never a bad print.


## Phase D — email settings, workflows and the Admin dashboard

- **One address per stage, one mailbox sending:** the single `groupMailbox` is replaced by
  `recipients.hr`, `recipients.marketing`, `recipients.it` and `recipients.admin`, saved in the
  Admin console. `mailFrom` is the one Microsoft 365 shared mailbox everything is sent from.
  Settings saved before this phase are read as the old shared address for HR, Marketing and IT and
  the old Admin address for Admin, so an existing portal keeps mailing the same people until the
  Admin splits them up.
- **Addresses travel with the event:** every outbox row carries `delivery.recipients` and
  `delivery.mailFrom`, so the workflow never has to ask the portal who to email, and a change in
  the Admin console applies to the next event without touching n8n. The n8n variables
  `MAIL_TO_HR`, `MAIL_TO_MARKETING`, `MAIL_TO_IT`, `MAIL_TO_ADMIN` and `MAIL_FROM` are only a
  fallback for a portal whose settings are still empty. No credential is ever in a payload.
- **A stage with no address is visible, not silent:** the Admin dashboard names the stages that
  have no address yet, and WF1 fails the event rather than guessing, so the outbox keeps it and
  the Admin can send it once the address is filled in.
- **Retry is requeue, not resend:** the Admin console puts a failed outbox row back to `PENDING`
  with `attempts` reset, and the worker does the sending as always. Nothing is emailed inside a
  web request, and an email that already went out cannot be sent twice (409).
- **WF4 is gone from the repository, not just unused:** the card-builder workflow file is deleted,
  and the duplicated `docker/n8n/` copy of the workflows is removed. `infra/n8n/workflows/` is the
  only place the three live workflows live, and the one-off `prepare-workflows.mjs` patch script
  is deleted too, so nobody can re-apply the old shared-mailbox code over these files. WF2 no longer watches the retired build statuses, and
  chases each stage at its own address, escalating anything over five days to the Admin.

## Build-order fix (24 Nov 2026)

`packages/card-template` was added in Phase B, but three places still assumed the only package was
`packages/shared`:

- the root `build` script built `@kode/shared` before `@kode/card-template`, even though `shared`
  imports `STAFF_LEVELS` and the colour defaults from it. On a machine that had never built
  `card-template` the compiler had no `dist` to read and failed with TS2307.
- `apps/api/package.json` imported `@kode/card-template` without declaring it. A workspace install
  links every package into the root `node_modules`, so it resolved anyway, which is why this went
  unnoticed.
- all three Dockerfiles copied only `packages/shared` and left `@kode/card-template` out of
  `npm ci`, so an image build would have failed the same way.

Fixed by building `card-template` first, declaring the dependency, and copying and installing the
package in the api, worker and web images. Verified with `rm -rf */dist` followed by a full
`npm run build`, plus lint and the 15 unit tests.

## Recovering the Admin password (24 Nov 2026)

`prisma/seed.ts` creates the first Admin with an `upsert` whose `update` branch deliberately leaves
`passwordHash` alone, so re-running the seed cannot overwrite a password that someone has since
changed. The cost is that a forgotten Admin password locked you out entirely, with "Email or
password is incorrect." and no way back in.

Added `npm run db:reset-admin`, which sets one Admin account's password and creates the account if
it is missing. It takes the email and password as arguments, or falls back to `INITIAL_ADMIN_EMAIL`
and `INITIAL_ADMIN_PASSWORD`, and enforces the same 12 character minimum as the Admin user form. It
is a command-line script only, never an HTTP route, so it needs shell access to the container.
Verified against a fresh database: re-seeding left the old password in place, the script replaced it,
and `POST /api/auth/login` then returned 200 for the new password.

## Adding a user was broken (fixed 24 Nov 2026)

`POST /admin/users` spread the parsed request body straight into `prisma.user.create`:

```ts
await tx.user.create({ data: { ...input, email: input.email.toLowerCase(), passwordHash }, ... })
```

`input` still held the plain `password` field, which is not a column on `User`, so Prisma refused the
call with "Unknown argument `password`" and the error handler turned that into a 500 INTERNAL_ERROR.
Adding a user from Admin had therefore never worked. The sibling `PATCH /admin/users/:id` builds its
update object field by field, so it was never affected.

Fixed by taking the password out of the object before writing the rest. Covered by
`test/db/admin-users.test.ts`, which creates a user, checks the email is lower-cased, checks the
stored hash is argon2id and not the typed password, signs in as the new user, checks the audit row,
and checks the refusals for a duplicate email, a password under 12 characters and a non-Admin caller.

Lesson for this codebase: never spread a parsed body into a Prisma write. Validation schemas carry
fields that are not columns, and the mismatch only shows up at runtime.

## Signing out was hard to find (24 Nov 2026)

The only way out was the profile card at the very bottom of the sidebar, whose "Sign out" label was
set at 9px. Worse, the sidebar is a fixed-height flex column with no scrolling, so on a laptop screen
around 600px tall the card sat below the fold with no way to reach it, and the top bar's user block
ended in a chevron that suggested a menu and did nothing.

Changes:
- A labelled **Sign out** button in the top bar, on every page and every role, replacing the dead
  chevron. Both it and the sidebar card call one `signOut` handler.
- `.sidebar` gained `overflow-y:auto`, so its bottom is always reachable on a short screen.
- The sidebar's "Sign out" label went from 9px to 12.5px.
- On a phone the top bar had run out of room and the avatar overlapped the new button, so it could be
  seen but not tapped. The avatar is hidden there, the theme switch is smaller, and the breadcrumb
  truncates. Measured at 390px wide: the controls now fit with no overlap.

Checked in a real browser at 1440x900, at 1440x600 for the short-screen case, and on an iPhone 13
viewport, where pressing the new button signed out and returned to the login page.

## Four fixes from the owner's first real use (24 Nov 2026)

**The queue thumbnail cropped differently from the printed card.** `card-svg.ts` places the photo
with `preserveAspectRatio="xMidYMin slice"`: it fills a 47:50 box and anchors the top, so the head
stays. The thumbnail was 38x42 with a plain `object-fit:cover`, which centres, so it cut the top of
the head off and showed something the card does not. It now uses the card's own 47:50 ratio and
`object-position:50% 0`, which is the CSS equivalent of `xMidYMin slice`.

**Six `window.prompt` calls became one dialog.** A browser prompt cannot label more than one field,
cannot show the rule a value must follow, cannot be styled, and can be switched off by the person
using the browser, which silently breaks the action. `components/PromptDialog.tsx` replaces them all:
the HR return reason, the Marketing "photo unusable" reason, and the Admin's rename department,
rename job title, edit account and reset password. `ReasonDialog` is the one-textarea case. A failed
save shows its message inside the dialog and keeps what was typed, instead of closing and dropping
the text.

**The return reason never reached the coordinator.** It was saved on `CardRequest.returnReason` and
sent in the email, and `GET /requests` already returned it, but no screen drew it. The coordinator
now sees a "Needs changes" note on the returned request. Resubmitting clears it, so an old message
cannot linger on a fixed request.

**The Admin was refused at every stage.** Each gate named one role, so an Admin got 403 at HR
approve, HR return, HR edit, Marketing send, Marketing return, the photo upload, IT print, filing a
request and submitting one. The Admin now stands in for any stage, so a request is never stuck
because the person whose turn it is is away:

- `state-machine.ts` gives the Admin every move the table grants anyone at that status, computed
  rather than listed, so a move added for a role is covered without a second edit. It does not
  invent moves nobody has: the Admin still cannot jump from PENDING_HR to PRINTED.
- `canEditFields` returns true for the Admin at any status, widening the owner's own rule of
  23 November ("editing card data after submit: Admin only").
- The photo upload picks the kind from the stage for an Admin: the original before submission, the
  retouched one once Marketing has it.
- The Admin files a request for any department, since an Admin has no department of their own, and
  "New request" is back in their menu.
- An Admin's correction is audited as `ADMIN_EDITED`, not `HR_EDITED`, and ignores the `hrMayEdit`
  switch, which governs HR only.

Covered by `test/db/admin-stand-in.test.ts` (four tests: the whole stage walk as Admin, editing at a
stage HR cannot reach with the switch off, filing for another department while a coordinator is
still refused, and the return reason reaching the coordinator and being cleared on resubmit) and by
a new state-machine test. Checked in a browser too: no browser prompt appears anywhere, the return
dialog saves and the note shows, and the thumbnail measures 0.940 against the card's 47/50 = 0.940.

## Every photo is accepted, and Send no longer waits for a retouch (24 Nov 2026)

The owner could not upload a photo as Marketing, and the Send button did nothing. Three separate
rules were turning photos away, and a fourth was disabling the button.

**The 47:50 crop rule.** `normalizeStaffPhoto` was called with `requireCardRatio: true` for a
Marketing upload, so an edited photo had to be cropped to 47:50 within 2% before it would be
accepted. That is why nothing could be uploaded at that stage. Removed: the card crops the photo
itself, with `preserveAspectRatio="xMidYMin slice"`, exactly as the generator page does.

**The minimum resolution.** Anything under 556 x 591 was refused as `PHOTO_RESOLUTION_LOW`. That is
300 DPI for the printed area and it is still the right target, but it is advice now, not a rule. The
stored photo carries `belowPrintSize`, and the interface says a small photo may print soft instead
of refusing it.

**The file name.** A photo was refused unless its extension and the type the browser declared agreed
with its actual contents, so a PNG saved as `.jpg` was turned away. Both of those are trivially
wrong on an ordinary photo and neither proves anything, so both are ignored. WebP is accepted too.

**The Send button.** `POST /requests/:id/marketing/send` refused with `EDITED_PHOTO_REQUIRED` until a
retouched photo was in, and the button was `disabled` until then, which is why it appeared dead. Both
are gone: when Marketing has nothing to change, the coordinator's own photo goes through.

Also raised `MAX_UPLOAD_BYTES` from 8 MB to 25 MB, since an ordinary phone photo exceeds 8 MB.

**What is still refused, and why.** The first bytes of the file must be a real JPEG, PNG or WebP.
This is not about picture quality: without it, any file at all could be uploaded and later served
back from the portal under a photo URL. There is also a ceiling on the file size and on the pixel
count, so one upload cannot exhaust the server's memory. Transparency is flattened to white, because
it would otherwise print black.

Verified end to end: a 400 x 300 PNG named `photo.txt`, sent with no useful content type, uploads and
the card fills its photo box with it, cropped from the top and not stretched. Marketing's Send then
works with no retouched photo at all, and IT receives a card with a photo on it.

## Returns name their destination, and a returned request is not stuck (24 November 2026)

Three changes the owner asked for after running the portal: a Return should say who it goes back to,
a returned request should be correctable and sendable again, and HR should see both sides of the card.

**A Return names a stage.** The portal has one `RETURNED` status, and it means "with the
coordinator". HR and Marketing each have their own waiting status, so sending a request back to one
of them is the same move as a request arriving there, with the same notification. The Return dialog
now offers the stages the state machine actually allows from where the request is: Marketing chooses
between the coordinator and HR, and HR, which has only the coordinator behind it, sees a sentence
saying so rather than a question with one answer. `returnTo` is optional on the action schema, so a
Return sent without it still goes to the coordinator exactly as before.

**A move that goes nowhere is refused.** `transition()` treats a change whose target equals the
current status as a field edit, which is right for an edit and wrong for an action: a Return aimed at
the stage the request is already at would have passed as a silent no-op. Stage actions now set
`mustMove`, and such a Return is refused with `INVALID_TRANSITION`, the same 409 as any other move
the workflow does not have.

**The note follows the request, not only the coordinator.** `returnReason` used to be shown only on a
`RETURNED` row, so a request sent back to HR carried its note in the database and the email but
nowhere a person could see. The note is now shown wherever the request is waiting, and it is still
cleared the moment the request moves forward, so an old message never lingers on a card that has
been fixed.

**Returned is not a dead end.** `canEditFields` already allowed the coordinator to edit a `RETURNED`
request; the screen did not offer it. "My requests" now gives Edit, Replace photo and Send again on
a request that is with the coordinator, and only on those.

**HR sees both faces.** HR previewed the front only, which was a deliberate narrowing that no longer
matches how HR checks a card. The preview shows front and back, as every other stage does.

Verified: 61 API tests pass, including five new ones in `test/db/return-targets.test.ts`; and in a
browser, Marketing returning to HR with a note, that note appearing on HR's row, the coordinator's
returned request being edited and sent again, and HR's preview showing both sides.

## The portal gets an address of its own (24 November 2026)

The card portal was mounted as a path on the printers portal's host,
`https://printers.kodesportsclub.local/staff-cards`, which collided with the portal already living
there. It now has a name of its own and is served at the root of it:

- `WEB_ORIGIN` and `PUBLIC_BASE_URL` are `https://cards.kodesportsclub.local`.
- `VITE_BASE_PATH` is `/`, in `.env.example`, `apps/web/Dockerfile` and `docker-compose.yml`. The
  front end is built against this, so changing it means rebuilding the web image.
- The nginx container's alias on the Caddy network is `card-portal`, not `staff-cards`.
- `infra/caddy/card-portal.caddy` is a site block for the new name, and replaces
  `infra/caddy/staff-cards.caddy`.

The Caddy network is still `kode-printer_internal`, because that is the Caddy that fronts both
portals; only the site block and the alias are new. The host name is one value: to use a different
one, change it in `.env` and in the site block and nothing else.

`publicBaseUrl` saved in the Admin console wins over `PUBLIC_BASE_URL`, so a portal that has had it
saved needs it updated there too, or the links in its emails keep pointing at the old address.

## Staff IDs are written `ID#` then the number (24 November 2026)

The owner asked for the staff ID to read `ID#` and then the number. The coordinator types the
number on its own; the prefix is put on in one place, `employeeIdSchema` in
`packages/shared/src/card-request.ts`, which both the create and the edit routes use.

Doing it in the schema rather than in the form matters because the ID is unique: if the prefix were
only a piece of text in the form, one person typing `2050` and another typing `ID#2050` would be two
different employees as far as the database is concerned. Now anything typed, with the prefix or
without it, in any of its usual spellings (`ID#`, `id #`, `#`), is stored the one way.

In both forms the prefix sits inside the field as fixed text the person cannot type over, so what
they read is the whole value while they still only type the number. The card prints whatever is
stored, so it shows `ID#2050` with no change to the template.

A staff ID that is nothing but a prefix is refused, and the prefix and number together must still
fit the `VarChar(60)` column, so the number may be up to 57 characters.

Requests created before this keep the ID they were created with; they are rewritten the first time
someone edits them. Converting the existing rows is a one-line database update if the owner wants
it, but nothing in the portal depends on it.

Verified: 67 tests pass, six of them new in `apps/api/test/employee-id.test.ts`; and in a browser,
a request created by typing `3077` alone is stored as `ID#3077`, prints `ID#3077` on the card, and
opens in the edit dialog as the prefix plus `3077`, not a doubled prefix.


## Validation, responses, logging and the module layout (24 November 2026)

The owner asked for numbers-only staff IDs, a cleaner folder structure, one file for error
responses and one for success responses, Pino logging, a show/hide password toggle and clear
error messages on every screen.

### Staff IDs are digits only

The number after `ID#` may contain only the digits 0-9: no letters, spaces, dashes or symbols.
The rule is written once, in `employeeIdSchema` in `packages/shared/src/card-request.ts`, next to the
`ID#` prefix rule. The browser and the API both import that file, so the form and the server cannot
disagree, and a request sent around the form (a script, an old browser tab) is still refused.

The checks run in this order so the most useful message comes first: something was typed, then
digits only (`Staff ID must contain numbers only (0-9).`), then it fits the `VarChar(60)` column.
The Staff ID box on the new-request form drops any character that isn't a digit as it is typed or
pasted, and says why under the box. The edit dialog drops non-digits too.

Requests saved before this rule keep their old ID until someone edits it. The tests that used IDs
like `K-9001` now use digits.

### One error catalogue, one success helper

`apps/api/src/common/responses/error-response.ts` lists every error code the API can send, with its
HTTP status and a default plain-English message. Code throws `new AppError('CODE')` or
`new AppError('CODE', 'a more specific message')`. The status always comes from the catalogue, so
the same problem always gets the same status, and a misspelt code is a compile error. Every error
has the same shape: `success: false`, `error.code`, `error.message`, `error.details` (one
`{ field, message }` per bad field) and `requestId`.

`success-response.ts` gives `sendOk`, `sendCreated` and `sendNoContent`. A success carries
`success: true` and a readable `message` beside the usual payload keys (`item`, `items`, `user`, …).
The keys were kept at the top level rather than moved into a `data` wrapper, so no screen or test
had to change. The `/internal` answers that n8n reads keep their exact old shape.

### Clear errors on the screens

Zod's own messages are written for developers ("Too small: expected string…"). The error handler
keeps any message a schema wrote itself and replaces the rest with plain sentences that name the
field ("First name is required or too short."). The first problem is also the headline.

In the portal, `apps/web/src/lib/api.ts` turns every failed call into one message: the headline,
then a bullet per field. A lost connection, an expired session, a 403, a 409, too many attempts and
a server error each get their own sentence, and a server error adds its reference id. The error
boxes show several lines.

### Show/hide password

`apps/web/src/components/PasswordInput.tsx` is one component used everywhere a password is typed:
the sign-in page, the Admin console's new-account form and the Reset password dialog. The eye
button has `tabIndex={-1}`, so Tab still goes from the password to the next field, and
`aria-pressed`, so a screen reader can tell whether the password is showing.

### Pino logging

The logger is in `apps/api/src/config/logger.ts`. pino-http writes one line per HTTP call, at
`info`, `warn` (4xx) or `error` (5xx), and gives each call a request id. That id is echoed in the
`X-Request-Id` header and in every error body, so a person can quote it and the log lines can be
found. Each module logs its own events through a child logger (`module: "auth"`, `"requests"`, …):
sign-ins, failed passwords, stage changes, uploads and admin changes. Cookies, CSRF tokens, the
internal key and passwords are redacted. Health checks are not logged. `LOG_PRETTY=true` gives
coloured lines in development (pino-pretty, a dev dependency). Leave it off in Docker, so the logs
stay one JSON object per line.

### Module layout

Each feature in `apps/api/src/modules` (auth, requests, admin, internal, health) is split the same
way:

- `*.routes.ts`: which URL calls which handler, and which middleware guards it
- `*.controller.ts`: reads the request, validates it, calls the service, sends the response
- `*.validation.ts`: the Zod schemas for what the client may send
- `*.service.ts`: the business rules, with no Express objects in them
- `*.repository.ts`: the Prisma queries, with no business rules in them

Two files sit outside that pattern on purpose. `requests.workflow.ts` holds `transition()`, which
must read and write through one transaction, so it uses the transaction client directly rather
than the repository. `state-machine.ts` stays a pure function, so its unit tests need no database.

`apps/api/src/common` holds what every module uses: `errors/app-error.ts`, the two response files,
the middleware (auth and CSRF, the error handler, the rate limiters, the request logger) and
`utils/storage.ts`. Code used by more than one module therefore has one home, and modules do not
import each other's internals. That keeps a module's own folder readable on its own.

Verified: 26 unit tests and 48 database tests pass after the restructure. Five of the database
tests are new, in `apps/api/test/db/responses.test.ts`, and cover the error and success envelope.

## Sign-in limits: per account, with a higher cap per address (25 Nov 2026)

The portal used to allow 10 sign-in attempts per 15 minutes, counted against the address and the
account together (`ip|email`). Two things were wrong with that.

First, the limit was too easy to walk around. Because the address was part of the key, a guesser
who moved to a phone, another office or a VPN started again from zero against the same account.
The account itself, which is what is actually under attack, had no limit of its own.

Second, the limit was too easy to trip by accident. A whole office shares one public address, so
one person typing their password wrong a few times ate into an allowance everyone else shared.

So the one limiter is now two, in `apps/api/src/common/middleware/rate-limit.middleware.ts`, and
a sign-in must pass both:

- **Per account**, keyed by the email being tried: 5 failures per 5 minutes
  (`RATE_LIMIT_LOGIN_PER_ACCOUNT`). This is the anti-guessing limit, and it follows the account
  wherever the attempts come from.
- **Per address**, keyed by the caller's address: 50 failures per 5 minutes
  (`RATE_LIMIT_LOGIN_PER_IP`). Deliberately ten times higher. It is only a safety net against a
  flood from one machine, so an office of twenty people is never shut out by one of them.

Both skip successful sign-ins, so only failures count. Signing in, working, signing out and
signing back in never uses up the allowance; wrong passwords do. That is what makes the tight
per-account number of 5 safe to set.

The block is now 5 minutes rather than 15, in both places that hold somebody back: the limiters'
window (`RATE_LIMIT_LOGIN_WINDOW_MINUTES`) and the database lock after five wrong passwords
(`ACCOUNT_LOCK_MINUTES`). 15 minutes was chosen for safety and proved to be mostly a punishment
for the staff who mistype their own password: it is long enough to generate a phone call to the
Admin. 5 minutes is short enough to wait out and still slow enough to make guessing hopeless: at
5 attempts per 5 minutes, 1,000 guesses would take over 16 hours, and the account lock stops it
long before that.

The two defences stay separate on purpose. The limiters live in memory and are fast but reset when
the API restarts; the account lock lives in the database and survives a restart. Neither depends
on the other.

Verified: `apps/api/test/db-limits/rate-limit.test.ts` now checks that twelve wrong passwords on
one account are throttled, that another person on the same address can still sign in while that
is happening, and that repeated successful sign-ins are never throttled.

## Arabic and English, IT editing, a working Contact support, and the club's branding (25 Nov 2026)

Four things the owner asked for in one batch. They are listed separately because they are separate
decisions, even though they were built together.

### IT may correct a card before it is printed

Until now a wrong name or staff number on a card that had already reached the print queue had to go
back to the Admin. IT, the people actually holding the card stock, could see the mistake and not
fix it.

`canEdit()` in `apps/api/src/modules/requests/state-machine.ts` now answers yes for IT while the
request is `READY_TO_PRINT`, in the same way it already answered yes for HR while the request is
`PENDING_HR`. The service function is `itEdit()` in `requests.service.ts`, written to mirror
`hrEdit()` rather than to share code with it, because the two stages check different statuses and
write different history.

Like HR editing, it sits behind an Admin switch: `itMayEdit` in the portal settings, read in
`apps/api/src/modules/admin/settings.service.ts`. The switch reads "on unless explicitly turned
off" (`saved['itMayEdit'] !== false`), so a portal whose settings were saved before this switch
existed keeps working and IT editing is on by default. Turning it off answers with
`IT_EDIT_DISABLED` (403).

Every correction is still written to the request's history, with the action `IT_EDITED` (or
`ADMIN_EDITED` when an Admin does it from the same screen). `RequestEvent.action` is a String in
the Prisma schema, not an enum, so no migration was needed for the new value.

The screen is the print queue itself (`LivePrintQueue` in `apps/web/src/pages/RequestQueues.tsx`),
which gained an Edit button and reuses the existing `RequestEditDialog`. The panel used to say
"Card data is corrected by the Admin, not by IT"; it now says the mistake can be fixed there.

### Contact support sends a real email

"Contact support" was a button that did nothing. It now opens a dialog that writes the message for
the person and hands it to their own mail program.

A new read-only endpoint, `GET /api/support/contact` (`apps/api/src/modules/support/`), answers
with the address support should go to: the IT stage address from the Admin settings, falling back
to the Admin address, and saying plainly that no address is set when neither is filled in. No
address is ever hard-coded in the web app, and the endpoint needs a signed-in session.

The dialog (`apps/web/src/components/SupportDialog.tsx`) then opens a `mailto:` link with the
subject and a body already carrying who is reporting, their role, the screen they were on, the URL
and the time, so IT does not have to ask. There is also a Copy address button for anyone whose
machine has no mail program set up.

It deliberately does **not** send the email through the portal. A portal-sent message would depend
on the shared mailbox and on n8n being up, which is exactly what may be broken when somebody needs
support. A `mailto:` link works even when the portal's own outbox does not, and it leaves a copy in
the reporter's Sent folder.

### Arabic and English, with the card left alone

The portal's screens now switch between English and Arabic, and the whole layout mirrors for
Arabic. The owner asked for the frontend only: the printed card keeps its existing English layout
and is not touched.

The translation layer is `apps/web/src/lib/i18n.tsx`. It is a dictionary keyed by the English
sentence, so the code still reads as English (`t('Ready to print')`) and nothing breaks when a
translation is missing: an unknown line falls back to the English text. The choice is remembered in
`localStorage` under `kode-language` and sets `lang` and `dir` on the page itself, so the browser
mirrors the layout, hyphenates and reads the page aloud correctly without any extra work. Numbers
and dates go through `Intl` (`ar-EG` or `en-GB`), so Arabic shows ٢٥ نوفمبر ٢٠٢٦ and English shows
25 Nov 2026.

`dir="rtl"` mirrors most of a layout for free. What it cannot mirror is anything pinned with `left`
or `right`, anything pushed with `margin-left: auto`, and an arrow that points one way. Those, and
only those, are listed in `apps/web/src/rtl.css`, which also forces staff IDs, email addresses and
URLs to stay left-to-right inside Arabic sentences. The language switch is in the top bar of every
screen, on the sign-in card, and in Settings.

No translation library was added. A dictionary and one function cover a portal this size, and
adding a library would have meant a new dependency, a build step and message files for a few
hundred lines of text.

### Branding, and the elements that did nothing

The title is now "Card Portal" with "Kode Club" in the box underneath it, and the club's logo
(`apps/web/src/assets/kode-logo.png`) is on the sign-in card and in the header of every screen. The
logo is the portal's, not the card's: the printed card is unchanged.

Two things that looked interactive and were not have been removed: the notification bell, which
carried a permanent unread dot that never cleared and opened nothing, and the workspace switcher,
which looked like a dropdown with nothing to switch to. The workspace box is still there, now as
plain text naming the club.

### Also fixed here

A photo whose file is missing from storage answered 500. The row in the database was fine and the
file behind it was gone, which is a 404 for whoever asked for it. `downloadPhoto` in
`requests.controller.ts` now recognises `ENOENT` and answers `PHOTO_NOT_FOUND` with a message
saying the file is missing from storage, so a missing photo no longer looks like a crashed server.

Verified by running it: 26 unit tests, 47 database tests and 2 rate-limit tests pass; both apps
typecheck clean; and the built web app was driven in a browser in Arabic and in English, signing
in, moving through the dashboard and opening the print queue and the support dialog.

## The staff number is exactly four digits (25 Nov 2026)

The staff number was "digits only, any length". The owner's rule is four digits, no more and no
fewer, written after the `ID#` prefix: `ID#2050`.

`packages/shared/src/card-request.ts` keeps both rules rather than replacing one with the other,
because they are used at different moments:

- `STAFF_NUMBER_PATTERN` (`/^\d+$/`) is "digits only". The form checks it on every keystroke, while
  the number is still half-typed, and drops anything that is not a digit as it is typed or pasted.
- `STAFF_NUMBER_EXACT_PATTERN` (`/^\d{4}$/`) is the real rule, checked when the request is sent.
  A half-typed number is not an error, so complaining about its length while somebody is still
  typing would be wrong.

Both live in one `superRefine` rather than two `.refine` calls, because Zod runs every refinement
and would otherwise put two sentences on the same field: "K-7001" would be told both that it has
letters in it and that it is not four digits, which is one complaint too many. The digits check
runs first and stops there when it fails.

Both boxes that take a staff number (the new request form and the edit dialog) now stop at four
digits, so "too long" cannot be typed at all. "Too short" is caught on submit, with the message
"Staff ID must be exactly 4 digits."

The database column is unchanged (`VarChar(60)`) and no migration is needed. **Staff IDs already
stored are not re-checked**, so any existing request whose number is not four digits keeps its
number until somebody edits it, and will be refused at that point.

Verified: `apps/api/test/employee-id.test.ts` checks that 1, 2, 3, 5 and 57 digits are all refused
with the length message and that four digits pass; 26 unit tests, 47 database tests and 2
rate-limit tests pass.

## Marketing is back in the process; automatic photo editing is parked (8 Dec 2026)

The owner tried automating Marketing's photo step for about two weeks (the photo-prep service from
26 November, then an AI editor through n8n) and concluded it does not fit the flow. Marketing is
back: Coordinator → HR → Marketing → IT, exactly as on 25 November 2026 — the Photo workbench, its
upload of the EDITED photo, Send, Marketing's return, the Marketing recipient address and the
"Waiting for Marketing" dashboard row.

- **Removed:** `services/photo-prep`, `photo-prep.job.ts` / `photo-prep.client.ts`, the worker's
  photo round, the `photo-prep` container in `docker-compose.yml` and the `PHOTO_PREP_*` settings.
  The 25 Nov code was rebuilt from that day's file versions, since git history starts later.
- **Kept from after 26 Nov, at the owner's request:**
  - *Arabic keeps the layout, and every message is in Arabic* (28 Nov, see above). The new
    Marketing-screen sentences were added to `lib/i18n-messages.ts`.
  - *IT can send a card back* (`POST /:id/it/return`, reason required). With Marketing back, IT
    can send it to Marketing for another edit of the photo, as well as to the coordinator or HR.
- **The photo automation is not deleted.** It is on the local-only branch `local/photo-ai-edit`
  (tag `photo-automation-2026-12-08`), never pushed.
- `PENDING_MARKETING` and `Role.MARKETING` never left the database enums, so no migration.

Verified: API, worker and web typecheck, lint clean, web build OK; 27 unit tests, 48 database tests
(including a new one for IT's send-back) and 2 rate-limit tests pass.

## 16 December 2026 — Coordinators and several departments; dark mode buttons

- **Allowed departments (owner's request).** A Coordinator has a home department (the existing
  single box) and an optional checklist, `CoordinatorDepartment`, of the departments they may open
  requests for. Rule (`apps/api/src/common/utils/department-access.ts`): a ticked list is exactly the
  set they may file for; an empty list means the home department only, so every account created
  before the list existed behaves as it did. The Admin may file for any department. A Coordinator
  who is changed to another role loses the list; only active departments can be ticked. The New
  request form offers a Coordinator only their allowed departments, and a draft can be moved only
  to an allowed one. The migration only adds a table.
- **Dark mode.** Buttons use `--btn-*` tokens: navy in light mode as before (now with hover and
  pressed states), indigo in dark mode (`#5a52e8`, white text 5.5:1). The dark surfaces moved a
  little toward indigo so the buttons and panels belong together.

