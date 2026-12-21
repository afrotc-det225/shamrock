# Training Objective feedback

Use **My feedback** in the personal workspace. This is a website feature. The
Google Forms, workbooks, attendance credits, roster history and mail flow stay
unchanged. The hosted feature is off until the operator enables it.

## Set up a semester

1. Apply `productionSchemaUpgrade` for versions 23 through 26 to the
   records database. Production keeps its existing retirement and CIP entries at 21 and 22.
   Shared migrations 0021 through 0024 supply the SQL for production 0023 through 0026.
   Follow the backup, pause, rehearsal and verification
   steps in the [D1 runbook](D1_PRODUCTION_CUTOVER.md). Verify the migration
   ledger, foreign keys and six feedback tables, including `roles`,
   `confirmed` and `evaluation_groups` on `feedback_plans`. Verify old plan
   revisions have empty group lists. Do not apply it to the sign-in store. The migration has no real records or account grants.
2. On the unified site, set private `OGV_TERM_ID` to the current semester key
   and `OGV_PERSON_IDS` to comma-separated, reviewed Directory person IDs for
   the OGV chief and deputy. Set `LLAB_PLANNER_PERSON_IDS` to the separate,
   comma-separated list of reviewed planner IDs for that term. A person who
   serves both functions must be on both lists. Review access at turnover.
   Both grants expire when the current term changes. Neither a chart title
   nor Wing admin access confers these permissions.
3. In the POC Drive, use a dedicated **OGV / Evaluation sheets** folder with
   limited access. Review every direct member and group, including the upload
   identity. Keep only authorized OGV readers and required custodians. Check
   shared-drive manager access separately. Never share the folder with the
   whole POC, a Flight or an evaluator group. Confirm a nonmember cannot read a
   fictional sheet. The Worker never changes Drive sharing.
4. Set `OGV_DRIVE_ACCOUNT` to the SHAMROCK custodian email and `OGV_DRIVE_ID`
   to the POC shared drive ID as private bindings. Use a dedicated custodian
   OAuth client with verified email and Drive access to that folder and its files. Set
   `OGV_DRIVE_CLIENT_ID`, `OGV_DRIVE_CLIENT_SECRET` and `OGV_DRIVE_REFRESH_TOKEN`
   as Worker secrets. Prefer the Drive file scope with a folder selected or
   created through that OAuth application. Check folder metadata, permission
   listing, creation, and checksum readback under that exact grant. Keep
   sign-in OAuth separate. No browser receives the storage credential.

   In **My feedback → OGV records → Drive folder**, OGV pastes the limited
   folder link for this semester. **Save folder** records a pending destination
   until the custodian grant is available. Use **Verify and save** once connected.
   Only current OGV officers can view or change the destination. Verification
   checks the custodian address, POC shared drive, limited access, upload rights
   and readers. Only individual OGV accounts, the custodian and inherited
   individual shared-drive managers may have content access. If verification
   fails, the last saved setting stays in effect. Each revision records the
   actor and time. Repeat at turnover or to change folders. Existing files
   stay in their original folders.
5. Photo selection starts transcription with GPT-5.4 (`gpt-5.4-2026-03-05`).
   Verify access to this model on the existing `ASSISTANT_KEY` project.
   Chat keeps its own model. Scans still use one three-slot reservation each.
   The image includes handwritten or preprinted names and Flights. No separate
   roster, account list or chat history accompanies it. The request sets `store: false`. Set
   `FEEDBACK_AI=0` to disable transcription. Before verification, photo
   submission saves only reviewed text. The encrypted device draft clears
   after publication. Earlier submissions cannot be archived retroactively.
   After verification, archive failures stop publication and retain the draft.
   With both services off, evaluators can still type feedback.
6. Enable `FEEDBACK_ENABLED=1` with the matching panel and Worker. Use the
   [hosted site release procedure](../../apps/admin/hosted/README.md). Changes
   to the legacy Apps Script deployment are unnecessary. The private panel
   control store creates a separate draft root on first use. Preserve its
   key-value storage across updates. Replacing that store or its generation
   can make existing phone drafts unreadable. No new D1 migration is needed
   for autosave. Keep feedback response bodies and keys out of logs.

