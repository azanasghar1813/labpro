# LabPro implementation handoff

The original review is a baseline. Screenshots now reflect the rebuilt interface with dummy data. The table distinguishes code changes from outstanding operational work.

## Rollout

1. Back up each database and validate a restore on a separate machine. Pause old writers, reconcile unsynced PCs and retain their outbox records.
2. On the cloud and each local backend, confirm the intended DB name, host and credentials. Run npm run migrate from web/backend. Migrations 012 through 014 add visit and line metadata, specimen events, sync log scope and review revisions. Run once via schema_migrations. Do not seed an existing lab. Existing collected tests are initially marked received, so reconcile historic collection statuses before opening the queue.
3. Deploy matching API and frontend versions, rebuild the unified PC agent with the same backend, and update mobile clients together. Old verification requests lack a revision. Old clients also lack explicit patient identity. Configure HTTPS for Android release builds. Set the lab URL at login or via API_BASE_URL.
4. Confirm staff permissions for Phlebotomy, Result Entry and Verification. Disable Skip Verification in existing labs requiring manual approval. Migration 013 changes the default for new labs only. The home collection setting controls booking options, while in-lab samples also need collection and receipt.
5. Test with fictional patients. Do not send test messages to real recipients. Check the printer, QR portal URL, local and cloud time zones, paired providers and one offline reconciliation before real use.

## Counter and bench

Search by phone or use the name field for an MRN. Confirm identity before selecting a match. Use a new family member for a shared phone. Choose a payer and tests. A package must stay complete. Remove overlaps before applying a package. CBC options are mutually exclusive. Only choose an option when the order and approved catalog agree. The app does not infer clinical differences from a label.

After booking, open Phlebotomy. Collect each line, receive it in the lab or reject with reason and recollect. Each collection attempt gets an ID. Open Results to enter received tests. In Verify, review the values and flags before releasing. Changes after review invalidate that review. Printing, QR, authenticated reports and report links require release and respect the balance policy.

## Audit tracking

| Original ID | Change | Remaining work / limitation |
|---|---|---|
| 01 | Explicit patient ID, lab-scoped lookup, visit metadata and family flow | Confirm legacy merges manually. Some secondary views still use master demographics. |
| 02 | Stable test IDs, no destructive cart rewrite or payment replacement | Changing test membership on saved orders is blocked. No general amendment ledger. |
| 03?04 | Release gate, patient ownership, signed public link routing, verification revision and locked results | No post-release amendment/revocation process or immutable report archive. Check existing automatic approval settings. |
| 05 | Collection, receipt, rejection and recollection with event history. Manual and LIS guards | Separate lines only. Shared tube mapping, scanner and outsourced handoff still need device and workflow work. |
| 06 | Server calculates active catalog, authorized panel or complete package price. Client override rejected | Confirm payer rules and production rate tables. |
| 07?09 | Removed truncating limits, overlapping watermark, rollback on pull failure, pending-write guard, booking keys | Full initial pull can be large. No cursor paging, distributed exactly-once guarantee or automated deletion propagation. Missing source rows remain for investigation. Existing web failover already restricted retries to safe methods. |
| 10?15 | CBC grouping, package checks, missing-item safeguards, specimen details, per-line due time, panel defaults and stale web search guard | Search still limits suggestions. General family editor, alias map and lab-approved variants pending. |
| 16?18 | Review shows parameters. Display and manual flags use sex-specific bounds where available. Whole age validation | Need clinical sign-off for required/optional definitions, age-specific ranges, 11 missing templates and newborn policy. No unapproved clinical defaults introduced. |
| 19?22 | Link-only WhatsApp report delivery, receipt summary, confirmation, sync issue count, scoped server logs | Remote-to-workstation pairing, attachment delivery, conflict resolution UI and live provider checks pending. Cloud review may be required after offline sync. |
| 23?26 | Mobile compile fix, identity lookup, payer/package prices, priority, changed values only and Android release HTTPS | Native hardware testing, full scheduling and outsource controls still pending. |
| 27?30 | Compact mobile cards, responsive form, sample preview, revised order, route splitting and static cache warming | Browser checks used Edge and simulated data. Full keyboard and device matrix pending. |
| 31 | Android display name updated | Confirm final lab/product branding before replacing all legacy names. |

## Reproducible checks

- web/frontend npm run build. From project root, node docs/audit/audit-ui.cjs captures simulated booking screens on Windows with Edge installed.
- mobile-app flutter analyze --no-pub and flutter test --no-pub.
- web/backend/scripts/workflow-qa.js is an integration fixture for disposable MySQL only. The script checks the loopback host, port 33879 and database labpro_qa. It changes QA lab settings, writes test bookings and expects the seeded QA operator. Never point it at a working lab. It tests family identity, price controls, edits, rejection, receipt, partial results, review revisions, QR release, patient ownership, a blocked sync update and offline pull application in a rolled-back transaction.
- The integration run does not emulate a full two-PC network partition, a physical printer, live WhatsApp, an instrument or a backup restore.
