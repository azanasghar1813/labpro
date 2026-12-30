> Baseline audit. See [implementation status](IMPLEMENTATION.md) for subsequent changes. Screenshot links now show the updated build.

# LabPro workflow review • 29 Dec 2026

## Patient counter se report tak

1. **“Mujhe CBC karwana hai, kitne ka hai aur kab milega?”** Reception pehle quick quote khol sake. Naam ya phone dene se pehle bhi test, rate, approved instructions aur expected report time milna chahiye. Prescription ho to us ke exact order se match karein. Ambiguous request ko clarification ke liye hold karein.
2. **“Mera beta bhi isi number pe registered hai.”** Phone, MRN ya naam se search. Matches mein name, MRN, age/DOB aur masked phone dikhayein. Staff do identifiers confirm kare. “Naya family member” hamesha available ho. Contact aur patient alag records hon. Guardian aur report receive karne wale ki permission record karein.
3. **Order** mein selected patient ka persistent header, collection site, referrer/Self, payer/Cash aur requested tests. Optional travel/ward/photo controls relevant hon tab khulein. DOB ya estimated age + unit rakhein. Zero ko default age aur Male ko silent selection na banayein. Newborn aur phone unavailable cases ke liye lab-approved exception flow rakhein.
4. **Review** mein har line ka actual rate, urgency, expected completion, pending clarification, package overlap aur sample list. Staff patient ko amount aur time repeat kare. Save ek dafa ho. Response lost ho to same booking retrieve ho. Case number, receipt, due aur label jobs alag status dikhayein.
5. **Collection** queue mein booked aur actually collected alag hon. Collector patient confirm karke specimen ID scan kare, collection time, location aur collector save hon. Lab receive, reject with reason, re-collect with new ID aur outsourced handoff track ho. Reject par purana record rahe. Payment ko sample collection ka proof na samjhein.
6. **Bench** worklist department, urgency, age of pending item aur overdue sort se chale. Manual/LIS entry same validation use kare. Partial save draft rahe. Missing items par jump, instrument/source, units, applicable approved range, previous value/date aur correction reason nazar aayein.
7. **Review** mein reviewer missing, changed, abnormal aur critical items dekhe. Return for correction, approve aur release alag actions hon. Critical follow-up mein assigned person, contacted person, time, acknowledgement aur escalation log rakhein. Rules aur timing lab lead approve kare.
8. **Delivery** par released version hi portal, QR, PDF, printer aur WhatsApp ko mile. Pending ke liye sirf status/ETA. Dues policy consistently apply ho. Wrong number, failed job aur reprint ki separate actions. Correction nayi version banaye, original aur delivery history mehfooz rahe.
9. **Day close** par cash, non-cash, discounts, dues, refunds aur pending sync reconcile hon. Outstanding samples, unverified results, failed deliveries aur unresolved conflicts next shift ko assign hon.

## CBC select karne ka precise design

**Abhi** direct result click se line add hoti hai. “Open Test Panel” poora catalog kholta hai. CBC click ke baad koi dedicated variant dialog nahi. Payer Panel, test picker, package aur collection ke result parameters chaar alag concepts hain.

**Suggested interaction** • Search “CBC” → grouped result “Complete Blood Count (CBC)” → agar choices hain to side drawer, mobile par full screen. Single unambiguous test ko quick add karne dein. Dono entry points, mobile aur package ke liye same rules.

| Drawer mein kya ho | Behaviour |
|---|---|
| Pinned header | Patient name/MRN, requested text, order source, Back. Quote mode mein patient optional. |
| Kaunsa order? | Approved variants radio list. Har option ka code, exact name, difference, included items, rate aur ETA. Ambiguous request par preselection nahi. “Clarify with referrer” available. |
| Kya include hai? | Read-only expandable parameter preview. Reception par 28 result fields ya analyte checkboxes mat dein. Separate add-on ke liye explicit charge aur confirmation. |
| Sample kahan se? | In lab, home ya received externally. Specimen/container, handling instructions aur eligibility approved catalog se read-only. Home par address/time, external par source/time aur acceptance review. |
| Kab aur kis se? | Routine/urgent, calculated ETA, in-house/outsource, destination if applicable. Test-specific question tabhi jab approved rule configured ho. |
| Review | Duplicate, overlapping package aur unresolved variant par clear explanation. “Replace existing”, “Keep existing”, justified repeat with distinct collection time. |
| Sticky footer | “Add CBC · Rs 900” seed example. Selected count, revised payable, Cancel. Cancel/Esc draft discard kare, parent cart unchanged rahe. |

