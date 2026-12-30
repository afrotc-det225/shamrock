# SHAMROCK System Specification (Internal)

D1 became authoritative on December 2, 2026. Production web and Google edits pass through the Worker. The original Backend workbook retains Form responses and historical evidence. The specification below describes the legacy system retained for recovery. Production authority, publication and recovery are documented in the [D1 runbook](../runbooks/D1_PRODUCTION_CUTOVER.md).

- Audience: developers and AI agents working in this repository.
- Scope: system-wide invariants and architecture rules that all features must follow.
- Non-goal: this is not an implementation guide and should not contain code.

If a feature document conflicts with this spec, this spec wins.

Flight and Squadron correction reviews show the effective mark for eligible pending requests only. The read uses the same attendance rules as My Flight and rechecks the reviewer’s assignment. The confirmation identifies one request and changes no grants. On single attendance corrections, the website keeps the selected cadet and event label for review without adding personal details to the command. Semester planning shows the semester’s Flight name while retaining the permanent duty title for permission checks.

Phone layouts must keep guide search and roster matches usable with the on-screen keyboard open. Filtering must preserve the search position and the first tap on a match. Returning from a correction must preserve the place in the attendance list. Changing a checkmark keeps the roster in place, including while reviewing selected names. Successful submissions use the floating workspace notification or the matching open guide without inserting a banner or scrolling the page.

Personal guides remain readable regardless of assignment. Only the current workspace’s capabilities can expose additional tasks. Help uses existing access checks and cannot grant authority or submit records. Feedback guide discovery returns only task availability flags. Account progress stores welcome state and bounded task bookmarks independently of cadet records. View as must never update another person’s guide progress. Attendance and excusal confirmations follow successful submission, independent of guide progress. A saved draft never counts as submitted. An accepted excusal request is still pending a decision, even if the list cannot refresh immediately.

Resources is readable by registered cadets, including those awaiting a Flight.
The personal read uses the existing profile authority and exposes only published
titles, HTTPS links and plain text notes. Only full Wing administrators in their
own administrator workspace can manage entries. Each change requires current
authority, CSRF verification and the expected list revision. The installation’s
private control store commits the list, actor, prior entry and retry receipt
together. Entries persist across semester changes. An optional private starting
list supplies editable Drive links until the first administrator save. A saved
empty list stays empty. Drive controls file access. Website releases maintain
the CAC guide and Air Force links. Resources opens the existing personal
Signature Block route. SHAMROCK never reads a CAC or collects a PIN.

The production System tools monitor reads bounded queue and notification aggregates under current Wing administrator authority. The production workbook publisher reports a timestamp, outcome and allowlisted failure category through its signed bridge. The installation’s private control store retains the newest report, the most recent confirmed publication and the latest reported failure. A monitoring delivery failure preserves the underlying publication result. Optional Cloudflare analytics supplies aggregate daily reads and writes for one configured D1 database. Operators use their personal web change history to confirm a save and the Google publication evidence to confirm its downstream delivery.

The Wing administrator usage read verifies current monitoring permission before and after collecting aggregates. Cloudflare account GraphQL totals cover Workers, D1, KV and Durable Objects. Comparisons use published Free daily and Paid monthly terms without a subscription lookup. Calendar months can differ from the billing period. Storage sums daily peaks per resource. Per-database size and Worker CPU p99 refer to the production application. The separate seven-day D1 graph is scoped to the configured database.

The panel’s private control store uses 30 rotating UTC day slots for signed-in workspace analytics. A new day replaces its previous slot on the first event. For distinct counts, successful personal workspace reads contribute a keyed digest of the linked cadet ID. The key stays in the private store. No identifiers or digests are returned. Preview sessions do not contribute. Client events require session and CSRF checks and use catalog page names and bounded numeric timings only. The activity report excludes login, session housekeeping, demo scans and the measurement endpoint from API totals. A background call records each eligible response or view without delaying the user’s request. Latency percentiles use approximate histogram buckets. No operational D1 schema changes are required.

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

Production checks require a verified maintainer in their own full Wing view. The control store binds edits, base revision, chat, owner and publication mode. Checked proposals stop at public review branches. Production rejects direct deploy requests and publisher claims for those branches. A protected main merge and successful push build are required for the independent website publisher. See [release gates](../runbooks/WEBSITE_RELEASES.md). Native Google changes require a separate verified installation.

## Identity and access

The public hostname serves uncached HTML with a fresh script nonce so Cloudflare
can run JavaScript Detections. Only the custom hostname’s successful HTML
documents also allow Cloudflare’s versioned Web Analytics beacon script.
Reports go to the same origin. The application sends no account identity
or workspace event payload to Cloudflare Web Analytics.

The hosted web application resolves a verified school email to one existing
account across Google, Microsoft, email codes and passwords. Microsoft still
requires its signed tenant identity and domain-owner-verified email. Password
setup/recovery requires mailbox ownership or the current password; salted,
peppered scrypt credentials and verified alternate addresses stay in the private
SQLite authentication Durable Object's KV storage without changing its pinned SQL
schema. Session credential versions preserve password-reset revocation. Existing
school/Google sessions do not depend on operational D1 for identity lookup.
After mailbox verification, account creation skips password setup if the
canonical account already has a password. Explicit reset requests still open
password setup. Public sign-in failures never disclose account existence.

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
submission editor, plan validation, printing and record components. The live
workspace stays mounted and inert with printing disabled while the demo runs.
The demo copies planning fields from the authorized roster, LLABs, staffing
and groups. It excludes live entries, draft keys, grants and Drive settings.
It prefers a nearby assigned group with TOs, then fills missing assignments
or objectives in memory. A fictional LLAB is a fallback when there is no
usable week. Each evaluator has separate in-memory drafts by LLAB. Printed
practice sheets carry a demo label. The demo has no live save handler.
Live and demo confirmations share the fixed workspace notification, so
showing or dismissing one leaves the form, tables and comments in place.

Only **POST /api/feedback/demo/scan** leaves the demo for transcription.
It requires the current personal OGV identity, term, CSRF, enabled intake
and a bounded JPEG. It accepts known TO codes and refuses live commands.
The regular GPT-5.4 path uses the existing AI spending limit and requests
`store: false` for every scan, including the sample image. Names are
matched locally. Sample identities are excluded from uploaded photo matching
when the real roster is available. No photo or comment goes to Drive or the feedback tables.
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

## Data ownership

The application Worker serves the website and enforces permissions for both website and Google requests. D1 holds operational records. The authentication store holds private credentials and sessions. The Google adapter captures signed inputs and publishes verified projections. A spreadsheet edit requires a committed receipt before publication can confirm it.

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

## Change boundaries

- Preserve stable schema keys, row identities, typed command validation, receipts, replay safety, scoped authorization and the audit trail. Handle migrations as reviewed, ordered additions. Test a retry and a denied request.
- Keep Sheets machine headers and display labels distinct. Address columns by key, preserve validation and protections, and confirm the published revision before acknowledging writes.
- Secrets, operational IDs, exports and real records stay outside the tree. Test with fictional data. Keep private runtime bindings separate for each environment.
- See the [permissions matrix](../runbooks/D1_ROLE_PERMISSIONS.md), [reporting rules](../runbooks/D1_REPORTING_RULES.md), [transitions](../runbooks/D1_TRANSITIONS.md), [Google runtime](../runbooks/D1_FRONTEND_RUNTIME.md) and [recovery procedures](../runbooks/D1_PRODUCTION_CUTOVER.md).
