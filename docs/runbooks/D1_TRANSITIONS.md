# Reviewed term transitions in isolated D1

Migration `0006_transition_and_delivery_workflows.sql` adds resumable semester
and academic-year preparation. It changes neither current production entry
points nor applied migrations 1–5. The implementation has local D1 and native adapter tests. Check the private
release evidence for the exact hosted schema, completed archive/acceptance
rehearsals and final pause state; source completion does not establish those
provider results. Keep staging paused between controlled runs and operational
notification recipients suppressed.

## Shared draft storage

The authenticated web panel uses `/api/semester/draft` for one working copy
bound to the current source term and installation. Reads and writes require
full Wing access and current organization edit permission. View as is blocked.
The summary includes the revision, title, save time, dates and position count.
The draft and its summary carry the optional numeric `firstTrainingWeek`
or an empty value while editing. Opening older drafts uses the current
semester suggestion until the operator saves. Prepared plans always use
their frozen schedule, including plans that start at TW-1.
Opening the draft retrieves working data and current chart settings. The
server validates a bounded projection of the form, individual exceptions,
parsed offices and seat matches, mapped spreadsheet fields, corrections and
Flight board. Optional board fields hold per-cadet command assignments
(Flight ID and Commander or Deputy), exclusion reasons (Abroad, Inactive
or Other) and explicit removals. Older drafts omit both fields.
The request limit is 450,000 bytes. Original files, diagram
images, unused columns, full Directory records and approval flags are excluded.

The private panel Durable Object compares revision tokens and updates its
single draft key in a synchronous transaction. A stale save or removal returns
a conflict. Each saved version has a server timestamp and editor principal.
A confirmed removal deletes the working copy. When the source term changes,
the previous copy becomes inaccessible and the next save replaces it. There
is no D1 migration. Local rehearsals use an in-memory copy per test server.
The draft produces no operational command, archive, Google publication or
notification. Usual proposal, authority, archive and activation checks remain
in force when an administrator later prepares a reviewed plan.

## Operational policy and review

Both transition kinds preserve people and assignments by default. The caller
supplies explicit source and target terms, a review reason, a validated schedule
and only the person changes actually approved. Each change carries the person's
current Directory version and complete proposed AS year, rank, role, Flight and
Flight Path status. A missing person in the change list is preserved.

The web semester planner explicitly clears previous Flight placements for active
cadets without a new placement. A reviewed semester person change can carry
`flightId: null` while active. The previous roster stays archived. Unassigned
cadets have no event memberships or attendance form choices. During publication
and after completion the website checks the current semester's reviewed roster,
active Directory status, exclusions, identity and absence of active memberships.
Only matching unassigned cadets get the limited personal workspace, including
in View as. Verify the Wing overview, Directory, Leadership and read-only
profile. Verify that a linked Directory portrait opens without a Flight and
that excluded and inactive records have no member portrait access. Attendance,
excusal and profile submissions must fail until placement.
Assign cadets before training. Active
academic-year changes still require a Flight.

The planner strips prior Flight command titles from active cadets and
preserves unrelated duties unless the import replaces them. New command
titles use permanent Flight names. OPLAN vacancies filled on the board
update their original seats. Duplicate or mismatched commands block review.
Previous Abroad placements default to Excluded with no Flight unless assigned
again. An explicit incoming Abroad placement stays outside balancing. Manual
exclusions propose a null Flight and preserve Flight Path status. Reasons
remain in the shared draft and are omitted from the transition payload.

The optional semester `flightPlan` stores Flight edits (catalog ID, display
label and omission flag) and Squadron edits (catalog ID and display label).
Labels default to the catalog name. Validate IDs and distinct names, keep an
operational Flight and move all active cadets off excluded Flights. Exclusions
also apply to the planned training events. Leadership reads the activated
term's settings during publication and after completion. Operational routing,
catalog names and history remain unchanged.

The optional `organization` contains the expected chart version and reviewed
positions (up to 160 entries and 44,000 serialized bytes, within the existing
command limit). A semester marker on the Wing root replaces prior cadet staff
defaults. Without an organization the chart carries forward unchanged. Both
preparation and activation check the current chart version and editor authority
inside the write guard. Activation appends a revision to
`wing_organization_revisions` in the same batch as the new term and assignments.
No schema change is required beyond migration 0020 for chart revisions.