## LLAB operations

- Open **LLAB plans → AFROTCI table** for the 30 training objectives and
  target proficiency by BC, BCL, ICL and SCL from AFROTCI 36-2011 Volume 1,
  AY 2026–27, October interim update, Tables 1 and 2. Search the wording or
  objective number. The reference describes the year’s targets.
- Use **LLAB matrix** to review the current semester. Each column is an
  active LLAB. Use **Filters** to select a classification or show only
  assigned objectives. Select a week header or cell to open its plan.
  Use the arrow keys to move between cells. Dashed outlines mark opportunities
  awaiting confirmation. The Spring 2027 suggestions follow the populated cells of the OGV
  planning sheet. Review incomplete weeks, especially TW-31 and TW-32.
  For other terms add the TOs manually. Leave untargeted cells blank and
  use **Planned** for each intended opportunity. Save the LLAB plan.
- In **Staffing**, OGV assigns qualified POC evaluators. LLAB planners
  assign POCIC, Assistant, Walkthrough or another named duty. Each office can
  see the other’s assignments and edit only its own. Select a week or cell
  and save one LLAB at a time. Only one person may be POCIC, and each POC
  can hold one assignment per LLAB. Clear conflicting duties before reassigning
  them. The grid and assignment editor use Directory order by AS year, then
  last and first name. Selecting a cell scrolls to the POC in that order.
  A gold line marks weeks missing a POCIC or evaluator. Under **All LLABs**,
  choose **No POCIC** or **No evaluator** to find those weeks. Staffing changes
  preserve the opportunity decisions and leave suggestions unconfirmed.
  A planner who is also assigned to evaluate gets submission access for
  that LLAB. Planner duties alone grant no access to other cadets’ comments.
- OGV opens **LLAB plans → Evaluation groups**, chooses a week and selects
  **Add group**. Enter a unique name, find cadets by name, Flight or AS year and
  open **Evaluators** to select one or more eligible POC. **Save group**
  stores both lists for that week. You can return to finish a partial group.
  The roster shows each cadet and Flight. Use the pencil beside a group to
  edit it. To delete it, choose **Remove group** in the editor and confirm.
  To move someone, remove them from the first group and save before adding
  them to the second.
- Evaluators selected here also receive the LLAB assignment in **Staffing**.
  A person may join one group per LLAB. An LLAB evaluator cannot also be a
  cadet on a group sheet. POC with planner duties cannot evaluate that LLAB.
  Removing a group or deselecting a group evaluator leaves their Staffing
  assignment in place. To revoke submission access, remove the evaluator in
  **Staffing**. This also removes them from their group. Assign a replacement
  if needed. Group changes preserve debrief decisions and TO confirmation.
- Select **Print all sheets** to print all saved groups for the selected
  LLAB in one job. Each group needs at least one evaluator and one cadet,
  and the LLAB needs TOs. Check for evaluators without groups. They get no
  sheet. SHAMROCK checks the latest plan and current roster before printing.
  If access or the plan changed, refresh and review. For inactive members
  select **Clear unavailable assignments** and fill any gaps.
  Each evaluator gets a separate copy for their group, with names and
  Flights from the current directory, the group name and the LLAB date.
  The page count in OGV covers the full print job. Printed page numbers
  restart for each evaluator and appear only on multi-page copies.
- For one-time printing, select the week in **LLAB matrix** to open its
  plan, or choose the LLAB in **Submit feedback**. Select **Print sheets**.
  With no selections, **Print blank sheet** leaves nine writing rows. Search for a name in either order or filter by
  Flight and AS year. **Select all** includes every eligible cadet. With a
  filter, **Select matches** includes only eligible results. A partial check
  means some results are selected. **Deselect matches** keeps selections
  outside the filter. Use **Review selected** to check the whole group, then
  **Print selected**. Close the picker to clear the one-time selection.
  Selections apply to printing only and grant no access or duties.
- Each Letter page has separate name, Flight, TO and feedback columns. The
  roster continues after nine cadets. If there are more than seven TOs, each
  group gets a page per set of seven with the assigned AFROTCI wording.
  Keep printed sheets and saved PDFs with authorized evaluators and OGV.
