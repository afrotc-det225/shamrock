# Adopt the original Google files for D1

Cadets keep their existing Attendance, Excusals and Directory Form bookmarks. Operators keep the Main and Excusals Management links, including links to individual tabs. Use the original files as D1 publication targets. Keep the Backend as the original Forms response destination and retain its tabs, the Archive, and the historical tabs in Main. Staging is the reference for the desired presentation. Its file IDs, sharing, checkpoints and trigger IDs belong to staging.

## Production handoff on December 2, 2026

The canonical site and the original Google input paths use production generation 2. The legacy bound script is on standby. The pilot verified a submission on the original Excusals Form, a confirmed decision on the original Blue Sheet and a self-update on the original Directory Form. Publication was checked against the original attendance values and percentages, excusal records, leadership contacts and dashboard charts. The fictional profile was retired and its operational notices were suppressed before ordinary delivery was enabled.

To check a future handoff, compare the physical Sheets and visible Form choices with the current D1 projection after the last refresh is acknowledged. A retired profile can remain in a private historical Form edition. Verify that it is inactive and absent from the selectable roster. Check the current D1 permission version before preparing a named-account change because a Directory update can advance the version before the Google permission refresh finishes.

## Sheets publication and attendance traffic

The original Google intake and Sheet decision triggers use the signed bridge on the
detachment Worker. The bound spreadsheet's **Open SHAMROCK** menu opens the public
site. A frontend publication still captures every section, checks the counts and
verifies the revision and lease before writing. When both the records Worker and
the production Google adapter have the paging update, roster and excusal pages
resume at the last published key. Older installations can still page by offset.

An offline rehearsal with 20 cadets submitting partial LLAB reports read 63,692
D1 rows and wrote 1,708. One current-semester Sheets capture after those reports
read 43,549 rows across 54 page calls, down from 82,696 for the same rows.
Claim and acknowledgement added 175 reads in that rehearsal. These counts cover
the native current-semester capture only. Historical Dashboard comparisons, Forms
catalogs, reconciliation and other activity use additional capacity.

The production Dashboard stores its shamrock as an embedded image over L1. The first successful scheduled publication installs it and records the original workbook ID. To restore it manually, run `installProductionDashboardMark` from the custodian adapter. The installer uses the packaged PNG and checks the image before clearing the earlier external formula. Regular workbook refreshes preserve the image.

## Prepare privately

Use the same coherent source capture and reviewed operational adoption model as the final D1 import. See [import parity](D1_IMPORT_PARITY.md) and [operational adoption](D1_OPERATIONAL_ADOPTION.md). Build with `npm run build:v3` first. All paths below denote restricted local files. Outputs contain private data, use owner-only permissions and require a new filename.

| Input | Contents |
| --- | --- |
| Original manifest | The reviewed legacy capture manifest, including Main, Management, Backend, archives and the three Forms. |
| Reference bindings | JSON with `books.main`, `books.management`, and `forms.attendance`, `forms.excusals`, `forms.directory`. Each value is a staging file ID. |
| Inventory | Original and reference Google metadata. The collector uses Sheets and Forms GET requests. Supply a short-lived reader access token on stdin through the existing custodian credential helper. Set `GOOGLE_CLOUD_QUOTA_PROJECT` if user credentials require the project quota header. |
| Capture | Complete typed `captureLegacySources` result, including native Form responses. |
| Projection | Verified `plans.directory/leadership/attendance` and `queuePlans.blue/gold`, including native `expectedAfter`, `nextBaseline` and the common D1 `revision`. Use the projection for the D1 snapshot being adopted. |
| Operational | Reviewed dispositions and their source snapshot hash. |
| Events | Array of `{eventId, label}` for the active events in the current term, from the same D1 snapshot. |
| Reporting | `{revision, result}` from `buildCoherentFrontendReporting` for the same Wing snapshot and effective date. |

From the repository root, with the corresponding paths in shell variables, run:

```sh
node scripts/prepare-native-cutover.mjs collect "$manifest" "$reference" "$inventory" < "$private_token_stream"
node scripts/prepare-native-cutover.mjs prepare "$manifest" "$inventory" "$capture" "$projection" "$operational" "$events" "$packet"
node scripts/prepare-native-cutover.mjs rehearse "$packet" "$inventory" "$capture"
node scripts/prepare-native-cutover.mjs dashboard "$packet" "$capture" "$reporting" "$dashboard_packet"
```

The rehearsal replays the Table and Form updates in memory. It checks original positions, question identity, choices, branching destinations encoded by the REST API, verified-email settings, and previously recorded answers. Dashboard preparation generates a separate original-workbook batch. The Sheets API keeps the file and tab identifiers when editing in place. The Forms API exposes the responder URL, linked response spreadsheet and revision on the original Form. [Sheets identifiers](https://developers.google.com/workspace/sheets/api/guides/concepts) · [Forms resource](https://developers.google.com/workspace/forms/api/reference/rest/v1/forms)

If an operator has identified a stray attendance value in the otherwise unlabeled trailing Table column, pass an additional private JSON file before the output path in the `prepare` command. Supply its one-based `row` and `column`, literal `expected` value, and `rowSha256` from `importDigest` of the complete original capture row. The first publication reuses this cell for the hidden row key. Retain the original in the backup. A changed row or another populated unassigned cell blocks the plan.

### What to review in the packets

- Main’s identity batch adds hidden stable keys to the existing Tables and changes the Attendance machine headers to event keys. Directory rows are matched by school email and name, then Attendance is resolved through the Directory identity and original cohort/flight fields. Leadership matches the reviewed original contact fields to the published D1 contact key. Original row order is retained. Canceled, absent event columns stay absent.
- The first publication batches use those keys to place D1’s values in the original coordinates. They check attendance marks, percentage equivalence, photo file identity and retained Drive resource keys before converting cells. A different decision, reason or requested outcome blocks the plan. Review timestamp conversions, event display labels and canonical email differences in the private packet. Active queue timestamps and alternating backgrounds use the native queue formatter.
- Reviewed retired requests stay in their existing Blue or Gold slots. Their baseline entries keep the original values, mark every field read-only, and carry no decision command. Ordinary refresh preserves them and refuses a changed or reactivated historical slot. Apply native protection to those rows before enabling human input.
- The baseline templates include the original row/column order and matching D1 field versions. Install them only after Google readback and matching the final production authority revision. Bind the actual production generation. Rebuild validation seed references, field protections, role permissions, Forms intake descriptors and private state for the original resources.
- The Dashboard batch rebuilds the two generated reporting tabs in place, preserves the four chart IDs, and uses the original links for every quick action. Verify chart titles, positions, source ranges, size, dates, number formats, native Table appearance, filter views and dropdown chips in Google.
- Each Form batch targets its original `formId` with `requiredRevisionId`. Existing questions keep their original IDs and order. Only reviewed option lists, additive Attendance sections/checkboxes and the verified-email setting may change. Preserve original permissions and the original linked response workbook. Keep the private confirmation workflow separately bound. Test any distributed prefilled links whose selected option text changed.

## Authorized maintenance window

1. Record the original links, native question IDs, page-break continuations, permissions, responder audiences, trigger owners, trigger IDs, script versions and D1 generation. Back up the original files, private edit journals, raw Form responses and D1. Verify that the backup can be read. Keep the legacy rollback code and its bindings available.
2. Close intake, fence human edits and sorts, stop the legacy writer triggers, drain in-flight work, and record the last processed response IDs for each Form. Pause D1 commands and suppress operational mail. Keep historical responses out of new-submission intake. Compare response IDs and timestamps across the boundary so a late submission is reconciled once.
3. Under that fence, run the final capture/import and regenerate both packets. Recapture the same source files and run `verify-frozen "$packet" "$fresh_inventory" "$fresh_capture"` through the same CLI. It checks original metadata, resource digests and Form revisions. A Sheets batch has no equivalent Form revision precondition. Retain the edit fence across Sheets writes. Regenerate a Form plan with the same authenticated account when its revision expires.
4. With both input paths still closed, use the reviewed production publisher to apply the Main identity batch, the Main and Management first-publication batches, and the Dashboard batch to their respective original workbooks. Record a receipt and read back each batch before continuing. Apply each Form batch to its bound original. Compare original native page-break continuations in FormApp, set and verify the new Attendance submit continuations listed in the packet, then verify every event-to-section destination. A successful Forms REST response does not prove section-end navigation.
5. Run `verify-published "$packet" "$new_inventory"`, `verify-tables "$packet" "$new_capture"`, and `verify-responses "$packet" "$new_capture"` through the CLI. The last check accepts additional responses while requiring every earlier response and answer to match. Reconcile any additional response with the maintenance boundary. Run `verify-dashboard "$dashboard_packet" "$new_capture"` for the Dashboard. Check effective file sharing, existing bookmarks, native validation and protections as a non-owner, especially the retired queue rows. Run two ordinary refreshes against the adopted baselines and compare the full matrix and both queues.
6. Before opening to the wing, exercise one controlled submission, one scoped decision and one Directory update through the **original** URLs with operational mail suppressed. Verify exactly one D1 receipt per operation, the intended attendance result and no changes to unrelated records. Restore the approved responder audience and enable only the D1-backed writers. Enable operational mail separately after the test receipts and suppression boundary have been reviewed.

## Production schema maintenance

The production-only migration in `database/production/0021_retire_obsolete_tables.sql` retires the predecessor excusal request, decision and notification tables and the owner-only staging mail rehearsal tables. It requires all six tables to be empty. It also removes the specific cutover fixture-cleanup assertion once its committed command and audit are present. Keep the shared staging migrations and rehearsal tables available for isolated restores. Review production and staging ledger numbering together when adding the next shared migration.

Before applying the migration, check the live Worker binding, production generation, prior migration checksums and recovery bookmark. Rehearse the same guarded statements on a protected copy and apply them as one D1 batch. Afterward verify the exact object diff, new ledger checksum, foreign keys, unchanged command intake setting and the existing signed read routes. A failed batch leaves the old schema available. Reconcile accepted writes before considering a database-wide restore. [D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/)

Production migration `0022_directory_cip_format.sql` protects both new Directory profiles and edits to existing CIP codes. It accepts a blank code or six digits in `00.0000` format, including leading zeros. The migration checks existing records first. A malformed value is rejected before it can become a current Directory record, including when its write originates in Forms, Sheets, or an import. Broad-area corrections and original response evidence remain part of the reviewed Directory and import workflows.

Production column conventions are text for opaque IDs, codes and calendar strings, integer for Boolean flags, versions and counters, and JSON text for immutable receipts, evidence and derived read indexes. Preserve format distinctions that affect behavior, including a blank attendance mark, a missing fact and explicit `N/A`. Verify legacy formatting outliers against their source before rewriting them. Keep imported attendance evidence and its source locations for historical reporting and review.

## Interruption or rollback

Stop further publication and keep intake closed. Read the affected original, compare it with the before/after evidence and resume only the missing phase. Google provides per-file batch boundaries. A successful update to Main does not establish success on Management or any Form. Never blindly resend a batch after an ambiguous response.

If reverting, restore the old runtime and original content **into the same files**. Restore the original machine headers, percentage formulas, Dashboard, native continuations, protection policies and prior respondent settings. Keep added Form questions and their answers as evidence if a response has used them. Reconcile any D1-era receipts and native responses created during the window before enabling the legacy writer. Recheck bookmarks and test the old entry points.

## Release boundary

The planner and rehearsal are read-only. A separate Form publisher applies revision-bound updates to closed Forms. The original workbook publisher and the ongoing production adapter must also be ready before fencing intake. The existing isolated Google host enforces staging resource names and ownership, while the original Main and Archive are in a Shared Drive. An explicitly bound production host, its Shared Drive permission checks, fresh private state, a production D1 generation and single-writer trigger handoff are required to execute this procedure. A staging deploy or rerun of fictional Table initialization is unsuitable for a populated original. See [native bootstrap](D1_NATIVE_BOOTSTRAP.md), [protection model](D1_PROTECTION_MODEL.md) and [operator deployment gates](../plans/D1_REDESIGN_AND_MIGRATION.md).

### Production adapter owner preflight

In the dedicated custodian-owned production script, install the committed `apps/google-adapter/production/Cutover.gs` with the adapter manifest. Place the private JSON binding file in the custodian's Drive, named `SHAMROCK production bindings <script ID>`. Its fields are `scriptId`, `owner`, `environment` (production), `mainId`, `backendId`, `managementId` and `forms` (attendance, excusals, directory). Run `inspectProductionBindings` as the custodian in the script editor. Retain the latest matching private receipt. It records native page-break navigation, item IDs, workbook tab IDs, Form response destinations, and triggers belonging to the new script. Independently inventory the legacy project's triggers. This preflight leaves both writers under their existing controls.

For a new production database, build the empty schema with `productionBootstrap` in `scripts/lib/production-schema.mjs`. Use the committed source and a new generation. Bind the exact account and database ID, verify an empty application inventory and import the generated SQL atomically with D1's file import. Afterward compare the complete schema inventory with `schemaObjects`, the ordered ledger against `expectedLedger`, and the production generation and paused command flag. If the import response is interrupted, inspect these three readbacks before any retry. The bootstrap creates empty application tables and retains notification suppression.

For the final base and operational imports use `createProductionImportPlan` and `createProductionOperationalAdoptionPlan` against that verified schema. Use the same generation, original capture, reviewed source commit and base execution hash. The importer records production provenance and checks the paused production generation and suppressed delivery inside its atomic write batches. Before applying a batch, use `assertProductionImportTarget` with the independently observed account, database ID, name, schema, control and delivery state and the reviewed plan digest. Use the existing resumable import/readback procedures and compare all values before finishing each phase. Make the final capture under the Google writer fence described above.

The production sign-in store uses the canonical site origin and production generation as its own Durable Object identity. Bootstrap it with the production environment, canonical origin and separately reviewed Google subject bindings. Leave the initial invitations and pending proposals empty. Check `/health` and the Google login redirect before issuing any session test. The production host rejects legacy staging origins and rehearsal bindings. The existing staging store keeps its original schema fingerprint and identity for rollback.

For production web writes, apply `productionSourceRegistryUpgrade(generation)` in one atomic batch to the empty, paused production source registry. Compare the complete resulting schema against the same upgrade applied to the verified local bootstrap. Register the web panel as kind `web`, resource `shamrock-web`, and the original Forms and Sheets under their respective source kinds. Use a separate production signing key and empty production KV namespaces. The isolated signer, test source registrations, saved invitations and staging proposals belong to their original environment. Verify a signed production read, a wrong-key denial, a wrong-generation denial, and a scoped denial before opening commands.

Before fencing Google, run `installProductionFormIntake` as the custodian in the dedicated production Apps Script project. It verifies the three original Form IDs and response destination, installs one submit trigger per Form, and saves their IDs in a private owner receipt. In capture-only mode a delivery stores the original response ID and timestamp in that script's private properties. The original Google handlers continue processing normally. Capture-only triggers neither submit D1 commands nor send mail. Include the retained references in the final comparison with Google's native response IDs and last-submitted timestamps across the boundary.


### Apply a closed Form batch

Generate the packet from the fenced capture. During the authorized window, run
`node scripts/publish-cutover-form.mjs "$packet" "$manifest" "$approved_packet_sha256" "$role" "$receipt" < "$private_token_stream"`
once per original Form, using the canonical JSON SHA-256 of the reviewed packet
and the same custodian identity used to prepare it. Roles are `attendance`,
`excusals` and `directory`. The publisher checks the pinned responder link,
response destination and closed publication state, sends a single revision-bound
batch and reads back the questions, options and settings. On interruption, rerun
with the same reviewed packet. An already applied batch is recognized from the
Google readback. Independently check native section navigation before opening
intake. In FormApp, a page break controls what happens **after the preceding
section**. The final section ends the form naturally.

For Attendance, supply the dedicated production script ID as the last CLI
argument. Review the receipt’s `navigation` object and save that object in a
custodian-private Drive file named `SHAMROCK production Attendance navigation
<script ID>` (one line). Run `finishProductionAttendanceNavigation` as that
custodian. It checks the complete ordered item IDs and every roster-to-next-break
pair against the live closed Form, sets the native exits, and rereads them before
writing its receipt. This includes the last crosstown roster before the LLAB
branch. Independently check routing choices in the respondent view.

For Main and Management, use `publishWorkbookSteps` from
`scripts/lib/native-workbook-publisher.mjs` with the independently pinned
spreadsheet ID, the reviewed packet digest and a live check of the editor and
legacy-writer fence. Supply the Main identity, Main table and Dashboard requests
in that order. Management uses the two queues' table requests. The publisher
splits photo writes at Google's ten-Drive-chip limit. Each batch records its
checkpoint atomically in spreadsheet developer metadata. A retry resumes at the
first missing batch. Verify all five table body hashes and the four chart specs,
positions, source data and links through Google readback before reopening edits.

If records changed after the initial production baseline, prepare a bounded
catch-up with `createProductionIncrementalImportPlan` from the final Google
capture under the writer fence. Record `review.googleWritersFenced` only after
checking that fence. Bind the plan with `assertProductionIncrementalImportTarget`
using the independent account, database ID, generation, schema and zero mail
budget. Compare expected prior rows, run the existing evidence readback, commit
the final batch, and verify the exact affected rows before enabling commands.

The production Forms bridge uses the existing private intake journal, frozen
choice editions and signed D1 commands. Build the dedicated
`ProductionForms.js` bundle with `npm run build:v3`. Install it alongside
`Cutover.gs` in the custodian's production project. With no
`production.dispatch` property the three original triggers remain capture-only.
For cutover, bind the reviewed owner, project, original destination, private Forms
configuration ID, generation, key ID and `verifiedFrom` boundary in that
property. The bridge reads the original Form and response directly from Google.
It requires verified collection, checks the original published link-reader and
editor grants, and checks each responder against the separate eligible account
list. Pre-boundary responses belong to the import. Run `retryProductionIntake`
on the custodian's recurring trigger to retry retained post-boundary deliveries.
Inspect conflicts and held submissions in the private intake journal.

The legacy **Save structure snapshot to Drive** action records each installed
trigger's unique ID alongside its handler and source. Run it as the account that
installed the triggers, then compare the IDs at the handoff.

Native edit capture requires the canonical production origin, production snapshot and matching generation of the published row baseline. A captured edit must use journals from that same environment and generation. The custodian editing under the automation identity still requires verified human confirmation.

For original workbook publication, pin the Main and Excusals Management file
IDs, titles, Drive or sole-owner identities, and hashes of the reviewed
permission lists. Include inherited grants and read every permissions page.
The production publisher checks these pins before accessing the native tables.
File sharing does not grant a D1 role. Keep the private editor journal, publisher
checkpoint and verified confirmation Form separate from both original workbooks.
The production sheet callbacks stay idle until the custodian binds these
resources through the dedicated project's `production.workbooks` property.

Before transferring operational notifications, run `inspectProductionMailQuota`
as the custodian in the production script. It reads the current MailApp recipient
allowance and saves the time and quota in Script Properties. Google may ask the
custodian to authorize the existing adapter manifest's mail scope. This check
does not send a message or enable notification delivery.

Cadets edit their own profile through the verified Directory Form or the signed-in
site. Grant roster-wide `directory.manage` only to the custodian and individually
designated staff. Keep inherited Main workbook edit access out of the D1 grant
list. Before opening input, exercise own contact edits, cross-person denial,
self-promotion denial and an explicit staff edit against the adopted roster.

Production mail starts suppressed. Apply `productionMailUpgrade(generation)` to
the paused, empty notice ledger in one transaction. Leave the recipient budget
at zero through the original-Form test. After the legacy sender has stopped and
the test has been reconciled, set the Worker’s `PRODUCTION_MAIL_FROM` to the
first eligible UTC instant (ISO timestamp with milliseconds), enable the
production delivery control with a daily budget of at most 100 recipients, and
bind `production.mail` in the custodian project. Use a dedicated notice principal,
the reviewed sender and original Backend, and a custodian-private checkpoint.
The checkpoint contains the project, environment, generation, and a `delivery`
object initially empty. Schedule `runProductionNotices` only on that project.
Today's event summaries take priority over older queued notices. Verify the
delivery ledger before attempting a manual resend.

The production scheduler verifies every mail checkpoint write through the
Drive API. If the private file is empty, inspect D1 for unresolved delivery
attempts before restoring it. Preserve any claim whose provider result is
unknown. A scheduler run can process up to six notices.
The boundary applies to the original action time. Imported history, actions
during the quiet test, and already-suppressed notices cannot be bulk released.
MailApp's current allowance also applies. An interrupted provider call with an
unknown outcome needs receipt review before any human follow-up.

When validating a mail template release, review the queue and compare one
controlled confirmation, decision and Flight summary with the original
event and recipient scope. Confirm missing Squadron Commander routing
blocks the commander’s review copy while the cadet’s confirmation and
decision remain deliverable. Compare the provider acceptance timestamp with
the inbox timestamp, especially after Sunday closeout. Existing queued
notices retain their previous template and follow the normal routing and
content checks. Review blocked items in the ledger before requesting any
manual resend.

For template 3, check that new links use `https://shamrock.afrotc.org` with
`/me/flight`, `/me/requests` or `/me/excusals` for the intended recipient.
Check the greeting against the recipients and the local time of the scheduled
window or recorded action. A deputy receiving a Flight message alone should
see only their name. Check a decision with a written note and one without.
Automatic web and spreadsheet descriptions stay in the audit record.
Compare an event-day list and a Sunday closeout with the Flight roster.
Through the event start time, confirm the roster total includes excused
cadets, pending requests appear separately and blank marks stay hidden.
Check that the email gives no instructions on when to submit attendance.
Check that each list shows first and last names in surname order and that
each Sunday event appears once with counts for each applicable outcome.
Older queued messages keep their saved format, including the earlier hostname
for template 2. Do not requeue them to change the wording.

A staff officer with a verified school mailbox and no Google account can use
SHAMROCK's school-email sign-in for their existing Flight scope. Exclude that
address from the native edit-confirmation responder list and the corresponding
native edit ranges. Include the custodian explicitly in the named responder
policy. Changing the Google input channel does not assign or revoke a web role.

Run `prepareProductionBridge` as the custodian before opening input. Its
short-lived, owner-private transfer binds the exact script, Backend, origin, key
ID and generation. It reads back the credential in Script Properties and trashes
the transfer. Verify the receipt and permanently remove the transferred file.
When adopting ordinary Form refreshes, enable publication only on the verified
production dispatch binding. The refresh records each original's prior intake
state before it closes the Forms and updates their choices.

Preserve the reviewed Drive sharing on both originals, including direct Flight
reader grants on Excusals Management and inherited Main grants. A workbook reader
can view both Squadron tabs. The signed web view limits a Flight officer to
their Flight. Native field protection and D1 command authority control decisions.

Bind a separate owner-private production permission configuration and checkpoint
through `production.workbooks.permissionConfigId`. Set its resource review to
`ORIGINAL_WORKBOOK_PERMISSIONS_REVIEWED` and leave both file reader lists empty.
List school addresses that use web-only editing in `webOnlyEditors`.
Run `applyProductionPermissionControl` for the reviewed setup, resume and
policy command. Schedule `refreshProductionPermissions` in the dedicated
project. The production publisher verifies the complete approved Drive sharing
on each book and updates field protections. If sharing has changed, reconcile
the pinned inventory before resuming.

Use the custodian-only JSON file named `SHAMROCK production workbook controls <script ID>` for the original workbook binding. Include the separate permission configuration ID with the publisher and input configuration IDs. Run `prepareProductionWorkbookControls` while all three configurations are disabled. It verifies the installed bridge receipt, original resource IDs, independent journals and custodian ownership before saving the binding. After the protected ranges and native triggers pass verification, `resumeProductionSheetInput` resumes the previously installed input setup.

At the single-writer handoff, the original bound project can use
`apps/google-adapter/production/LegacyStandby.gs` as its index. First archive
and compare every deployed source file, verify that the index owns every global
entry point, and compare the complete installed handler and source inventory.
Close original intake and hold workbook edits before substituting the index.
Read back all project files and allow already running executions to drain.
The installed trigger IDs and schedules survive this substitution. The standby
menu opens the canonical site. Before D1 accepts operational writes, rollback
consists of restoring the archived index, verifying the exact deployed files
and trigger inventory, then restoring the prior input state. After D1 accepts
writes, reconcile those receipts into Google before returning writer authority.

### Original responses from alternate Google accounts

The original Attendance and Excusals Forms retain each verified response. An
unrecognized mailbox goes to private review before it can change a cadet record.
An exact name or matching email username can help locate a cadet for follow-up.
Confirm the alternate address through the existing roster identity before
enrolling it, and preserve its authorized Flight or Squadron scope.

After dispatch is bound, run `exportHeldProductionResponses` in the custodian
script editor to update the private Drive report. Find the original response
by its Form and response ID. Compare the original submission with subsequent
decisions and the current attendance. For a warranted replay, refresh the
report after verifying enrollment. Copy the five fingerprint and ID fields
(`intakeId`, `sourceHash`, `entryHash`, `bindingHash`, `principalHash`) into
the JSON script property `production.responseReview`, with a unique `reviewId`
and a short `reason`. Run `reviewHeldProductionResponse` as the custodian.
Retry an interrupted delivery with the same review. Check its final receipt
before preparing another review. A response that still lacks a verified
binding stays in the queue. Historical responses already included in the
import stay under their original identities.

Run `adoptProductionFormIntake` in the dedicated project after publishing to the original Forms. At Form setup, keep the original Forms closed with verified email collection. The production runtime adopts the three previously captured submission triggers by handler, original Form and trigger ID. If Google shows a missing, duplicate or replaced trigger, reconcile its inventory before resuming submissions.
Run `inspectProductionApiAccess` as the custodian before closing intake. If the default Apps Script Cloud project lacks a required API, the private production bindings can set `googleApiProject` to the detachment’s reviewed Google API quota project. The custodian needs permission to use that project’s enabled Forms and Sheets APIs. Publication, submit triggers and queued retries all read this setting from the same custodian binding. The header applies only to Google REST calls. The original submit and confirmation triggers resolve the Forms API response ID from the same Form, verified mailbox and exact submission millisecond. Ambiguous matches require review.

If reverting a closed Attendance Form before adopting intake, run `restoreProductionAttendanceNavigation` before reversing the REST question changes. It verifies the exact item sequence and restores the section exits saved before the first navigation write, including after an interrupted run.

The adoption verifies the visible choices and native navigation against the reviewed edition and saves its submission start time. After the D1 writer and private configuration are ready, run `resumeProductionFormIntake` to reopen the originals.

For a pre-cutover read against the canonical URL, deploy the candidate at zero default traffic alongside the previous version. Prepare one owner-only JSON file named `SHAMROCK production candidate check <script ID>` with the project, production generation and bridge key ID, candidate version UUID, inactive principal ID, and comparison date (`asOfDate`). Run `verifyProductionCandidate` in the dedicated script. It checks default and pinned routing, incorrect signatures and generations, and the inactive principal. It then reads the current term with the publisher’s paged transport and writes only counts and sorted attendance digests into that private file. Compare both digests with the original attendance before moving traffic.

When the only source changes under the final fence are newly appended Backend audit rows, use an empty `desired` object and supply those original rows as evidence. Include the prior occurrence IDs from the verified backup. The refresh checks the row location and raw fingerprint and rejects any row already present in another import. Its single completion receipt records zero business inserts and updates.


For the original-Form production test, set the custodian script property
`production.pilotRespondent` to the approved test mailbox before resuming
intake. Only that verified respondent's Excusals and Directory responses
advance to D1 during the test. Attendance and other respondents keep their
original Google response references for retry. Set the production mail
eligibility boundary at the opening of verified intake and keep delivery
suppressed while testing. After reconciling the test receipts, enable normal
mail for newly processed commands, delete the pilot property, and run
`retryProductionIntake` until the retained submissions have receipts or an
owner-review disposition. An empty pilot property continues holding intake.

After original-file adoption, run `installProductionSchedules` from the
custodian project. It verifies one five-minute publication trigger and one
15-minute notice trigger and records their IDs. Repeat the installer to verify
existing triggers. Publication checks D1 for pending work before reading a full
snapshot and reconciles idle state hourly. The notice trigger requires the
separate production mail binding. Review Apps Script executions for the two
handlers and verify their receipt effects after enabling writes.

After the pilot receipts are verified and its temporary identity retired, record those receipts and the private mail checkpoint in the custodian binding under `operationalRelease`. Run `finishProductionPilot` to release normal Form submissions and bind mail. Enable the existing D1 delivery budget for new notices only. A retained Form error is reported after independent scheduled workbook publication has completed.

The publication clock attempts original Form intake and queued deliveries independently of workbook publication. The clock consumes a reviewed, checkpoint-bound permission control before trying to publish current spreadsheet permissions. If a recovered permission job has been superseded, the clock attempts the current policy in the same tick when time remains. A failed stage is reported by name after other eligible stages run. A two-minute soft budget stops the clock from starting another provider stage, and the next tick prioritizes a deferred Form refresh. A provider call already in flight is still subject to Apps Script's six-minute execution limit.

When a partial Attendance Form response selects cadets, it creates a report only for Flights with at least one selection. Saved submissions retain their original commands and receipts.

For a timed-out normal publication lease, issue a recovery against the current private checkpoint and the original claim. The production Worker checks the generation, current publisher authority and retained claim before renewal. The receipt from the previous completed publication can coexist with a newer pending plan. Recovery verifies the newer plan against the live workbooks before deciding which writes, if any, remain.


### Original Sheet decision confirmations

Include the custodian and other authorized non-roster decision editors in the applied named-account policy. A verified shared staff account can have a null person ID and no Leadership contact. Its named-account binding lets Google identify the editor. D1 still requires an explicit grant for the operation. The verified editor email and existing decision grant must resolve to the same principal. Workbook ownership alone does not provide this binding.

If Google recorded a confirmation while that binding was missing, correct and publish the named-account policy first. In the custodian-private production bindings, set `reviewedSheetConfirmation` to the current generation, the original confirmation Form ID (`formId`) and its verified REST `responseId`. Run `retryProductionSheetConfirmation` as the custodian and verify the committed Sheet and D1 receipts. Remove the temporary binding afterward. Replay uses the original respondent, frozen changes, versions and permissions and reuses the original command identity.

### Verify cadet directory photos after a resource change

The Directory stores each source link in D1. The web panel reads the corresponding
thumbnail from the production `HISTORY_FILES` KV namespace. When the namespace or
person IDs change, compare the current person and Drive file pairs with the reviewed
import, then [publish the thumbnails](../../apps/admin/README.md) into the bound namespace.
Verify that an authorized cadet can see a portrait on **Cadets** and that a signed-out
request for the same portrait requires sign-in.
