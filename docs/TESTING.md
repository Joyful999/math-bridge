# Testing

## 1. What exists
| Group | Files | Tests | Needs |
|---|---|---|---|
| Unit | auth (11), learning (7), consent (6), offline (9), report (3), admin (3), linkcode (3), school (2), route-list (2), foundation (4), **frontend-contract (7)** | 58 | Node + packages |
| Route audit | routes.audit (7): every non-public endpoint refuses anonymous callers; forged tokens; security headers; no sensitive files served; CORS | 7 | Node + packages |
| Integration | auth (11), learning (6), school (10), assessment (9), guardian (8), identity (7), sync (5), admin (11), ops (2) | 69 | **MySQL with the schema** |

The unit tests cover pure logic: password and registration rules, grading, streaks, consent resolution, link-code format, class-report maths, the offline queue rules, the service-worker file list and manifest, and chart series. The integration tests drive the real API against a real database and cover the 20 areas in the original specification.

The **frontend-contract** test needs no packages or database. It checks that browser calls to the API match real backend routes and methods, that every import resolves and is exported, that every referenced file and page exists, and that each page contains the elements its script looks up.
**`npm run smoke`** (a running server, no login, no data changes) checks the real HTTP connection: API, database, tables, every page and the 55 scripts/styles/icons they load (with correct content types), service worker headers, manifest, CORS and that secret files are not served. Its logic was validated against a stand-in server; it has not been run against the real one.

## 2. Running
```
cd server
npm install
npm run db:init            # needs MySQL running
npm run test:all           # everything; says plainly what ran and what was skipped
npm run test:all -- --require-db   # also fails if MySQL was unavailable (use this in CI and before release)
npm run check              # service-worker staleness + test:all
npm run dev                # in one terminal ...
npm run smoke              # ... and this in another: end-to-end wiring check against the live server
```
Integration tests create their own users (`t<timestamp>…@example.com`) and delete them afterwards, but they write to the database you point them at: **use a scratch database, never production.**

## 3. Honest status
Latest local verification: `npm run test:all -- --require-db` passes syntax checks, the generated service-worker check, all 58 unit tests, all 7 route-audit tests and all 69 MySQL integration tests. This run verified the database-backed API workflows, not real browser rendering or offline behavior on a device.

Still to verify manually: actual SMTP delivery, browser/device compatibility, IndexedDB and service-worker behavior under real offline conditions, visual/accessibility review, load testing and production deployment.

## 4. Manual test script (do this on a staging server and a real Android phone)
**A. Smoke:** register a learner (secondary, JSS 1); confirm a welcome email is sent; log in immediately; open a lesson; finish it; take the quiz; open the dashboard. *Expect:* progress, quiz result and streak appear; no console errors.
**B. School:** register an institution; log in immediately, upload a PDF; confirm a fake `.pdf` (a text file renamed) is refused; log in as super admin and approve; create a session, a class, invite a teacher (link from the console), accept it, assign the teacher. *Expect:* each step works; the school cannot manage classes before approval.
**C. Guardian:** register a learner aged 12 with a guardian email; register the guardian with that email; open the invitation link; give consent; view progress. *Expect:* a different guardian account is refused; changing a consent notifies the child.
**D. Portable identity:** learner generates a code; the school enters a wrong code five times (rate limit message), then the right one; learner approves with chosen scopes; school sees only those; learner switches one off; learner leaves; the school sees a read-only record of its period only; learner creates a transfer code; a second school receives it. *Expect:* the second school sees a summary only and none of the first school's classwork.
**E. Assignments:** teacher creates and publishes an assignment (after the learner is placed in the class); learner submits; teacher grades; the learner sees score and feedback; resubmission after grading is refused.
**F. Offline (the most important):** on the phone, open a lesson and tap "Download for offline". Switch on airplane mode. Reload the app, open My downloads, open the lesson, finish it, take its quiz. *Expect:* the status pill says Offline, then "N to sync". Turn the network on. *Expect:* "Syncing…", then Online; the quiz is graded on the server and appears under My downloads; the dashboard shows the progress. Repeat with the app closed before reconnecting. Force-quit while offline, reopen, and check nothing was lost. Also download an assigned-class lesson, log out, and verify it is no longer available offline; sign in as another learner and confirm the first learner's class downloads do not appear.
**G. Install:** Android Chrome: "Install app" appears; the app opens full-screen with the green theme and the mortarboard icon. iPhone Safari: Share, Add to Home Screen.
**H. Responsive:** at 360×640, 390×844, 768×1024 and 1280×800 there is no horizontal scroll, tap targets are comfortable, the header does not overflow, tables scroll inside their box. Compare the home page and login modal with the original screenshots.
**I. Accessibility:** use only the keyboard (Tab, Enter, Esc): every control is reachable with a visible focus ring; the login modal traps focus, closes with Esc and returns focus. Zoom to 200%. Turn on a screen reader (TalkBack) for the login form and a lesson. Check text contrast on the gold and mint areas. Reduced-motion setting removes animation.
**J. Security spot checks:** in DevTools, confirm no token in localStorage/IndexedDB; the refresh cookie is HttpOnly and SameSite=Strict (Secure over HTTPS); change IDs in URLs (assignment, child, relationship) as another user and confirm "not found"; confirm the console shows no Content-Security-Policy violations; try `/.env`, `/server/.env`, `/database/schema.sql` (all must fail).
**K. Admin:** suspend a user and confirm they are signed out at once; try to suspend yourself and to remove the last administrator (refused); pause registrations and confirm sign-up is refused; send an announcement; read the audit log.
**L. Performance:** Lighthouse (mobile, Slow 4G): PWA installable, no blocking errors; first load of the home page is small and works after the service worker installs.
**M. Data:** download "My data" from the Notifications page and check it contains only your own information.

## 5. Not covered by any test
Real email delivery (SMTP); behaviour on iOS offline storage limits; load or stress testing; browser compatibility beyond current Chrome/Safari; visual match to the screenshots; the DM Sans font.
