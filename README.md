# MATHBRIDGE: LEARN ANYWHERE

An offline-first learning platform for Nigerian primary, secondary and higher education: learners, teachers, schools, guardians and administrators on one connected system, with a portable learner identity that stays with the learner when they change school.

Stack: vanilla HTML/CSS/JavaScript (no frameworks), Node.js + Express, MySQL (XAMPP locally).

## Read this first
**The platform is an actively developed baseline, not a finished production system.** Its automated suite has now been run against the local MySQL database; browser/device QA, real SMTP delivery, load testing and launch readiness are still outstanding. See `docs/TESTING.md` for the latest verified checks and remaining manual tests.

## Quick start (local, Windows/XAMPP)
1. Start **MySQL** in the XAMPP Control Panel.
2. `cd server`, `npm install`, `npm run db:init` (creates the `mathbridge` database, schema and reference data).
3. `npm run test:all` (add `-- --require-db` to make a skipped database an error).
4. `npm run dev`, open http://localhost:3000. Welcome, invitation and password-reset emails print in the server console.
5. `ADMIN_EMAIL=you@example.com ADMIN_PASSWORD=<12+ chars> npm run admin:create` to create the first super administrator.

## How the frontend and backend connect
```
Browser pages (client/)  --fetch /api/v1/...-->  Express routes  -->  services  -->  MySQL
        ^                                              |
        +---- Express also serves client/ at "/" ------+   (one server, one address)
```
- **Normal setup (recommended):** `npm run dev` and open http://localhost:3000. One server provides the pages **and** the API, so there is no CORS, the refresh cookie just works, and the offline app and install prompt work. In production, nginx proxies everything to Node on one HTTPS domain.
- **Pages served by something else** (VS Code Live Server on :5500, XAMPP Apache): open the `client` folder as the web root, then open `/connect.html` and set the API address to `http://localhost:3000/api/v1`. The server accepts any `localhost` origin in development; list other origins in `CLIENT_ORIGIN` (comma-separated). This works locally because ports on `localhost` count as the same site for the refresh cookie. **Pages and API on different domains is not supported** (the refresh cookie is `SameSite=Strict`); put both behind one domain.
- **Is it connected?** Three checks, from quickest to most thorough:
  1. Open `/connect.html` in the browser. It checks the server, the database, the tables, your sign-in and the service worker, and tells you what to fix.
  2. With the server running: `npm run smoke` (from `server/`). It loads every page and every script they import over real HTTP, and checks the API, the database, CORS, the service worker and that secret files are not exposed.
  3. `npm run test:all`. Its `frontend-contract` test reads the code and fails if the frontend calls an endpoint (or HTTP method) the backend does not have, if an import points at a missing file or a name that is not exported, if a page links to a missing file or page, or if a script looks up an element its page does not contain.

## Documentation
| File | What it is |
|---|---|
| `docs/TESTING.md` | Test inventory, how to run, honest status, manual QA script |
| `docs/DEPLOYMENT.md` | Production setup, environment variables, database accounts, backups, updating, go-live checklist |
| `docs/SECURITY.md` | Security model, review findings and fixes, **open decisions before launch** |
| `docs/API.md` | All 157 endpoints with who may call them (generated: `npm run docs:api`) |
| `deploy/` | Example nginx, systemd and cron files (untested on a real server) |
| Module notes below | Behaviour of each part of the system |

## Status
| Stage | State |
|---|---|
| 1 Foundation | Automated syntax, route, security-header and frontend-contract checks pass locally |
| 2 Design | Responsive pages exist; visual and accessibility review still needs real browsers |
| 3 Authentication | Registration, welcome-email workflow, login, refresh, reset and suspension integration tests pass |
| 4 Learning system | Learning, quiz, progress, offline-sync and class-scoped teacher content integration tests pass |
| 5a Institutions, teachers, classes | Institution, teacher assignment, isolation and upload integration tests pass |
| 5b Assignments, quizzes, grading, reports | Assignment, grading, quiz and report integration tests pass |
| 6 Guardians, consent, notifications | Guardian, consent, notification and privacy-boundary integration tests pass |
| 7 Portable learner identity | Linking, consent, departure and transfer integration tests pass |
| 8 Offline system | Queue, service worker and manifest checks pass; real device/offline browser QA remains |
| 9 Administration | Admin, analytics, audit and settings integration tests pass |
| 10 Testing and deployment | Full automated suite passes locally; no production deployment or release sign-off |

