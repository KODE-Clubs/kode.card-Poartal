# Architecture addendum v2 — approved changes, 23 November 2026

This addendum records the owner's decisions after reviewing the current build with the IT team. It
amends the architecture document (sections 1 to 18). Where this file and the PDF disagree, this
file wins. Everything not mentioned here stays as the PDF states it.

It also replaces `architecture-addendum.md` (v1). Two rules from v1 are withdrawn:

- IT may no longer correct card data after a build. Editing belongs to the Admin and to the
  coordinator who owns a draft or returned request.
- Workflow endpoint paths stay Admin-configurable, as v1 said, and that now also covers the
  per-stage recipient addresses (see 4 below).

## 1. Staff levels drive the card colours

`StaffLevel` becomes `BLUE_COLLAR`, `WHITE_COLLAR`, `SUPERVISOR_SENIOR`, `MANAGER`. Supervisor and
Senior are one level on purpose.

A `LevelColorRule` row per level holds a front template and a back colour. Colour resolution is
level only; the department no longer carries colours. The resolved pair is still copied onto the
request at submit time, so later rule changes never alter a card that is already approved.

Values come from the supplied generator page (`kode-id-card-generator (13).html`), which is the
source of truth for the layout:

| Front template | Name colour | Job title colour |
| --- | --- | --- |
| Orange | #1A2238 | #F15A2D |
| Blue | #2B5CB8 | #2B5CB8 (the ID and logo also turn blue) |
| Black | #000000 | #000000 |

| Back colour | Background | Logo |
| --- | --- | --- |
| Navy | #131A26 | white |
| Teal | #162C2F | white |
| Maroon | #501D17 | white |
| White | #FFFFFF | #2F4AA3 |

Starting rules, editable by the Admin:

| Level | Front | Back |
| --- | --- | --- |
| Manager | Blue | Navy |
| Supervisor / Senior | Black | White |
| White Collar | Orange | Teal |
| Blue Collar | Orange | Maroon |

The job-title colour rules built earlier are removed. The portal's CardRenderer is extracted from
the generator page: CR80 portrait 54 × 85.6 mm, 1 mm bleed, embedded Montserrat, the KODE SVG logo.

## 2. The coordinator does not see the card

Amends 11.2. The coordinator's form has no card preview and no confirmation dialog showing the
card. The coordinator sees a status tracker per request instead:

| Shown to the coordinator | Internal status |
| --- | --- |
| HR Review | PENDING_HR |
| Marketing Review | PENDING_MARKETING |
| Sent to Print | READY_TO_PRINT |
| Printed | PRINTED |

Finished steps are green, the current step is navy, later steps are grey, and a returned request is
amber with the reason. Internal status names do not change.

Built in Phase B: the new request page shows the form only. The card preview lives with HR,
Marketing and IT, who are the people who judge the printed card.

## 3. Job titles belong to departments

Amends 7. A `JobTitle` table (`id`, `departmentId`, `name`, `active`) replaces the free-text field.
The Admin cannot save a job title without choosing its department. In the coordinator's form the
Job Title list is disabled until a Department is chosen, and then lists only that department's
titles. The request still stores the title as text in its snapshot, so renaming a title later never
changes a card that was already printed.

Coordinator scope: the Admin assigns each coordinator one or more departments, and the form offers
only those. This replaces "requests I created" as the scope rule in 6.2.

Built in Phase C: a `JobTitle` row belongs to one department; the request form offers only that
department's active titles and the API refuses any other.

## 4. Email: one shared mailbox sends, each stage has its own recipient

Amends 9.2 and 17.4. Mail is sent from one Microsoft 365 shared mailbox (no licence). The
recommended method is Microsoft Graph with an app registration limited to that mailbox by an
application access policy; an Exchange Online SMTP relay from a fixed office IP is the fallback.

Recipients are separate addresses per stage (HR, Marketing, IT, Admin), set in Admin settings, not
one group mailbox. Subject stage tags stay, because a stage address may still be a shared inbox.
Credentials stay in environment variables and are never shown in the UI.

Built in Phase D: the Admin console holds one address per stage and one sender address. Every
event carries them under `delivery.recipients` and `delivery.mailFrom`, WF1 routes by stage and
WF2 chases each stage at its own address, escalating anything waiting five days or more to the
Admin. A portal configured before this phase keeps mailing the people its old shared address
named. WF4 is deleted from the repository.

## 5. HR sees the front and may fix or return

Amends 2, 6.2, 8 and 18.2. HR's review screen shows the card front only. HR may:

- approve, which moves the request to Marketing,
- return it to the coordinator with a reason, or
- correct the text fields itself (`hr_edit_approve`), with a required reason and a full before and
  after audit record. HR never touches the photo.

Both paths exist until the owner picks one. An Admin setting (`hrMayEdit`) turns HR editing off.

Built in Phase C: HR corrects a request through `PATCH /requests/:id/hr`, audited as `HR_EDITED`,
only while the request is with HR and only while the Admin setting `hrMayEdit` is on.

## 6. Marketing prepares the photo, then presses Send

Amends 8 and 10. Marketing sees the coordinator's photo and the card preview, downloads the
original at full quality, uploads the edited version (47:50), checks the preview, and presses Send.
Only Send moves the request on; uploading a photo does not. Marketing may replace the edited photo
as often as needed before pressing Send, and every version is kept.

Built in Phase C: Marketing uploads the retouched photo and presses Send as two separate actions.
Send is refused until an edited photo exists.

## 7. The PDF is built when IT asks for it

Amends 7, 9.2, 10 and 17. The automatic build after Marketing's upload is removed, and so are the
`CARD_BUILDING` and `BUILD_FAILED` statuses, the `CardFile` record and workflow WF4. After Send,
the request is `READY_TO_PRINT`, shown to the coordinator as "Sent to Print".

IT's print page searches by employee ID or name, selects one or many cards with checkboxes, and
downloads them as one merged PDF. The portal renders that PDF on demand through Gotenberg and
streams it without storing it, so the database holds employee data only. Only IT and the Admin may
download a card PDF.

Trade-off accepted by the owner: a reprint uses the template as it is at that moment. Each request
stores the `templateVersion` it was approved under, and old template versions stay in the code, so
an old card can still be reproduced exactly.

Built in Phase C: `POST /requests/print-file` builds up to 50 cards into one PDF on demand, and
`GET /requests/:id/print` builds one. Nothing is stored. The build statuses, the internal
build-data and card-file endpoints and WF4 are retired.

## 8. Look and feel

Amends 3 and 11.1. Navy and white palette, a dark mode in the style of Claude or ChatGPT that
follows the operating-system setting with a manual toggle, larger input and notes fields, and a
layout that works on a phone as well as a laptop.

Tailwind and Radix are not added. The portal keeps plain CSS with design tokens (CSS variables),
recorded in DECISIONS.md: fewer dependencies for a small team to maintain. Keyboard access and
WCAG AA contrast remain requirements and are checked by hand.

Built in Phase B: every colour in the web app is a token defined once for light and once for dark
in `apps/web/src/styles.css`. Dark mode follows the operating system; the switch in the topbar
(light, follow my device, dark) overrides it and the choice is kept in that browser under
`kode-theme`. Inputs and selects are 44 px tall with 14.5 px text, buttons at least 42 px, and at
phone width the forms become a single column, the two card faces stack, and the action buttons go
full width.

## 9. Configuration lives in the Admin console

Amends 17.4. The Admin console owns: users and their departments, department names, job titles,
level colour rules, the per-stage recipient addresses, the sender address, the portal link used in
emails, reminder hours, and the workflow webhook paths. All of it is stored in the database and
edited through role-protected endpoints with an allow-list per field.

Secrets stay in environment variables and are never displayed: SMTP or Graph credentials, the
webhook HMAC secret, the internal API key, the session secret and the database password.

Built in Phase D: the Admin console opens on a dashboard that counts each stage's queue with the
oldest wait, names the address each stage mails, and reports email delivery: how many are waiting,
how many failed, how many went out in the last day, and which stages have no address yet. A failed
email can be put back in the queue one at a time or all at once; the worker still does the sending,
and an email that already went out cannot be sent again.

## 10. Permission matrix changes (amends 18.2)

| Action | Coordinator | HR | Marketing | IT | Admin |
| --- | --- | --- | --- | --- | --- |
| Create, edit, submit, resubmit a draft or returned request | Yes (own departments) | No | No | No | No |
| Correct text fields during review | No | Yes, with a reason, if `hrMayEdit` is on | No | No | Yes |
| Approve or return at HR review | No | Yes | No | No | No |
| Upload or replace the edited photo, press Send, return a photo | No | No | Yes | No | No |
| Download a card PDF, print, batch print, mark printed | No | No | No | Yes | Yes |
| Return a card that is ready to print | No | No | No | No | Yes |
| Users, departments, job titles, colours, email settings, audit | No | No | No | No | Yes |

IT prints. IT never edits card data, uploads photos or returns a request.