**Catalog decision** • Seed mein CBC, CBC (Dengue) aur Complete Blood Count (CBC) sab Rs 900, same 28 parameter objects including ESR. Teen ID select karne se Rs 2,700 possible hai. Names se clinical equivalence assume na karein. Lab lead compare karke alias, independently defined order ya retire decide kare. Dengue label se extra testing imply na karein. Approved definition milne tak ambiguous option flag karein. Existing bookings ke IDs aur old templates preserve karein.

**Data model** • Family → orderable variant → versioned parameter set. Alias lookup canonical ID return kare. Package membership aur payer rates separate hon. Case line par variant version, applied rate source, due time, priority, destination aur answers snapshot hon. Specimen aur case line ke beech mapping ho. Required/conditional/derived/optional definitions se completeness calculate karein. New catalog publish se existing order na badle.

## Evidence aur fix backlog

Paths web/backend/src/routes ke liye C = clinical.js, R = reports.js, S = sync.js. B = web/frontend/src/pages/Booking.tsx, T = web/frontend/src/components/TestPanelModal.tsx, O = offline-pc-app/offline/sync.js. Findings source traces hain jab tak screenshot ya test explicitly mentioned na ho.

### P0 • Real patient rollout se pehle

| ID | Evidence aur consequence | Fix aur pass condition |
|---|---|---|
| 01 | C378–393, 460–475. Lookup lab filter ke baghair hai. Create exact phone ka first record update karta hai. Family member ya doosri lab ke patient ki details change ho sakti hain. R159 current patient join karta hai. | Explicit scoped patient ID, create-new intent, normalized contact, visit snapshot. Same phone A/B aur lab B test mein old report unchanged aur unrelated patient invisible. |
| 02 | C633–637, 699–739. Edit cancelled ko rokta hai, baqi par tests delete/reinsert. 001_schema.sql:320 aur 002_phase1.sql:15 cascade results/history. Original non-due payments bhi replace hote hain. | Metadata-only patch, stable line IDs, row lock/version, clinical activity par protected changes, payment adjustment ledger. Address edit ke baad IDs, history, payments aur verification unchanged. |
| 03 | C90–119 vs R92–125, 274–310, 354–358, 787–828. One value makes anyResult true. Public JSON mein token check hai magar release gate nahi. PDF readiness aur verified footer draft ko final dikha sakte hain. | Central release policy across all outputs. 1/28, complete awaiting approval, cancelled aur revoked cases par patient ko result data na mile. Staff preview par DRAFT. |
| 04 | C844–946, 95–119. Result save cancelled ko rokta hai. Verified edit ke baad skip off path PENDING return karta hai magar parent verification clear nahi karta. | Lock released results. Amendment reason + new revision + reapproval. Two tabs se stale save reject. UI, database aur portal same state. |
| 05 | C548–556, 719, 844–855. Normal booking collected ban jati hai. Result save actual collection check nahi karta. | Configured specimen workflow enforce on API including imports. Uncollected/rejected par final result blocked. Non-specimen orders ka explicit exception. |
| 06 | C421–449, 660–680. Client supplied nonnegative price catalog override kar sakta hai. Discount cap separate hai. | Server quote from active test/package/payer. Override permission, reason, audit. Normal reception request with changed price rejected or requoted. |
| 07 | S415–459 caps 1000 patients, 1000 cases, 2000 tests, 3000 results, 2000 payments. O186,213,231,245 skips missing parents, O317–339 advances serverTime. Busy pull mein rows miss ho sakti hain. | Stable paginated cursor with snapshot cutoff, dependency retry, durable checkpoint after commit. 1001 cases, 3001 results aur mid-pull update ke baad cloud/local IDs equal. |
| 08 | C710–714 delete events vs O280–289 missing source marked synced. S push mein operation-specific deletion handling nahi mili. Old lines survive kar sakti hain. | Durable tombstone with stable key and version. Offline remove, sync twice, reconnect second PC. Removed line wapas na aaye. |
| 09 | web/frontend/src/api.ts:115–125 same request local API ko retry kar sakti hai. C402 create mein replay key nahi dikhi. Cloud commit ke baad response loss duplicate booking/payment ka risk hai. | Shared operation UUID, unique persisted receipt, uncertain state reconciliation. Disconnect after commit → exactly one case/payment. |

### P1 • Booking aur staff workflow