## Run locally (Windows/XAMPP)
1. Start **MySQL** in the XAMPP Control Panel.
2. `cd server`
3. `npm install`
4. `.env` already exists (copied from `.env.example`; root, empty password for local only).
5. `npm run db:init` — creates database `mathbridge`, applies the schema and migrations, and seeds reference data.
6. `npm run test:all -- --require-db` — runs syntax, service-worker, unit, route-audit and database integration checks.
7. `npm run dev` then open http://localhost:3000/api/v1/health — expect `{"success":true,"data":{"status":"ok","database":"connected",...}}`.

## Layout
- `database/schema.sql` — full schema + reference seed (no fake users or lessons).
- `server/` — `app.js` (middleware, routes), `server.js` (boot), `config/`, `middleware/`, `routes/`, `utils/`, `scripts/`, `tests/`.
- `client/` — `assets/css/tokens.css` (design tokens from the brief + screenshots), `base.css`.

## Production notes
Use a dedicated MySQL user with a strong password; the server refuses to start in production with an empty `DB_PASSWORD`.

## Authentication (Stage 3)
- Endpoints (`/api/v1/auth`): `register`, `verify-email`, `resend-verification`, `login`, `refresh`, `logout`, `forgot-password`, `reset-password`, `me`.
- Access token: 15-minute JWT held in page memory. Refresh token: random, httpOnly, SameSite=Strict cookie, stored hashed, rotated on every use; reuse of an old token revokes all that user's sessions.
- Learners and guardians self-register; school administrators register an institution; teachers join by invitation. The super admin is created only by CLI using `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the private `server/.env`; never commit that file.
- New accounts are active immediately and receive a welcome email; no email verification link is needed to log in. Development emails print in the server console when `SMTP_HOST` is empty. Set `SMTP_*` and `npm install nodemailer` for real delivery.
- Under-18 learners must give a guardian email; an invitation row is created. Guardian linking and consent is completed in Stage 6.
- Run `npm run db:migrate` after upgrading an existing database; `npm run db:init` also applies pending migrations.
- Tests: `npm run test:all -- --require-db` runs syntax, service-worker, unit, route-audit and database integration checks.

## Learning system (Stage 4)
- Public: `GET /levels`, `/subjects`, `/lessons`, `/lessons/:slug` (published platform lessons only). A signed-in learner also sees lessons for currently active classes; class-scoped lesson details and resource downloads are hidden from guests and other classes.
- Learner (role `learner`, always acts on the caller's own record): `GET|PATCH /learner/profile`, `GET /learner/dashboard`, `GET /learner/lessons/:slug/state`, `POST /learner/lessons/:slug/progress`, bookmarks (`GET`, `PUT|DELETE /learner/bookmarks/:slug`), `GET /learner/quizzes/:id`, `POST /learner/quizzes/:id/attempts`, `GET /learner/quizzes/:id/attempts`.
- Content admin (role `super_admin`): `/admin/lessons` (list, create, update, publish, unpublish) and `/admin/quizzes` (create, publish, archive). Every change is written to `audit_logs`.
- Teachers can create, edit and publish lessons only for assigned class subjects, and upload up to 10 PDF/PNG/JPEG resources per lesson (5 MB each). These lessons are visible only to currently enrolled learners in that class. Teacher assignment and learner enrollment are rechecked server-side.
- Quizzes are graded only on the server. The learner view never contains correct flags, accepted answers or explanations; graded quizzes reveal answers only after the last attempt.
- `npm run seed:lessons` loads four starter JSS Mathematics lessons with practice quizzes. **A qualified teacher should review them before real use.**

## Institutions (Stage 5a)
- Register at `/register-school.html` (`POST /institutions/register`). The administrator can log in immediately and upload documents (PDF/PNG/JPEG up to 5 MB; the real file type is checked from the file's bytes). The institution stays **pending** until a super admin approves it from `/admin/institutions.html`. Pending, rejected and suspended institutions cannot manage classes or teachers.
- Every school route is scoped to the caller's own institution, so one school can never see or change another school's records.
- Teachers join by emailed invitation (`/accept-invite.html`, valid 7 days, single-use). An invited email that already has an account must log in before accepting.
- School API (`/api/v1/school`): overview, profile, documents, sessions, departments, programmes (higher institutions only), classes, class subjects, teachers, invitations, teacher assignments. Teacher API: `GET /teacher/overview` plus assigned class lessons, resource uploads, quizzes, assignments and reports. Admin API: `/admin/institutions` (list, detail, approve, reject, suspend, document download).
- Approval, rejection, suspension, invitations and assignments write to `audit_logs` and create in-app notification rows shown in the notification centre.
- Run `npm run db:migrate` after upgrading an existing database; `npm install` installs the declared dependencies.
- Security headers (helmet) block inline scripts, so all page scripts live in `assets/js/pages/`. Keep it that way.

## Assignments and grading (Stage 5b)
- **Teacher** (`/api/v1/teacher`, needs an active teacher membership in an approved institution and an assignment to the class subject; otherwise the API answers "not found"): create assignments (draft, publish, close), build school quizzes, view submissions and quiz results, grade with feedback, class report.
- **Two kinds of assignment:** written work (learner submits text, teacher grades) or a quiz assignment (auto-graded by the server; the teacher sees each learner's best score).
- **Learner:** `GET /learner/assignments`, `GET /learner/assignments/:id`, `POST /learner/assignments/:id/submit`. A learner sees only assignments for a class they are *actively enrolled in*. Resubmitting is allowed until the work is graded. Repeating the same `client_uuid` never creates a second submission.
- **School-owned quizzes** are only available to learners enrolled in a class where the quiz is assigned. The access ends when the learner leaves.
- **History:** if a learner leaves, they lose access, but the school keeps the submissions made during that period (each submission is tied to the school relationship it was made under).
- **School admin:** `GET /school/enrolments`, `PATCH /school/enrolments/:id/class`, `GET /school/reports/overview`.
- Every grade, enrolment change and report/results view writes to `access_audit_logs`. Grading and new assignments create in-app notifications.
- **Enrolment rows come from Stage 7 (linking codes).** Until then the learner-facing assignment screens stay empty, and the integration tests insert relationships directly in SQL.
- Not built: file attachments on submissions, deadline reminders (needs a scheduler), guardian visibility of grades (Stage 6), server-enforced quiz time limits.

## Guardians, consent and notifications (Stage 6)
- A learner under 18 (worked out from the date of birth, so it changes on their 18th birthday) must list a guardian email. The guardian registers as "Parent or guardian" **with that same email**, logs in and opens the emailed invitation link (`/accept-guardian.html`) to review and give consent. The invitation email must match the guardian's account email. **The invitation link proves access to that mailbox plus the child's claim; it is not identity or legal-relationship verification.** Decide whether you need stronger checks (for example a school confirming the relationship).
- Consents (`account`, `school_link`, `data_sharing`, `transfer`) are append-only rows with the policy version, IP and time; history is never overwritten. A consent counts as granted only if at least one guardian granted it and none has withdrawn it. `guardian.service.consentAllows(learnerId, type)` is what Stage 7 will call before any school link or transfer; adults decide for themselves.
- Guardian portal (`/api/v1/guardian`): children, progress, results (quizzes, completed lessons, school work and teacher feedback), consent changes, unlink. A guardian only ever reaches a child they hold a verified link to; anything else is "not found". Reports can be printed or saved as PDF from the browser.
- Learner side: `GET /learner/guardians`, `POST /learner/guardians/invite` (minors only, rate limited), cancel invitations. Every guardian link, consent change and unlink is written to `access_audit_logs`, and the learner is notified.
- **Notification centre** (`/api/v1/notifications`, `/notifications.html`, all roles): list, unread count, mark read, mark all read, preferences. Consent and guardian-link notices are always on. Guardians are told when their child completes a lesson or quiz or receives a grade.
- **Open decisions for you:** (1) the consent wording in `client/assets/js/consent-text.js` is a draft and must be reviewed by a Nigerian data-protection lawyer; (2) minors can currently still use lessons and quizzes before a guardian confirms. Only school features will require consent (Stage 7). Whether core learning should be blocked until consent is a legal and product decision.
- Consents are recorded and enforced by portable-identity linking and transfer workflows.
- No database changes in this stage. Re-run `npm test`.

## Portable learner identity (Stage 7)
**Flow.** Learner generates a one-time code → school submits it → learner (or guardian, for under-18s) approves with chosen scopes → active link. Leaving ends the link; a transfer needs a separate one-time authorisation.
- **Codes:** 8 characters, 15-minute expiry (`linking_code_ttl_minutes` setting), single-use, stored only as a SHA-256 hash, revocable, replaced by the next one generated, at most 5 per learner per hour. A school can only guess wrongly 5 times per 15 minutes (per institution, in memory: use a shared store such as Redis if you run more than one server process). Every failure gives the same message, and failed attempts are audited.
- **A request reveals nothing about the learner** to the school until it is approved.
- **Scopes:** `profile_basic` (name, learner ID, class: always, while linked) plus optional `progress`, `assessment_results`, `lesson_history`, `transfer_summary`. The learner or guardian can switch any optional scope off at any time and it stops immediately. For under-18s, extra scopes need the guardians' `data_sharing` consent, and withdrawing that consent revokes them straight away.
- **Minors:** only a guardian can approve a connection, turn sharing on, or start/approve a transfer (and only with the `school_link` / `transfer` consents). A child can decline, revoke or leave.
- **Historical separation.** A school only ever sees learner activity inside the window of its own relationship. After departure, live access stops, the school keeps a read-only view of its own period, and nothing later is visible. A new school sees nothing from before its link was approved, and the previous school's classroom data is never shared: the new school gets, at most, a summary (previous school name and dates, number of graded assignments and average, platform lesson/quiz totals), with no teacher feedback and no individual assignments.
- **Audit:** code generation, rejected codes, submissions, approvals, permission changes, departures, transfers, and every school view of a learner record are written to `access_audit_logs`. Learners (and guardians, for a child) can read it on the Schools page.
- **Endpoints:** learner `/learner/identity/*`, guardian `/guardian/children/:id/identity/*` (same actions), school `/school/linking-requests`, `/transfer-requests`, `/enrolments/:id/progress`, `/enrolments/:id/transfer-summary`, `/enrolments/:id/end`, `/former-learners`.
- **Time zone fix:** every database connection now runs in UTC. Without it, column defaults would use the server's local time (Lagos is UTC+1) and permission time windows would be an hour out.
- **Upgrade:** run `npm run db:init` (it now also runs `npm run db:migrate`, which adds `transfer_requests.scopes` to databases from earlier stages).
- **Not built:** a learner holding two schools at once is allowed (one link per school), but there is no special UI for it; no email/SMS delivery of requests; no school-side bulk linking; permissions for guardians over a child's old (ended) links.

## Offline-first (Stage 8)
- **Installable app:** `client/manifest.json`, icons in `client/assets/icons/` (192, 512, maskable, Apple touch), an offline fallback page, and a service worker. Run **`npm run build:sw`** (in `server/`) after changing any client file: it regenerates the cached-file list and a content-based version so users get updates. Browsers show an "Update" bar when a new version is ready. Install prompts need HTTPS (or localhost).
- **What is cached:** only the app shell (pages, CSS, JS, icons). **API responses are never cached**, so signed-in data does not sit in a cache. Pages that are not saved show the offline page.
- **Downloads:** on any lesson tap "Download for offline". The lesson (and, for learners, the quiz *questions only, never answers*) is saved in IndexedDB. **My downloads** (`/learner/downloads.html`) lists, opens and removes them, shows storage used, and offers "keep my downloads safe" (persistent storage). A saved lesson is refreshed automatically when its version changes online. Unpublishing a lesson does not delete copies already on devices.
- **Offline work:** progress, bookmarks of position, quiz answers and assignment text written offline are saved in a queue on the device and sent automatically when the connection returns (also when the tab is shown again, and each minute). Quiz answers are graded by the server on sync; the learner sees the result on My downloads.
- **Sync API:** `POST /api/v1/learner/sync` takes up to 50 items (`progress`, `quiz_attempt`, `assignment`), each with its own `client_uuid`. Repeats are recognised and reported as `duplicate`; one bad item never blocks the others; rejections carry a reason. Work always lands on the signed-in learner, and attempt limits, closed assignments and graded work are enforced at sync time. Outcomes are recorded in `offline_sync_records`.
- **Conflicts:** time spent only adds up, completion never reverts, and lesson position follows the newest action. Work the server refuses (for example attempts already used) stays in the queue marked "not sent" with a plain-language reason until the learner dismisses it. Nothing is deleted silently.
- **Privacy on shared devices:** the device stores no password or token. It keeps a minimal "who was signed in" note (id, name, roles) so the app can open offline; it only decides what to show, and the server re-checks everything on sync. Public lesson downloads remain on the device; class-scoped downloads are tied to the learner account and are removed on logout or when another account signs in. Logging out also clears quiz copies and saved results but keeps any **unsynced work**, which only syncs for the same account. Learners can discard it on My downloads.
- **Status pill:** Online / Offline / "Syncing…" / "N to sync".
- **Known limits:** the quiz timer runs in the browser, and offline the attempt limit is only checked on sync; assignments cannot be opened offline (only submitted if the page was already open); background sync while the app is closed is not used (Safari lacks it), so syncing happens when the app is opened; the DM Sans font is not bundled, so the system font is used (bundle it under `assets/fonts` and add it to the build to match the design exactly).

## Administration (Stage 9)
All under `/api/v1/admin`, super administrator only (checked from the database on every request, so a revoked role stops working immediately). Pages are in `client/admin/`.
- **Dashboard:** counts and 7/30/90-day charts computed from stored records: users by role and status, learners, teachers, guardians, institutions (and pending), active users (counted from sign-in sessions), published and completed lessons, quiz attempts, active school links, top lessons, usage by subject, institutions registered per month, recent administrative activity.
- **Users:** search by name or email (a `%` in the search is literal), filter by role and status, pagination, details, and recent account activity. Super admins can create learner, guardian, teacher, and institution-administrator accounts. Staff accounts require an approved institution and are assigned to it immediately. New accounts receive a welcome email and secure password setup link. Profile edits, password recovery requests, suspensions, reactivations, and account deactivation are audited. Deactivation is non-destructive: it blocks login, revokes sessions, and retains academic records. Safeguards prevent self-deactivation and removing the last active super administrator. Super administrator access can be granted to or removed from other active accounts.
- **Institution lifecycle:** edit institution contact/profile information, approve (including reactivate suspended institutions after document review), reject, suspend, inspect staff/learner lists and recent activity, and assign/remove existing active staff accounts. Staff roles must match the membership type, and at least one active institution administrator must remain. These changes are audited.
- **Roles and permissions:** a read-only reference table. Access is enforced by role in code, so a permission editor would change nothing and would mislead; it is deliberately not offered. Re-run `npm run db:init` to load the reference permissions.
- **Reference data:** add, rename and hide subjects (never deleted once used); add, rename and re-label learning categories, where marking one **accredited** needs an explicit confirmation and is audited; rename levels; add and rename classes. Codes are permanent.
- **Content editor:** create and edit lessons (sections can be reordered), publish and unpublish, view quizzes with their answers, publish or archive quizzes, and add quizzes with the same builder teachers use. Quizzes are not edited in place (grading history); add a new one and archive the old. Saving a published lesson bumps its version, so downloaded copies refresh when devices next go online.
- **Settings:** `linking_code_ttl_minutes`, `guardian_consent_policy_version` and `registration_open` are editable and **enforced** (pausing sign-ups returns 503 for new learner, guardian and institution registrations only). Every change records the old and new value in the audit log. The age of majority is fixed at 18 in the code, so it is displayed but not editable.
- **Announcements:** to everyone or to one role. Delivered to the notification inbox of active users who have not switched announcements off; the delivery count is audited.
- **Audit logs:** administrative actions, and learner-record access (linking, consent, grading, school views), searchable and paginated. They are append-only: nothing in the app edits or deletes them.
- **Create the first super administrator** with `npm run admin:create` (see Authentication above).
- **Not built:** CSV export of reports, bulk user actions, email delivery of announcements, scheduled announcements, arbitrary permission editing.
