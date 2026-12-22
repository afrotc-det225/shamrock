# Flight and Squadron catalog administration

Migration 0015 adds reviewed catalog commands and immutable submitted Excusal
ownership. This is isolated staging code; it does not authorize production
migration. Apply the migration and matching Worker/Google adapter release while
paused, with the usual tested backup, exact migration ledger and provider checks.

## Read, prepare and apply

`POST /v1/admin/catalog` uses the signed bridge with
`{environment,generation,principalId}`. It requires current Wing
`directory.manage` authority and returns a coherent audit revision, Flights,
Squadrons and their catalog versions. Existing imported catalog rows start at
version 1. A new stable ID uses expected version 0. Retired Flight IDs remain in
the returned catalog as versioned tombstones.

The pure `prepareCatalogCommand` helper in
`packages/domain/src/organizational-catalog.ts` prepares a normal audited command
from that captured catalog, the configured actor/source envelope and one explicit
change. No person, Flight or Squadron is identified by a sheet row number or a
label match. The supported command payloads are:

```ts
// POST /v1/admin/commands
{ operation: 'flight.upsert', payload: {
  flightId, label, squadronId, active, expectedVersion, reason
} }
{ operation: 'squadron.upsert', payload: {
  squadronId, label, expectedVersion, reason
} }
```

Use the ordinary command envelope, current staging generation and registered
source. Review the exact command in an owner-private file before submission.
When role permissions are enabled, route the reviewed file through the existing
private permission control request (`action: 'command'`, `commandFileId`,
`commandSha256`, `stateSha256`, monotonic `requestId`). See
[D1_ROLE_PERMISSIONS.md](D1_ROLE_PERMISSIONS.md). The native host normalizes catalog
commands with `parseCatalogCommand` before hashing, closes and reads back the
actual Google edit protections, and attests the exact command/policy revision.
It then commits the command and publishes the resulting permission policy.
A direct CLI write without that fence returns `PERMISSION_FENCE_REQUIRED`.

Every create, rename or reparent requires Wing Directory management. With trusted
permissions enabled, it also requires current explicit permission-manager
membership and the native fence. An ordinary Flight Directory manager cannot
reshape the hierarchy. Current principal/source/generation and versions are
rechecked in the same transaction as the catalog, receipt, audit, permission
policy and refresh jobs. Retry an interrupted command with its original ID and
body; never increase its expected version automatically. Replays recheck current
authority and return the same receipt without duplicate effects.

## Change behavior

- A Flight can move between existing Squadrons without changing its stable ID,
  people, submitted requests, original observations or captured event rosters.
  Current Directory/Leadership scope follows the new hierarchy. Future managed
  events receive a coalesced roster-refresh request; started events retain their
  captures. Publication waits for pending future roster work to finish or receive
  explicit review.
- A Flight rename updates its current label and roster token. Exact canonical
  current `Flight Commander` / `Deputy Flight Commander` titles prefixed by the old
  Flight label follow the new label in that Flight's Directory profiles and
  matching manual Leadership contacts; optional `Cadet` prefixes are preserved.
  Every affected Directory profile advances once when its Flight label or Squadron assignment changes, including retained inactive profiles. Role rewrites share that same increment; changed manual contacts advance their own version. The catalog audit lists each
  before/after role label. Generic role titles and arbitrary prose remain intact.
- A Squadron can be created or renamed without reassigning its Flights. Blue and
  Gold are the existing operational queue/policy names and cannot be renamed by
  this generic command. Changing those names requires a coordinated operational
  policy and presentation change. Creating a catalog Squadron does not turn it
  into an operational Blue/Gold decision queue.
- Retirement is allowed only for an unreferenced Flight. Directory profiles,
  memberships, event selections, requests, explicit grants, retained event/term
  captures and other foreign-key references block it. No cascade deletes evidence.
  The retired stable ID, last catalog value, audit and version remain available;
  a reviewed reactivation uses that retained version. Squadron deletion is not
  supported.

