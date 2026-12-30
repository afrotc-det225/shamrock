# SHAMROCK System Specification (Internal)

D1 became authoritative on December 2, 2026. Production web and Google edits pass through the Worker. The original Backend workbook retains Form responses and historical evidence. The specification below describes the legacy system retained for recovery. Production authority, publication and recovery are documented in the [D1 runbook](../runbooks/D1_PRODUCTION_CUTOVER.md).

- Audience: developers and AI agents working in this repository.
- Scope: system-wide invariants and architecture rules that all features must follow.
- Non-goal: this is not an implementation guide and should not contain code.

If a feature document conflicts with this spec, this spec wins.

Flight and Squadron correction reviews show the effective mark for eligible pending requests only. The read uses the same attendance rules as My Flight and rechecks the reviewer’s assignment. The confirmation identifies one request and changes no grants. On single attendance corrections, the website keeps the selected cadet and event label for review without adding personal details to the command. Semester planning shows the semester’s Flight name while retaining the permanent duty title for permission checks.

Personal guides remain readable regardless of assignment. Only the current workspace’s capabilities can expose additional tasks. Help uses existing access checks and cannot grant authority or submit records. Feedback guide discovery returns only task availability flags. Account progress stores welcome state and bounded task bookmarks independently of cadet records. View as must never update another person’s guide progress. Attendance and excusal confirmations follow successful submission, independent of guide progress. A saved draft never counts as submitted. An accepted excusal request is still pending a decision, even if the list cannot refresh immediately.

The production System tools monitor reads bounded queue and notification aggregates under current Wing administrator authority. The production workbook publisher reports a timestamp, outcome and allowlisted failure category through its signed bridge. The installation’s private control store retains the newest report, the most recent confirmed publication and the latest reported failure. A monitoring delivery failure preserves the underlying publication result. Optional Cloudflare analytics supplies aggregate daily reads and writes for one configured D1 database. Operators use their personal web change history to confirm a save and the Google publication evidence to confirm its downstream delivery.

The System tools Cloudflare comparison uses published Workers Free and Paid limits independently of account analytics. It requires no subscription lookup or billing credentials. A single database’s usage cannot establish remaining account capacity.