- Assigned POC and OGV open **Submit feedback**. A single LLAB opens
  automatically. Otherwise choose the LLAB. The signed-in evaluator’s group
  opens with active cadets in roster order. Enter an observation next to a
  cadet and select at least one TO. The key appears above the group.
  Leave unobserved cadets blank. Clear both text and TOs to skip a started row.
  **Add cadet** and **Type feedback** (without a group) open the roster.
  Search by first name, surname, Flight or AS year. Choose a result or press
  Enter on a single match to start typing. Typed submissions work without
  OpenAI or Drive.
- For paper sheets use **Take photo** or **Upload photos** for up to ten
  JPEG, PNG, WebP or HEIC photos of up to 12 MB each. Keep the entire page
  visible. Sheets may mix Flights. The browser prepares a smaller JPEG for
  transcription and retains the original file for upload. Draft photos stay encrypted in this browser
  until publication, discard or expiry.
- Select a preview to open the sheet in the center of the screen. Zoom in,
  drag or swipe to read the handwriting, then use **Fit photo** to see the full
  page. Close the viewer or press Escape to resume editing. The browser checks
  names, including a surname with a first initial in either order. It preselects
  only a unique, unflagged match with no conflicting Flight. Choose among
  possible matches or search the roster for uncertain names, shared
  surnames or a Flight mismatch. Check the full name, Flight and AS year.
  Replace unreadable text, expand shorthand, check the assigned TOs and
  remove unrelated names. Add missing rows manually.
  **Next incomplete comment** jumps to missing fields. Common unreadable-text
  markers, standalone absence notes and short evaluator attribution notes
  require correction or removal. Check all entries, even unflagged ones.
  Checkmarks alone generate no feedback or individual score. Old SOB numbers have
  no automatic equivalence to TOs.
- **Review** shows only the comments about to be published. Check the names,
  Flights, TOs and wording. Choose **Back to edit** or **Publish** for up to
  120 comments together. If assignments change while typing, reopen the saved
  draft to check current recipients and TOs before publishing.
  Delivery to the cadet and current Flight Commander is immediate on refresh.
  No email goes out. Evaluators do not gain permission to browse recipients'
  feedback. OGV selects the pencil beside an entry in **OGV records** to check
  the restricted original, fix a recipient, TO or comment, or withdraw the
  entry. Changes take effect on the next read. Handle misdirected disclosures through the detachment's normal
  reporting process. Withdrawal cannot recall already viewed material.
- After debrief, change each planned classification to **Yes** or **No** based
  on the opportunity to practice. **Semester coverage** counts yes results
  against confirmed targets, including pending debriefs in the denominator.
  A **No plan** cell marks a classification with an AFROTCI target and no
  confirmed opportunities this semester. Coverage does not determine
  proficiency, attendance or credit for any individual.
- Cadets see the newest LLAB first, with all comments grouped under each
  event. **Received** and **My Flight** show the name of the evaluator who
  published each comment, followed by the TO number and wording. OGV
  corrections preserve the original evaluator’s name.
  Flight Commanders and OGV can search their rosters and filter by LLAB.
  Each search result shows the cadet’s semester comment count.

## Resume a draft

- Each edit starts a save in the current browser, including partial comments,
  TO selections, additional cadets and photo corrections. The open editor can
  save during a network interruption. Wait for **Saved on this device** before
  closing. Reopening and publishing require a connection and current access.
- On the same site and browser, sign in to the same account and open
  **My feedback**. The newest available draft opens automatically. Select
  other drafts in the LLAB menu. Restoring a photo does not run transcription
  again. If a scan was interrupted, choose **Retry scan** or enter it manually.
- Check assignment warnings. A cadet who left the group cannot receive the
  old group row. Review and remove that note to continue. Select current TOs
  for any unfinished rows. A draft never publishes automatically.
- If **Changes not saved** appears, keep the page open. Check browser storage
  and retry. If another tab has a newer draft, review that tab before using
  **Reload draft** to replace local edits. A failed publish keeps the draft.
  Retry unchanged feedback after a lost response to reuse the same receipt.
