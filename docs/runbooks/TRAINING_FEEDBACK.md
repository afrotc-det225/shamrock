# Training Objective feedback

Use **My feedback** in the personal workspace. This is a website feature. The
Google Forms, workbooks, attendance credits, roster history and mail flow stay
unchanged. The hosted feature is off until the operator enables it.

## Set up a semester

1. Apply the reviewed D1 migration through `0021_training_feedback.sql` to the
   records database following the backup, pause, rehearsal and verification
   steps in the [D1 runbook](D1_PRODUCTION_CUTOVER.md). Verify the migration
   ledger, foreign keys and five feedback tables. Do not apply it to the sign-in
   store. The migration has no real records or account grants.
2. On the unified site, set private `OGV_TERM_ID` to the current semester key
   and `OGV_PERSON_IDS` to comma-separated, reviewed Directory person IDs for
   the OGV chief and deputy. Review access at turnover. OGV access expires when
   the current term changes. A chart title or Wing admin grant confers no access.
3. In the POC Drive, use a dedicated **OGV / Evaluation sheets** folder with
   limited access. Review every direct member and group, including the upload
   identity. Keep only authorized OGV readers and required custodians. Check
   shared-drive manager access separately. Never share the folder with the
   whole POC, a Flight or an evaluator group. Confirm a nonmember cannot read a
   fictional sheet. The Worker never changes Drive sharing.
4. Configure `OGV_DRIVE_FOLDER` privately. Use a custodian OAuth client and an
   offline grant with access to that folder and its files. Set
   `OGV_DRIVE_CLIENT_ID`, `OGV_DRIVE_CLIENT_SECRET` and `OGV_DRIVE_REFRESH_TOKEN`
   as Worker secrets. Prefer the Drive file scope with a folder selected or
   created through that OAuth application. Check folder metadata, permission
   listing, creation, and checksum readback under that exact grant. Keep
   sign-in OAuth separate. No browser receives the storage credential.
5. Photo selection starts transcription with the existing `ASSISTANT_KEY`,
   model and spending controls. Each scan uses one three-slot reservation.
   The image copy includes handwriting and names. No roster, account list or
   chat history accompanies it. The request sets `store: false`. Set
   `FEEDBACK_AI=0` to keep photo intake with manual entry. Missing Drive
   configuration leaves typed submission available. If a configured Drive
   upload fails, publication stops with the draft still on the page.
6. Enable `FEEDBACK_ENABLED=1` with the matching panel and Worker. Use the
   [hosted site release procedure](../../apps/admin/hosted/README.md). Changes
   to the legacy Apps Script deployment are unnecessary.

## LLAB operations

- OGV opens **LLAB plans** and selects an active LLAB in the current semester.
  Confirm objectives and target classifications against the approved guidance.
  The Spring 2027 defaults follow the populated cells of the OGV planning sheet.
  Review incomplete weeks, especially TW-31 and TW-32. For other terms add the
  TOs manually. Leave unassigned cells blank and use **Planned** for each
  intended opportunity. Coordinate with XP, verify qualifications and conflicts,
  and select the designated POC evaluators. Save the plan. Printing generates
  a blank sheet with that LLAB's TOs, nine rows, and space for full names,
  Flights and written observations.
- Assigned POC and OGV can open **Submit feedback**. Collect specific observations
  for one cadet per row. Choose the LLAB and take or upload up to ten JPEG, PNG,
  WebP or HEIC photos, up to 12 MB each. Keep the entire page visible. Sheets may
  mix Flights. The browser prepares a smaller JPEG for transcription and retains
  the original file for upload. A draft remains in the current page only.
- Compare each draft against its image. Resolve unclear or duplicate names using
  the full name, Flight and AS year. Replace unreadable text, expand shorthand,
  check the assigned TOs and remove unrelated names. Add missing rows manually.
  Checkmarks alone generate no feedback or individual score. Old SOB numbers have
  no automatic equivalence to TOs. **Type feedback** also works without a photo.
- Confirm the recipients and wording, then publish up to 120 comments together.
  Delivery to the cadet and current Flight Commander is immediate on refresh.
  No email goes out. Evaluators do not gain permission to browse recipients'
  feedback. OGV opens **OGV records → Correct** to check the restricted original,
  fix a recipient, TO or comment, or withdraw the entry. Changes take effect on
  the next read. Handle misdirected disclosures through the detachment's normal
  reporting process. Withdrawal cannot recall already viewed material.
- After debrief, change each planned classification to **Yes** or **No** based
  on the opportunity to practice. **Semester opportunities** counts yes results
  against all saved opportunities, including those still planned. This does
  not determine proficiency, attendance, or credit for any individual.

## Validation and recovery

Run `npm run check`, then in `apps/admin` run `npm run build:domain`,
`npm run build`, `npm run build:hosted`, `npm test` and
`node tests/feedback.browser.mjs`. Set `SHAMROCK_CHROMIUM_PATH` for an installed
Chrome binary. Local tests use fictional records and simulated providers.

Before operational intake, rehearse on an isolated site with a fictional photo.

1. Use two Flights and a duplicate surname. Check the scan against the photo on
   a phone, correct it and confirm the original is in the intended restricted
   Drive folder. Verify the original's checksum, file permissions and readability.
2. Confirm the two recipients see separate comments and no original links. Check
   a Flight Commander, a deputy, another cadet, an unassigned evaluator and
   View as. Move a fictional cadet and verify the former commander loses access.
3. Retry a submission, withdraw an entry, revoke an assignment and save a
   debrief. Verify no duplicates, no access after revocation, and no change to
   attendance totals. Confirm new semester views start empty.

A retry of the same sheet reuses its reserved Drive ID. The same original cannot
be published twice for one LLAB. After interrupted uploads, reconcile unlinked
`feedback_photos` rows and the private folder by opaque photo ID. A missing
`archived_at` can indicate an expired upload or unconfirmed readback. Retry the
same original before removing any file. Retain records and originals under the
detachment's approved retention process, including backups and prior revisions.
The D1 backup contains pointers only. Preserve Drive originals separately.
Disable `FEEDBACK_ENABLED` to close the website feature. Revoke the Drive grant
if access is in doubt. Preserve the migration and audit history during rollback.
