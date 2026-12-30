# Historical source reports

The historical reader exposes the retained matrices from a completed migration-8 import. It does not reconstruct observations, replay decisions, merge source copies, or substitute today's roster or credit policy. The current reporting model continues to handle current operational facts; historical source reports preserve each archived result independently.

Both routes are signed JSON POST operations using the existing bridge HMAC. The supplied principal must currently be active and have a wing `frontend.read` grant. A flight grant does not authorize the entire archive. Authorization, generation and report evidence are read in one D1 batch. Paused staging permits these reads. Imports still marked `loading` are unavailable.

- `/v1/admin/history/list`: `{environment, generation, principalId}`. Lists at most 100 completed matrix copies with stable snapshot IDs, source titles, period labels, row/event counts and unresolved-row counts.
- `/v1/admin/history/read`: the same fields plus `snapshotId`. Returns one `legacy-source-report-v1` report. Unknown fields and a mismatched environment/generation are rejected.

These endpoints disclose the authorized report and retained roster, not raw Form responses, email/phone fields, native photo URIs or provider workbook identifiers. They create no jobs or notifications and require no additional paid service. Report reads remain subject to the account's free D1 read quota.

Each row has a stable source-occurrence key, an optional person ID and an explicit resolved/unresolved status. A missing historical identity is retained, counted and diagnosed. The report uses the saved matrix labels and source roster, including alumni. It does not infer original event eligibility from that roster. Each event column keeps its snapshot event ID and exact code; a current canonical event ID is included only when the import proved it. Repeated labels in different source copies never merge.

The pure domain calculator recognizes the complete saved production formula template for one of three evidenced policies: current credit, older credit with UR in the denominator, or older credit with UR neutral. It never evaluates arbitrary spreadsheet expressions. Historical wildcard treatment, including MU request variants, and zero-denominator result `1` are preserved exactly. Overall and LLAB calculations use the original column range; LLAB additionally applies the saved case-insensitive LLAB header mask. A range extending beyond populated event columns includes only retained populated events, with the remaining captured blank cells contributing no credit.

Each percentage contains the saved value, independently calculated value, policy version, exact source formula/range, covered and excluded event IDs, and comparison status. A manually entered value or unrecognized/modified formula keeps its saved value with `formula-unavailable`; it is never silently reinterpreted. A disagreement is reported as `saved-percentage-mismatch`. Excluded event columns remain in the row with their exact codes and an explicit diagnostic. This preserves saved history while allowing a separately versioned corrected report later.

`legacyHistoryTable(report)` produces a values-only, read-only sheet model with the usual seven fixed Attendance columns followed by events. Stable source row ID, person ID and identity status are hidden metadata columns. The native publisher below writes typed literal values, protects the entire historical view and uses native Tables. It never executes captured source formulas or assigns edit handlers to these rows.

A read is bounded to 500 rows, 128 event columns and 64,000 cells. Stored row payloads are limited to 4 MB, metadata to 256 KB and source roster to 1 MB; the final response is capped at 5 MB. A larger or inconsistent source fails explicitly instead of returning a truncated report. A source copy with an empty roster remains distinguishable from a reconstructed current roster.

Run `npm run build:v3 && node --test tests/v3/legacy-history.test.mjs`, then the repository checks before release. Synthetic tests cover historical policy differences, exact range exclusions, unresolved rows, changed/manual formulas, retained unknown codes, authenticated routing, revoked/insufficient grants, incomplete imports, generation binding and capacity limits. Real-data validation belongs only in ignored restricted local evidence; successful local reproduction does not establish hosted endpoint or Google presentation readiness.

The paged Worker reader calculates at most four retained rows per request, or
two when the retained report has more than 32 event columns, and
builds their shared report metadata once. Diagnostics remain attached to their
exact source row, and source indexes, literal formulas/codes, the 128 KB page
budget and continuation offsets are unchanged. This avoids rebuilding discarded
report columns four times; it does not relax authentication, source bindings or
capacity checks. Hosted CPU and quota measurements remain release-specific.
The SQL result uses the same two/four-row bound and does not return a discarded
lookahead payload. An existing checkpoint resumes from its exact saved offset;
changing page length does not restart, skip or repeat its committed rows.

The threshold includes ordinary 47-event retained semesters: the initial
four-row hosted requests succeeded but recorded cold samples of 10.085 and
10.529 ms CPU, above the Free tier's 10 ms request target. Six earlier two-row
68-event requests succeeded with a recorded maximum of 8.576 ms. These are
observations from the November 17 staging release, not a capacity guarantee
for all reports or the new threshold. Re-measure the deployed artifact.