`suggestAcademicProgression` carries forward the production mapping only as a
review suggestion: AS100→AS200, AS150→AS250, AS200/250→AS300 and AS300→AS400.
Inactive, dropped, commissioned and exceptional years are preserved. AS400 does
not automatically become Commissioned. No automatic assignment clear occurs.
The source defaults are `src/services/transition.ts`; they are not regulatory
proof. Explicitly review commissioning, rank, assignment and exceptional-status
changes before accepting a proposal.

The schedule has no silent weekday/week-count defaults. Supply a real first
Sunday, first training week, 1–20 weeks, and separate Mando/LLAB weekday, hour,
minute and duration. Training weeks stay within 1–99. Local wall times use
`America/Indiana/Indianapolis`; nonexistent or ambiguous DST times are rejected.
Each week produces Mando PT, Secondary PT and LLAB in that order. Secondary
covers Sunday 00:00 through Saturday 23:59. These preserve the current source's
three-event convention, excluding Abroad from standard event Flights and using an explicit eligible roster
of operational cadets. Preview those generated scopes and dates before approval.
One-off events remain separate reviewed event commands.

For a Fall ending at TW-16, check that Spring suggests TW-17. Review 16
weeks and verify TW-17 to TW-32 in the draft, review and progress panels.
Check that the planner rejects an end above TW-99 and the next Fall resets
to TW-1. To change a prepared range, verify the shared draft first, cancel
the unaccepted proposal and prepare a fresh reviewed plan. A shared draft
and a frozen proposal are independent copies.

Policy `explicit-term-review-v2` also approves the current-active-membership
policy for generated standard events whose start is still future at acceptance.
Subsequent verified enrollments and Flight changes refresh those future rosters
through the [bounded event-roster workflow](D1_EVENT_ROSTERS.md). Past captures
remain fixed. Old v1 drafts must be cancelled/abandoned and re-prepared for a new
review; already accepted transition completion and existing archives retain their
original identities. There is no silent reinterpretation of a saved v1 plan.

## Commands and authority

All routes are signed POST JSON operations using the existing bridge protocol.
An active principal can plan with an active `transition_authorities` entry
or all five explicit Wing administrator grants. These are `frontend.read`,
`directory.manage`, `leadership.manage`, `events.manage` and `attendance.correct`
at Wing scope. Role-derived and scoped grants never count toward that set.
Explicit grants persist across term changes. Account and school sign-in checks
still apply. Removing a required grant immediately revokes that planning path.

The signed read `/v1/admin/transitions/access` checks eligibility before
confirmation. Planning covers capture, resume, abandonment, preparation, status
and cancellation. The coherent snapshot also requires Wing read access.
Direct signed archive claims, archive pages, acknowledgment, acceptance
and completion require separate active transition authority. The hosted
production action uses the verified handoff below. Planning alone never
triggers it.
Verify this workflow on fictional data with a full administrator, a scoped
account and a revoked administrator. A rejected proposal needs a new review.
Resume only an interrupted proposal with the same saved command.

`/v1/admin/transitions/commands` uses the standard command envelope and one of:

- `transition.prepare`, payload `{plan}`. The plan includes `transitionId`,
  `kind: 'semester' | 'academic-year'`, `sourceTermId`,
  `targetTerm: {termId,label,sortOrder}`, `policyVersion: 'explicit-term-review-v2'`,
  `reviewReason`, `people` and `schedule`.
- `transition.accept`, `transition.cancel` or `transition.complete`, payload
  `{transitionId,expectedVersion,planHash}` from the reviewed status/receipt.

New transition capture pages select the outgoing current semester, its Directory/Leadership context, frozen eligibility and attendance evidence. Previously archived semesters remain in D1 and in their existing immutable archives; they are not recopied into every new semester archive. The descriptor binds each page to the selected semester and current-term identity. Existing completed whole-JSON/page archives keep their original content and hashes. Unconsumed preparations started with the earlier unscoped page protocol must be abandoned and prepared again after this release; do not mix old manifests with new scoped pages. Acceptance still checks target term ID/sort order against the complete database catalog.