| ID | Observation | Action |
|---|---|---|
| 10 | B363–385, 694–705 ID-only dedupe. Same CBC names, package overlap aur add order rate affect karte hain. | Canonical overlap preview and deterministic server quote. Package first aur test first ka net same ho. |
| 11 | T handleApply catalog.filter se cart replace karta hai. Loading/error pe Apply enabled. Empty catalog se previous selection clear ho sakti hai. | Disable Apply until successful load. Missing item mark karein. Explicit Clear All confirm. |
| 12 | C268–300 returns specimen/container. T interface/table omit them. B526 case-level source ko Specimen kehta hai. | “Collection source” label, per-line sample details, consolidated label list. |
| 13 | B756–757 per-test date editable, B311–317 payload sirf case dueAt send karta hai. B391 global change sab overwrite karta hai. | Persist line ETA, retain overrides or remove misleading control. Reopen with two different ETAs. |
| 14 | B132–150 first defaults vs B266–271 reset default_panel_id. | Shared default resolver. Initial, reset aur next booking same configured payer. |
| 15 | B205–211 async search. C268 limit 40, packages limit 10. T all=1 tests only. | Latest response only, exact code first, aliases, pagination, distinct package tab. Fast typing aur empty/error separate. |
| 16 | C90 all subtests count, R280 printable only. Mandatory vs optional distinction missing in completion. | One approved readiness rule for manual, LIS, formula, sync and review. Hide optional rows without blocking completion. |
| 17 | C867–891 uses female bounds. R280–296 selects general bounds/printable range. Flags aur displayed range differ kar sakte hain. | Persist applied range, unit, rule version and flag together. Configured different ranges ka PDF comparison. |
| 18 | C406–414 age >0, C468 truncation. | Validate whole units, reject fractional-to-zero conversion. Age at visit retain karein. |
| 19 | R881–904 WhatsApp report message unconditional ready text, PDF HTML contains heading and link. | Release check before dispatch. Actual released PDF attach karein ya option “Send link” label karein. Confirm masked recipient and delivery ID. |
| 20 | AgentActions.tsx:1–18 server probe vs R882 loopback. Hosted server ka localhost reception PC se different hai. | Explicit paired workstation routing. Show local printer, backend service and provider independently. Test on separate hosts. |
| 21 | O303–314 server-wins conflicts marked synced, errors retry. Agent pending count unsynced only. | Conflict inbox with before/after, operator, retry, resolution audit. Zero pending ke saath unresolved count visible ho. |
| 22 | S411,472 sync log queries lab predicate ke baghair. | Shared deployments mein logs lab/device scope karein. Separate lab fixtures se verify karein. |

## Mobile aur web UI

| ID | Finding | Fix / acceptance |
|---|---|---|
| 23 P0 | Flutter analyze aur test fail. mobile-app/lib/api_client.dart:32 imports dart:io show Platform only. Lines 194,197,230,233,282,285 use missing SocketException and HttpException. | Native build mein import list correct karein. Web target ke liye platform-specific handling separate karein. Analyzer, API client tests, login widget aur physical device smoke test repeat karein. |
| 24 P1 | mobile-app/lib/screens/booking_screen.dart:100,135–201 local prices se preview, payload testId only. Package rate catalog se different ho to C421–440 regular charge use kar sakta hai. | Same server quote with package identity on both clients. Discounted bundle test mein receipt exactly match. |
| 25 P1 | Mobile booking 172–201 mein web jaisa per-line urgent, destination, time aur explicit patient match nahi. config.dart default localhost:4000 hai. Android main manifest cleartext enabled. | Device deployment profile, production HTTPS, visible environment and connection test. Unsupported orders ko clear handoff state dein. PC offline functionality phone par assume na karein. |
| 26 P1 | mobile results_screen.dart:221–250 nonempty values sab resend karta hai. Empty values omitted. C897–904 missing verify/comments/attachment null likh sakta hai. | Changed fields only, preserve omitted metadata, explicit clear with reason, optimistic version. Change one row and compare remaining 27 including notes. |
| 27 P1 | [390×844 web capture](small.png) right edge clipped. Price missing, Apply partly visible, close off-screen. | Full-width sheet, min-width:0 on flex children, card rows, fixed footer within safe area, internal scroll. Test 320/360/390/430 and software keyboard. |
| 28 P1 | [Desktop booking](desk.png) due time truncated, dense five-column details, Save above selected tests, Additional Info separates search from patient. | Identity first, test search immediately next, optional details collapsed below, readable date and time, sticky summary with missing items and next action. |
| 29 P1 | [Desktop picker](panel.png) three independent tick boxes, ID fallback shown as Code. T filters shortCode/name/department, fallback ID not searchable. | Show actual searchable code, label ID separately, alias group, selected amount and sample summary. Keyboard arrows/Enter, focus return, accessible close and error announcements. |
| 30 P2 | T loads all tests. Web production JS 600.26 kB before gzip, Vite large chunk warning. | Measure on reception PC. Lazy load administration screens, paginate or virtualize picker, preserve checked state between searches. |
| 31 P2 | README, dist title, mobile config and Android label differ. | One approved lab identity across login, app label, reports, receipts and agents. Screenshot logo request was outside mock fixtures, so broken image there is inconclusive. |

