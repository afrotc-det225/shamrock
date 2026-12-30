# SHAMROCK Operator Feature Catalog

The web panel and original Google Forms and Sheets now use D1. Existing bookmarks still work. Operators can review the [production and recovery procedure](../runbooks/D1_PRODUCTION_CUTOVER.md).

This is the operator-facing feature catalog for SHAMROCK. Keep it concise, current, and free of secrets, raw IDs, personal emails, phone numbers, and cadet data.

Use this file to answer: what does the feature do, where does an operator use it, what data does it touch, and how can it be validated after a change?

Internal architecture rules live in `docs/system/SYSTEM_SPEC.md`. Deployment and recovery procedures live in `docs/runbooks/OPERATOR_RUNBOOK.md`.

## Web Sign-in

If this is your first visit, choose **Create account**. Use your school email
with Google or verify it by email. Complete both steps of your profile. When
**My attendance** opens, look for the message confirming that your profile was saved.
You can update **My profile** later. **Save changes** becomes available when you edit a field.

If you already have an account, choose **Sign in with Google** or **Sign in with Email**. Use your school email
and password on the email screen, or select **Send email code**.
Either method opens the same SHAMROCK account for the same verified address.
Google sign-in and email with **Remember me** stay signed in until 30 days
of inactivity. Opening or using SHAMROCK resets the clock. Background updates
alone do not. Email without **Remember me** still expires after eight hours.
Sign out when you finish using a shared computer.

Opening a workspace bookmark shows the page layout while SHAMROCK checks your session.
The navigation links appear once your access is confirmed. In **Submit attendance**,
choose the event and check the cadets who attended. The submit and draft buttons
stay above the roster while it loads. **My Flight** keeps the event picker above the roll.

New cadets can open `https://shamrock.afrotc.org/?join=1`, create an account
and complete their Directory profile. Email/password users verify their inbox once
at setup, then use their password on later visits. Existing cadets using a new
school email can choose **Use my existing profile** and verify their original
school inbox. In **My profile**, open **Account settings** beneath your sign-in email to add a verified school
email or change your password. **School email** shows the address already linked to your account. Choose **Add another school email** only to link an additional address. **Continue to password setup** confirms access to your inbox when a fresh verification is needed. An unrelated person's profile is never attached by name.