The server stores the exact normalized plan hash and an immutable capture descriptor hash. The assembled snapshot hash is recorded separately after the native archive verifies all source pages and protected output. Existing whole-JSON snapshots keep their original hashes. Cancellation is allowed before acceptance; it does not change people or
the current term. Changing an already frozen proposal requires cancellation and
a new transition identity. Receipts are idempotent and recheck current authority.
Global command registry and source uniqueness prevent cross-family collisions.

`/v1/admin/transitions/status` takes
`{environment,generation,principalId,transitionId}` and returns the plan, version,
state, archive status and refresh dependencies. It stays readable while paused.
The response also reports `needsArchiveSetup` if no active principal holds
transition authority, and `hasTransitionAuthority` for the viewer. These
indicators do not establish provider readiness or grant permissions. If setup
is missing, arrange an authorized archive custodian and a private archive
consumer before relying on **Refresh progress**. Confirm the source snapshot
and verified archive through the normal claim and acknowledgment workflow.
Do not infer completion from a command's original `pendingEffects` receipt.

## Durable workflow and archive contract

States are `proposed → archiving → ready → publishing → complete`; unaccepted
states may become `cancelled`. Only one unfinished proposal may be prepared at
a time, and active leases on existing publication jobs block preparation or
acceptance. New commands after the snapshot invalidate acceptance; cancel and
prepare a fresh proposal instead of applying stale people/event state.

The private archive consumer claims
`/v1/admin/transitions/archive/claim` with environment, generation, principal,
worker and transition identity. It receives an immutable capture descriptor and its hash with a bounded lease. The native consumer reads the descriptor’s frozen pages, verifies each hash and reconstructs the source snapshot before any archive write. Existing whole-JSON claims retain their earlier response shape. A stable transition binding must identify the
same archive on retry. An expired archive claim may be renewed because every
write is constrained to that same immutable snapshot; the archive provider must
never overwrite a different hash or create duplicate files after an unknown
creation result. This is different from mutable frontend publication leases.

The injected `TransitionArchivePorts` provider performs bounded writes and
returns either a durable continuation or final completion. It must verify a
private, protected, values-only archive against the hash. Only then may the
consumer ACK with the original claim and proof. The Worker records the principal,
worker, hash and archive receipt. A continuation or failed protection/read-back
never advances the workflow. Lost ACKs reconcile the verified stored completion,
including after lease expiry. The native Google host below implements the provider with an explicitly bound
private workbook. Local provider tests are not evidence of live Google behavior.
Hidden tabs alone are not private storage.

Acceptance rechecks archive completion and the exact reviewed source revisions,
then atomically changes the current term, applies only explicit person changes,
keeps previous membership and profile history, saves old/new term rosters and
creates the reviewed events and immutable event rosters. It closes old-event
intake without deleting old attendance, requests, decisions or event history.
Manual Leadership contacts remain intact. Generated events receive individual
registered child receipts/audits in the same transaction, preserving event-roster
command identity. Any failed write rolls back the entire acceptance.

Acceptance can precede the first Sunday and LLAB. On a fictional schedule,
verify that acceptance immediately makes the new term current, preserves
all future event dates and creates 48 future roster policies for 16 weeks.
Do not move the calendar earlier to make the roster current.

The accepted workflow remains `publishing`. It enqueues one `frontend.refresh`
and one `forms.refresh` effect. `transition.complete` succeeds only after both
normal consumers have verified their work and marked those exact effects done.
A Form rebuild continuation is never a completion receipt. Retrying does not
advance AS years or recreate events a second time. There is no automatic purge
of archives or history; a retention/cleanup policy is separate from this flow.

## Bounds and recovery

Plans cover at most 500 explicit changes and 60 generated events; the existing
64-KiB HTTP request bound also applies. Large plans must be reduced to a reviewed
supported scope, not split into independently accepted transitions. Frozen source pages
are bounded to 5 MiB total, with a 6-MiB assembled snapshot bound. Mutations use set-based JSON SQL rather than one query per
person/event. A 60-event acceptance measured 34 prepared statements locally, below the 50-query per-invocation budget. This does not measure hosted CPU, daily rows or sustained capacity; record those before activation.