This trades throughput for CPU headroom on semester archives. For the six retained
staging reports (510 rows, with 47 or 68 event columns),
one complete row pass grows from 130 requests to 256. The native scan/write/verify
sequence therefore grows from 390 to 768 row requests/continuations before
manifest, verification, layout, retries or revision restarts: 378 additional
Worker requests and bridge URL Fetch calls. Each continuation also retains its
Drive checkpoint and applicable Sheets checks; those provider calls must be
included in the quota budget rather than counting only bridge requests. The
five-minute scheduler remains paced, and the owner's bounded Continue action
still stops after 40 continuations or 210 seconds. Do not infer completion time
from row count alone. Google currently documents consumer-account limits of
20,000 URL Fetch calls/day, 90 minutes/day of trigger runtime and six minutes per
execution; account-wide usage from the operational system shares those limits.
See [Apps Script quotas](https://developers.google.com/apps-script/guides/services/quotas).
No paid tier or new scheduler is introduced.

## Bounded native History workbook

`createNativeHistoryRuntime` is exported by the isolated staging bundle. It creates read-only report tabs inside a separately provisioned private workbook and exposes `setup()`, `resume(bindingHash)`, `run()` and `pause()`. It does not create files, install triggers, change the operational Main workbook or send mail. The Main Dashboard can link to this workbook after the reports finish verification; no technical recovery tabs are added to Main.

Supply a new empty spreadsheet with its default `Sheet1` and a separate owner-only JSON checkpoint containing `{"version":1}`. Store the following JSON string under `SHAMROCK_V3_HISTORY_CONFIG` in the existing private configuration file. Use private runtime identifiers, never source-controlled IDs:

```json
{
  "version": 1,
  "environment": "staging",
  "generation": 1,
  "enabled": true,
  "resourceReview": "EXISTING_PRIVATE_HISTORY_REVIEWED_FOR_STAGING",
  "principalId": "reviewed-history-reader",
  "stateFileId": "PRIVATE_STATE_FILE",
  "spreadsheetId": "PRIVATE_HISTORY_WORKBOOK",
  "expectedTitle": "SHAMROCK History",
  "api": {
    "baseUrl": "https://reviewed-staging-worker.example.invalid",
    "keyId": "reviewed-readonly-key",
    "secretProperty": "SHAMROCK_V3_HISTORY_READER_SECRET"
  }
}
```

`api` is optional and defaults to the bound staging host. A separate real-data staging Worker must use its own reviewed origin/key and named private Script Property; credentials never appear in configuration JSON. Its principal needs Wing `frontend.read`. The generation is explicit and must match the staging host. The configuration, checkpoint and workbook must belong to the effective automation account and have exactly one owner permission with no other sharing. Their types/title are checked, and the workbook/checkpoint cannot reuse the frontend, journal, maintenance archive or private configuration binding.

`setup()` verifies the bindings and checkpoint while setting `SHAMROCK_V3_HISTORY_PAUSED=true`. Review its returned configuration digest, then `resume(bindingHash)` enables only that exact configuration. A private bootstrap can pass the reviewed digest programmatically; no browser editor action is required by this runtime. `run()` is safe for an explicit scheduler to call: absent enablement it returns paused, and overlapping invocations return busy under the cooperative script lock. No human editor or historical actor is invented for these read-only publications. `pause()` stops subsequent continuations without deleting the checkpoint.

The staging globals expose `shamrockV3HistorySetup`, `shamrockV3HistoryStart`, `shamrockV3HistoryContinue` and `shamrockV3HistoryPause`. Start requires the active human account to be the automation owner and enables the exact reviewed private binding. Continue advances at most 40 bounded continuations over a maximum 210-second loop; it stops on pause, contention or completion. The ordinary five-minute scheduler advances one continuation and does no history IO while paused. Global staging pause also pauses History. These administrative controls do not add sheets or menus to Main.

For a separate Worker key, the optional `shamrockV3StagingImportCredential` supports one-time programmatic delivery from an owner-only temporary JSON file into a named Script Property. Its root configuration pointer `SHAMROCK_V3_CREDENTIAL_IMPORT` contains only `{version:1,fileId,requestId,sequence}`. The separate delivery contains `{version:1,environment:"staging",generation,requestId,targetProperty,workerOrigin,keyId,secret,expiresAt}`; expiry is Unix seconds within the next hour. Read the key from 1Password directly into process memory when creating that private delivery, never into source, command arguments or a shared configuration file. The target must exactly match either the current host bridge or the configured History reader. Import requires the active automation owner, pauses all staging services, checks both files' ownership/sharing/version, verifies the saved Script Property and moves the temporary delivery to Trash. Its receipt contains no secret, and interrupted cleanup can retry without importing a different key. Remove the nonsecret pointer after completion. This replaces copying environment files during setup; vault custody remains a separate handoff check.

The publisher calls only `/v1/admin/history/list` and `/v1/admin/history/page`. Each continuation processes at most eight retained matrix rows. It first collects source row positions, then writes compact rows in their original source order, then reads every literal row back against the same immutable source digest. It does not fetch the whole-report API or reconstruct historical rosters. The private checkpoint contains bounded metadata, stable row positions and progress; it never stores the full report. Its 128 KB bound fails explicitly before further publication.

Each source copy gets a distinct tab even when period labels repeat. The tab stays hidden until every page, native Table and whole-sheet protection has been verified. The visible **History** index links completed reports and shows retained row and unresolved-identity counts. Only report tabs and the index are visible. Machine headers and source identity columns are hidden within report tabs. Current Attendance sizing is reused: 30-pixel visible rows, uniform 75-pixel event columns, 10-point body text, small wrapped event headings, frozen name columns and compact hidden AS Year/Flight/Squadron columns. Native Tables provide filtering and banding; familiar codes retain their colors. Read-only source cells have no editable dropdown controls.

Wide native Tables are created with their stable identity and range, then configured by `updateTable` in the same atomic Sheets batch. A real-data staging rehearsal reproduced Google's HTTP 500 when the 78-column Table's column and banding properties were included directly in `addTable`; the create-then-configure batch succeeded with the same headings, colors and layout. This changes the API request shape without introducing manual styling or exposing a partly configured report.

Saved Overall/LLAB values and attendance codes remain literal, including old codes, blank values, manually entered percentages and text beginning with `=`. Numeric percentages use percentage formatting. Unknown codes and unresolved identities remain in the report with highlighted name cells and explanatory notes. Saved percentage notes distinguish verified formulas, unavailable calculations, mismatches and excluded columns. Exact source event labels remain in notes; only duplicate native Table display headings receive a numeric suffix. Source row IDs remain separate even when names match.

Unknown page/write results retain the cursor and retry the same immutable target. A lost final unhide/index response triggers complete literal re-verification before confirming that report. Changed source digest, revoked reader authority, changed sharing, unexpected native Table/protection or a formula discovered during readback stops progress. A workbook revision change invalidates every previous verification page and durably restarts literal readback from row zero, without rewriting any report value. This also handles delayed Drive revisions after the publisher's own Sheets writes. At most three revision restarts are allowed per report; continued changes stop for review. A changed value still fails comparison against the immutable source. Private checkpoint saves compare content and read back the result; Drive metadata drift alone is not an atomic compare-and-swap. The script lock coordinates this host, not arbitrary owner edits in the Google UI.

The seven native mock regressions in `google-history-native.test.mjs` exercise a separate read-only API binding, six independent reports, source-order preservation, literal formula-like text, native Tables/protections, compact layout, interrupted creation/final publication, missing authority, changed sharing/source content and tampered checkpoint/content. A local read-only rehearsal of the six imported real-data reports preserved all **510 rows**, including **6 unresolved source rows**, with exact saved row order and values. The largest eight-row response was **111,765 bytes**. This establishes local import/presentation-plan parity only; the actual Google workbook and account quotas still require hosted staging verification. Page reads, Sheets writes and Drive checkpoint calls use existing free-tier APIs; pace the scheduler and measure total account usage during that rehearsal.

Native literal verification reads each page's at most eight rows in one
[`spreadsheets.getByDataFilter`](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets/getByDataFilter)
request using exact numeric sheet/row/column ranges. Numeric ranges avoid repeating
long source titles in a URL. Returned grid blocks are matched by sheet ID and
`startRow`, independent of response order; missing, duplicate, unexpected or
misaligned blocks and formulas stop before advancing the saved verification
cursor. This reduces an eight-row page's row reads from eight provider requests
to one while retaining separate header, source-digest and workbook-revision checks.
Local provider-port tests cover reordered and coalesced blocks; native Google
behavior and the resulting quota use still need release-specific readback.


## Saved-formula computation bound

History calculation prepares each distinct exact saved formula and its column/LLAB
selection once per bounded report call, and normalizes each validated attendance
cell once for the credit rules. The prepared rules are local to that call; there
is no cross-request cache of source data, permission results or report output.
Source formulas, literal codes, row diagnostics, excluded-column evidence and
saved percentage values remain unchanged. The existing row/byte bounds and every
fresh authorization/source-binding check still apply.

A November 17 local comparison against the retained schema 15 fixture reproduced
every page and assembled report for all six archives, 510 rows and six unresolved
identities exactly. With two-row pages unchanged, a Node CPU benchmark parsing
cached real D1 responses anew and serializing each output reduced report-building
CPU by 37–51% and the complete local page-processing median by 5–18%. These
measurements exclude provider queries, bridge authentication and Worker isolate
startup. They are not a hosted Free-tier CPU pass: repeat cold/warm provider
measurements on the exact deployed release before claiming capacity.

## Native Dashboard

The roster chart shows AS years with current cadets. The attendance comparison
shows years with a measured percentage in any displayed term, including 0%.
After the next workbook refresh, check that historical groups remain visible
and empty years have cleared from both charts.

## Semester reports in the web panel

The semester selector presents one report per term, oldest first. It opens the latest term by default. The source is the newest completed capture of the main workbook's semester sheet. The matching backend matrix and historical external workbooks remain available through the existing evidence and native publication paths. Preserve the main sheet's literal codes, saved percentages, unresolved identities and blank cells. Never combine records from two snapshots by cell position. An unlabeled external copy requires a unique match on the complete event header sequence and roster identity labels.

After importing or correcting history, work from a verified private SQLite export.
The preparation command is offline and read-only. It checks the export environment
and requires an active Wing reader. Run it from the repository root. Staging is
the default.

```sh
npm run build:v3
node scripts/prepare-history-files.mjs /private/path/to/staging.sqlite .build/new-history-release
```

For an authorized production refresh, check the generation and source inventory
against the active Worker and explicitly select production.

```sh
node scripts/prepare-history-files.mjs /private/path/to/production.sqlite .build/new-production-history production
```

Use a new directory under `.build` with no symlinks. Both files contain private
data. The command prints only semester labels, counts and sizes. Compare each
report with its main workbook capture before publishing.

Publication is separate. Verify the account and the target Worker's existing
`HISTORY_FILES` namespace for the same environment. Keep production files out of
staging. Upload `files.private.json` first and verify its keys and hashes. Then
upload `catalog.private.json` to the same namespace. For each upload use
`wrangler kv bulk put --namespace-id <verified-namespace> --remote <file>`.
Keep the previous catalog and files for rollback.

The catalog upload also publishes the Wing chart averages computed from the same verified semester files. It contains only semester labels and aggregate scores by AS year and by semester. A semester with no counted source values has a null average. Keep all keys outside the static asset directory. Repeating publication of identical bytes is safe. Allow for KV propagation. If the D1 source inventory changes before the matching catalog is ready, the panel shows a publication error. Native History continues to use its existing bounded reader.

The catalog key includes generation and the exact D1 source IDs and digests. Each semester file is addressed by the SHA-256 of its bytes. The web API checks current Wing History access, catalog membership and the file digest. It rechecks effective access after the read, including actor/target checks in View as. Both the list and file use the existing authenticated session and no-store HTTP responses. The browser receives display fields only, can filter by name and flight locally, and cancels superseded loads. A scoped cadet must be denied even with a known version. After release verify each semester, the latest term's row and event counts, one report request per selection, no requests on filter changes and denial after access revocation.

### Name changes in retained Directories

The importer links an archived matrix row to its own semester Directory using surname, first name, AS year, flight and squadron. A difference in either the first name or the surname can be resolved when the school email has one current anchor and occurs at most once in each source Directory. Every retained Directory row for that email must share one consistent name component, recorded birth date and phone. Both name fields must be present. A missing or conflicting identifier keeps the historical row unresolved. Reports display the archived spelling.

For previously completed imports, the semester-file publisher applies the same proof from that import’s saved Directory records. The published link requires one matching archived roster row and one attendance row for the person. Private contact evidence stays in the offline preparation process. Rebuild the files from a verified export using `scripts/prepare-history-files.mjs`, compare rows, codes and saved percentages with the published versions, then publish the changed content-addressed files before updating the matching catalog. The original D1 import remains available as captured.