The catalog permits at most 50 active Flights, 20 Squadrons and 1,000 returned
Flight identities including retirement tombstones. Labels are bounded, trimmed
and case-insensitively unique within their echelon. Each command queues the normal
Main/Excusals and Forms refreshes. Canonical label changes do not create attendance
facts or send mail.

## Submitted Excusal ownership

The legacy handler saved the submitted Squadron on the request. The redesigned
request now retains the same responsibility independently of later Directory or
catalog changes. Each accepted submission atomically captures its Flight ID,
Squadron ID, Flight/Squadron labels and capture provenance. Decisions never change
that capture.

Migration backfill first matches an unambiguous retained adopted legacy
`record.squadron` to the catalog and preserves its original Flight label. Those
rows are labeled `legacy-source`. Otherwise it records the hierarchy observed at
migration and explicitly labels it `observed-migration`; this is not a claim about
an unavailable original historical label. New responses are labeled `submission`.
Original import rows and source evidence are never rewritten. Review aggregate
counts by provenance and any observed fallbacks before a hosted release.

Blue/Gold publication, decision authorization and notification routing all use
this captured Squadron. After Alpha moves from Blue to Gold, a previously
submitted Blue request remains on Blue, editable by the current trusted Blue
commander; a new request belongs to Gold. Current explicit grants retain their
explicit authority. Cadet reassignment does not manufacture a new requester or
silently move a submitted queue item. Multiple simultaneous active memberships
still require review.

Delayed notification tasks retain their original version, status and reason;
only immutable captured scope is joined from the canonical request. This includes
tasks created before migration 0015. Messages go to the current trusted commander
of the captured Squadron. Owner-only rehearsal uses the same routing validation.
A missing capture in a current v15 snapshot fails closed instead of choosing the
cadet's current Squadron. Older retained snapshot artifacts without these fields
use their already-frozen catalog; they are not reinterpreted with a new live one.

Historical source reports remain the original label evidence. Catalog operations
do not rewrite event-version/person/Flight identities or retained semester/archive
snapshots. Current Directory labels are intentionally current catalog values. Their profile version tokens advance atomically on Flight rename/reparent or a parent Squadron rename, so the native publisher can update labels and retain stale human drafts as conflicts. Unrelated profiles and no-op catalog updates do not change profile versions. Trusted role membership is rebuilt against those same advanced versions inside the catalog transaction.

## Verification and recovery

