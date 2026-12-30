# Training Objective feedback

Use **My feedback** in the personal workspace. This is a website feature. The
Google Forms, workbooks, attendance credits, roster history and mail flow stay
unchanged. The hosted feature is off until the operator enables it.

## Test a comment on the production site

In the chief or deputy's personal **My feedback**, select **Demo**. The green
bar controls the preview role, sample, reset and exit. The page below uses
the same controls as the selected role. No active Flight, staffed LLAB or
connected Drive folder is required.

1. In **Evaluator**, start with **Practice LLAB** or select a current LLAB.
   **Take photo** and **Upload photos** use the production scanner. **Scan
   sample** creates a fictional image and sends it through the same scanner.
   Each scan, including a retry or sample, uses the site's OpenAI budget.
   Use approved sheets. Only the reduced image and the selected plan's TO
   numbers go to the model. Name matching stays in the browser.
2. Review the names, TOs and comments. **Publish in demo** opens the recipient's
   view. Use **Flight Commander** to check the Flight view and **OGV** to test
   corrections, withdrawal, planning, evaluation groups and staffing. All
   changes apply to the open demo only. Current LLABs and the authorized
   roster are copied at launch alongside a practice group. Unassigned cadets
   can be matched in practice without gaining live submission rights.
3. Verify interrupted scans require **Retry scan**. **Reset**, **Exit demo**
   and reloading clear the practice session. Check that only the dedicated
   demo scan route receives a photo and no archive, live command or persistent
   draft is created. Check that administrators, **View as** and other personal
   roles cannot use this route. Verify Drive separately with the live workflow.

## Set up a semester

1. Apply `productionSchemaUpgrade` for versions 23 through 26 to the
   records database. Production keeps its existing retirement and CIP entries at 21 and 22.
   Shared migrations 0021 through 0024 supply the SQL for production 0023 through 0026.
   Follow the backup, pause, rehearsal and verification
   steps in the [D1 runbook](D1_PRODUCTION_CUTOVER.md). Verify the migration
   ledger, foreign keys and six feedback tables, including `roles`,
   `confirmed` and `evaluation_groups` on `feedback_plans`. Verify old plan
   revisions have empty group lists. Do not apply it to the sign-in store. The migration has no real records or account grants.
2. Include one OGV chief and one deputy in the approved semester plan.
   Normal turnover needs no changes to Worker secrets. If additional personal
   grants are required, `OGV_TERM_ID` scopes the reviewed Directory IDs in
   `OGV_PERSON_IDS` and `LLAB_PLANNER_PERSON_IDS` to one semester.
   Review access at turnover. Both personal grants expire when the term changes.
   The current semester's reviewed appointments independently grant matrix
   access while the exact Directory duties still match the activation record.
   OGV chief and deputy manage objectives, evaluation groups and evaluators.
   LLAB Operations chief, deputy and advising team can see the objectives and
   manage POCIC and exercise roles. A title alone grants no access.
   The reviewed OGV chief and deputy can also access current OGV records
   and original sheet links. LLAB Operations has no such access.
   Full Wing administrators have a separate **Feedback**
   page with LLAB plans, groups, staffing and record corrections. An administrator
   needs an active Directory profile to publish under their own name. Wing read
   access alone does not grant these tools. View as uses the selected cadet's
   permissions for My feedback. Google independently verifies Drive access.
   Check **My feedback** for a linked current cadet waiting for a Flight.
   Verify personal comments, matrix controls for each office, and that neither
   office can edit the other's fields. Verify that the approved OGV officers
   see **OGV records**, folder controls and original links before placement
   while submission still requires a Flight. Check that an excluded cadet
   cannot open the page and a system pause blocks matrix saves.
3. Use the dedicated SHAMROCK OGV Google client in production mode. Its
   information and privacy pages are `/ogv-archive` and `/ogv-privacy` on the
   public website. Keep sign-in OAuth separate. Authorize the custodian with
   OpenID, email and the Drive file scope, with offline access. Verify the
   identity and scopes. Set `OGV_DRIVE_ACCOUNT` to the custodian email and
   `OGV_DRIVE_CLIENT_ID`, `OGV_DRIVE_CLIENT_SECRET` and `OGV_DRIVE_REFRESH_TOKEN`
   as private Worker secrets. Keep the grant out of source control and browsers.
