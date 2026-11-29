# TayyahLab Pro — Backup & Restore Runbook

What is backed up, how to schedule it, how to restore, and what a backup
does **not** cover. Verified in Phase 6 by a real backup→restore round-trip
(16 cases, 4 vendors, 9 refunds, 5 tickets intact afterwards — see
`docs/PHASE6-CHECKLIST.md`).

## 1. What a backup contains

A backup is a **real `mysqldump` of the `lims` database** — every table:
patients, cases, case tests/results/payments, refunds, operators, collection
points, panels, panel rates, consultants, tests + sub-tests, test prices,
packages, sequences, formulas, outsource labs, signatures, lab settings,
vendors, expenses, inventory items + transactions, analysers + imports,
support tickets + replies, notification settings, audit log, sync log.
The dump is a plain `.sql` file (CREATE TABLE + INSERT), so it is
human-readable and restorable with a single `mysql` command.

## 2. What is NOT backed up (back these up separately)

| Item | Where it lives | Why it matters |
|---|---|---|
| Uploaded files — lab logo, signature images | `web/backend/uploads/` | Served as static files; not in the database |
| `.env` files (DB password, JWT secret) | `web/backend/.env`, `web/frontend/.env` | Without the JWT secret, old tokens stop working; without the DB password, the app cannot start |
| Agent job files | Printing agent `data/jobs/` (or `~/.config/tayyahlab-printing-agent/jobs/` under Electron); WhatsApp agent Desktop "PDF Bills" / "PDF Reports" | Rendered PDFs on the lab PC |
| The app code itself | `lims/` | Re-deployable from source, but keep a copy |
| Offline outbox on the lab PC | `lims_local` database + `sync_outbox` | Local bookings not yet pushed to the cloud |

A plain directory copy of `uploads/` and the two `.env` files alongside the
`.sql` dump is enough. Keep the `.env` copy encrypted or offline — it
contains the database password and the JWT secret.

## 3. Scheduled backups (mysqldump, recommended)

On the server, add a cron job (daily, before opening hours):

```sh
# /etc/cron.d/tayyahlab-backup — daily 03:00, keep 30 days
0 3 * * * lims /usr/bin/mysqldump -u lims_app -p'<db-password>' \
  --single-transaction --routines --triggers lims \
  > /var/backups/tayyahlab/lims-$(date +\%F).sql 2>/var/backups/tayyahlab/backup-error.log
0 3 * * * lims /usr/bin/find /var/backups/tayyahlab -name 'lims-*.sql' -mtime +30 -delete
```

Notes:

- `--single-transaction` gives a consistent snapshot without locking the
  lab out of booking (InnoDB). Keep the DB user password out of the shell
  history: prefer a credentials file `~/.my.cnf` with `chmod 600`.
- Copy `/var/backups/tayyahlab/` off the machine (a second disk, a cloud
  folder, or `rsync` to another host). A backup that lives only on the
  machine it backs up is not a backup.
- Verify the backup at least monthly: restore it into a scratch database
  and check the case count (see §5). A backup you have never restored is a
  hope, not a backup.

## 4. Backup / restore from the app (Admin only)

The **Backup** screen (`/backup`, Admin permission) has:

- **Download Backup** — runs the same `mysqldump` on demand and downloads
  the `.sql` file. One click, no server access needed.
- **Restore** — upload a `.sql` file. The file is validated before anything
  is applied: only known tables are allowed; `DROP DATABASE`, `GRANT`,
  `CREATE USER` and similar statements are rejected. The restore only runs
  after you confirm it, and it is written to the audit log. Restoring
  replaces the current database content — take a fresh backup first.
- The screen also shows the audit log of past backups/restores.

Restore rules (enforced server-side, `web/backend/src/routes/phase5.js`):

- An unconfirmed restore is refused; a file containing `DROP DATABASE` (or
  other destructive / privilege statements) is refused with a clear reason.
- The restore runs in a transaction where possible; on failure the error
  is returned and the previous data is left untouched.

## 5. Restoring from the command line (the proven path)

```sh
# 1. (Optional) keep a copy of the current state first.
mysqldump -u lims_app -p lims > /var/backups/tayyahlab/before-restore-$(date +%F).sql

# 2. Restore the dump into the live database.
mysql -u lims_app -p lims < /var/backups/tayyahlab/lims-2026-11-29.sql

# 3. Verify — the numbers must match the backup's state.
mysql -u lims_app -p -e "SELECT COUNT(*) FROM cases; SELECT COUNT(*) FROM patients;" lims

# 4. Restart the API (so any cached settings reload) and sign in.
sudo systemctl restart tayyahlab-api
```

To restore into a **scratch database first** (the safe way to test a backup
without touching live data):

```sh
mysql -u root -e "CREATE DATABASE lims_restore CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
mysql -u root lims_restore < /var/backups/tayyahlab/lims-2026-11-29.sql
mysql -u root -e "SELECT COUNT(*) AS cases FROM cases; SELECT COUNT(*) AS patients FROM patients;" lims_restore
# If the counts look right, drop the scratch database again:
mysql -u root -e "DROP DATABASE lims_restore;"
```

## 6. After a full VM / server rebuild

If the machine itself is rebuilt (this happened during Phase 6 testing —
the whole VM was recreated and MariaDB was gone):

```sh
sudo apt-get install -y mariadb-server
sudo service mariadb start
sudo mysql -e "CREATE DATABASE lims CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;"
sudo mysql -e "CREATE USER 'lims_app'@'localhost' IDENTIFIED BY '<db-password>';"
sudo mysql -e "GRANT ALL PRIVILEGES ON lims.* TO 'lims_app'@'localhost'; FLUSH PRIVILEGES;"
mysql -u lims_app -p lims < /var/backups/tayyahlab/lims-2026-11-29.sql
# Then start the API + frontend (docs/DEPLOYMENT.md §1 steps 3–6) and
# restore web/backend/uploads/ and the .env files from your separate copy.
```

If no backup exists, the same steps with `npm run migrate && npm run seed`
rebuild an empty lab from scratch (reference data only — no patients).

## 7. Retention

- Daily dumps: keep 30 days on disk (cron above deletes older ones).
- Keep one dump per week for 6 months, and one per month indefinitely,
  off the machine.
- After any major change (price list update, operator changes, migration),
  take a manual backup from the app before the change.