Before using a hosted catalog command, verify the migration ledger, scope row
count, provenance counts, absence of unresolved mapping diagnostics and exact
private native permission binding. Review the command and any canonical role
label changes. After acceptance verify its audit/receipt, derived policy revision,
future roster queue, Forms choices, current Directory/Leadership labels and
Main/Excusals publication readback, including the protected Data Legend source choices and existing native dropdown types. The [catalog publisher](D1_FRONTEND_PUBLICATION.md#dynamic-flight-and-squadron-choices) updates those choices programmatically through the normal fenced refresh. For a reparent rehearsal, submit one request
before and one after; verify distinct original queues, decision permissions and
notification recipes. Keep mail suppressed unless the separate reviewed owner
rehearsal is active.

If a publication or permission update is interrupted, retain its private
checkpoint and provider fence, then use the existing reviewed recovery workflow.
Do not undo catalog rows directly or recreate commands to force a retry. A failed
D1 assertion/audit rolls back the entire catalog batch. A provider failure after
commit leaves durable pending work and the saved receipt.

Focused tests include stable identity/version conflicts, retirement restrictions,
revocation/audit rollback, role-title changes, future roster refresh, old/new
Squadron authorization, exact legacy-source/fallback backfill, delayed messages and
missing-capture failure. The enabled fenced catalog fixture uses 37 prepared D1
statements, below the repository's reviewed 50-statement comparison limit. This
is local SQL evidence, not hosted CPU or daily billing evidence. No paid service
or additional provider resource is required by these commands.

## Web Leadership and semester planning

**Leadership → Job roster** lists positions, office symbols, and the people
assigned to each position. Selecting an occupant opens that appointment’s
contact details. Office symbols may be shared by several positions. Vacant
positions remain visible in the roster.

Wing Directory managers can open **Leadership → Edit organization** to
work on the full chart or the searchable **Positions** list. Both use the
current semester’s Flight and Squadron labels and exclusions. Select a
position to edit its office symbol or add a direct report. For a custom
position, edit the duty title or use **Change** beside **Reports to** to
select a new parent. Move direct reports before removing a position.

For a current cadet position, choose **Assign cadet**, **Replace**, or remove
the occupant. **Add another cadet** supports shared appointments. Flight and
Squadron command choices use the corresponding roster. Cadre contacts stay
in Leadership contact management. **Apply changes** updates the preview.
Check **Review assignments** and **Save assignments** to update Directory
duty titles. An access-bearing change requires a permission manager and the
reviewed native command workflow in [Role permissions](D1_ROLE_PERMISSIONS.md).
Renaming or removing a position alone leaves Directory titles unchanged.

Test with fictional records. Replace one holder, undo it, then clear and
refill the seat. Verify that unrelated appointments, ranks and Flights stay
intact. A concurrent roster edit must reject the entire save. Check the
Directory after refresh. Use **Semester planning** for future assignments.

To start with the OPLAN’s job table, export its spreadsheet version as CSV or
TSV. In **Edit organization**, choose **Import** for the template. Include
`Position` and `Office Symbol` columns. Add `Reports To` with the exact parent
appointment title when the file covers several branches. Choose a default
reporting position for new jobs with no parent in the file. **Preview import**
shows the combined changes. **Undo** reverses the entire import in one step.

Before **Save organization**, select the change count to check affected
assignments and reporting lines. A rename can leave a job vacant. Closing
and discarding edits leaves the live chart unchanged. To verify without
writing, add a test position locally, confirm it appears under the chosen
supervisor, undo it and check that the save button is disabled.

Use **Semester planning → Permanent catalog** to create or rename
catalog entries and to reassign a Flight to another Squadron. Review the exact
change and reason. When native permissions are enabled, download the reviewed
command and apply it through the private native permission-manager workflow
described above. Reopen the catalog after the manager publishes the update.
This keeps roster and Google protections synchronized. The existing limits
on Blue and Gold names and retiring referenced Flights still apply.

### Share a semester draft

Use **Save draft** on the semester page or **Save shared draft** inside
Leadership or Flights. The time beside the button confirms a server save.
An incomplete schedule, unassigned cadets and unresolved names are allowed.
Close the preview with **Save and close** to keep changes or **Discard edits**
to return to your last local plan.

An authorized Wing administrator can open **Resume draft** or **Plan Flights
and Squadrons** from the saved summary. Recheck names, the current Directory
and the chart. A saved review never transfers the previous editor's approval.
Use **Add assignments to plan** before reviewing the semester for preparation.
Saving is separate from preparation, archiving, activation and publication.

Changes are shared on explicit save. If a newer save wins, keep a record of
the edits you still need, select **Load latest**, confirm replacement and
reapply them. To remove the shared copy, resume it and confirm **Remove shared
draft** on the semester page. Closing an editor or removing an import alone
does not remove the shared copy.

### Import a semester

1. Check the active Directory and the Flight and Squadron catalog first. Open
   **Semester planning → Import OPLAN and assignments**. You can use either
   file alone. Spreadsheet-only imports keep the chart and unchanged duties.
2. In Google Docs choose **File → Download → Microsoft Word (.docx)**. Use the
   whole OPLAN (up to 12 MB). SHAMROCK reads the Cadet Wing Positions tables,
   including continued tables and grouped Flight officers, and looks for
   reporting statements in numbered duty descriptions. Check the semester
   and open **Wing diagram** or **Flight diagram** to verify each image.
   Zoom in for small labels and close the viewer to return to the import.
   A separate PNG or JPEG of the Wing diagram also works.
3. Choose the Flight spreadsheet. Use the first visible worksheet of an XLSX
   (up to 4 MB), or CSV or TSV (up to 512 KB). Use one header and up to 2,000
   rows. Use Name and Flight, or one column per Flight such as Alpha and Bravo.
   The Flight matrix can include a left column for FLT/CC and Flight Members
   and a Key column on the right. A unique surname or initial and surname
   suggests a match for review. Select the cadet name to change it. Duplicate
   surnames require a choice. Full names or Cadet ID reduce manual checks.
   Squadron checks the Flight’s parent. Duty title adds appointments. Repeated rows must agree on Flight.
   Choose **Match columns** to adjust how headings map to fields.
   Select a column or **Skip** for each field and choose **Apply columns**. Export calculated
   values to CSV if formulas have no saved results.
4. Select **Preview assignments**. With chart reading enabled, only the
   displayed Wing and optional Flight diagrams go to OpenAI, including names
   and ranks. The source files stay in the browser. Disable chart reading to
   use tables and text alone. A diagram-only OPLAN requires chart reading.
   If unavailable, try a smaller chart or use a table and add missing jobs.
5. Use the full **Leadership** preview and job roster. Select a highlighted
   office or jump to a correction from the summary. **Review** lists source
   notes and problems. Check titles, reporting lines, vacancies, ranks and
   shared duties. The positions table takes priority. Diagrams can supply
   additional positions and resolve repeated Flight symbols. Check conflicting
   initials with the roster owner before choosing a match. Search for the cadet
   or leave the position vacant. Keep the Wing Commander position even if vacant.
   **Review** shows previous duty titles beside the corrections, or below
   them on a phone. Check the list before clearing those titles. Source
   diagrams remain available during the original import session.
   In Leadership use **Flight roster** to open the full list of cadets.

   Check that the Operations Group Evaluations chief (225 OG/OGV) and
   deputy (225 OG/OGVD) each appear once, with the deputy under the chief.
   The importer recognizes “Evaluator” and “Evaluations” and separates a
   symbol printed in parentheses from the title. A unique matching duty
   description can supply a missing symbol. Review symbol conflicts in
   the position editor.

   Compare each deputy with the corresponding commander, chief or advisor.
   The importer checks titles, duty descriptions and diagram labels before
   using a more specific deputy symbol in place of a shared one. When the
   table already supplies a distinct symbol, review any conflicting diagram
   value before changing it. A table-only preview retains shared Flight
   symbols when the document text gives no distinct deputy symbol.
   The Senior GMC Advisor belongs to the Wing command office. Open the
   position to see the written reporting line to the Deputy Wing Commander.
   The Deputy GMC Advisor appears beneath the Senior GMC Advisor.

   Verify that PA/PO, Uniform and Supply officers appear beneath their
   respective Flights even when the command seat is vacant. The editor
   retains the functional reporting instruction from the OPLAN. Compare a
   short symbol such as DOAU with the Flight name before accepting a
   flagged mismatch. Saved drafts retain manual edits. To apply new rules
   to an earlier draft, correct its positions or reimport the OPLAN and
   review the replacements before saving.
6. Open **Flights** or use **Plan Flights and Squadrons** without files.
   Start with an empty Flight roster each semester. The OPLAN can place
   Flight officers and a spreadsheet can supply some or all other placements.
   Use **Edit Flights and Squadrons** for semester names in Leadership and
   to exclude Flights from the plan. Excluding a Flight returns its cadets to
   Unassigned and hides its OPLAN positions. Reinclude it to restore the jobs.
   Catalog names continue to identify attendance, permissions and excusal
   queues. Check the number of cadets by AS year in each Flight. Scroll
   the board to see the last member in each roster. On phones use the
   Squadron shortcuts to bypass a long unassigned or excluded list.
   **Balance unassigned** places remaining active cadets into the smallest
   included Flights, using AS year to break ties. It skips Abroad and keeps
   existing placements. Check Flight order from Alpha through Foxtrot. Filter
   by AS year or sort by last name. Select a cadet for destinations, **Swap**
   or **Exclude this semester**. Dragging to a Flight changes membership.
   On a long roster, drag a cadet toward the bottom edge to scroll down
   to the next Squadron. Check the reverse direction at the top edge.
   Verify that scrolling stops in the middle, on drop and on cancellation.
   On touchscreens, check that a swipe scrolls, a tap opens the picker and
   a short hold lifts a cadet. Drag to a different Squadron and release
   over a highlighted Flight or vacant seat. Verify the destination and
   cadet counts. Check that adding a second finger cancels the move.
   Selecting or dropping on **Commander** or **Deputy** fills a vacancy.
   Confirm that named OPLAN seats and spreadsheet command duties appear
   once. A column-per-Flight roster can label rows FLT/CC and FLT/CD or
   Flight Commander and Deputy. Remove a manual duty with its X to retain
   membership. Escape closes the current picker and keeps the board open.
   Check duplicate assignments and correct locked placements
   in the OPLAN preview or individual exceptions. Exceptions take priority.
   Check **Excluded** for inactive, dropped, commissioning and abroad cadets.
   Manual reasons apply to Flight placement only. To change actual Flight
   Path status, use an individual exception. Restoring a manual exclusion
   returns the cadet to Unassigned. Check that balancing leaves excluded
   cadets alone, that **Undo** restores membership and duties together and
   that a saved draft reopens with the same exclusions and command seats.
   Check unassigned cadets before continuing. They stay active but require a
   Flight to use the cadet workspace, attendance and excusals. Confirm the
   review, choose **Add assignments to plan** and inspect the draft chart.
   **Review imported assignments** reopens the draft. **Remove import** drops
   the local import and keeps individual exceptions. Reloading discards
   unsaved changes. Save the shared draft before leaving.
7. Review the schedule, progression and commissioning exceptions. Prepare the
   semester with the approved positions even when Flights are empty.
   Confirm **Back up and activate** to switch now. See the
   [active Flight workflow](D1_TRANSITIONS.md#production-semester-handoff).
   A conflicting chart edit or lost
   edit authority blocks activation. Reload, resolve the conflict and review
   a fresh plan before retrying.

Use fictional data to rehearse a DOCX containing a vacancy and a shared duty
with an XLSX roster. Confirm unresolved names block adding the draft. Check
a partial file leaves other cadets unassigned. Rename a Squadron, exclude
a Flight, balance, swap two cadets and undo. Check the total against the
active Directory and verify that locked duties stay assigned. Confirm
that preparation leaves the current chart unchanged and activation adds one
revision for the new term. Verify the new reporting lines, vacancies and
multiple appointments in Leadership. Cadre offices remain in place.

Include migrations through `0020` when releasing the matching D1 Worker and
web panel. Rehearse both an office-symbol change and a semester placement with
fictional data before release. Check the symbol in the occupant drawer, job
roster, and chart after a reload. After activating the placement, verify the
current cadet Flight and role in Directory, the derived Leadership view, the
Forms choices, and the protected Google Sheets readback. Verify the previous
semester archive retains its original records.

The **Signature Block** page follows Detachment 225’s *Adapting the T&Q for
AFROTC Cadets*. It uses the current published chart for office-symbol
suggestions and the cadet’s Flight symbol as a fallback. Confirm that a changed
symbol appears on the signature page after reload. Generate each format with
a fictional cadet, verify that the staff summary sheet includes an email
address and the memorandum for record uses the office symbol, and verify
that copying leaves Directory and Leadership records intact.