## Catalog audit

Seed.js:1307,1344 uses verified_catalog_data.js. Counts below are seed data, live database can differ. 1,091 tests, 1,086 without shortCode, 46 Collection definitions, 35 parameter groups. Review zero rate for Covid-19 IgM Antibody - (Anti Spike). Confirm intentionally free or correct rate before activation.

11 Collection names without a matching parameter group follow. C90 and R274–310 allow single-value fallback. For each, approve a structured template or explicitly classify as a single or narrative result. This list does not establish that every entry requires multiple parameters.

- Urine Protein / Creatinine Ratio
- 24 Hour Urine Protein
- TORCH IgG / IgM Panel
- Blood Group
- DLC - Differential Leukocyte Count
- Hepatitis Profile
- Cross Match Compatibility With Screening
- Body Fluid Examination
- CSF Routine Examination
- Cross Match Compatibility only
- ANA Group by Immunofluorescence (ANA,AMA,ASMA)

For every published test, require a named owner, effective date, searchable aliases, output type, rate source, approved sample and preparation instructions, timing rules, units, reference logic, critical workflow, formula dependencies and sample PDF sign-off where applicable. Keep clinical content under lab review. This audit checks software behaviour only.

## Remaining acceptance runs • pending, not confirmed defects

| Scenario | Required evidence |
|---|---|
| Search and front desk | Same-name patients, shared phones, new/returning, no phone, second lab. Compare MRN on receipt, labels, worklist and portal. |
| Mixed order | CBC + single + package + outsource, patient changes mind before and after collection. Check totals, sample count, labels, charge reversal and destination. |
| Cashier | Partial payment, two operators paying same balance, refund, cancel after due payment, backdated adjustment. Compare ledger, daily report, dashboard and printed balance. |
| Result entry | Partial CBC, missing optional, zero, invalid text, unit mismatch, changed formula inputs, concurrent correction, critical follow-up. Compare history, review and final PDF. |
| LIS | Repeat import, unknown code, wrong specimen, cancelled order. Quarantine unmatched data and prevent duplicate result. |
| Permissions | Reception, collector, tech, reviewer, patient, admin. Test allowed and denied actions, direct deep links and logout across tabs. |
| Patient report | QR before approval, corrected version, balance setting, long names, multi-page CBC, printer offline, wrong recipient, link delivery failure. Check actual content and audit trail. |
| Offline PC | Cold launch without network, local DB unavailable, agent stopped, reconnect during save, two PC edits, duplicate payment replay, large backlog, restart mid-sync. Reconcile counts and field values. |
| Desktop install | Clean Windows profile, DB setup, packaged app update, printer size, barcode scanner round trip, provider disconnected. Verify jobs remain pending until acknowledged. |
| Inventory/admin | Stock issue and reversal, expired lot, changed price, disabled test, consultant/panel changes, operator deactivation. Historical cases unchanged. |
| Backup | Restore only into isolated DB, compare row counts, attachments, report versions, roles and outbox. Record recovery time. |
| Mobile | Android and iOS login, background/resume, keyboard, large font, network loss, duplicate taps, stale session, full booking and results. Compare with web on same dummy cases. |

## Scope and reproduction

- [Inventory](inventory.csv) covers 310 original tracked paths. Automatic count 87,995 text lines including generated data, dependency files and scaffolding. 41 JS files parsed via Node vm.Script. JSON files parsed. Counts and syntax checks do not certify manual line review.
- Web frontend npm run build passed. Desktop and narrow web captures use real built UI and seed tests with simulated session, lookups and network responses. Run node docs/audit/audit-ui.cjs from project root after build on Windows with Edge. IDs in screenshots are synthetic. Harness exercises rendering and search only.
- Flutter analyze --no-pub failed. Flutter test --no-pub --reporter expanded reported 9 passed and 2 loading failures. No native screen walkthrough. No live MySQL integration, production access, installed Electron sync, printer, WhatsApp transmission, analyzer hardware, backup restore or clinical validation performed.
- Recommended order is patient identity and historical preservation first, then release controls, pricing and sync integrity. Repair mobile compilation in parallel with that work. After those gates pass, publish reviewed catalog, ship picker and responsive changes, then run the acceptance matrix on isolated test data.