A failed archive retains its continuation and stable source hash. A stale plan
requires a new reviewed preparation. An accepted transition has no automatic
rollback: preserve its receipt/history, keep operational inputs fenced if its
publication fails, and resume the same normal consumers. Reverting code alone
does not restore a prior term. A reviewed data restore requires a verified backup
and proof that accepted writes are not discarded.

The confirmed Sunday policy automatically finalizes blanks as A and unresolved
denials as U at 17:00 Indianapolis, including missing Flight reports. The
[separate closeout workflow](D1_SUNDAY_CLOSEOUT.md) preserves presence and pending
requests, records causal corrections and must finish before term preparation or
acceptance. Transition commands themselves do not manufacture attendance facts.

## Native staging maintenance host

The optional `SHAMROCK_V3_MAINTENANCE_CONFIG` is a JSON string in the existing
private configuration file. It stays file-owned, rather than being copied into
Script Properties. Import pauses intake, frontend publication and maintenance;
resuming either of the other consumers does not resume maintenance. The existing
flush invokes suppressed notification planning only when maintenance is enabled.
Enabling maintenance creates no additional trigger or Google file. Its notification planner stays suppressed. The current staging manifest also contains the mail scope for the independent [owner-only MailApp rehearsal](D1_OWNER_MAIL_REHEARSAL.md); that scope does not enable operational delivery or make maintenance itself a mail sender.

The strict binding contains `version: 1`, `environment: 'staging'`, the current
`generation`, `enabled`, optional `closeoutEnabled` and `rosterRefreshEnabled` (both default false), the exact review marker
`EXISTING_PRIVATE_MAINTENANCE_REVIEWED_FOR_STAGING`, `principalId`, `workerId`,
`sourceResource`, `stateFileId`, `archiveSpreadsheetId` and `archiveExpectedTitle`.
The resources must already exist, be separate from current frontends and transport
storage, and belong only to the executing automation account with owner-only
permissions. The title must identify staging. The state JSON starts with
`{version:1, environment:'staging', generation:CURRENT_GENERATION}`. Keep actual
bindings outside Git. The archive is a private operations workbook, not an extra
visible tab in the normal Main or Excusals frontend.

Versioned entry points:

- `shamrockV3StagingMaintenancePause()` and `MaintenanceResume()` control only this
  consumer. Resume validates all resource bindings and sharing; it does not open
  Forms, resume D1 or enable mail.
- `shamrockV3StagingNotificationsPlan()` runs the bounded suppressed planner.
- `shamrockV3StagingTransitionCommand({commandId,operation,payload})` signs the
  reviewed command. For `transition.prepare`, repeat the exact same command while
  the result is `preparing`; each call advances one durable source or calendar
  page and submits the reviewed command only after capture completes. It requires the actual active Google user to be the intended
  automation account; a scheduled trigger's effective identity is insufficient.
- `shamrockV3StagingTransitionArchive(transitionId)` advances one saved chunk.
  Repeat the same invocation while its state is `capturing`, `continuing` or `verifying`.
  No acceptance or completion command is silently invoked.

Each transition has deterministic Directory, Leadership, Attendance, Excusals and
recovery tabs in the archive workbook. Each uses a native Table, stable machine
headers, display headers and a strict whole-sheet protection. The recovery tab
is hidden for presentation, while owner-only file sharing supplies privacy.
The values come from the frozen D1 snapshot, not from a possibly lagging frontend.
Recovery rows retain the exact JSON plus distinct assembled snapshot, frozen
page descriptor and plan hashes, frozen local date
and reporting-policy version. Photos archive their URI as a literal value; active
file chips, validation and editable inputs are not duplicated into historical
values-only tables. Existing history is never deleted.

The writer handles at most 50 ordinary rows or ten recovery rows per call and
persists its cursor under the ScriptLock. Read-back is independently resumable
with the same bounds, inspects `userEnteredValue` and rejects formulas. It pins
the archive's Drive revision across verification and rechecks all Tables,
protections and complete ACLs. Revision drift stops for review, not automatic
rewriting. Drive files are not technically immutable: the owner can still change
them, so the checks detect drift rather than claiming an unchangeable provider.
An ambiguous write reuses the same tab identity and chunk. A lost ACK retries
verification without writing a second archive. The native consumer retrieves at
most four frozen pages per call and saves each verified page before proceeding.
It verifies the complete descriptor, ordered page hashes, byte lengths and final
manifest before any Sheets write. After assembly it replaces the page checkpoint
with the exact snapshot and separately retains its assembled hash and descriptor
hash. Resume verifies the stored content; lease renewal must preserve both source
identity and hashes. Checkpoint storage has an 8-MiB bound and each provider request
is bounded; oversized snapshots stop without truncation.

