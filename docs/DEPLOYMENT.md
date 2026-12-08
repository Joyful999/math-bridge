# Deploying MATHBRIDGE

> Nothing in this guide has been run against a real server by the author of the code. Follow it on a **staging** server first and fix whatever differs. The checklist at the end is what to verify before real learners use it.

## 1. What you need
| Item | Notes |
|---|---|
| Server | A small VPS (1 vCPU, 1 to 2 GB RAM) is enough for a pilot. Linux with systemd assumed. |
| Node.js | 20 LTS or newer. |
| Database | MySQL 8, or MariaDB 10.6+ (XAMPP uses MariaDB). |
| Domain + HTTPS | **Required.** Service workers, install prompts and secure cookies only work over HTTPS. Use Let's Encrypt. |
| Email | An SMTP provider for welcome, invitation and password-reset emails. Account login does not require email verification. |

## 2. Environment variables (`/etc/mathbridge.env`, mode 600)
| Variable | Production value |
|---|---|
| `NODE_ENV` | `production` (the app refuses to start with an empty `DB_PASSWORD` or without `JWT_ACCESS_SECRET`) |
| `PORT` | `3000` (bind behind nginx) |
| `CLIENT_ORIGIN` | `https://your-domain` (exact, no trailing slash; used for CORS and email links; comma-separate several; in production only listed origins may call the API) |
| `TRUST_PROXY` | `1` behind one nginx, `0` if Node is exposed directly. A wrong value lets clients fake their IP and dodge rate limits |
| `DB_HOST` `DB_PORT` `DB_NAME` | your database |
| `DB_USER` `DB_PASSWORD` | the **restricted app account** (section 4) |
| `DB_ADMIN_USER` `DB_ADMIN_PASSWORD` | only when running `db:init`/`db:migrate`; never keep in the running service's environment |
| `JWT_ACCESS_SECRET` | `node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`. Changing it signs everyone out |
| `SMTP_HOST` `SMTP_PORT` `SMTP_USER` `SMTP_PASS` `MAIL_FROM` | your provider; also run `npm install nodemailer` |
| `RATE_LIMIT_*` | see `.env.example`. Schools share one public IP across a class, so keep per-IP limits generous |

## 3. First deployment
1. Create a system user: `adduser --system --group mathbridge`; put the code in `/srv/mathbridge`.
2. `cd server && npm ci --omit=dev && npm install nodemailer`
3. Create the database and the two accounts (section 4).
4. Apply the schema with the admin account: `DB_ADMIN_USER=... DB_ADMIN_PASSWORD=... npm run db:init`
5. `npm run build:sw` (regenerates the offline file list).
6. Create the first super administrator: set `ADMIN_EMAIL` and `ADMIN_PASSWORD` (12+ characters) for this one command only, run `npm run admin:create`, then remove them. Log in and add a **second** super administrator so you cannot lock yourself out.
7. Install `deploy/mathbridge.service`, `systemctl enable --now mathbridge`.
8. Install `deploy/nginx.conf.example` (edit names), get a certificate (`certbot --nginx`), `nginx -t && systemctl reload nginx`.
9. Open `https://your-domain/connect.html` (everything should read OK) and, from the server, run `npm run smoke -- https://your-domain`.
10. Run the go-live checklist (section 10).

## 4. Database accounts
Two accounts, so a web-app compromise cannot change the schema or rewrite audit history:
- **Admin account** (CREATE, ALTER): used only for `db:init` and `db:migrate`.
- **App account** (`DB_USER`): run `npm run db:grants -- mathbridge_app localhost mathbridge`, review the printed SQL, change the password, run it as an administrator. It grants read/write on normal tables and **insert-only** on `audit_logs`, `access_audit_logs` and `guardian_consents`.
- A third read-only account for backups (`SELECT, LOCK TABLES, SHOW VIEW, EVENT, TRIGGER`).
Restrict MySQL to `127.0.0.1` (or a private network). Never expose port 3306.

## 5. Email
Set the `SMTP_*` variables, `npm install nodemailer`, restart, then use "Forgot password" on a real address to confirm delivery. Configure SPF and DKIM for your sending domain so messages reach recipients.

## 6. Backups and restore
`deploy/crontab.example` takes nightly database and uploads backups. **Copy them off the server and encrypt them** (they hold children's records). Test a restore on a spare machine: `gunzip < db-DATE.sql.gz | mysql -u admin -p mathbridge_restore`. An untested backup is not a backup.

## 7. Maintenance job
`npm run maintenance` (daily via cron) expires stale link, transfer and invitation requests and deletes dead tokens and sessions. It never touches the audit logs.

## 8. Updating
1. Back up the database and `uploads/`.
2. Pull the new code; `npm ci --omit=dev`.
3. `npm run db:init` (safe to repeat) with the admin account. It applies new tables and `db:migrate` changes.
4. `npm run build:sw`, then `systemctl restart mathbridge`.
5. Check `/api/v1/health`. Users get an "Update" bar and pick up the new version.
Rollback: restore the previous code and the database backup. Schema changes are additive, so old code usually still runs, but test this before you rely on it.

## 9. Operating notes
- **Rate limiter memory:** limits live in process memory (reset on restart, not shared). With more than one Node process use a shared store such as Redis.
- **Uploads on local disk:** with more than one server, move `uploads/` to shared or object storage.
- **Logs:** the app writes request lines (no query strings, so one-time tokens stay out) to stdout. Rotate them (journald does) and treat them as personal data.
- **Monitoring:** poll `/api/v1/health` from an uptime monitor; alert on disk space (uploads, backups).
- **Local development with XAMPP:** unchanged. Start MySQL, `npm install`, `npm run db:init`, `npm run dev`.

## 10. Go-live checklist
- [ ] HTTPS works; HTTP redirects; the certificate renews (`certbot renew --dry-run`).
- [ ] `NODE_ENV=production`, strong `JWT_ACCESS_SECRET`, `TRUST_PROXY` correct, `CLIENT_ORIGIN` exact.
- [ ] The app uses the restricted DB account; port 3306 is not public; `.env` is not in the web root or the repository.
- [ ] Verification and password-reset emails really arrive.
- [ ] Two super administrator accounts exist; `ADMIN_PASSWORD` is gone from the environment.
- [ ] A backup was taken **and restored** on another machine.
- [ ] `npm run test:all --require-db` passes against a staging database, and `docs/TESTING.md` manual checks are done on a real Android phone.
- [ ] Consent wording reviewed by a Nigerian data-protection lawyer; the items in `docs/SECURITY.md` section 4 are decided.
- [ ] DM Sans font bundled (or you accept the system font).