The [shared semester draft](../runbooks/D1_TRANSITIONS.md#shared-draft-storage)
is editable working data in the private panel control store. Only Wing
administrators with full access and organization edit permission may read
or change it. Saves compare revisions and never prepare or activate a term.
Reopened imports require fresh review. D1 remains authoritative for operational
records and reviewed transitions.

Full explicit Wing administrator grants persist independently of term,
Flight and duty title. Active administrators can prepare, inspect and cancel
semester plans. A separate, explicit confirmation by a full administrator
queues the exact reviewed semester for automatic private backup, readback,
verified access changes and activation. Existing signed transition commands
retain their separate authority checks. The authenticated school mailbox
and current operational Directory appointments of Wing and Operations Group
commanders and deputies authorize only active Flight planning and publication,
including before Flight membership. Full administrators also have this capability.
The publisher rechecks authority and roster versions at commit. No grant
is inferred from a draft, client or self-service field. The current board
keeps command seats and exclusions fixed. Flight moves and versioned future
event roster changes commit together with audit, Google policy and refresh
jobs. Started events retain their original roster versions.

A Leadership assignment updates only reviewed Directory duty titles and the
versioned Wing chart in one audited transaction. The transaction rechecks
roster versions and enforces the access policy and native verification when
required. Metadata-only edits leave the Directory untouched.

Web semester plans can include a versioned Wing organization. Preparation and
activation require current Wing edit authority and the reviewed chart version.
Activation records the new chart revision and Directory changes atomically
after archive verification. An imported cadet staff chart preserves cadre
offices and the operational Squadron and Flight catalog. Semester display
names and excluded Flights belong to the reviewed term. Active cadets may
have a null Flight through explicit semester review. The planner clears old
Flight placements and Flight command duties by default. Board assignments
use the same catalog IDs and command titles as Leadership. Semester-only
cadet exclusions leave Flight Path status unchanged and are excluded from
automatic balancing. Unassigned cadets remain in the Directory and
are excluded from event membership and attendance choices. Existing Flight
access requirements still apply. Uploads and AI output
are draft evidence only. See [semester import](../runbooks/D1_ORGANIZATIONAL_CATALOG.md#import-a-semester).

### Shared AI budget

All Decisions and Responses calls use one private Durable Object ledger
per installation. This includes the router, fallback, tool planning and
analysis, reports, coding rounds, OPLAN images and feedback photos.
Production permits $20 per rolling 32 days and staging permits $10.
The separate 96-turn rolling day limit counts a routed conversation turn
once, including its approved continuation. Each coding round, standalone
analysis and scan starts a new turn. Local-only actions use neither limit.

The Worker sets the operation, model, request bounds and unique receipt.
Before each call, the store atomically checks settled costs plus outstanding
holds. It records timestamps, operation categories, random request and
turn identifiers, metering state and amounts in integer billionths of a
dollar. Daily partitions are pruned on use with exact rolling timestamps.
No prompts, photos, user identities or generated content enter the ledger.
A verified usage report settles its own receipt once, even when later output
validation fails. Count reasoning within output and cache hits and writes
within input. A definite pre-inference rejection settles at zero. Missing
or inconsistent usage, transport errors and failed settlements retain the
hold. The meter measures SHAMROCK model usage at standard rates before
credits. It does not track other clients sharing an OpenAI project.

The existing Wing administrator System tools usage route reads a
transactional snapshot of this same window without pruning or reserving.
It rechecks current authority after the read and excludes View as. The
response includes only aggregate amounts, limits, daily turn count and
per-feature call counts, spending and holds. The server chooses the
feature label. Earlier undifferentiated calls and the opening balance
remain separate. Failed reads must not display a zero balance.

### Hosted Assistant record access

The hosted Assistant uses the signed-in account's full Wing access and existing Assistant gate. View as is excluded. Chat routing can propose a tool using text and a fixed field catalog. The server validates each plan and supplies the review text. Record access requires an explicit decision on POST /api/chat/tool. The private control store retains up to 16 pending request digests per account, bound to the session, chat and exact plan. Requests expire in 15 minutes. Approval and denial both consume a request atomically. A new lookup rechecks current access. An approval cannot expand a role or execute arbitrary code.

The admin lookup uses the full Wing administrator capability, including qualifying permission managers. A Wing read grant alone is insufficient. Linked Directory or person names take precedence. An unlinked account can resolve through its verified email to a unique Directory profile or active Leadership contact. Missing names are never guessed from identifiers. Drive access comes from a separately timestamped snapshot.

Approved table results use allowlisted columns and filters from authorized panel views. Individual record searches return up to 100 rows with a total count. Stored conversations keep the question and request label. They omit tickets, returned rows, matched IDs and optional model analysis. Report tools disclose the aggregate, filter or account context before dispatch. Optional table analysis requires a separate approval bound to the exact displayed data. It has no write or tool capability. A single-record edit creates a versioned panel proposal and requires a separate apply. Existing command authorization, audit and receipt rules still apply.

### Hosted Assistant software changes

The release catalog contains committed regular files selected by `apps/admin/hosted/maintenance.mjs`. The model searches bounded excerpts and submits literal replacements against original bytes. It can propose client modules, backend helpers and regression tests. Existing tests, credentials, authentication entry points, schema migrations, publishing controls and workflows stay outside the writable catalog. The model receives no shell or publisher credentials.

Production checks require a verified maintainer in their own full Wing view. The control store binds edits, base revision, chat, owner and delivery mode. Automatic publication requires a direct implementation request with Auto-deploy selected and an eligible patch that passes privacy checks. Review mode requires distinct branch and deployment approvals. Staging and production GitHub identities have separate queues. A successful primary run creates a public branch in SHAMROCK from the tested base. The publisher independently verifies its parent, changed paths, modes, contents, target and active revision before switching traffic. The new Worker must acknowledge the exact proposed revision. The primary workflow records a tag and GitHub release after that receipt.

A native presentation change uses a separate Google claim first. The custodian checks the dedicated project's owner, sharing and file hashes, updates only the compiled production adapter and verifies the resulting project. The website publisher then advances the source catalog. Google and Worker releases are separate operations. A later website failure does not revert an already confirmed Google installation. The timer sees queue flags only. Neither a wake signal nor a publisher credential can create or approve a proposal.

## 1. System Summary

SHAMROCK is an Apps Script system (TypeScript, V8 runtime) that provisions and operates a multi-workbook HR/accountability solution.

- Primary surfaces:
  - A Frontend Google Sheet workbook used by end users.
  - A Backend Google Sheet workbook used as the source of truth.
  - Google Forms (Directory, Attendance, Excusals) used for controlled data entry.
- Interaction model:
  - End users do not edit tables directly; edits flow through forms and scripted operations.
  - Admins operate the system via custom menus and controlled backend edits.

The hosted web application resolves a verified school email to one existing
account across Google, Microsoft, email codes and passwords. Microsoft still
requires its signed tenant identity and domain-owner-verified email. Password
setup/recovery requires mailbox ownership or the current password; salted,
peppered scrypt credentials and verified alternate addresses stay in the private
SQLite authentication Durable Object's KV storage without changing its pinned SQL
schema. Session credential versions preserve password-reset revocation. Existing
school/Google sessions do not depend on operational D1 for identity lookup.

First access to an existing Directory profile completes the existing audited
self-enrollment behind the scenes when writes are enabled. It preserves the
profile and cannot grant staff authority. Different addresses require proof of
both mailboxes; contact email and name/birth-date matches are never authentication
evidence. Duplicate, revoked and unrelated identities fail closed, and View as
cannot change account credentials. See the [hosted account contract](../../apps/admin/hosted/README.md#password-accounts-alternate-emails-and-onboarding).

A dual account uses cadet authority by default. A CSRF-checked administrator
switch verifies Wing access, sets a session-bound HttpOnly cookie and issues
a matching tab identifier. Personal pages omit that identifier. Exit clears
the switch. Protected operations still check grants on every request.
Scoped attendance and excusal accounts retain their existing routes.
Flight planning checks command appointments independently of Wing grants.

## Training Objective records

The unified Worker checks the signed-in school identity against the active
principal, Directory profile, membership, generation and current semester.
A cadet reads their own current feedback. Flight Commanders
also read feedback for active members of their current Flight. Deputy access
to attendance does not grant this permission. Private OGV records require
reviewed term-specific person IDs or the chief or deputy appointment from
the current semester transition when the active Directory role still matches
the approved appointment and the cadet is included. OGV manages evaluation
groups, evaluators and objectives. LLAB Operations can read the objectives
and manage exercise duties. These planning permissions work before Flight
placement. Submissions and feedback recipients still require a Flight.
OGV and assigned active POC can submit. The separate
administrator route checks the signed-in principal's full Wing administrator
authority on each request and again in the database transaction. It supports
both OGV and planner management actions, with submission restricted to
administrators linked to an active cadet. View as uses the personal route,
binds reads and writes to the selected cadet and open audit entry, and records
the operator on delegated changes. Draft keys are scoped to that visit.
Selection changes and revoked grants invalidate the transaction.

The signed-in personal OGV board exposes **Demo** using the current OGV
grant, independent of Flight placement and submission rights. Administrator
and delegated views omit it. The demo shares the production workspace,
submission editor, plan validation and record components. A session uses
the authorized Directory and LLAB plans plus fictional examples. Practice
entries, corrections, changes to plans and drafts stay in page memory.
The demo has no live save handler, Drive destination or persistent draft keys.

Only **POST /api/feedback/demo/scan** leaves the demo for transcription.
It requires the current personal OGV identity, term, CSRF, enabled intake
and a bounded JPEG. It accepts known TO codes and refuses live commands.
The regular GPT-5.4 path uses the existing AI spending limit and requests
`store: false` for every scan, including the sample image. Names are
matched locally. No photo or comment goes to Drive or the feedback tables.
Closing the demo clears local state. Interrupted scans require a manual retry.

Each visible entry includes the current Directory name of the original
submitter, resolved from `feedback_submissions.actor_id`. A correction or
staffing change preserves that attribution. The name is available even
when the evaluator is outside the reader’s Flight. It grants no additional
roster access. Edit versions are available to OGV and full Wing administrators.
Only the personal OGV view returns original photo references.

Production uses versions 0023 through 0026 for shared migrations 0021 through 0024.
The earlier production retirement and CIP guards keep versions 0021 and 0022.
Shared migration 0021 adds versioned `feedback_plans`, `feedback_photos` metadata,
`feedback_submissions`, recipient-specific `feedback_entries` and prior values
in `feedback_corrections`. Migration 0022 adds a POC role map and confirmation
flag to each plan revision. Planners and OGV have separate term-bound grants.
Migration 0023 adds `evaluation_groups` to each plan revision. The array
holds labels and lists of cadet and evaluator person IDs. Existing plans
start empty. OGV and full Wing administrators manage the full group plan. The submission
view includes the signed-in evaluator’s group label and active cadet IDs
for that LLAB. It resolves names and Flights from the current roster.
Each participant may belong to one group per LLAB. A group evaluator must be active, POC and
free of another POC duty. A cadet on a group sheet cannot be an evaluator
at the same LLAB. The D1 commit verifies membership and eligibility.
Planners can assign POC duties. OGV controls evaluator grants and debriefs.
Saving a group grants its evaluators LLAB submission access. Removing a
group assignment leaves Staffing grants intact. Revoking access in Staffing
also clears the corresponding group assignment in the same revision.
Both use the same LLAB revision to reject conflicting edits. Staffing alone
does not confirm a suggested opportunity. A change during transcription
requires the current evaluator grant and current TOs at publication. For
paperless group rows marked `fromGroup`, the server also verifies each
recipient belongs to the evaluator’s current group. A change to that plan
during the write invalidates the batch. Extra manual entries and photo rows
still use the LLAB-wide roster. Typed-only submissions require no photo,
Drive upload or model call. Publishing and corrections recheck write gates
and versions in the same transaction as the change. Shared migration 0024 versions
`feedback_archive_settings` by semester. The hosted handoff queues private
folder setup by acceptance command ID when the new semester becomes current.
The installation's Durable Object alarm runs independently of workbook and
Flight publication. It checks the current accepted plan and requires one
distinct, active, included officer in each reviewed OGV role with matching
Directory duties and distinct email addresses. The initial setting records
the activating administrator after Drive verification. A saved destination
supersedes automation. Manual recovery and automatic retries share a short
lease. OGV and full Wing administrators can still save a folder link or
provision a private semester folder. Setup resumes using private
Drive app properties and grants direct Viewer access only on an empty, limited
app folder. Pasted links never change permissions. The dedicated per-file credential must own the private My Drive
folder with limited access and exactly the current OGV officers as direct readers.
Before verification, scans publish as reviewed text without uploading originals
to Drive. After verification, photo submissions require a successful upload
to the restricted folder. The Worker rechecks the custodian, destination and
reader permissions each time it opens the archive. The GPT-5.4 transcription request includes a
reduced photo and the LLAB’s TO codes. The browser uses its authorized roster
for print selection and recipient matching. No roster list is sent to the
model. Printed names and Flights remain visible on the photo. One-time print
selections, generated print pages and transcription drafts remain outside D1.
Saved OGV groups remain in plan history. Feedback is excluded from workbook
publication, assistant chat, attendance and mail.

On an authorized feedback read, the Worker derives opaque draft scopes from
the authenticated principal, person, term and each LLAB with submission
access. The private panel control store keeps one random draft root in its
existing key-value storage. HMAC-SHA256 derives a separate key for each scope.
Only the authorized scoped keys are returned to that browser in the uncached
response. The browser keeps keys in memory and encrypts draft content with
Web Crypto AES-GCM and a fresh IV for each write. IndexedDB holds encrypted
text and originals separately. Edits save immediately and compare revisions
in the same transaction as the write. A stale tab cannot replace a newer
revision. The saved revision doubles as the publication request ID for
unchanged retries. Only **Publish** writes feedback to D1. Drafts and their
originals are removed together on discard or successful publication. The
browser prunes records idle for 30 days when checking for drafts. Recovery
needs the same site, browser storage, control store and current grant.
See [the operating procedure](../runbooks/TRAINING_FEEDBACK.md).

## 2. Supported Baseline
The checked-in source and this documentation describe the supported SHAMROCK v2 baseline.

An isolated D1 prototype now exists outside `src/`. Its separate ES-module domain, Worker and Google adapter packages implement an initial local/staging contract; they do not supersede this production baseline or make D1 authoritative for live records. The [prototype runbook](../runbooks/D1_PROTOTYPE_RUNBOOK.md) defines its supported operations and limitations, and the [redesign plan](../plans/D1_REDESIGN_AND_MIGRATION.md) defines the proposed migration. Production activation still requires the documented parity, policy, identity and recovery gates. The isolated native adapter separately reviews Form editor sharing and published responder access: an exact named audience (including inherent owner/editor access) is required before resume or active processing. Missing audience policy is allowed only while paused; unreviewed/broad responder grants cannot be treated as private merely because editor sharing is private. See the managed Forms and native input runbooks for the file-owned policies and failure behavior.

The isolated native input runtime normally retains immutable physical slots. A separate paused Directory/Leadership maintenance control requires disabled input/publication configuration, durable pauses, a signed backend fence, no pending edits and exact private checkpoint hashes. It invalidates setup and rotates both edit trigger identities before an atomic whole-row move; exact native readback precedes slot-only rebinding and a replacement setup receipt. The private recovery marker blocks publication and setup/resume after interruptions. All gates and exact closed protections remain in place after completion; ordinary setup cannot bypass unfinished maintenance. See [native input maintenance](../runbooks/D1_NATIVE_INPUT.md#explicit-paused-directory-and-leadership-reorder).

- Current schemas, script properties, menu actions, and service boundaries are authoritative.
- Historical CSV layouts, retired property names, and one-off migration paths are not automatically supported.
- CSV imports require the current row-1 machine headers exactly.
- Compatibility code may remain only when it supports active production data or a documented operator workflow.
- When a feature establishes a new baseline, obsolete compatibility checks should be removed or clearly quarantined.
- If old and new behavior must coexist, version the Apps Script entry points or workflow labels explicitly.

### Isolated staging web authentication

The hosted staging panel authenticates Google subjects through a private SQLite
Durable Object, independently of the operational D1 database. OAuth challenges,
sessions, reviewed identity bindings and invitations share the same transactional
store as View as state and proposal leases so a read-only preview and a pending
write cannot race across stores. Operational authorization remains in D1 and fails
closed during an outage. New sessions do not inherit legacy D1 cookies, roles or
preview state. This does not change the production Apps Script runtime.

## 3. Provisioning Model (Idempotent Ensure-Exists)
Provisioning must be safe to re-run.

Definition:
- “Ensure-exists” means every setup function must be able to run multiple times and converge the environment toward the desired state.

Provisioning responsibilities:
- Create or locate required workbooks.
- Create or locate required tabs within each workbook.
- Ensure table headers exist in row 1 (machine-friendly stable header identifiers).
- Ensure the visible display header row (row 2) is set and can be edited without breaking logic.
- Ensure named ranges needed for validation are present.
- Ensure formatting and sheet protections exist (see UX standards).
- Create or locate required forms and ensure key settings (verified responder emails).
- Create or locate triggers and ensure menu entries exist.

Idempotency rules:
- Do not duplicate sheets, named ranges, triggers, or form items when re-run.
- Form-trigger repair retains exactly one matching form-submit trigger per handler and removes duplicates, stale sources, and incorrect event/source types. Failure to remove a stale trigger stops the repair.
- Prefer deterministic resource naming.
- Where a resource exists but differs from desired state, setup should update it.
- Setup must avoid destructive operations unless explicitly invoked by an admin “reset” action.
- Attendance roster and event refreshes must update existing Form items in place. They may add only a newly required roster question; they must not delete and recreate the full form.
- A structural Attendance, Directory, or Excusals Form rebuild must temporarily stop responses, preserve the prior linked response tab as a hidden archive, rebuild the form, create and verify a fresh linked response tab, and restore the form's prior accepting-responses state. It must not merge, delete, or hide historical response columns in place.
- The newly linked response tab is created asynchronously outside the running Apps Script execution. Discovery, renaming, and header verification must use fresh Sheets API metadata keyed by `sheetId`; `SpreadsheetApp.getSheets()` is not authoritative for this post-link phase because its sheet list can remain stale for the rest of the execution. If the tab is not immediately available, SHAMROCK must persist finalization state and resume through a one-time continuation trigger without rebuilding or archiving again.

## 4. Ownership and Source of Truth
### 4.1 Frontend Workbook
The frontend workbook is the user-facing UI layer.

- It contains locked tabs and “presentation-first” formatting.
- It mirrors authoritative data from the backend.

Edits:
- Direct edits to core data tables should be prevented with sheet protections.
- Exceptions (if needed) must be explicit and documented in the relevant feature entry.

### 4.2 Backend Workbook
The backend workbook is authoritative.

- Directory and Events are maintained in the backend and propagated forward to the frontend. Excusals are maintained in Excusals Backend and the separate Excusals Management workbook.
- Attendance is derived from backend logs and decisions.
- Authorized frontend Attendance edits are an explicit input exception: the entire edited data rectangle is resolved by cadet identity and current event header and persisted as append-only Attendance Backend records, with linked per-cell audit entries. Saved logs remain durable if a later mirror or audit fails. Blank clears are records, not missing input. Bulk old values are unknown unless independently captured.
- Manual attendance writes, Form attendance commits, matrix rebuilds, initial excusal attendance effects and weekly closeout share the script write lock with excusal decisions. Saved logs precede derived updates. Human spreadsheet edits and external writes are outside that lock; incident recovery requires a quiet window and fresh input verification.
- Bulk attendance fills also persist before projection under that lock. Incremental projections prevalidate both matrices by unique identity and event, write only affected cells, and freshly verify header, identity and expected-value preconditions before each workbook batch. Each batch uses Sheets `updateCells` with only the `userEnteredValue` field, preserving existing number formats, validation and presentation for both codes and explicit clears. Sheets provides no atomic compare-and-set against human edits; avoid simultaneous sorting/editing during repair and verify the resulting projection.
- Native Attendance Form receipt IDs are SHA-256 hashes of the JSON pair `[responseId, originalEventLabel]`. Deduplication and log append occur under the shared lock. Existing receipts project the latest record in physical log order, preserving later decisions and frontend manual conflicts; delayed first-time imports that conflict with newer records fail for review. Renamed event labels are not guessed during replay.

### 4.3 Cadre & Leadership Ownership
Default ownership model:
- Directory Backend is the source of truth for cadet rank and cadet leadership roles.
- Leadership Backend preserves non-cadet/cadre/manual leadership contacts and receives derived cadet leadership rows from Directory Backend only for command/advisor roles: wing commander, deputy wing commander, operations group commander/deputy, canonical operational squadron commanders, flight commanders, deputy flight commanders, and senior/deputy GMC advisor. Squadron commander classification is limited to the non-Abroad values in `Arrays.SQUADRONS` (currently Blue and Gold); titles such as Mission Support Squadron Commander are not squadron-command routing roles.
- Every Leadership row whose identity exists in Directory Backend is replaceable derived state. A refresh removes those prior rows first, then republishes only operationally active cadets with a currently eligible role; commissioned, dropped, inactive, or reassigned cadets must not survive as stale manual rows.
- Leadership rows sort non-cadet ranks and honorifics above cadet ranks, then by command hierarchy: wing commander, deputy wing commander, operations group, squadron commanders, flight commanders, deputy flight commanders, then advisor roles and remaining manual rows.
- Leadership does not store separate `flight` or `squadron` columns. Flight and squadron commander routing derives unit ownership from role names such as `Alpha Flight Commander`, `Alpha Deputy Flight Commander`, or `Blue Squadron Commander`.
- Frontend contains a read-only mirror.

Rationale:
- Centralizes authority and reduces accidental edits.
- Keeps “who should be notified” consistent with system automation.
- Avoids duplicating cadet contact details across Directory and Leadership.

If later requirements indicate a better model, the chosen model must still preserve an authoritative source and a deterministic sync path.

## 5. Schema and Table Rules
### 5.1 Header-Driven Schema (No Hardcoded Columns)
All table logic must be header-driven.

- Row 1 contains machine-friendly stable column identifiers.
- Row 2 contains display headers for the user-facing table UI.
- Data rows start at row 3.
- Column positions must never be assumed.
- Code must locate columns by row-1 header values.

Display headers:
- Row 2 is the visible header row under the current baseline.
- The two-row model is retained in v2 because setup, sync, formatting, protections, Apps Script table operations, and form-response processing all depend on stable machine headers plus operator-friendly display labels.
- If this two-row model is changed, the replacement must be justified, documented, and migrated consistently across setup, sync, formatting, and form-response logic.

Hidden helper columns:
- Additional hidden columns may be appended for internal computation.
- Hidden columns must be documented (purpose, source, and whether user-editable).

### 5.2 Normalization Rules
General normalization:
- Trim leading/trailing whitespace on user input.
- Normalize emails consistently (case and whitespace).
- Preserve valid name casing where possible (support names like “ben Yosef”).

### 5.3 Data Validation Strategy
Cell-level dropdown validations must be driven from the Data Legend tab(s) using ranges, not inlined lists.

- The Data Legend acts as the canonical option registry.
- Validations in other sheets reference Data Legend ranges.
- Frontend primary sheets use Google Sheets Table objects through the Sheets API advanced service. They must not rely on ordinary `applyRowBanding()` ranges as a substitute for Tables.
- Active frontend table names must match the sheet display names: `Directory`, `Leadership`, `Attendance`, and `Data Legend`.
- Active Excusals Management squadron tabs use native Google Sheets tables named `<Squadron> Excusals`, with the same green header and white/gray banding as frontend Directory.
- Table column types must remain `None` / `COLUMN_TYPE_UNSPECIFIED`. Controlled values are enforced with normal cell-level data validation rules, not Sheets Table dropdown column types.
- Frontend formatting must never delete Sheets Table objects as part of normal formatting. It updates existing table objects in place, explicitly resets every table column to `COLUMN_TYPE_UNSPECIFIED`, and then applies validation through Sheets API cell-level `setDataValidation` or validation-only `copyPaste` requests. Do not use `Range.setDataValidation(...)` across a table body because Google Sheets can promote that rule into a typed table dropdown column.
- Directory and Attendance validation repair should copy validation-only metadata from the newest matching `Spring YYYY ...` or `Fall YYYY ...` frontend archive when available. This preserves the proven archive presentation, including the validation UI/color treatment. A fresh environment with no archive falls back to equivalent strict Data Legend-backed `ONE_OF_RANGE` rules through the Sheets API.
- Frontend table creation/update also applies Sheets API cell-format requests for the Fall 2025-style visible table treatment: dark header row, clipped middle-aligned text, and white/light banded body rows. Attendance event headers are the intentional exception: they wrap at a compact font size, and the same final table-style batch restores bold event and percentage cells. This is not conditional formatting or legacy row banding.
- New Google Sheets tables are created with a minimal `addTable` request, then read back to obtain Google’s generated numeric `tableId`, and finally configured through `updateTable`. Do not include row-style or column-property payloads in the initial `addTable` request; Google can return an internal error for that combined creation shape.
- Table creation/update and visual style requests use retry/backoff. The visible fallback may still be applied for diagnostics, but a missing real table is a formatting failure and must not be reported as success.
- Frontend formatting temporarily clears SHAMROCK-managed protections before table creation/update and always reapplies protections in a `finally` path, including after a table or formatting failure.
- Directory `Rank` uses the cadet-only `CADET_RANKS` list. Leadership `Rank` accepts the adjacent Data Legend `CADET_RANKS`, non-cadet `RANKS`, and `HONORIFICS` ranges. Rank validations are strict range validations with plain-text display, not visible dropdown arrows/chips.
- Directory `Photo Link` uses Google Sheets file smart chips when the authoritative backend value is a Google Drive file URL or Drive file ID.
- Directory frontend sync writes ordinary columns separately from `Photo Link`, applies file chips only from the authoritative backend URL/file ID through the Sheets API, and then leaves the table column type unset. Formatting-only actions must never republish `Photo Link` from the visible chip label because Sheets exposes that label as plain text rather than the source file URI.
- The standard frontend Directory `Year` width is 100 px. The standard `Photo Link` width remains 100 px.
- Frontend Attendance code entry is represented by strict Data Legend-backed validation and normal spreadsheet formatting, not conditional-format color rules or Sheets Table dropdown column types.
- Frontend Attendance `Overall` and `LLAB` percentages use the archive baseline gradient: red at 80%, amber at 90%, and green at 100%. This summary gradient is separate from attendance-code validation.

Canonical option sets:
- The authoritative lists for dropdowns (AS years, flights, universities, dorms, CIP broad areas, AFSC options, attendance codes, etc.) are recorded in `docs/system/DATA_LEGEND_RANGES.md`.
- The Data Legend sheet(s) in each workbook must reflect these lists via stable named ranges.
- Existing Directory Form list questions must be refreshed in place from the same canonical arrays during setup and Directory sync. In particular, Dorm must match `DORMS`; do not rebuild the question or create a new linked response column merely to update choices.
- Existing Excusals Form questions must also be refreshed in place during setup and routine event updates. Recreating questions is reserved for the explicit audited structural rebuild that archives and relinks the response tab.

## 6. Security and Access
### 6.1 Google Forms Identity
All system forms must require verified responder emails.

- Responder email is treated as the primary identity key.
- Any secondary identity fields (name) are used for human readability and additional matching but not as the sole identifier.

### 6.2 Sheet Protections
- Frontend: core tabs remain protected. Explicit editors of the backend/admin workbook are the canonical SHAMROCK admin set and are added to every managed frontend range/sheet protection, including headers, Directory identity cells, Attendance fixed columns, generated/support sheets, and archives. `MAIN_WORKBOOK_ALLOWED_EDITOR_EMAILS` may add exceptions without replacing the backend-derived admin set. Leadership-derived editors retain their narrower Leadership and Attendance-event access.
- Backend: protected with tighter editor set.

### 6.3 Secrets and IDs
- Never commit secrets.
- Avoid committing raw workbook/form IDs in public docs.
- IDs are configuration, not code logic.

## 7. Core Surfaces
This section describes the current operational shape of the system so feature work stays consistent.

### 7.1 Frontend Tabs
- Dashboard: the single frontend home page for end-user guidance, quick links, roster and attendance metrics, current-versus-historical charts, and the full birthday calendar. Its visible tagline is `System for Headcount & Accountability of Manpower, Readiness, Oversight, and Cadet Keeping`. Rows 1 and 2 remain visible and unfrozen. The generated sheet ends at the later of row 79 or the final reserved birthday row, with no trailing blank rows. The current-attendance-by-flight chart excludes Abroad. The retired FAQs tab must not be recreated.
- Dashboard birthday rows contain `Last Name`, `First Name`, `Birthday`, `Display`, and `Group`. Display values use `C/Last` for unique last names and `C/F. Last` when a first initial is needed to disambiguate a duplicate last name. Groups are sequential occupied Sunday-through-Saturday birthday weeks in the current calendar year; group parity drives alternating white/gray backgrounds.
- `Dashboard Data`: hidden, fully protected formula-backed helper tab for managed Dashboard charts. It is ordered immediately after `Data Legend`; Dashboard rebuilds may recreate its contents. Renderable chart-source mirrors live beneath the Dashboard chart overlays so hiding the helper cannot blank the graphics. Managed charts are created through native Sheets API chart specifications with explicit header, domain, series, and axis-window settings; do not use the Apps Script embedded-chart builder for these charts.
- Frontend formatting must batch Data Legend value reads and fall back to safe SpreadsheetApp header/value reads when the Sheets API read quota is temporarily exhausted. A transient API quota failure must not erase Dashboard source-column discovery or turn a populated roster into blank chart data.
- Cadre & Leadership: minimal contact directory.
- Directory: cadet directory with AS year, flight, squadron, rank, role, contact, academic, and status fields (sorted by the canonical senior-to-junior display order, then A-Z by last name) with required formatting constraints. AS500 displays below AS300 and above AS250 because it remains a GMC year; AF Civ displays below AS100. The frontend and backend v2 Directory order begins `Last Name`, `First Name`, `Year`, `Flight`, `Sqdn`, `Rank`, `Role`, `University`.
- Attendance: directory-synced cadet rows + event columns with attendance codes and percentage rollups.
- Events: event metadata driving attendance columns and dashboard.
- Excusals are not exposed as a frontend tab; the separate Excusals Management workbook is the commander-facing decision surface.
- Audit/Changelog: append-only log of changes.
- Data Legend: validation option ranges.
- Data Legend, Dashboard Data, and every term-named frontend Leadership/Directory/Attendance archive must be fully protected and hidden whenever frontend protections are applied. The four working tabs remain visible.

### 7.2 Backend Tabs
- Directory Backend: authoritative directory source using the same v2 order as the frontend Directory. It does not include legacy `source` or freeform Directory `notes` columns.
- Events Backend: authoritative events source.
- Excusals Backend: authoritative excusal workflow table.
- Attendance Backend: append-only attendance submission log.
- Audit Backend: authoritative audit log.
- Data Legend: canonical validation ranges.

## 8. Attendance System Model
The attendance system is a replayable pipeline.

- Submissions are recorded as immutable log rows in Attendance Backend.
- The Frontend Attendance matrix is derived by replaying logs plus excusal decisions.
- Rebuild/regenerate is an admin operation and must be deterministic.
- Attendance Form Responses is the current raw linked destination. Structural form rebuilds retain its predecessor as a hidden, timestamped `Archived - Attendance Form Responses ...` tab; Attendance Backend remains the operational source used for replay.

Attendance codes:
- The Excusals Form displays these meanings in the `Excusal Details` section and identifies `P`, `T`, `E`, `ES`, and `MED` as selectable requested outcomes.
- `P`, `T`, `E`, `ES`, and `MED` are credit outcomes.
- `A` means absent and unresolved; `U` means final unexcused absence.
- `R` means an attendance exception request is pending.
- `D` means a pre-event request was denied and attendance is still required.
- `N/A` means the cadet was not expected for that event.
- Blank means not yet taken / not applicable yet.
- Blank log effects are intentional clears, including withdrawn requests with no prior attendance. Full replay and incremental updates must preserve them; neither may substitute `P` for blank. Incremental frontend writes resolve the frontend's event header and cadet identity independently of backend row/column order.

Roster status:
- Directory `Flight Path` values `Inactive`, `Commissioned`, and `Dropped` are non-operational statuses. Rows with those statuses remain in Directory Backend for recordkeeping but are excluded from frontend Directory, derived Leadership, Attendance, and form cadet choices.

Cadet groups and display order:
- GMC years are `AS100`, `AS150`, `AS200`, `AS250`, and `AS500`.
- POC years are `AS300`, `AS400`, `AS700`, `AS800`, and `AS900`.
- `AF Civ` is an independent non-cadet AS-year option. It may be paired with any `class_year` and is neither GMC nor POC.
- Cadet lists and year-based Dashboard summaries display in this order: `AS900`, `AS800`, `AS700`, `AS400`, `AS300`, `AS500`, `AS250`, `AS200`, `AS150`, `AS100`, `AF Civ`.
- Attendance Form roster refreshes preserve existing question IDs while restoring that order within every cadet subsection. Question titles omit redundant `AS` prefixes (for example, `Cadets (Delta) AS400 (Mando)` and `Cadets (Delta) AF Civ (Mando)`).
- Attendance matrix event columns sort by training week, then `Mando`, `Secondary`, and `LLAB`; the matrix does not depend on physical Events Backend row order.
- POC Third Hour is outside the supported active event model. Event refresh removes legacy active definitions, matrix rebuilds ignore them, new transitions do not generate them, and Attendance/Excusals form submissions reject them.
- Incremental Attendance Form submissions restore Attendance input validation and summary coloring after writing values so dropdown metadata and presentation remain stable.
- Excusals Backend and Excusals Management edit handling process every edited Decision row, including pasted or fill-down multi-row ranges, under the same serialized write discipline. Reconciliation first repairs management/backend decision mismatches, then compares the latest authoritative decided excusal for each cadet/event with the effective Attendance Backend log, appends missing corrective effects, sparsely repairs affected matrix cells, records audit entries, and suppresses duplicate historical notification emails. A correct durable effect can still repair a stale frontend `R`; other differing frontend values remain conflicts for review. Historical targets outside the active matrix do not recreate removed events.
- Pending effects re-read the authoritative request while holding the shared writer lock and use request-bound receipts. Recorded-decision retries recover missing effects without restamping the decision or resending email.
- An independent Attendance Backend record newer than the decision takes precedence during historical effect repair. This includes a subsequent attendance report, manual correction, or newly pending request. A malformed effect belonging to that same decision remains repairable. Reconciliation reports how many newer records it preserved.

Percent metrics:
- LLAB attendance % is based on LLAB event subset.
- Overall attendance % is based on all applicable events.

## 9. Excusal System Model
Excusals are captured via a form and processed via backend decisions.

Workflow summary:
- Cadet submits an attendance exception request with event selection, requested outcome, and reason.
- Backend enriches flight/squadron from one unambiguous Directory record. A unique verified-email match is preferred; exact-name fallback remains supported and is not proof of ownership of the Directory email. Identical repeated `Last, First` name fields may be normalized only when they resolve uniquely. Missing or ambiguous identity/routing stops processing while the original Form response remains available.
- Native excusal response/event receipts deduplicate retries and retain the verified respondent email. Requests and their review/attendance projections are completed before notifications; retries preserve existing decisions and repair missing review rows without resending historical notifications. A failure before notification requires separate delivery review.
- Submission records the prior attendance code and marks the matrix `R` while pending.
- Decision is recorded by authorized staff.
- Decision propagates to attendance computation.
- Approved requests apply the requested outcome; denied requests become `D` before the event or `U` after the event unless the prior state proves the cadet attended.
- Notifications are sent to appropriate leadership derived from Cadre & Leadership.
- The Excusals Management workbook uses private link/domain sharing. Backend workbook editors and its owner retain administrator access to managed ranges; canonical operational squadron commanders can edit only their own Decision cells, and the wing commander and canonical flight commanders/deputies have view access unless they are also administrators. Sharing refresh must resolve and retain administrators before removing stale role assignments. Failure to open the configured management workbook must not create or repoint to a replacement workbook.
- Management administrator identities come from the complete Drive file permission list rather than potentially unavailable `User.getEmail()` profile values. Failed or incomplete lookup stops sharing changes. After sharing, verify intended editors and the exact ranges/editor sets of the managed protections, including the hidden decision legend; a verification failure is a failed audited action.
- The management workbook contains its own hidden, fully protected Data Legend because Google Sheets validation cannot reference another workbook. Its `EXCUSAL_DECISIONS` range mirrors the canonical decision array. Decision cells use strict cell-level `ONE_OF_RANGE` validation while table column types remain unset; conditional formatting colors Approved green, Denied red, Withdrawn amber, and Superseded purple.
- Semester/year transitions preserve management history as hidden, locked term-labeled tabs in the restricted backend/admin workbook, then reset active squadron queues and derive management-workbook access from refreshed Leadership assignments.
- Excusal submissions and decisions append request-keyed Audit Backend rows; decision reconsiderations preserve the previous decision from the edit event.

## 10. Audit / Changelog Expectations
Audit logging is required for key data mutations.

- Audit is append-only. Schema repair, row allocation and append run under the shared script lock. The common append helper reuses an existing lock, grows the grid as needed, and fails if machine headers cannot be restored; overlapping executions cannot allocate the same log row.
- Backend-edit and periodic Directory-reconciliation failures write failed audit entries and propagate the error so Apps Script does not report a successful execution.
- Record actor identity when available, anonymous actor key, action category/label, what changed, where, old/new values where relevant, result, duration, source, run ID, and structured metadata.
- Menu actions write paired start and completion rows. Failures include error message/stack so copied logs and Audit Backend rows can be debugged later.
- Avoid storing unnecessary sensitive data.

## 11. UX and Formatting Standards
Sheets are part UI, part database. Apply consistent formatting standards.

Required standards:
- Use Google Sheets Table feature for all primary tables.
- Row 1: machine headers (stable identifiers).
- Row 2: display headers.
- Archived frontend transition tables must be renamed to match their archived sheet names, such as `Spring 2026 Directory`.
- Keep Sheets Table column types unset. Prefer Data Legend-backed cell validation, number/date formats, widths, freezes, and protection over conditional formatting for frontend sheets.
- Directory and Leadership shared columns use standard widths: last/first name `115`, year/flight/squadron/rank/class `75`, university/photo link `100`, phone `125`, dorm `150`, DOB `100`, and flight path `125`. Role, email, CIP broad area, AFSC, hometown, and home state fit to data. Directory Year, Rank, and University validations use plain-text display.
- Attendance first and last name columns use `115` width.
- Attendance display headers are left-aligned, with event headers wrapped. Event/code cells use plain-text number format, centered alignment, and bold text; `Overall` and `LLAB` percentage values remain centered, percentage-formatted, and bold. Matrix rebuilds preserve existing presentation before the final table-aware style normalization.
- Primary frontend table ranges should have cell borders cleared; use table fills, frozen headers, spacing, and selected non-table separators for readability.
- Use smart chips for links where helpful.

## 12. Menus, Triggers, and Operations
Operators should not run scripts from the editor.

- Provide custom menus for user/admin actions.
- Every operator-invoked SHAMROCK menu action must pass through the shared live-progress and audit wrapper. A menu click opens a modeless progress surface, then the client starts the server action asynchronously so progress can be polled while work or spreadsheet prompts are active.
- Live progress state is ephemeral and isolated with the active user's Apps Script cache. It is an operator feedback channel, not an authoritative job queue, security boundary, or replacement for Audit Backend and Apps Script logs.
- Each live-progress window must maintain only one polling chain and at most one in-flight `getShamrockProgress` request. The action endpoint must return the sanitized terminal state and that response must terminate polling directly; action completion must never start or require another loop. Active work polls no faster than approximately every eight seconds, waiting states slow further, and failures use bounded backoff. Close, unload, page-hide, hidden-window, request-count, and lifetime-limit paths must prevent stale callbacks or Google-hosted abandoned frames from scheduling indefinitely.
- Progress messages must use truthful workflow stages, plain-language descriptions, and safe hints. Do not invent row-level percentages when a Google API only exposes stage completion, and do not expose raw resource IDs, emails, personal data, or technical stack details in the progress history.
- The live activity history must expose distilled versions of meaningful technical milestones—such as synced row counts, completed formatting phases and durations, table readiness, cell-validation restoration, retries, and recoverable warnings—through explicit reports or a narrowly allowlisted log translation. Raw log lines are not copied directly into the operator UI.
- Closing the progress surface must not cancel the server action. Success, cancellation, failure, or a saved background continuation must remain visible as distinct terminal outcomes.
- Trigger-driven functions do not open interactive progress UI because they have no waiting spreadsheet operator; they retain structured technical/audit logging.
- Triggers should call stable, explicit entry points.
- Trigger installation must be idempotent.
- Attendance notification timing is driven by Events Backend rather than assumed semester weekdays. A daily 5:00 AM dispatcher sends Mando PT/LLAB status only for active events occurring that day, honors event flight scope, includes approved excusals and pending requests, and sends explicit all-clear results. The Sunday 5:00 PM closeout runs only when the preceding training week contained an active event and sends every applicable operational flight a discrepancy or no-discrepancy result.
- v2 operator workflows that replace earlier behavior must use explicit v2 menu/global names. Current transition entry points are `transferToNewSemesterV2` and `transferToNewAcademicYearV2`.
- Semester/year transitions must be interactive, auditable, archive-before-write, and resumable until the final confirmation.
- After final confirmation, v2 transitions must also be phase-resumable. A retry must continue incomplete phases, not reapply Directory advancement from the already-mutated backend.
- Academic-year Directory advancement is calculated from the archived pre-transition Directory snapshot. It clears role, flight, and squadron assignments; marks listed dropped cadets as `Dropped`; marks original AS400s as `Commissioned` unless overridden; advances remaining cadet AS years once; leaves `AF Civ` unchanged; and resets cadet rank from the resulting AS year (blank for `AF Civ`).

## 13. Document Policy
- Public docs: explain how features work operationally without sensitive IDs.
- Internal docs: may describe system internals but still must avoid secrets.
- Documentation updates should match the change:
  - Public feature entry when operator-visible behavior changes.
  - This spec when invariants, schemas, or architecture change.
  - Operator runbook when deployment, recovery, or recurring operator steps change.