Local native-host tests cover default pause, active-user identity, owner-only
sharing, ambiguous writes, literal grid read-back, native Tables, resumable
verification, formula injection and revision drift. Live OAuth, Google Table
creation/rendering, permissions, recovery and real-data historical reporting
still require a separately reviewed staging rehearsal before parity is claimed.


Native archive date and percentage columns retain explicit date/percentage number
formats after Table creation. Private checkpoint persistence compares canonical
JSON content before writing and reads back the uploaded content plus fresh
owner/ACL metadata afterward. A delayed metadata-only Drive version increase is
not treated as a conflicting content edit. Changed content still fails before
overwrite. These are content/concurrency checks under the host's ScriptLock,
not a claim that Drive offers atomic version compare-and-swap. The archive's
separate multi-chunk verification still stops on provider revision drift.

## Bounded preparation and frozen page transport

Migration0012 adds an immutable preparation/page journal and transition binding. It does not rewrite earlier proposals, accepted transitions, archived snapshots or hashes.

A new `transition.prepare` command must first complete its bounded capture. Send the same command envelope to `/v1/admin/transitions/prepare/begin`. The response contains `preparation: {commandId,state,sequence}` (or the already committed receipt on an authorized retry). Repeatedly POST `{environment,generation,principalId,commandId,expectedSequence}` to `/v1/admin/transitions/prepare/step`, using the returned sequence until state is `complete`; then submit the original envelope to `/v1/admin/transitions/commands`. The command and reviewed plan remain unchanged throughout.

Each capture invocation freezes one frontend data page, or calculates one training week’s three events after the data pages are complete. It never reads the full attendance snapshot in one Worker invocation. Preparation, source revisions, the registered adapter and current transition authority are rechecked on every write. The final committed transition still requires no competing proposal, publication lease or active closeout. Capture itself creates no operational command, term, event, notice or publication effect. Immutable page receipts make a lost response resumable at the same sequence.

A source change during capture invalidates that draft. Abandon an unconsumed draft through `/v1/admin/transitions/prepare/abandon` with environment, generation, principalId and commandId, review the new source, and use a new command identity. Abandonment retains captured evidence; it cannot erase a consumed transition. Four unfinished drafts per actor and32 total retained preparations bound accidental accumulation. There are at most512 data pages and5MiB of captured page content per preparation; weekly event material is separately bounded to20 pages of256KB. A capacity failure requires explicit retention review, never silent deletion of archived evidence.

New archive claims return `snapshotTransport` with contract version `transition-snapshot-pages-v1`, `descriptorHash`, and initially `snapshotHash: null`. The descriptor binds the coherent frontend manifest, ordered page hashes and final verification. Read each page through `/v1/admin/transitions/archive/page` using the normal claim identity plus `sequence`. This is a read-only, lease-bound operation. The pure `assembleTransitionSnapshot` helper verifies the descriptor and every page, reconstructs the original frontend snapshot and computes `assembledSnapshotHash` over its exact JSON. A descriptor digest is **not** a historical snapshot digest.

The native consumer retains the assembled snapshot and its hash before writes, checks that hash when resuming, and includes both `descriptorHash` and the actual `snapshotHash` in the protected/private/values-only archive ACK. The Worker verifies the descriptor binding and records the adapter-verified assembled hash separately; later retries must use the same hash. Previous whole-JSON archive claims and proofs retain their original behavior.

Final acceptance uses the frozen Directory/term/flight policy catalog and prepared event pages. SQL consumes those prepared event rows directly inside the existing atomic acceptance transaction; the Worker does not deserialize and repeat all historical attendance or event roster IDs. Training schedule rules and daylight-saving validation remain the same. This preserves the old term, its attendance and requests, and creates the new term only after archive verification.