- **Discard draft** asks for confirmation. It and a successful publication
  clear the current LLAB draft and its local originals. Drafts do not sync
  across devices. Clearing browser data, storage eviction or closing a private
  window may erase them. A draft check removes records idle for 30 days.
  Replacing the control store cannot restore a lost local copy.

## Validation and recovery

Run `npm run check`, then in `apps/admin` run `npm run build:domain`,
`npm run build`, `npm run build:hosted`, `npm test` and
`node tests/feedback.browser.mjs`. Set `SHAMROCK_CHROMIUM_PATH` for an installed
Chrome binary. Local tests use fictional records and simulated providers.

Check **My feedback** on a narrow phone and in landscape. Scroll to the last
row in each planning view and **Staffing**. Pan the week grids to the last
LLAB and check that the week heading and row label remain visible. Verify
all four columns of **Coverage** fit without panning. Open a group and the
print picker, search with the keyboard open and check that you can reach
the last result and the save or print action. Repeat from **Submit feedback**
and check the outlined photo, typing and print controls. Check a correction
and return to the same record.

Before operational intake, rehearse on an isolated site with a fictional photo.

1. Use two Flights and a duplicate surname. Check the scan against the photo on
   a phone and correct it. Before connection, verify no file was uploaded and
   the device draft cleared. After verification, confirm the original is in the
   restricted folder. Check its checksum, file permissions and readability.
2. Confirm the two recipients see separate comments and no original links.
   Have two evaluators submit for one cadet at the same LLAB. Check both
   names in **Received** and **My Flight** before and after a correction. Check
   a Flight Commander, a deputy, another cadet, an unassigned evaluator and
   View as. Move a fictional cadet and verify the former commander loses access.
3. Use separate OGV and planner accounts. Assign a POCIC, walkthrough and
   evaluator to one LLAB. Verify no double booking or stale save is accepted.
   Compare the POC order with the Directory in both the grid and editor.
   Confirm the week headers show only the training week. Check the AFROTCI
   reference and coverage totals. Print blank and mixed-Flight
   sheets, including a tenth cadet on a second page. Verify that closing the
   picker clears names. Scan a sheet with a blank preprinted row, an initial,
   a duplicate surname and a conflicting Flight. Confirm ambiguous or conflicting
   rows need a manual choice and no blank row becomes feedback. Test zoom
   and fit on a phone and desktop. Filter by Flight and AS year, check that
   selecting matches preserves other selections and confirm that each role
   can search only the roster it can access.
4. Save two groups with different cadets and three evaluators across them.
   Reload and check the saved assignments in OGV and the grants in Staffing.
   Verify only OGV can see or edit the full plan. Print all three copies
   together. Check the names, page numbering per evaluator and single-page
   copies without numbering. Remove an evaluator in Staffing and check the
   group updates. Confirm a second OGV session cannot overwrite a newer plan.
5. As an evaluator open the LLAB. Check only your group appears. Complete
   one row, leave another blank, review and edit. Publish the single comment
   without a photo. Confirm no transcription or Drive upload occurred.
   Move a cadet to a different group during a second draft and verify the
   stale group row prevents publication of the entire batch.
6. Type offline in the open editor, reconnect and reopen a saved partial
   draft. Verify text and TOs survive a browser restart. Restore a corrected
   photo without another scan. Switch accounts and LLABs to check isolation.
   Verify discarding one draft leaves the others intact. Check that an older
   tab cannot overwrite newer edits and that publication clears its draft.
7. Retry a submission, withdraw an entry, revoke an assignment and save a
   debrief. Verify no duplicates, no access after revocation, and no change to
   attendance totals. Confirm new semester views start empty.

With archiving enabled, a retry reuses the reserved Drive ID. The same original cannot
be published twice for one LLAB. After interrupted uploads, reconcile unlinked
`feedback_photos` rows and the private folder by opaque photo ID. A missing
`archived_at` can indicate an expired upload or unconfirmed readback. Retry the
same original before removing any file. Retain records and originals under the
detachment's approved retention process, including backups and prior revisions.
The D1 backup contains pointers only. Preserve Drive originals separately.
Disable `FEEDBACK_ENABLED` to close the website feature. Revoke the Drive grant
if access is in doubt. Preserve the migration and audit history during rollback.