Existing Directory, Flight and staff permission checks still apply. These login
methods do not change Google Sheets or Forms access. Validate an existing account,
a new profile, alternate-email recovery, reset and revoked access after release.
See [account setup and recovery](../../apps/admin/hosted/README.md#password-accounts-alternate-emails-and-onboarding).

## Training Objective feedback

When enabled, open **My feedback** to see your written LLAB feedback for the
current semester, grouped by LLAB with the newest first. **Received** and
**My Flight** show the evaluator’s name under each comment, followed by the
TO number and wording. Flight Commanders can open **My Flight**,
filter by LLAB and search their Flight by name or AS year. The results include
comment counts, even for cadets with no feedback yet. Only OGV can open the
original mixed-flight sheets through SHAMROCK.

Before Flight placement, linked cadets can read their own **My feedback**.
The semester's approved OGV chief and deputy can edit **LLAB plans**, evaluation
groups and evaluator assignments in **Staffing**. The LLAB Operations chief,
deputy and advising team can read **LLAB plans** and assign the POCIC and
other exercise duties in **Staffing**. Both teams can plan with cadets who
are still waiting for Flights. The approved OGV chief and deputy can open
**OGV records** and **Original sheet** before getting a Flight. Drive also
checks the signed-in Google account. Feedback submission requires a Flight.

The OGV chief and deputy can open **My feedback → Demo** before Flight
placement. The green bar switches roles above the usual feedback controls.
Choose a current LLAB or start with **Practice LLAB**. Type a comment, take
a photo, upload sheets or use **Scan sample**. All three photo options use
real AI transcription and count toward SHAMROCK’s AI budget. Names are
matched locally against the current roster and practice group.

**Publish in demo** opens the cadet's view. Switch to **Flight Commander**
to check each Flight or **OGV** to try corrections, planning and staffing.
Nothing is published to cadets or saved to Drive. Resetting, exiting or
reloading clears the practice session.

Full Wing administrators can open **Feedback** in the Wing sidebar to manage
LLAB plans, evaluation groups, staffing and OGV records. Administrators linked
to an active cadet can also submit under their own name. In **View as**,
**My feedback** uses the selected cadet’s record and duties. Changes are live
and identify the administrator in the audit trail.

In **LLAB plans** and **Staffing**, scroll down the page to see all rows.
Swipe across the grid for later weeks. The week headings and the objective or
POC stay in view. On phones, **Coverage** shows BC, BCL, ICL and SCL together.
**AFROTCI** lists the proficiency targets below each objective.

OGV can use **LLAB plans → Evaluation groups** to select a week, add groups
and assign cadets and evaluators ahead of time. On phones, use **Plans → Groups**.
Each group lists its evaluators, cadets and Flights. Use the pencil to edit or
remove a group. **Print all sheets** prints
a copy for each assigned group evaluator with the group, evaluator, date,
cadet names, Flights and TOs. Page numbers restart for each evaluator.
Single sheets have no page number. Saving an evaluator also grants access
to submit for that LLAB. Remove access through **Staffing**.

For a one-time sheet, select a week in the **LLAB matrix** or open
**Submit feedback**. Choose **Print sheets** (**Print** on phones) to print a blank form or
select cadets across Flights. Search by name or filter by Flight and AS year. **Select matches** applies to the filtered list and
keeps earlier selections from other Flights. Use **Review selected** to check
the whole list. Closing the picker clears only the one-time selection.

In **Submit feedback**, choose your LLAB. If you have one assignment, it opens
automatically. Your group appears with each cadet’s name and Flight. Type next
to the cadets you observed and select their TOs. Leave other rows blank.
Use **Add cadet** for another observation or **Type feedback** if you have
no group. Search for the cadet by first or last name and check the Flight and
AS year. Selecting a cadet opens the feedback field. Choose **Review** to see
each recipient and comment before **Publish**.

Feedback saves automatically as you type. Wait for **Saved on this device**
before closing your phone. Reopen **My feedback** with the same account,
browser and site to resume your latest draft. The LLAB menu marks other
drafts. Incomplete notes, TOs, photos and edits stay private until you publish.
A draft is removed when published or discarded, or after 30 days of inactivity
on the next draft check. Clearing site data or leaving private browsing can
erase it sooner. Drafts do not sync across devices.

For paper sheets, choose **Take photo** or **Upload photos**. On phones,
the toolbar uses **Upload** and **Print** for those actions. Select the
preview to enlarge it, zoom in or move around the sheet. With transcription
enabled, selecting a photo sends a smaller copy to OpenAI, including any
names and Flights on the page.
SHAMROCK matches names against the roster in your browser. Choose a recipient
for unclear or conflicting matches. Check each name, TO and comment against
the sheet before publishing. Feedback appears immediately on refresh. Ask OGV
to correct or withdraw errors.

When you activate a semester, SHAMROCK creates a private evaluation folder
and gives Viewer access to the approved OGV chief and deputy. Neither needs
a Flight assignment. Previous semesters keep their own folders and readers.
OGV and full Wing administrators can check **OGV records → Drive folder**.
**Archiving originals** confirms setup. If setup is delayed, SHAMROCK retries
automatically. Check both appointments before using **Retry setup**.
For an existing SHAMROCK archive, paste its link and choose
**Verify and save**. If the connection is
pending, **Save folder** keeps the link for later verification. Until then,
publishing saves the reviewed feedback and clears the photo draft on this
device. Once verified, future originals go to the selected folder. Changing
the destination leaves existing files in place.

**Staffing** lists POC in Directory order by AS year, then last name.
Select a week or cell to assign duties. OGV assigns evaluators and LLAB
planners assign POCIC, walkthroughs and supporting duties. Use **All LLABs**
to filter for weeks missing a POCIC or evaluator. In **LLAB plans**, OGV can
select a week or TO cell to edit opportunities, use **Filters** to choose a
classification and review **Semester coverage** against the **AFROTCI table**.

See [setup, validation and recovery](../runbooks/TRAINING_FEEDBACK.md).

## Feature Index

| Feature | Primary Surfaces | Entry Points | Status |
| --- | --- | --- | --- |
| Setup and repair | Backend/admin workbook, frontend/main workbook, forms, triggers | Backend SHAMROCK menu, `setup` Apps Script function | Active |
| Semester/year transition | Backend/admin workbook, frontend/main workbook, forms, triggers | Backend SHAMROCK menu, v2 transition actions | Active |
| Directory sync | Directory Backend, frontend Directory, Directory Form | Backend SHAMROCK menu, form submit trigger, periodic reconciliation | Active |
| Attendance | Attendance Backend, frontend Attendance, Attendance Form, Events Backend | Form submit trigger, backend menu actions | Active |
| Excusals | Excusals Backend, Excusals Management workbook, Excusal Form | Form submit trigger, edit trigger, backend menu actions | Active |
| Live menu progress | Backend/admin workbook | Every SHAMROCK menu action | Active |
| Audit logging | Audit Backend, Apps Script logs | Menu action wrappers, service calls | Active |
| Formatting and protections | Frontend/main workbook, backend/admin workbook | Setup and maintenance menu actions | Active |

## Setup And Repair

### Purpose

Setup keeps an existing SHAMROCK environment aligned with the supported workbook/form structure. It can also provision a fresh environment, but day-to-day use is repair and verification.

### Operator Entry Points

- Backend/admin workbook: SHAMROCK menu.
- Apps Script editor: `setup` global function when menu access is unavailable.

The frontend/main workbook intentionally does not expose admin menus.

### Data Touched

- Main/frontend workbook tabs.
- Admin/backend workbook tabs.
- Attendance, Excusal, and Directory forms.
- Script Properties for environment-specific resource IDs and feature flags.
- Installable triggers.

### Safeguards

- Setup is intended to be idempotent and safe to re-run.
- Setup should repair missing tabs, headers, validations, protections, form destinations, and triggers.
- Resource IDs are stored in Script Properties, not source code.
- Menu actions write structured logs and auditable rows when they mutate state.

### Validation

- Open the backend/admin workbook and confirm SHAMROCK menus load.
- Open the frontend/main workbook and confirm admin menus do not load.
- Run setup once and confirm completion without duplicate tabs or duplicate form items.
- Confirm required forms collect verified responder email.
- Confirm Audit Backend receives paired `started` and `ok` rows for a harmless menu action such as menu help.

## Directory

### Purpose

Directory is the authoritative roster source for cadets and drives attendance, leadership lookups, form choices, and frontend display.

Cadet rank and cadet leadership role live on Directory. A Leadership refresh replaces every Directory-backed Leadership row, then republishes only active cadets with current command/advisor roles: wing commander, deputy wing commander, operations group commander/deputy, canonical operational squadron commanders, flight commanders, deputy flight commanders, and senior/deputy GMC advisor. Squadron commander routing is limited to Blue and Gold; Mission Support and Abroad are not squadron-command routing roles. This removes stale former leaders while preserving cadre/manual contacts that do not originate in Directory. Leadership sorts non-cadet ranks and honorifics above cadet ranks before applying command hierarchy and name tiebreakers. Leadership does not store separate flight/squadron columns; unit routing comes from role names such as `Alpha Flight Commander` or `Blue Squadron Commander`.
The frontend and backend Directory v2 order starts with `Last Name`, `First Name`, `Year`, `Flight`, `Sqdn`, `Rank`, `Role`, then `University` and the remaining contact/academic fields. Rows use the canonical senior-to-junior display order, with AS500 below AS300 and above AS250 and AF Civ below AS100. AF Civ may be paired with any class year and does not receive a cadet rank. Legacy Directory `source` and freeform Directory `notes` columns are not part of the v2 baseline. Frontend `Year` and `Photo Link` columns are 100 px. `Photo Link` cells render authoritative Google Drive URLs/file IDs as file smart chips; formatting-only actions preserve existing chips without rewriting their visible filename labels.

In the web admin view, open **Cadets**, edit the cadet, change only **Flight Path** to **Dropped**, then review and apply the change. The cadet leaves the active roster and their attendance history is retained. If a change affects managed Google permissions, SHAMROCK directs you to a permission manager. Membership in the Cadet Drive can still grant access to view the sheet.

Rows marked `Inactive`, `Commissioned`, or `Dropped` in `Flight Path` stay in Directory Backend for recordkeeping but are excluded from frontend Directory, derived Leadership, Attendance, and form cadet choices.

### Operator Entry Points

- Backend/admin workbook Directory Backend edits.
- Directory Form submissions.
- Backend SHAMROCK menu sync and repair actions. Sync Directory also refreshes the frontend Data Legend dependency, updates existing Directory Form choice questions in place—including the current dorm list—and reapplies archive-style cell validation without creating typed table columns.

### Data Touched

- Directory Backend.
- Frontend Directory.
- Leadership Backend and frontend Leadership for cadets with assigned roles.
- Attendance matrix rebuild inputs.
- Form choice regeneration inputs.

### Validation

- Add or update a test-safe directory row in the backend.
- Run the directory sync action.
- Confirm the frontend Directory reflects the backend.
- Confirm the frontend Directory column order starts `Last Name`, `First Name`, `Year`, `Flight`, `Sqdn`, `Rank`, `Role`, `University`.
- Confirm the frontend Data Legend includes `cadet_rank_options`, non-cadet `rank_options`, and `honorific_options`; Directory controlled columns use the same cell-validation presentation as the newest Directory archive; Directory `Rank` is strict cadet-rank validation with plain-text display; Leadership `Rank` accepts cadet ranks, non-cadet ranks, and honorifics with plain-text display; and Directory `Email` is free text with no stale dropdown.
- Confirm frontend Directory `Photo Link` values backed by Google Drive file URLs display as file chips, formatting does not replace them with filename text, and both `Year` and `Photo Link` remain 100 px.
- Confirm the Directory Form Dorm question matches the canonical Data Legend dorm list without creating a replacement question or response column.
- Confirm Directory, Leadership, Attendance, and Data Legend are real Google Sheets tables, not only visually formatted ranges, and their table column types remain unset.
- Confirm `Inactive`, `Commissioned`, and `Dropped` rows are absent from operational frontend views.
- Confirm a Directory-backed cadet who becomes non-operational or loses an eligible role is removed from Leadership Backend and the frontend Leadership view on the next refresh.
- If the row has a Leadership-eligible role, confirm Leadership reflects rank, role, email, and phone from Directory; phone values should display as `+1 (###) ###-####`, and flight/squadron commander role names should include the unit name.
- Confirm attendance/form rebuild actions use active cadets only.

## Semester And Academic Year Transition

### Purpose

The v2 transition workflow prepares SHAMROCK for a new semester or academic year through an operator-guided wizard.

### Operator Entry Points

- Backend/admin workbook: SHAMROCK menu -> Setup & Automations -> Transfer to new semester (v2).
- Backend/admin workbook: SHAMROCK menu -> Setup & Automations -> Transfer to new academic year (v2).

### Data Touched

- Frontend Leadership, Directory, and Attendance archives.
- Backend Leadership, Directory, Events, Attendance, and Excusals archives.
- Directory Backend roster fields.
- Events Backend generated term events.
- Attendance Backend, Excusals Backend, and form response rows.
- Attendance, Excusals, and Directory forms/triggers.

### Safeguards

- The wizard saves a draft after each prompt and does not mutate data until final confirmation.
- Current core frontend sheets are copied, locked, and hidden with term labels. Copied table objects are renamed to match the archive sheet names, such as `Spring 2026 Directory`.
- Archive term labels are derived from the new target term, not the current Events Backend contents. For example, transferring into `2026-Fall` archives the current frontend tabs as `Spring 2026 Leadership`, `Spring 2026 Directory`, and `Spring 2026 Attendance`.
- Backend rollback archives are copied, locked, hidden, and registered for deletion after seven days.
- Attendance/Excusals operational logs are cleared only after archive creation and confirmation. Attendance, Directory, and Excusals raw response tabs are preserved as hidden timestamped archives when their forms are structurally rebuilt and relinked.
- After final confirmation, the workflow records phase progress and can resume after an Apps Script timeout. Directory changes are calculated from the rollback archive snapshot so AS-year advancement is not applied twice.
- Transitions clear Directory role, flight, and squadron assignments. Academic-year transitions mark listed dropped cadets as `Dropped`, mark only original AS400s as `Commissioned` unless overridden, advance remaining cadet AS years once, leave AF Civ unchanged, and reset cadet rank from the resulting AS year.

### Validation

- Confirm archived frontend tabs exist, are hidden, use the previous term label, and have matching table names.
- Confirm Events Backend contains the new term, expected training weeks, and Mando/LLAB/Secondary events, with no Third Hour definitions.
- Confirm Directory marks dropped/commissioned cadets inactive, applies AS-year overrides when applicable, clears role/flight/squadron, and resets default ranks.
- Confirm Leadership reflects Directory roles plus cadre/manual contacts.
- Confirm Attendance matrix and both Attendance/Excusals forms were rebuilt from the new Events Backend.

## Attendance

### Purpose

Attendance records form submissions in backend logs and derives the frontend attendance matrix from attendance events, excusals, and directory state.
The v2 code set is `P`, `T`, `A`, `R`, `D`, `U`, `E`, `ES`, `MED`, and `N/A`.
AS500 is a GMC year. AF Civ is neither GMC nor POC. Year-grouped lists place AS500 below AS300 and above AS250, with AF Civ below AS100.

Attendance event columns are grouped by training week and ordered Mando, Secondary, then LLAB. POC Third Hour is retired: event refreshes remove its active definitions, attendance rebuilds ignore legacy definitions, and the Attendance and Excusals forms do not offer it. Each form submission restores the Attendance dropdown metadata and summary coloring after applying its incremental attendance values. Periodic Directory reconciliation also completes the full Attendance table, formatting, validation, and protection repair after a roster-driven matrix rebuild.

### Operator Entry Points

- Attendance Form submit trigger.
- Authorized frontend Attendance cell edits, pastes and clears through the installed edit trigger.
- Backend SHAMROCK menu actions for rebuilds, formatting, and bulk fills.
- Events Backend definitions.

### Data Touched

- Attendance Backend.
- Events Backend.
- Frontend Attendance.
- Current Attendance Form Responses tab and preserved hidden response archives when an operator performs a structural form rebuild.
- Data Legend attendance codes.

### Safeguards

- Normal Directory/Event refreshes update existing Attendance Form questions and choices in place, avoiding full-form question recreation and repeated linked-sheet columns. Within each cadet subsection, the questions are restored to the canonical senior-to-junior AS-year order. Question labels use forms such as `Cadets (Delta) AS400 (Mando)` and `Cadets (Delta) AF Civ (Mando)`, without a duplicated `AS` prefix.
- Roster question ordering retries temporary Forms failures without recreating questions. Setup keeps one correct submit trigger per form handler and removes stale or duplicate copies.
- A blank attendance effect remains blank after rebuilding, including a withdrawn request with no prior attendance. Incremental updates match cadets and event headers separately in each workbook so a different frontend sort does not update another cadet.
- Manual Attendance pastes persist every affected cadet/event, including explicit clears, before updating the backend matrix. They do not re-write the frontend range. Each correction has a linked audit record; stale or ambiguous headers/identities are rejected. Form submissions also persist their log before updating derived cells.
- Bulk fills save the complete attendance log before changing either matrix. Incremental projections update only the selected cadet/event cells, resolve each workbook's row order independently, and recheck identities, headers and expected values immediately before writing. A changed target stops the projection with the saved log available for repair.
- Native Attendance Form responses have a stable receipt per response/event. Retrying a saved response does not append it again or replay an old `P` over a later logged decision. Existing-receipt retries preserve conflicting frontend manual values, including clears, and report them for review. A previously unlogged delayed response with newer attendance records also requires review. Zero-selection responses retain a receipt without inventing attendance.
- For a restored frontend with unlogged historical edits, use the [dry-run recovery procedure](../runbooks/ATTENDANCE_EDIT_RECOVERY.md). Neither a top-left audit value nor the current sorted row positions proves an entire historical paste. Unexplained differences block a refresh.
- Attendance parsing recognizes those canonical question labels and retains compatibility with legacy duplicated-`AS` labels. The backend Attendance menu can repair blank cadet lists or missing event rows from preserved raw form responses without overwriting populated log rows.
- The explicit `Rebuild Attendance Form (archive responses)` action briefly closes the form, preserves the existing linked response tab as a hidden timestamped archive, links a fresh clean response tab, verifies that it has no duplicate header names, and restores the prior open/closed state.
- Directory and Excusals have matching explicit archive-and-relink rebuild actions. Routine setup and refreshes preserve their existing question IDs; structural rebuilds are reserved for schema repair and transitions.
- Historical raw response tabs are preserved rather than merged or pruned in place. Attendance Backend remains the operational attendance log.

### Validation

- Submit a controlled attendance response.
- Confirm the response is appended to Attendance Backend.
- In an isolated test workbook, paste different codes over multiple cadets and events, clear a subset, and sort the rows. Confirm one log/audit record per affected cell, correct backend targets, and no writes to unrelated cells or fixed columns before testing replay.
- Rebuild attendance and confirm the frontend matrix updates deterministically.
- Change a roster field that affects Attendance, allow periodic Directory reconciliation to run, and confirm all active Attendance rows retain the standard table formatting, attendance-code validation, and protections.
- Confirm Events Backend, Attendance, and both event-selection forms contain no POC Third Hour choices or columns after refreshing event artifacts.
- Confirm AS500 cadets are counted as GMC and sort between AS300 and AS250.
- Confirm AF Civ is available in AS-year dropdowns, remains outside GMC/POC counts, accepts any class year, and sorts below AS100.
- Confirm each Attendance Form cadet subsection follows the canonical senior-to-junior AS-year order and question labels do not contain duplicated prefixes such as `AS AS400` or `AS AF Civ`.
- Confirm attendance codes use the same validation presentation as the newest Attendance archive, validate against Data Legend options, and leave frontend table column types unset.
- Confirm visible Attendance headers are left-aligned, event headers wrap, event/code cells use Plain text display with bold text, and `Overall`/`LLAB` percentage values are bold.
- Confirm `Overall` and `LLAB` use the archive-style red-at-80%, amber-at-90%, and green-at-100% summary gradient.
- Confirm stale blank rows are removed from the frontend matrix after cadets are removed or marked non-operational.
- Run `Debug Attendance response columns` and confirm the current response tab reports no duplicate header names. After a structural rebuild, confirm the prior response tab is hidden and the new visible tab is named `Attendance Form Responses`.
- For recovery validation, run `Repair Attendance Backend from responses`, confirm its completion counts, verify replacement records for previously blank cadet lists match the raw response and original log rows remain unchanged, and rebuild Attendance if a full deterministic matrix check is needed.

### Event refresh scope

`Sync & Refresh → Refresh Events artifacts` rebuilds both attendance matrices and updates selectable events in both Attendance and Excusals Forms. Attendance formatting, validation, tables, and frontend protections are restored once. The action preserves form questions and response history; cadet-roster changes use the Directory refresh workflow. It avoids the repeated roster update and full-workbook formatting that could exhaust the six-minute execution limit.

After adding or removing an event, verify both matrices and both forms, then repeat the refresh to confirm no duplicate columns or questions. Missing form configuration fails before the matrix changes. To roll back an event change, restore its backend definition and refresh again.

## Excusals

### Purpose

Excusals capture cadet requests, route decisions through backend/management sheets, update attendance effects, and send appropriate notifications.
Requests use a requested outcome of `P`, `T`, `E`, `ES`, or `MED`; pending requests show as `R` in Attendance until leadership records a decision.
The Excusals Form's `Excusal Details` section explains every attendance code and identifies `P`, `T`, `E`, `ES`, and `MED` as the available requested outcomes.

Cadets receive a confirmation for each event they request and an email when
the decision changes. The subject names the event and outcome. Open **My
excusals** from either email to see the current status. Decision emails include
the reviewer’s note when they wrote one. If you have questions about a denial,
reach out to your Squadron Commander.

Squadron Commanders receive a separate request with a link to **Excusals**.
Open it to read the cadet’s reason and record a decision. Replying to that
email reaches the cadet. A missing commander address leaves the cadet’s
confirmation and decision deliverable.

The separate management workbook has one active tab for each operational squadron. Backend administrators retain full operational access. Blue and Gold squadron commanders can edit only their own Decision cells; the wing commander, canonical flight commanders, and deputy flight commanders are viewers unless they are also administrators. Headers and request details remain protected from commander edits. Active tabs use native Google Sheets tables with the same green-header and white/gray-banded styling as frontend Directory. Decision dropdowns are backed by the workbook's hidden protected Data Legend and selected decisions are color-coded. The requested-outcome column is displayed as `Type` and its codes are centered.

### Operator Entry Points

- Excusal Form submit trigger.
- Excusals Backend decision edits.
- Excusals Management workbook edit trigger.
- Excusals Backend and Excusals Management both process multi-row Decision edits row by row. The backend `Reconcile management decisions` action repairs missing backend decisions, verifies every authoritative decided excusal against the effective Attendance Backend log, and repairs affected attendance cells without rebuilding either matrix or resending historical decision emails. It also corrects a stale `R` when the log already contains the final outcome. Other differing frontend values are preserved and reported for review.
- `Setup management spreadsheet` and `Reinitialize management sheets` also repair the Excusals Management edit trigger, removing stale copies attached to an older workbook before installing the canonical trigger on the active workbook.
- If the configured management workbook is inaccessible, setup reports the access problem and keeps that workbook configured. Ask its owner to restore administrator access rather than creating a replacement.
- Sharing recovery includes administrators from other Google domains, refreshes the protected decision legend, and verifies workbook access and all managed protections before reporting completion. The owner can run the audited sharing action from the script editor when a spreadsheet progress session is unavailable.
- Historical decision reconciliation preserves later attendance reports, corrections, and newly pending requests; the completion message counts preserved newer records.
- Backend SHAMROCK menu actions for cleanup, backfill, sync, and repair.
- Semester and academic-year transitions, which archive the prior term's management tabs into the restricted admin workbook, clear the active queues, and refresh access from current Leadership assignments.

### Data Touched

- Excusals Backend.
- Excusals Management workbook.
- Attendance Backend/frontend Attendance.
- Audit Backend.

### Validation

- Submit a controlled excusal request.
- Confirm the `Excusal Details` section displays the attendance-code explanations and the allowed requested outcomes.
- Confirm it appears in Excusals Backend and management surfaces.
- Record a decision and confirm attendance effect updates.
- Paste or fill a controlled multi-row Decision range and confirm every edited request receives its expected Attendance Backend log entry and matrix effect.
- Run `Reconcile management decisions` and confirm its attendance-effect counts, then verify backend and frontend Attendance agree with the authoritative decided excusals.
- Confirm a squadron commander can edit only Decision cells on their squadron tab, while flight commanders/deputies have view-only workbook access.
- Confirm Blue/Gold tabs are native Sheets tables, the hidden management Data Legend supplies the strict Decision dropdown, and Approved/Denied/Withdrawn/Superseded selections display their managed colors.
- After a transition, confirm prior management rows are in hidden, locked term archives in the admin workbook and active Blue/Gold management tabs are empty with access derived from the new Leadership assignments.
- Confirm denied pre-event requests show `D`, denied post-event absences show `U`, and approved medical requests show `MED`.
- Confirm related audit rows are written.

### System tools

Open **System tools** in your own Wing administrator workspace to see when SHAMROCK needs attention. **System health** checks automatically. A spreadsheet failure shows the time and reported cause. A publisher that stops checking in, an overdue Google update, a pause on record changes, or outgoing mail that needs review also raises an alert. **Google sync** shows what is waiting for the Main and Excusals spreadsheets and Google Forms, with recent confirmations for each.

**AI spending** shows how much of SHAMROCK’s rolling 32-day budget remains. The breakdown lists model calls and spending by feature. A question can use more than one call. **On hold** covers calls whose final cost is unknown. **Opening balance** covers earlier spending without feature labels. The daily turn limit uses the last 24 hours.

**Cloudflare limits** compares Workers Free daily limits with Workers Paid monthly allowances. Both plans are visible even when database monitoring is disconnected. Read the storage and CPU limits separately. For example, D1 includes storage across the account and also limits the size of each database.

**Usage over the last 7 days** shows daily Google sync requests and outgoing notices created. When Cloudflare analytics is connected, it also shows database rows read and written across the installation. Each graph uses UTC days and includes today’s partial total. A dash indicates a missing measurement.

**Your change history** lists up to 100 recent changes you prepared for review in the web panel, newest first. Use it after editing a record to confirm the result. **Preview only** means you prepared the change. **Saved** means SHAMROCK applied it. If a save was interrupted, select **Retry save** to retry the original change. **Continue preparation** resumes a partially prepared semester. Select **Needs follow-up only** to find interrupted saves and changes that require a fresh review. If you see **Needs review**, reopen the affected record and prepare a fresh change.

### Wing admin Mail

Open **Mail** in the Wing administrator workspace. Use **Find mail** to search
by subject or To/CC address. Choose **Dates** to filter by when the status was
last updated. On narrower screens, open **Filters** beside the search field for
the date range, delivery status, and notice type. Sort by update time or subject
and use **Previous** and **Next** to browse matching notices. While Mail loads or refreshes results,
the table shows row placeholders and keeps the filters available.
**Accepted by mail service** records
handoff to the provider. Inbox receipt is a separate check.

### Flight leadership notifications

- Starting at 5:00 a.m. local time, SHAMROCK queues an event-day summary for each Flight in scope when an active Mando PT or LLAB is scheduled. The Flight Commander receives the email and the deputy is copied. If the commander’s address is missing, the deputy receives it directly.
- The subject names the event and Flight. Through the scheduled start time, the email gives the roster size and lists approved excusals, pending requests and recorded absences. The roster total includes excused cadets. Blank marks stay out of the email, even if someone has started taking attendance.
- Open **My Flight** for the full roster. Flight leadership typically submits attendance just before the event or as it starts. A summary first generated after the start can also list cadets whose attendance is still blank.
- Sunday closeout starts at 5:00 p.m. local time and covers the previous Sunday through Saturday. It groups follow-up by event in chronological order. **Absent**, **Unexcused** and **Pending review** each have their own list. An absence that also needs review appears once with both labels.
- Daily and Sunday lists show a count beside each heading and one cadet per line, first name followed by last name. Names are sorted by last name. AS years stay in the roster.

## Live Menu Progress

### Purpose

Every backend SHAMROCK menu action opens a modeless live-progress window instead of leaving the operator with only Google's generic `Running script` notice. The window presents the current plain-language stage, a short explanation, an operator hint, elapsed time, stage count when the workflow has meaningful phases, and a compact activity history.

### Operator Behavior

- The selected action starts from the progress window and continues server-side.
- Confirmation and data-entry prompts are reflected as `Waiting for you`; answer the prompt in the spreadsheet to continue.
- Long workflows report real milestones. Percentages are stage-based and do not claim row-by-row precision when the underlying Google API does not expose it.
- Meaningful execution milestones—such as synced row counts, restored photo chips, table readiness, completed formatting phases and durations, and recoverable warnings—are distilled into operator-safe activity entries; full technical details remain in Apps Script logs.
- Closing the progress window does not cancel the action.
- Live updates use one non-overlapping polling chain: approximately every eight seconds while work is active and every twenty seconds while waiting for operator input. The server action's own completion response terminates polling immediately, even if a final progress read would fail. Closing or hiding the window disposes or pauses the chain, repeated connection failures back off sharply, and an absolute request/lifetime limit prevents an abandoned Google-hosted dialog frame from polling indefinitely.
- Success, cancellation, background continuation, and failure are terminal states. Failures include the run ID needed to locate the matching Audit Backend and technical-log entries.
- Installable triggers and form-submit automations do not open an interactive window because no operator is waiting in a spreadsheet UI; they continue to use technical and audit logging.

### Validation

- Run `Show menu help` and confirm the live-progress window advances from preparation to completion.
- Run an action with confirmation and confirm the window shows `Waiting for you` until the spreadsheet prompt is answered.
- Confirm the action still writes matching `started` and terminal Audit Backend rows with the same `run_id`.
- Close the progress window during a harmless longer action and confirm the server-side action still completes.
- After completion and after closing with either Close or the title-bar X, confirm Apps Script executions do not continue accumulating `getShamrockProgress` calls.

## Audit Logging

### Purpose

Audit logging records operator actions and key automation outcomes so operators can troubleshoot failures and confirm completed work.

### Operator Entry Points

- Automatic through menu action wrappers and service calls.
- Audit Backend review.
- Apps Script execution logs.

### Data Touched

- Audit Backend.
- Apps Script logs.

### Validation

- Run a harmless menu action.
- Confirm Audit Backend has matching rows with the same `run_id`.
- Confirm failures include enough error detail to troubleshoot without exposing unnecessary sensitive data.

## Formatting And Protections

### Purpose

Formatting and protections keep the frontend usable as an interface while preserving backend/source-of-truth workflows.

Dashboard is the single frontend home page. It combines end-user guidance with quick actions, roster and attendance metrics, current-versus-historical charts, and a full birthday calendar. Birthday rows are grouped by Sunday-through-Saturday week for the current year and use alternating group backgrounds; duplicate last names gain a first initial in the display label. The retired FAQ tab is removed rather than maintained as a separate reading surface.

The Dashboard displays the original `System for Headcount & Accountability of Manpower, Readiness, Oversight, and Cadet Keeping` tagline. Its first two rows remain visible and unfrozen, the current-attendance-by-flight chart excludes Abroad, the two chart rows are contiguous without unused spacer bands, and rebuilds trim the page after the final generated content row.

The visible frontend is limited to Dashboard, Leadership, Directory, and Attendance. Applying frontend protections fully locks and hides Data Legend, Dashboard Data, and every term-named Leadership/Directory/Attendance archive. Dashboard Data is ordered immediately after Data Legend. Chart values are mirrored beneath the chart overlays before Dashboard Data is hidden, and the graphics use native Sheets chart specifications with explicit source and axis settings.

Accounts explicitly added as editors of the backend/admin workbook are treated as SHAMROCK administrators when frontend protections are applied. Those accounts are added to every managed frontend cell and sheet protection. Leadership-derived editors keep their narrower Leadership and Attendance-event access, and `MAIN_WORKBOOK_ALLOWED_EDITOR_EMAILS` remains available for exceptional additional accounts.

### Operator Entry Points

- Setup.
- Backend SHAMROCK menu formatting/protection actions.
- Script Properties for disabling main workbook formatting or column width changes when preserving manual UI polish.

### Data Touched

- Frontend/main workbook formatting, validations, hidden helper columns, and protections.
- Backend/admin workbook formatting and protections.

### Validation

- Run the relevant formatting/protection action.
- Confirm frontend core data ranges remain protected.
- Confirm every explicit backend/admin workbook editor can edit protected frontend ranges, while non-admin access remains limited to its Leadership/Attendance scope.
- Confirm dropdowns point to Data Legend ranges.
- Confirm any intentionally manual formatting limitations are documented in the runbook.

## Maintaining This Catalog

When a feature changes, update only the sections that help an operator use, validate, or troubleshoot the system. Avoid copying implementation details that are already clearer in code or internal docs.

### Navigation and getting started on the SHAMROCK site

In **Leadership**, select a person in the organization chart or **Job roster** to open their contact card. The contact card spells out cadet ranks and shows the AS year when recorded. Office symbols appear in both Leadership views and in contact cards.

In **Events**, **Add event** uses the semester you’re viewing. If you’re viewing **All semesters**, it starts with the current semester. Check the semester above the event name. Choose which Flights can report attendance, then choose the cadets you expect to attend.

In **Semester planning**, adding an individual exception starts with the cadet’s current AS year and status. Check both before you continue. Assign their Flight for the new semester separately. The review shows the Flight names for that semester.

In **Events**, open **Edit event** and expand **Attendance roster & schedule details**. Expected cadets lists the active Directory roster. Select a Flight, AS year, graduation class, GMC, or POC to add its members. Select a fully checked group again to remove its members. Individual checkboxes allow exceptions. Editing an event preserves previously recorded eligibility for cadets who have since left the roster.

After profile registration, the personal workspace opens to **My attendance**. The first menu section, **My records**, keeps attendance, excusals, and profile together. **Attendance operations** contains Submit attendance and any authorized Flight or Squadron work. **Wing resources** leads to Wing overview, Cadet directory, Leadership, and Signature Block. An unbookmarked visit to the administrator workspace opens **Wing overview**. The SHAMROCK logo returns to the home page for the current workspace. Old administrator Signature Block bookmarks open the administrator workspace home page.

Before signing in or creating a profile, expand **Help with your account** for help with a school email, an invitation, password recovery, an existing profile or a pending Flight assignment.

Open **Getting started** near the bottom of the sidebar. On a phone, open **Menu** first. The first time you open your cadet workspace, you can go straight to **Request an excusal** or **Submit attendance**. **All guides** lets you search by task or see guides for the current page. **Dismiss** closes the welcome prompt for your account.

| What you need to do | Where to start |
| --- | --- |
| Miss an event or check a decision | **Request an excusal** covers the event, code, reason and confirmation. **Check an excusal request** explains the status and how to follow up. |
| Submit attendance | **Submit attendance** covers finding an event, checking off cadets who are present and confirming your report. Anyone can read it, including someone covering for another cadet. |
| Resolve a missing mark | **Check my attendance** explains the codes and percentages. **Request an attendance correction** covers an incorrect mark and how to follow up. |
| Look after your information | Personal guides cover your account, profile, feedback, Wing overview, contacts and signature block. |
| Carry out assigned work | Guides appear for the Flight, Squadron, LLAB, evaluation and Wing actions available to your account. Looking up a request and deciding it have separate guides. |

If you’re waiting for a Flight assignment, you can read the guides now. Contact your chain of command if you need an excusal before you’re assigned. Check the current OPLAN and your Flight’s instructions for deadlines.

Use **Hide guide** for more room. On a phone, the guide also moves out of the way when you search the attendance roster, add another event to an excusal or start typing your reason. Choose **Resume guide** to pick up where you left off. Opening an editor pauses the guide until you close it. **Next** and **Close guide** only control the guide. Use **Submit** on the form to send your work. Return to **Getting started** to resume or replay a guide on any device.

**Request an excusal** by 1700 on Sunday for the following week. Choose the kind of event and open the same list again for the training week. Use **+** to include another event with the same reason and code. Submit separate requests if either differs. After you submit, the form clears and SHAMROCK confirms the request. Check **My excusals** for each event. **Submitted** means your Squadron Commander still needs to decide. If you’re past the deadline or can’t find the event, contact your Flight Commander.

On a phone, open **Menu** to switch pages. **Sign out** stays at the bottom while you scroll.
The **Cadet directory** and **Attendance records** start at 100% zoom. Swipe across the table to see more columns. To change the size, open **Filters** and choose **Table zoom**. SHAMROCK remembers the size for each table on this device.

When you correct attendance in **Attendance records**, tap each mark you want to change. Tap it again to remove it from the list. You can add another mark without losing the code or reason you entered. Check the cadet’s name and event before you apply the change.

If you’re reviewing a cadet’s correction request, check their name, Flight, event and requested mark. Compare it with the current mark when available. Choose **Approve correction** or **Deny request**, then confirm that decision for the cadet shown.

On phones, the **Excusal queue** keeps each cadet, event date, code, reason, submission time and decision status together. **My excusals** shows the cadet's request and any decision reason in the same entry.

Save and clipboard confirmations in the web panel appear briefly at the bottom right on desktop and at the bottom center on phones. Select **Dismiss notification** to close one immediately.

Every active cadet can open **Leadership**, search the Wing organization chart and select a person to see their contact information. On **Cadet directory**, members can filter the active Directory by squadron, flight, AS year, status, or a displayed field such as AFSC. Select a column heading to sort it and select it again to reverse the order. **Columns** saves the member’s visible fields separately from administrator preferences. In **My profile**, the photo link is beside the portrait and the CIP and officer classification references are beside their respective fields.

Every active cadet can open **Wing overview**. It opens with the active roster, GMC, POC, crosstown and far crosstown counts. Crosstowns includes Saint Mary’s, Holy Cross, Trine and Valparaiso. Far crosstowns counts Trine and Valparaiso within that total. On narrower workspaces, the attendance, birthday and chart cards stack in one column. Wing attendance shows Overall and LLAB attendance with the percentage-point change from the previous semester when available. Wing birthdays lists cadets celebrating this week, or the next birthdays when the week is quiet. Each entry shows the cadet’s surname followed by the month and day in parentheses. Underlined dates have birthdays in the selected flight. Select anywhere on a numbered week row to see its full Sunday–Saturday list, including days across a month boundary. The week containing January 1 is calendar week 1. Use the reset beside the month arrows to return to the default agenda with your flight filter.

Administrators with all five explicit Wing operations grants can decide an excusal in the website's **Excusal queue**. SHAMROCK rechecks that access when saving and retrieving the decision. Google Sheet decision access remains separately scoped.

The **Excusal queue** opens to requests awaiting a decision, oldest submission first. Under **Sort by**, you can also choose **Newest request**, **Earliest event**, or **Latest event**. On small screens, squadron commanders can select **Approve**, **Deny**, **Withdraw**, or **Supersede** directly on an eligible request, then confirm. On wide screens, **More** contains Withdraw and Supersede. Selecting a request row opens its full reason and any previous decision note. The confirmation shows the cadet, Flight, event date, attendance code, submission time and full reason. If the last request matching a decision leaves the list, choose **All decisions** to see it again. A decision note is optional. Web timestamps include the year and use 24-hour time. The cadet name uses the flight color and the second column shows the requested code. The queue displays the full request reason and, when available, the submission time beside its status.

In **My profile**, cadets manage contact information, academics and career details, and their Directory photo. Fields stack in one column when the form narrows. Type part of a residence, university, home state, CIP broad area, or AFSC and choose a Directory Form option. Enter a CIP code as 00.0000. Phone fields accept ten-digit domestic numbers or international numbers starting with +. A saved Google Drive photo displays when the browser can access it. Cadets can open the original HTTPS photo link, replace it, or clear it and save. The arrow in the preview header opens the original. Photo previews use the existing file permissions.

On **My Flight**, select a current flight member’s name in Flight attendance or Flagged attendance to open their contact card. Email and phone links use the cadet’s Directory contact information. Flight Commanders and deputies can select a colored attendance cell to correct or clear its mark for a current member of their Flight on the event roster. Enter a reason and save. The Flight roll refreshes with the saved mark, and D1 keeps an audit record.

**Leadership** opens the Cadet Wing organization chart. The Detachment Commander supervises the Operations Officer, who supervises the Cadet Wing Commander. Cadre offices use their recorded supervisor. Each flight shows its commander, deputy, flight appointments and a roster of cadets without an appointment. Select an office or flight title to focus on its reporting chain. The full Wing and focused branches use the same reporting layout. On wide screens, direct reports can extend into the space below neighboring offices whose branches end earlier. Each horizontal line joins the offices or reporting columns that share one parent. On smaller laptops, search, **Job roster**, the branch selector and available editing actions share a row below the title. In narrow layouts the branch selector moves below search. Reporting lines run beside the stacked office cards. Selecting a branch brings its direct reports into view. Select a report title to continue down the chain. A focused flight also opens its cadet roster. Use **Back** to move up one level or choose **Entire Wing** to reset the chart. Select a person’s name to open their contact card. For cadets, the chart reads names, ranks, appointments, contact email and personal phone from the Directory. Leadership supplies office-specific details and maintains standalone cadre contacts. Authorized editors can manage the contact from that panel.

**My Flight** opens to the Flight’s eligible roster for the current scheduled event, with each cadet’s effective attendance code. Overlapping events show the most recently started session. Between events the roster advances to the next scheduled event. Select the event name to inspect another scheduled event for the Flight. Choose **Follow current event** to resume automatic selection. Reload the page for fresh marks. Open attendance flags appear below the roster. Flight Commanders and Deputy Flight Commanders can approve or deny attendance corrections for their assigned Flight. The cadet must belong to the Flight both now and on the event roster. Squadron Commanders can also review requests in their own Squadron.

**My attendance** lists one event per row with Overall and LLAB percentages above it. Select an attendance mark (including an unmarked event), choose the requested code, and enter a reason. Flight Commanders can review eligible requests in **My Flight**. Squadron Commanders can review them in **Attendance corrections**. Approval checks the recorded versions and queues a spreadsheet refresh. Earlier free-text flags remain available for Flight review. **My excusals** shows previous requests above the submission form. Open the event dropdown and pick a type. The dropdown closes. Reopen the same field to select an event of that type or switch to another type. The plus beside the first event adds another event. The × removes an added event.

Every active cadet can open **Cadet directory** for a read-only wing directory with rank, name, AS year, flight, squadron, role, university, email, phone number, Directory photo, graduation year, CIP broad area and code, AFSC and active roster status. Search or filter by flight. In Cadet directory and current or historical Attendance records, **Table zoom** adjusts the table independently of the controls. On phones it starts at 50% and is available in **Filters**. The browser remembers the setting separately for those pages.

In **Submit attendance**, choose the event and training week. Search by first or last name and only check off cadets who are present. If a cadet is absent or excused, do not mark them as present. Searching keeps your earlier checkmarks. Leave everyone else unchecked to keep their attendance as recorded.

- For LLAB and other events, start with your Flight.
- For Mando PT at Trine or Valparaiso, use your school’s roster across Flights. Other schools use their Flight’s roster for Mando PT.
- For Secondary PT, check everyone present regardless of Flight.

If you can’t find someone, use **All cadets** on a phone or **Show all cadets** on a computer. Check the Flight under their name. You can only check off cadets on the event roster. If someone is missing, tell your Flight Commander. To return to the original list, choose **My Flight**, **My school** or **Roster** on a phone, or **Return to event roster** on a computer. If you checked off anyone outside the original list, stay on **All cadets** to include them.

To finish later, use **Save draft** on a phone or **Save for later** on a computer. Look for **Draft saved**. You can keep one draft in that browser on that device. Return to **Submit attendance** to resume. The draft keeps your list and marks. Review any roster changes before sending. View as keeps a separate draft for that session.

Clear the search. Choose the number beside the roster heading to review everyone you marked present, including cadets in other Flights. Use **Submit** on a phone or **Submit attendance** on a computer. Check the event and count in the confirmation. A successful submission clears the draft for that event.

In **View as**, a full Wing administrator can act in an active cadet workspace and submit authorized attendance, excusal and directory edits. Receipts identify the effective account and reference the administrator’s audited entry. A unique active Directory assignment supports delegated edits before the cadet’s first sign-in. The administrator’s action does not verify ownership of the cadet’s Google account. Cadets using a personal address can add their school address under **My profile → Contact email** and ask a Directory administrator to update their sign-in. The normal write pause applies.

In the Wing administrator workspace, open **Cadets** and check **SHAMROCK sign-in**
in the cadet’s editor. Change only **Email** to the cadet’s school address and
apply the reviewed change. A single verified cadet-only account can be retired
when managed Google sharing stays the same. The cadet verifies the new school
address at sign-in to reconnect to the same profile. For multiple bindings,
privileged accounts, or managed Google sharing changes, a permission manager
reviews the change through the protected **Directory** workflow.

On Attendance records, hover or focus a mark to highlight the cadet and event. Click to select one cell, Shift-click for a rectangle, and Command-click (Mac) or Ctrl-click to toggle individual cells. Shift with an arrow key extends the range. Escape clears it. Use the single-cell action or double-click to open an authorized correction or personal review. Multi-cell selection is local to the page.

When you revisit a website tab in the same session, SHAMROCK can show its recent records immediately while checking for updates. Tabs without a recent copy show layout placeholders while their records load. Mail also keeps its current search and results as you switch tabs.

The web app’s Flight filters list Alpha, Bravo, Charlie, Delta, Echo, Foxtrot, and Abroad in that order when available. Any other Flight labels follow in alphabetical order.

On phones, search, filters, and page actions share one row. On **Events**, the sliders open the semester, type, and sort controls, the calendar opens **Change schedule**, and the plus adds an event. On **Cadet directory**, the columns icon opens the column picker and the plus adds a cadet.

In the leadership workspace, **Attendance records → Semester** shows the current matrix and the archived semesters available to your account. Past semesters open as read-only reports. Existing History bookmarks open this same workspace. On phones, **Filters** opens the flight, AS year, and sort controls. The list icon beside the Cadet heading opens the attendance code key in both current and archived matrices.

Selecting eligible attendance cells opens the correction panel. The panel follows the selection until it is closed. Shift selects a range and Command or Ctrl toggles individual cells. Cadets can send several events for Flight review with one code and reason. Authorized leadership can review and apply corrections to several eligible cells together. Each correction retains its own receipt.

On **Cadet directory**, choose **Squadron** to filter the roster and its Flight choices, or **Entire wing** to see all accessible cadets. The Excusal queue also offers a Squadron filter when requests from multiple squadrons are visible. Cadet combines the portrait, name and rank. Under **Columns**, you can hide Cadet and choose individual fields such as Last name and AFSC. To filter by roster status, choose **Status** in **Columns → Filter column**. **Copy table** pastes the selected columns into a spreadsheet. **Download CSV** exports the same headers and rows in the current filter and sort order. The browser remembers your column choices. Select a column heading to sort by it and select it again to reverse the order. **Sort by → Default** restores AS seniority followed by last and first name.

Squadron and university labels have distinct colors. Residence colors identify men’s halls, women’s halls, and other housing. Select a Directory portrait to see the whole photo at its original proportions. **Open original photo** is available inside the preview. Cadets waiting for a Flight keep their portraits. Initials appear when a photo is missing.

The maintainer Assistant chooses its context from the question. Ask about Wing performance for a semester comparison, describe a bug for a source-backed proposal, or request a redesign for a plan and tests.

On **Assistant**, type a question in the centered message box. During a conversation, the message box stays below the scrolling replies. Enter sends and Shift+Enter inserts a new line. Replies support headings, lists, tables and code blocks.

In Assistant, select **New chat** to start a separate conversation or open **Recent chats** in the page header to revisit one. The hosted panel retains completed exchanges for 90 days for the authorized account. Conversations from before history was enabled are unavailable.

The Cadet directory initially shows the combined Cadet column and all Directory details. **Columns** remembers your selection, including separate last name, first name, and rank when needed for export.
With editing access, click a cell to open that cadet’s profile at the corresponding field. Squadron opens the Flight selector, which determines the squadron. The pencil opens the profile from the top, and photo buttons open a preview.

### Approve a request in Assistant

Full Wing administrators can open **Assistant** below **Overview** in their own administrator workspace. A Wing read grant alone does not qualify. Exit **View as** before using Assistant. Each administrator has private chat history and uses the shared spending allowance.

1. Ask a question. For example, “Who has admin access right now?”, “Retrieve the cadet record for [full name]”, “Who is in Alpha Flight?” or “Show names and school emails for Alpha Flight.” Messages are saved for 90 days and may be sent to OpenAI to interpret your request. Avoid unnecessary personal details.
2. Check the source, scope, fields and what OpenAI will receive. **Deny** stops the request. **Allow once** runs it under your current permissions. Requests expire after 15 minutes and work only in the original session and conversation.
3. Review the results. Individual record tables stay in the panel. For small tables you can select **Ask about these results**, enter a question, and select **Send to OpenAI once** to share all displayed rows for analysis. Narrow large results first. Approved report tools may send counts, filter choices or account status as described before you allow them.
4. Opening saved chat history does not reload records or analysis. **Ask again** puts the original question in the composer for a fresh review. The earlier approval cannot be reused.

The administrator list counts active accounts with full Wing administrator access and marks permission managers. Accounts without a reliable display name show **Name unavailable**. The panel lists workbook owners and editors separately with the time of the last verified Drive check when available. The workbook snapshot may be older than current panel access.

Ask for a count, breakdown or list of active cadets by AS year, Flight, Squadron, school, class year, academic field or desired AFSC. Narrow those matches in a follow-up while the conversation is open. Birthday lists show month and day. Individual lookups can also retrieve Directory fields, active Leadership contacts, current attendance, excusals and events. Reports can compare Wing attendance across semesters.

### Review a change to records

Ask to update one cadet profile field, Leadership office phone or location, event location or notes, attendance mark or excusal decision. Identify the person by full name and the event by exact name when applicable. Include a reason for corrections and decisions. **Allow once** lets the Assistant locate the target and prepare a proposal. Check the person or event, old and new values and reason before choosing **Apply change** or **Cancel**. An ambiguous match requires a more specific request. Bulk edits and unsupported fields remain in the regular panel workflows.

For “Cancel [exact event name]”, check the current semester event and select **Approve cancellation**. For a Wing administrator grant, a permission manager reviews the exact active Directory match and school account before selecting **Approve Wing access** within 15 minutes. The grant includes Assistant and View as. Permission management, workbook sharing and website release approval remain separate.

In the Assistant, the sidebar button beside the title opens recent conversations. Conversations are grouped by date, with two lines available for longer titles. Search across all dates or select **New chat** at the top. Closing the drawer returns to the same conversation.

### Request a website change

Open **Assistant** in your own Wing administrator view. Describe the page, what happens now and what you want instead. For example, “Add a Flight filter to the Overview attendance chart and test the empty result.” Use fictional examples and leave personal details out of the request. Ask for suggestions first if you want to compare options.

1. The configured owner sees **Auto-deploy** on the production site. When checked, a direct implementation request authorizes SHAMROCK to publish the resulting code publicly to GitHub and update production after checks pass. Turn it off before sending to review first. Other administrators receive drafts.
2. Expand **Review files** to see the proposed edits. SHAMROCK can update pages, server reports and application logic together. Request Google adapter layout changes separately. Updating an adapter changes the software used during normal refreshes. It does not run a bulk refresh or modify records during deployment.
3. Reopen the conversation to follow tests, branch publication and deployment. **View GitHub changes** opens the commit. In review mode, inspect every file for correctness and privacy before choosing **Publish review branch**, then confirm **Update production website** separately. Staging uses **Update staging**.
4. **Cancel queued work** stops a pending release, including while repository checks run. An installation already underway may finish. If checks fail, choose **Revise change** and send a follow-up. Prior edits and the last reported check are available for seven days on the same revision. If the site has changed, request a fresh proposal.
5. After publication, open the affected page and repeat the original task. Report any unexpected behavior to the maintainer for [recovery](../runbooks/OPERATOR_RUNBOOK.md#website-changes-from-assistant).

Cadet view uses your own duties, including while you wait for a Flight. Choose
**View as administrator** at the bottom of the sidebar or phone menu to use
your Wing permissions. **Exit view** returns you to **My attendance**. Opening
a Wing URL on its own does not switch on administrator privileges.

**View as** opens the selected cadet’s workspace. Actions there use that
person’s permissions and are recorded under the administrator’s visit.
**Exit view** returns you to your account. Account credentials, personal drafts
and Google Drive sign-in stay separate.

Cadets can update their first and last names, AS year, rank, and university under **My profile**. Select **Save changes** to update the Directory.
Cadets may also select a non-command position in their assigned Flight. A Directory manager handles command or combined roles. Contact email is shared in the cadet Directory. Clearing it restores the school address. Google sign-in, permission grants, and official notifications use the school address.

### Web Leadership and semester planning

In **Cadet directory**, full administrators can choose **Roster** to switch
between **Current cadets**, **All cadets**, **Inactive**, **Dropped** and
**Commissioned**. On smaller screens open **Filters** first. To correct a
drop, open the existing profile, check the Flight and Flight Path status,
and review the change before saving. This preserves the original record.

In **Leadership**, select someone’s name to see the office symbol for that
duty title. **Job roster** shows duty titles, office symbols, and current
occupants, including vacant positions. The chart groups matching deputies
with their offices and distributes reporting lines by branch size. Cadets
awaiting a Flight without a duty title appear in the Directory.

Wing administrators can open **Edit organization** and select a position on
the chart. **Positions** lists editable appointments and their supervisors.
Search by name, duty title or office symbol, or choose **Vacant**.
Use **Add direct report** to place a new job under the selected office.
To move a custom job, select **Change** beside **Reports to**.

Select **Assign cadet** or **Replace** and search by name, AS year or Flight.
Use the trash button to clear an assignment. **Apply changes** previews the
result. **Undo** reverses the last edit or import. **Review assignments**
shows the old and new Directory duty titles. **Save assignments** saves both
sides of a replacement together. Roles that affect access require permission
manager review and Google verification. Editing an office symbol or reporting
line alone uses **Save organization** and leaves Directory roles unchanged.

**Semester planning** opens on the active semester. The Squadron lists show
published Flight commanders, deputies, sizes and AS years. Choose a Flight
to go to its roster, or select the unassigned count. When there are saved
moves, switch between **Published** and **Draft** to compare the totals.
Choose **Resume shared draft** to continue editing.

Choose **Next semester** for the OPLAN, training schedule, AS year progression,
future Flight setup and activation. Full SHAMROCK administrators
can review, prepare and cancel plans. Their administrator grants follow their
active accounts across semesters, independent of Flight and duty title.
An inactive, dropped or commissioned school account still loses access.

In **Training schedule**, choose the Sunday of the first training week.
Set **First training week** to the number printed on the schedule and
**Training weeks** to the count. Spring continues from the last numbered
Fall week by default. Fall starts at TW-1. For example, starting at 17
for 16 weeks creates TW-17 to TW-32. Save the draft to share this choice.

**Review semester plan** opens a searchable comparison. Check **Changes**,
**Unassigned** and **All** before choosing **Prepare semester**. Flight names
include planned renames. **Back** returns to the editable plan. Activation
requires a verified archive and separate approval. A rejected preparation
requires a new review. An interrupted preparation can resume in System tools.

The prepared semester shows the frozen schedule. To revise it, check
the saved draft, choose **Review cancellation** and **Cancel preparation**.
Choose **Resume draft**, review imported assignments, choose **Add assignments
to plan** and check the schedule before preparing again. Cancellation keeps
the draft and current semester.

Once the OPLAN is approved, a full administrator can choose **Start** on
the prepared semester and confirm **Back up and activate** before the first
Sunday. SHAMROCK verifies a private backup, switches the roster and Wing
chart, closes the old semester's attendance and updates Google access,
Forms and workbooks. Training stays on the planned dates. Flights can
start empty. Signing out does not interrupt a confirmed switch.

**System tools** flags stopped semester and Flight updates even when the
Google queues are clear. If the previous semester is still active and the
plan shows **Backup verified**, choose **Start** again and confirm
**Activate semester**. If SHAMROCK is already updating Forms and workbooks,
leave it running.

Open **Flight assignments** beside **Leadership** in the sidebar or phone menu.
Administrators can also select a Flight in **Semester planning** to open the
same page at that roster. Use **Save shared draft** before leaving to keep
your edits. In **View as**,
the shortcut appears only for a selected cadet with a qualifying command
appointment. You can save and publish the same Flight changes they can.
Select a Flight in the top row to jump to its roster. The row also accepts
cadets dropped from anywhere on the board. On a phone, hold a cadet before
moving them. **Undo** reverses the most recent change.
The Wing commander, Wing deputy, Operations Group commander and Operations
Group deputy have the same Flight planning and publishing rights as full
administrators, even without a Flight themselves. Use **Save shared draft**
to collaborate. **Review changes** shows each move before **Publish Flight
assignments**. Assign cadets before LLAB where possible. A later swap updates
future managed rosters without rewriting earlier LLABs. Only administrators
can start a semester. Edit command appointments on Leadership.

In **Next semester**, Wing administrators can start with **Save draft**
or choose **Save shared draft** during assignment review, even with unfinished
matches. Return to **Resume draft** or go straight to **Plan Flights and
Squadrons**. All Wing administrators with organization edit access share one
draft for the upcoming semester. Saving does not prepare or activate it.

If another admin saved first, your edits stay on screen. Check them before
choosing **Load latest** and reapply your changes to the newer draft.
Only saved edits are available to other admins.

To import files, open **Import OPLAN and assignments**. Download the
OPLAN from Google Docs as Microsoft Word (.docx) and choose it alongside the
Flight assignments (.xlsx, .csv or .tsv). Use Name and Flight columns or one
column per Flight. You can also import either file alone. Choose **Match
columns** to adjust how the spreadsheet headings map to Directory fields.

**Preview assignments** combines the Cadet Wing Positions tables, reporting
lines from duty descriptions and, when selected, the diagrams. Reading diagrams
sends the displayed chart images, including names and ranks, to OpenAI. You
can turn this off when the OPLAN has a positions table. A shared draft
includes the extracted appointments, source notes and mapped spreadsheet
fields. The uploaded files and diagrams stay out of the draft.

The importer recognizes both **Operations Group Evaluator** and
**Operations Group Evaluations**. The chief uses **225 OG/OGV** and the
deputy uses **225 OG/OGVD**. If the positions table repeats the chief’s
symbol for the deputy, check the correction in the preview.

Deputies appear under their own principal. Leave diagram reading on to
catch deputy symbols printed only in the chart. For example, a Flight
Commander and deputy may share **Blue Sq/DOA** in the table, while the
diagram gives the deputy **Blue Sq/DOAD**. The preview shows the more
specific symbol and keeps the original in a source note. If both sources
share a Flight symbol, the two positions remain separate.

Flight officers appear under their Flight Commander, including when the
command seat is vacant. Open the position to see any instructions to
report to a staff section for that duty. Existing drafts keep their saved
titles and reporting lines. A fresh OPLAN import uses the updated rules.

Select any position in the **Leadership** preview or job roster to correct
it. Highlights show issues and source notes. Check the suggested match,
search the Directory or leave the position vacant. **Review** shows
corrections and previous duty titles together. Open **Wing diagram** or
**Flight diagram** to zoom in on an uploaded chart. Select **Flight roster**
in Leadership to see everyone in that Flight.

Open **Flights** in the preview or start with **Plan Flights and Squadrons**
without uploading a file. New semesters start with no previous Flight
assignments. Flight duties in the OPLAN, spreadsheet placements and individual
exceptions can supply new ones. Use **Edit Flights and Squadrons** to change
semester display names or exclude a Flight. Flights run from Alpha through
Foxtrot. The colors and AS year order match the Directory. Filter by year
or switch to **Last name** to scan the whole roster alphabetically.
Scroll the board to see each complete list. On phones, Squadron shortcuts
appear above long unassigned and excluded lists.

Drag a cadet onto a Flight or select the cadet to move, swap or exclude
them. On a touchscreen, swipe to scroll, tap for options or hold a cadet
until their name lifts. Slide to the highlighted destination and release.
While dragging, move toward the top or bottom of the board to scroll.
The closer you get to the edge, the faster it scrolls. Move back
toward the center to stop. Use **Commander** or **Deputy** to fill a
vacancy by name or by dragging. Removing a duty leaves the cadet in that
Flight. Correct locked appointments in the OPLAN or individual exceptions.

**Excluded** separates inactive, dropped, commissioning and abroad cadets
from the unassigned pool. Choose **Abroad**, **Inactive** or **Other** to
leave a cadet without a Flight for this semester. These choices preserve
Directory status. Restore a manual exclusion from **Excluded**.
**Balance unassigned** fills the smallest Flights first and leaves existing
placements intact. When everyone is placed, select a Flight in the size
comparison to jump to its roster. **Undo** reverses the latest change.

Check the unassigned list before choosing **Add assignments to plan**.
Active cadets awaiting a Flight can use Wing overview, Cadet directory,
Leadership, My profile and Signature Block. My attendance shows the
assignment status. Attendance and excusals require a Flight. Assignments take effect
at semester activation. See the
[web organization workflow](../runbooks/D1_ORGANIZATIONAL_CATALOG.md#web-leadership-and-semester-planning)
for catalog changes, file formats and Google permission review.

### Signature Block

In the cadet workspace, open **Signature Block** to copy a cadet email, staff summary sheet, memorandum,
or memorandum-for-record signature. The page also provides the memorandum FROM
block and the Air Force Papers identification line. First and last names come
from your cadet profile when available. SHAMROCK automatically saves the optional
middle name or initial to your signed-in account and fills it in on future
visits. Clear the field to remove it. Other edits on this page are temporary.
Type phone digits and SHAMROCK adds punctuation. Air Force Papers use your
initials and today’s date in the Detachment’s time zone. Enter the full
ten-digit number when using DSN.

A **duty title** is the name of your job. An **office symbol** is its
organizational code. If your job has no listed symbol, use your Flight’s
symbol. Leave the duty title blank when you have no assigned position.

Both memorandum signatures start with `//SIGNED//`. The memorandum signature
uses your uppercase name, cadet rank, and AFROTC, followed by your duty title
when assigned. The memorandum-for-record signature uses your uppercase name
and office symbol.