Synthetic and private local real-data rehearsals validate this protocol. Hosted CPU, native chunk assembly and full archive readback must pass separately before claiming a real-data transition ready; local timings include SQLite work and are not a Cloudflare Free-tier CPU measurement.

## Production semester handoff

1. In Semester planning, select **Next semester**. Import the approved OPLAN, check duty titles,
   reporting lines, exclusions and vacancies, then add the assignments.
   Leave the remaining Flights empty if the incoming staff will place cadets.
   Check the first Sunday and week range. Prepare the reviewed plan.
2. A full administrator checks the frozen semester and confirms **Back up
   and activate**. Preparation, viewing and refreshing do not authorize
   activation. The signed original workbook timer polls the private queue
   through `/v1/admin/permissions/semester`. Only the configured permission
   publisher can advance it. No separate verifier account is needed.
3. The installation's private Durable Object saves values-only pages outside
   D1 under `semester-backup:<descriptor hash>`. Storage rejects different
   content at an existing key. Before acknowledgment it reads the copy,
   verifies the descriptor and every page, reassembles the coherent snapshot
   and records its hash. There is no web download or delete route. For a
   recovery rehearsal use a custodian-controlled offline copy and concatenate
   the chunks for each page in offset order. Verify the manifest and assembled
   hash against the transition receipt before using any records.
4. Google verifies original workbook protections for the exact command.
   The transaction rechecks the source revisions, administrator, chart,
   archive and access policy before switching. Training dates do not gate
   the switch. Forms, workbooks and the current access policy must acknowledge
   publication before automatic completion. Monitor Semester planning and
   System tools. See [publisher recovery](D1_MANAGED_FORMS.md#production-semester-handoff).
   If the review is stale, cancel the preparation and review the saved draft
   again. If publication is pending, repair the publisher and let it resume.
   Never repeat activation or clear a private checkpoint to force completion.
5. A successful switch starts [OGV folder setup](TRAINING_FEEDBACK.md)
   in the background. Confirm **Archiving originals** under **Feedback →
   OGV records → Drive folder**. If setup is pending, allow the automatic
   retry. Drive setup runs independently of the outgoing semester backup
   and does not hold up Flight assignments.

If activation stopped before the switch, check **System tools** and the
current semester. When the saved plan shows **Backup verified** and the
source has not changed, choose **Start** on that same plan and confirm
**Activate semester**. This uses the existing verified archive. The Google
publisher checks access again for the new confirmation. A stopped attempt
does not authorize a retry. The database checks the source, permission
policy and chart in separate statements in one transaction to stay within
D1 expression limits. Failure of any check rolls the entire transaction back.

6. Reopen Semester planning after activation. Confirm the active roster
   totals match the reviewed placements. Open a Flight under its Squadron
   to plan changes. Check that saving a shared draft leaves the published
   totals unchanged and that **Resume shared draft** restores the moves.
   The active board is separate from the next semester draft. Full admins
   and verified current Wing and Operations Group commanders and deputies
   may save and publish. Verify **Flight assignments** in the sidebar and mobile
   menu. Confirm it opens a dedicated page at `/flight-assignments` or
   `/me/flight-assignments`, including after a reload. Open a Flight from
   **Semester planning** and check the roster focus, unsaved edits prompt
   and browser Back. **View as** checks the selected person's current rights and the
   administrator's active audit entry. In a fictional session, check that a
   selected commander can save and publish and that the receipt retains the
   delegation. Verify that a dual OGV and Wing administrator account must select
   **View as administrator** to open the board and loses it on **Exit view**.
   Activation is unavailable during View as. Confirm the shortcut disappears for an
   ordinary cadet. Squadron command and scoped grants alone do not confer
   planning rights. The board omits private contact and access fields. An optional
   `excludedPersonIds` list keeps semester exclusions out of balancing.
   Each save compares the shared revision and the current roster. An already
   assigned command seat cannot be moved on this board. A first publication
   can record a verified leader's audit identity without granting admin access.
7. Rehearse in isolation with an empty roster, a revoked actor, competing
   drafts, a stopped publication and a later swap. Verify unchanged historical
   rosters and new versions for affected future managed events. A move cannot
   remove a cadet with existing event evidence. Verify normal attendance
   intake resumes when the first eligible cadets are placed.