4. With feedback enabled, the hosted semester switch automatically creates
   a private semester parent and a limited-access OGV
   folder in the custodian's My Drive. Only the two current reviewed OGV
   officers receive direct Viewer permissions. No notification is sent.
   Under **OGV records → Drive folder**, check for **Archiving originals**.
   If setup pauses, check both approved duties, active Directory records,
   distinct addresses and the Drive connection. The private alarm retries
   after 5 minutes, 15 minutes, one hour and then every six hours. Signed
   publisher polls rearm a missed alarm. **Retry setup** resumes the same
   folder immediately. **Create private folder** remains available for
   older semesters without a queued job. A manually saved destination
   takes precedence. Unexpected readers or duplicate app folders stop setup.
   Sharing on existing user-provided links remains unchanged.
   For a previously created app folder, use **Verify and save**. **Save folder**
   can record a pending destination before the connection is available.
   Verification checks the custodian, ownership, limited access, upload rights
   and exact reader list again before each upload. Any extra access, inherited
   reader, missing officer or shared drive fails verification. Use fictional
   data to check retries, revocation and nonmember denial.
   The first automatic revision records the activating administrator and
   verification time. At turnover, review prior access separately. The job
   leaves earlier folders, files and permissions unchanged. Rehearse with
   fictional officers, interrupt sharing after the first grant and confirm
   one folder and two viewers on retry. A missing or ambiguous appointment
   must prevent grants. A Flight-only publication must never start setup.
   While the previous term's private settings are still in place, a full
   administrator can set the new destination. For verification, SHAMROCK
   checks for exactly one chief and one deputy of Operations Group Evaluations
   from the accepted semester whose active Directory roles still match.
   Missing, excluded or ambiguous appointments leave a new destination
   unverified. This check only identifies expected Drive readers. Update
   the private personal grants separately as described in step 2.
   The Spring 2027 LLAB matrix can display OGV suggestions before any
   plan has been saved. Check the confirmed plan before using it.
5. Photo selection starts transcription with GPT-5.4 (`gpt-5.4-2026-03-05`).
   Verify access to this model on the existing `ASSISTANT_KEY` project.
   Test **Scan sample** after rollout. For credential, model or project
   quota errors, check the SHAMROCK OpenAI project before trying again.
   A credential renewal warning means OpenAI returned HTTP 401. Check the
   project key's expiration and status first. Check credit grant expiration
   separately before each semester. Raising the SHAMROCK allowance won't
   resolve either issue. When renewing, preserve the reviewed Responses
   and Decisions permissions and update the production Worker secret through
   the release workflow. Confirm **Scan sample** returns both comments and
   their TOs with no new Drive originals or feedback records. A rollback to
   a release with an expired credential restores that failure too.
   For a temporary provider limit, wait before retrying. Never copy the
   provider response or a cadet photo into a log.
   Chat keeps its own model. The shared production allowance is $20 per
   rolling 32 days and 96 reservations per rolling day. Every scan starts
   with a 15-cent reservation. A completed standard GPT-5.4 scan costing
   at most five cents releases ten cents. Interrupted calls, missing usage
   and settlement failures retain the full reservation. This safeguard
   does not change the provider's credit balance or recharge settings.
   When the daily or rolling allowance is full, the form shows the earliest estimated retry
   time in detachment local time. Other usage can move that time later.
   To check metering during a controlled sample scan, filter the private
   Worker log stream for `SHAMROCK_AI`. The `prior` values count one-slot
   requests, three-slot requests and four-slot coding rounds before the
   scan. The `scan` values report input tokens, output tokens and retained
   slots. Keep only these numeric totals. Older three-slot reservations
   do not distinguish between routing, charts and scans.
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
   Verify OGV and full Wing administrators can edit the full plan. Print all three copies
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
