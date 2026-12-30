# SHAMROCK Operator Runbook (Internal)

Before a website release, exercise the directory with a full roster, including missing portraits, long names and cadets awaiting assignments. For an authorized production-data replay, use a private local copy, block external services and discard private files afterward. Never publish screenshots of personal records. Confirm that a second tap on a different mark preserves the code and reason, single correction review identifies the cadet, and both Flight and Squadron decisions require confirmation. Switch the last request in a decision category, clear the filter and verify the request reappears. Add an event from All semesters, verify the roster, and review an individual AS400 exception and a renamed Flight in a draft. Check feedback photo controls and scroll through the final LLAB on a phone.

For a website guide release, run the [panel browser checks](../../apps/admin/README.md) against the production candidate before promotion. Use fictional accounts on desktop and phone. Verify sign-in help, common tasks with no assigned duties, a cadet awaiting a Flight, and both sides of each restricted action. Confirm that closing filters or editors leaves the guide usable. Search for a cadet and add a second event to an excusal. In Safari on a phone, open the guide and type a reason. Check that the guide moves out of the way, then resume it and confirm your text is still there. Check the confirmation after each submission. Check that the report counts only cadets marked present and the excusal form clears only after the site accepts it. Verify that finishing a guide changes only progress. After promotion, check signed-out help on both website addresses and confirm that protected guides endpoints still require sign-in. Never submit test attendance, excusals or feedback on the live site.

Verify that Google sign-in goes directly to the workspace with a 30-day inactivity limit.
On the email form, **Remember me** starts unchecked. Test both the eight-hour
default and the 30-day inactivity option with a password and an email code.
Confirm that a foreground visit extends only the latter and that passive refreshes
do not. Check expiration after a full idle window. Check that the session record, both cookies and the
sealed school identity expire together. Sign out and verify that the previous session
fails. The administrator workspace selector still expires after eight hours and sensitive
account changes still require recent verification.

This runbook describes how operators and developers deploy, operate, repair, and troubleshoot the established SHAMROCK system.

- Audience: operators and developers.
- Scope: operational procedures and safety checks.
- Non-goal: implementation details.

For production operations, use the [D1 and original Google files runbook](D1_PRODUCTION_CUTOVER.md). The numbered sections below describe the legacy installation retained for recovery. Coordinate a writer handoff before restoring legacy triggers or running legacy repair commands.

## Check Assistant record approvals

Build the domain and panel as below. Run the admin suite and `node apps/admin/tests/assistant-tools.browser.mjs` with Playwright Chromium. The tests use fictional records and a simulated model. Release the Worker and browser assets together. No database migration or new secret is required.

1. From a full Wing administrator account, ask “What can you do?” followed by “Who has admin access right now?” Deny the first request. Repeat it, allow once and check full administrators against current grants. Confirm that workbook access has its own timestamp or unavailable notice.
2. Use a fictional named cadet in a rehearsal. Confirm the exact fields and filter, then check the panel result. Verify no record values appear in a reopened chat. Check that View as and an account with only Wing read cannot use the tool.
3. Verify a separate model analysis requires **Send to OpenAI once**. Test a single edit with fictional data, cancel it at the second review and check that the original value is unchanged. After a failed or expired request, ask again. Check **System tools** for a receipt before retrying an interrupted save.

To refresh the separate Drive snapshot, run `scripts/read-workbook-administrators.mjs` with the backend file ID and a Google Drive read token supplied privately through its documented environment variables. Write the JSON only to the intended installation's private HISTORY_FILES key `assistant/admin-directory/v1`. The source workbook is read-only during this check.

## Website changes from Assistant

The coding workflow depends on the exact, committed hosted release. Build with Node 26, install root and admin dependencies with `npm ci` and `npm --prefix apps/admin ci`, then run `npm run check`, `npm --prefix apps/admin run build:domain`, `npm --prefix apps/admin run build`, `npm --prefix apps/admin test` and `npm --prefix apps/admin run build:hosted -- --release`. Build the client before the admin tests so that the proxy fixtures read the current assets. The isolated runner commits the proposed files only inside its disposable repository so that the hosted build checks the proposed source catalog. Run `node apps/admin/tests/assistant-code.browser.mjs` against the local fixture with Playwright Chromium. The fixture simulates the provider and job states.

### Enable in stages

1. Deploy the reviewed Worker and matching assets through the normal authorized release process. Keep the previous version available. The source commit must be fetchable from the public SHAMROCK or staging runner repository. Preserve the control store, history, signed Google endpoints, both web addresses and other existing bindings.
2. Configure `ASSISTANT_KEY` and exactly one private owner binding. Production uses `ASSISTANT_OWNER_PRINCIPAL` for the existing verified school principal of the maintainer with current Wing access. The session must resolve to that account through its school or Google binding. The alternative `ASSISTANT_OWNER_SUB` pins a verified provider subject. Setting both disables release authority. Confirm that an administrator with a different subject sees drafts only and that **View as** hides Assistant. Removing the owner setting prevents new checks and approvals. Removing the model key disables chat.
3. Maintain the [primary workflow](https://github.com/afrotc-det225/shamrock/actions/workflows/assistant.yml) on the default branch. Its pinned release controller uses GitHub workload identity and the job's temporary contents-write token. Production tests run against the released and proposed trees with no network or publisher credentials inside test containers. The workflow verifies the diff, creates `proposals/<job>` directly in SHAMROCK and later tags the confirmed release. The [staging runner](https://github.com/afrotc-det225/shamrock-staging-runner/actions/workflows/check.yml) handles staging only. Retain the optional `STAGING_RUNNER_DISPATCH` only for staging.
4. Pin the reviewed publisher revision in the [website workflow](https://github.com/afrotc-det225/shamrock-staging-runner/actions/workflows/publish.yml). Its main-only environment holds the production account and database identifiers, a scoped Worker deployment token and `WEBSITE_PUBLISHER_KEY`. The latter is a randomly generated 32-byte secret encoded as lowercase hex shared with the Worker. This key enables publication. Keep the deployment token out of the Worker. Rehearse with the verification-only workflow option. Update both workflow pins after reviewing changes to the controller, path policy or publisher.
5. With **Auto-deploy** off, verify the two approvals and cancel a pending job. With it on, ask for a small, observable software improvement without personal data. Follow checks in chat, verify the commit on GitHub, check the active version and both website addresses, then verify the tag and release. Stale source, cancelled checks, failed tests and suspected private information must stop publication. Authentication, migrations, secret changes and infrastructure require a separate engineering release.

### AI metering

In your own Wing administrator workspace, open **System tools** and find
**AI spending**. The panel updates with System health. To check it after a
demo scan, use **Refresh status** and verify the new call under **Demo scans**.
Reading the panel is free. The remaining budget subtracts spending and
outstanding holds from the rolling limit. Feature totals show smaller fractions
of a dollar than the summary. Opening balances have no reliable call counts.
Earlier scans combine demo and live calls. Each new scan appears in its own
category. If the meter is unavailable, check the private control store before
treating the budget as available.

Use the private Worker log stream filtered to `SHAMROCK_AI cost` during a
controlled test. Each settlement reports the call category, that call's
cost and the rolling amount immediately before its hold, in billionths of
a dollar. Never save raw requests, credentials, images or model replies.
Verify **My feedback → Demo → Scan sample** and a general Assistant question.
A routed answer can show separate Decisions and Responses costs. Local
lookups have no provider costs. The OpenAI dashboard can lag and may also
include other clients. Grant renewals and provider billing are independent.

When changing model, service tier, cache policy or request bounds, update
`apps/admin/hosted/ai-budget.mjs` and its tests together. Verify standard
[GPT-5.4](https://developers.openai.com/api/docs/models/gpt-5.4),
[mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini) and
[Decisions](https://developers.openai.com/api/docs/guides/decisions#pricing-and-availability)
pricing. Ensure each hold covers the bounded input and maximum output.
If metering is unavailable, new calls must stop. Investigate missing usage
before retrying. A retry can incur another charge.

For the one-time transition from weighted reservations, the optional private
production Worker variable `AI_SPEND_OPENING` accepts JSON with integer
`through` (UTC epoch milliseconds) and `cents`. Use a verified project total
covering the entire prior rolling window through that instant, rounded up
to cover dashboard precision. It caps only old holds through the cutoff.
The store assigns the balance to the latest old entries first, preserving
daily counts. Later holds and new token charges are always separate. Without
this value old holds expire at their original amounts. Preserve the variable
until 32 days after the cutoff, then it has no effect. Never reset the ledger.
For rollback, prefer a release with this meter. Older releases cannot count
new settlements and need AI access disabled before rollback.

### Automatic pickup and native Google presentation changes

The primary and website workflows each check for work every ten minutes on GitHub's schedule. Scheduled runs may be delayed. A user LaunchAgent polls every 30 seconds to start either fixed workflow promptly. No GitHub credential is copied to SHAMROCK. The native adapter publisher requires this host to be awake and signed in. It runs separately from the website publisher.

- On the trusted Mac, use Homebrew Node 26, Git, GitHub CLI with Actions access to both repositories, the existing clasp automation profile and its Google Cloud CLI identity. In the private directory `~/Library/Application Support/SHAMROCK/assistant` (mode 700), create mode 600 files `ASSISTANT_WAKE_KEY` and `ASSISTANT_GOOGLE_KEY` with two independent 32-byte random values in lowercase hex. Configure matching Worker secrets. The first authorizes only three queue flags. The second authorizes native adapter claims and receipts. Provide `google.json` there with the existing production adapter's `scriptId`, sole owner `email` and Google quota `project`. Keep all three files outside source control.
- From a clean reviewed release, run `python3 scripts/install-assistant-dispatch.py`. Installation verifies the current Google project read-only against an isolated Git archive that includes the root TypeScript configuration. Inspect `launchctl print gui/$(id -u)/org.afrotc.shamrock-assistant` and the private directory's activity and error logs. To update or stop between jobs, run `launchctl bootout gui/$(id -u)/org.afrotc.shamrock-assistant`. Remove the LaunchAgent plist to disable automatic startup at login. GitHub schedules operate independently.
- Submit Google adapter layout changes separately. The installer builds the old and new bundles from verified Git files without running proposed code locally. It checks the sole project owner, prior manifest, Cutover code and bundle, then writes and reads back the dedicated adapter. It saves `adapter-release.json` privately. It does not run intake, trigger installation, a workbook rebuild or a legacy Apps Script push. If the project differs from the baseline, reconcile the live hashes before continuing. If Google succeeded and website publication failed, check both revisions before retrying or restoring the adapter using the verified prior project.

### Production checks and recovery

The publisher compares the entire proposed tree to the tested edit set and builds offline with locked dependencies. It verifies the active generation, source lease, runtime, database and inherited bindings. It checks a version override with production traffic on the old Worker before switching traffic and repeating verification. Both addresses must serve the exact JavaScript and CSS. Check home, health and anonymous record denial on both. If [Cloudflare challenges](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/challenge-pages/detect-response/) the GitHub runner on the same public non-asset path both before and after the update, the publisher reports it for independent verification. Check that path from a separate network. A new challenge, missing asset, mismatched response or unexpected access fails verification.

**Cancel queued work** stops waiting jobs or pending test results before publication. Waiting jobs expire after one day and running claims after 35 minutes. Job retention is seven days. For an uncertain release, pause the workflows and timer. The publisher restores the previous website version only while its own rollout is active. Inspect both addresses, the active Worker version, Google receipt if applicable and the matching GitHub commit before retrying. Resolve any newer inactive version through a reviewed release. Remove the publisher key to block production publication claims. Cancel pending jobs before re-enabling the publisher.

## Training Objective feedback

Use [the feedback runbook](TRAINING_FEEDBACK.md) for production migrations 0023 through 0026, semester
OGV and LLAB planner access, Drive folder and transcription setup, LLAB staffing,
evaluation groups, paperless submission, local draft recovery, printing, debrief, correction,
validation and rollback. Check **My feedback** in the personal workspace
and **Feedback** in the Wing administrator sidebar. The OGV chief and deputy
can test comments and real photo transcription through **My feedback → Demo**.
Scans use the production AI budget. The demo skips Drive and live feedback
writes. Verify the private
semester folder in **OGV records → Drive folder** at each turnover. The
POC drive may contain a link. Store original photos in SHAMROCK’s My Drive.

## Validate the web System tools tab

**Semester and Flights** reports the last action and time independently of
the Google queues. A stopped action or 15 minutes without progress needs
attention even if both queues are clear. Check the current term and
[handoff status](D1_TRANSITIONS.md#production-semester-handoff) before retrying.

1. Open **System tools** in your own Wing administrator workspace. Compare the workbook publisher time with its five-minute Apps Script trigger. If a spreadsheet sync fails, match the displayed time and failure category to the production Apps Script execution. If the publisher is overdue, check that the trigger is enabled and inspect its recent executions. Reports can also stop when the connection to SHAMROCK fails.
2. In **Google sync**, review the spreadsheet and Forms queues. An update waiting 15 minutes or a claimed update whose confirmation deadline expired raises an alert. Inspect the corresponding execution and its saved checkpoint using the [production recovery procedure](D1_PRODUCTION_CUTOVER.md). After the next successful publication, use **Refresh status** and check the confirmation time. Earlier reported failures remain visible. For blocked or uncertain notices, use **Review outgoing mail**.
3. Review **Usage over the last 7 days**. Counts of sync requests and new outgoing notices are bounded at 1,000+ per day. Database totals come from Cloudflare for the configured D1 database. A missing day has a dash. A disconnected or unavailable analytics source has a status message.
4. After a reviewed web edit, find the record in **Your change history**. **Saved** confirms the change reached SHAMROCK. Check the Google confirmation separately. Use **Retry save** for an interrupted change, or **Continue preparation** for a partially prepared semester.

For rollout, release the unified Worker and panel before updating the production Google publisher. Build the monitoring change with the current production Google adapter sources and preserve existing triggers and private bindings. Once the installed publisher checks in, the tab shows its outcome and time. Until then the publisher is unconfirmed and the D1 queues and existing acknowledgments are available.

**Cloudflare limits** shows published Workers Free and Paid terms. Check the daily reset at 00:00 UTC and use the subscription billing cycle for monthly allowances. The graphs cover one D1 database. Other databases can also use the account allowance. Keep storage included in the plan separate from maximum database size. When Cloudflare changes the terms, review the linked [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [KV pricing](https://developers.cloudflare.com/kv/platform/pricing/) and [Durable Objects pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/). Update the reference in `apps/admin/src/CloudflareLimits.jsx` and check both columns in `apps/admin/tests/receipts.browser.mjs` with analytics connected and disconnected.

For the production database graphs, configure Worker variables `CF_ANALYTICS_ACCOUNT_ID` and `CF_ANALYTICS_DATABASE_ID` for the account and database backing this installation. Use a dedicated account-owned token scoped to **Account Analytics Read** on the same account. Store it as the Worker secret `CF_ANALYTICS_TOKEN` and preserve it when releasing the site. Compare a completed UTC day in System tools against the same database in Cloudflare. Missing credentials show as disconnected. For an unavailable graph, check the token permissions, database selection and the Worker runtime test in `apps/admin/tests/system-monitor.test.mjs`. The Worker rejects redirects without forwarding the token. [Cloudflare D1 analytics](https://developers.cloudflare.com/d1/observability/metrics-analytics/)

## 1. Roles
- End users: interact via frontend sheets and forms; no direct table editing.
- Operators/admins: run menu actions, review backend sheets, approve/deny excusals.

## 2. Environments and Resource Model
Recommended environment separation:
- Development environment: used for testing new changes.
- Production environment: authoritative operational environment.

Each environment consists of:
- Frontend workbook
- Backend workbook
- Attendance form
- Excusals form
- Directory form

IDs and resource references:
- Store environment-specific IDs in a configuration mechanism designed not to leak secrets.
- Use the current v2 Script Property names shown by the SHAMROCK menu. Retired property names are not migrated automatically.
- Public docs must never include raw IDs.

## 3. Setup And Repair
Setup is a safe, repeatable repair process for an existing environment and can also provision a fresh environment when needed.

Operator expectations:
- Running setup multiple times should never create duplicates.
- Running setup should repair missing tabs, missing headers, missing validations, or missing triggers.

Setup outputs to verify:
- Frontend workbook contains the expected tabs and formatting.
- Dashboard is the first frontend tab, the retired FAQs tab is absent, and all four managed native Sheets charts render with visible marks rather than blank plot areas. Their specifications must include explicit header, domain, series, and percentage-axis window settings.
- Data Legend is followed by Dashboard Data in tab order; both support sheets and every term-named frontend Leadership/Directory/Attendance archive are fully locked and hidden. Dashboard, Leadership, Directory, and Attendance remain visible.
- Dashboard birthdays show Last Name, First Name, full Birthday, Display, and Group; duplicate last names use a first initial and Sunday-through-Saturday groups alternate white/gray backgrounds.
- Dashboard rows 1 and 2 are visible and unfrozen, the SHAMROCK expansion appears as the tagline, the flight chart excludes Abroad, and no blank rows remain below the generated Dashboard content.
- Backend workbook contains the expected tabs and formatting.
- Forms exist and require verified responder emails.
- Custom menus appear in the backend/admin workbook.
- Admin menus do not appear in the frontend/main workbook.
- Triggers exist and are correctly bound.
- Form handlers each have one matching form-submit trigger. Setup removes stale, duplicate, and wrong-event form triggers.
- No frontend open trigger is installed; the frontend open handler is intentionally a no-op.
- The canonical clock triggers are the daily 5:00 AM event-aware attendance notice dispatcher and the Sunday 5:00 PM prior-week attendance closeout. Fixed weekday Mando PT and LLAB triggers should not remain after `Reinstall triggers`.

## 4. Deployment Model
Deployment is performed from the local repository using clasp.

Operational principles:
- Treat deployment as a controlled change: develop, validate, commit, push to GitHub, deploy, then validate production.
- Avoid deploying directly from the Apps Script editor.
- The git history is the edit log for Apps Script source changes. Every production deployment should correspond to a committed and pushed repository state.

Standard deployment workflow:
1. Develop the code and documentation change locally.
2. Run `npm run build`.
3. Run `git diff --check`.
4. Review changed files for secrets, raw IDs, personal data, and local-only files.
5. Commit the change with a clear message.
6. Push the branch to GitHub.
7. Merge to `main` when approved or requested.
8. Deploy production SHAMROCK from the committed repository state with `npm run push`.
9. Run post-deploy validation and record the result in the PR, final response, or follow-up notes.

Do not deploy:
- Uncommitted local changes.
- A change that failed local validation.
- A change whose target Apps Script project is ambiguous.
- A change that has not been approved/requested for production.

Post-deploy validation checklist:
- Open the backend/admin workbook and confirm the SHAMROCK category menus load.
- Open the frontend/main workbook and confirm the SHAMROCK menu does not load.
- Run `Show menu help` and confirm a `SHAMROCK Live Progress` window shows the current stage, hint, elapsed time, and successful completion.
- Start a harmless prompt-driven action and confirm the progress window shows `Waiting for you` until the spreadsheet confirmation is answered; cancel the prompt and confirm the progress result is `Cancelled`.
- Confirm that setup actions remain idempotent (re-run once).
- Submit a test attendance form response and confirm it is recorded in Attendance Backend.
- Submit a test excusal request and confirm it appears in Excusals Backend.
- Change an excusal decision and confirm derived attendance updates.
- Run a harmless menu action, such as Show menu help, and confirm Audit Backend has matching `started` and `ok` rows with the same `run_id`.
- Structure diagnostics resolve spreadsheet and Form trigger names through their respective services, reuse names already read during the snapshot, and leave unavailable source names blank. Clock triggers require no file lookup; a Form trigger must not produce a spreadsheet-open error.

## 5. Daily Operations

### 5.0 Reading live menu progress

- Every backend SHAMROCK menu action opens a modeless progress window and then starts the actual work.
- After a deployment that adds or changes the progress UI authorization scope, Google may ask the operator to authorize SHAMROCK again on the first menu action. Complete that authorization, return to the admin workbook, and rerun the action once.
- Leave the window open to see current stage, distilled activity, elapsed time, and stage count where available. The percentage represents completed workflow stages, not an estimated Google API row count.
- If the window says `Waiting for you`, return to the spreadsheet and answer the visible confirmation or data-entry prompt.
- You may close the progress window without stopping the action. Do not assume closing it cancels server-side work.
- The action completion response stops live polling directly; the dialog does not depend on another progress request to discover completion. Close, title-bar X, unload, hidden-window, repeated-failure, and absolute safety-limit paths also prevent indefinite polling.
- `Continuing later` means a resumable workflow saved a checkpoint and scheduled a continuation; do not start a fresh duplicate run.
- For `Needs attention`, use the displayed run ID to find the matching Audit Backend row and Apps Script execution logs.
- Automated triggers and form submissions run without this window because there is no waiting menu operator.
- After a progress-poller deployment, reload any backend workbook tab that already had a progress dialog open; deployed HTML cannot replace a stale dialog frame that the browser already loaded.

### 5.1 Directory maintenance
- Pause/resume applies to frontend/backend edit propagation and periodic Directory reconciliation; it does not disable Forms submissions or scheduled attendance notices. A pause reason is retained and honored. Failed flag writes are reported as failures.
- Directory source of truth is maintained in the backend.
- Frontend Directory is a mirror.
- Frontend Directory displays cadet organization before leadership details: `Year`, `Flight`, `Sqdn`, `Rank`, `Role`, then `University` and the remaining fields.
- Directory Backend uses the same v2 column order as the frontend Directory and no longer includes legacy `source` or freeform Directory `notes`.
- Use `Inactive`, `Commissioned`, or `Dropped` in `Flight Path` when a cadet should remain in backend records but be removed from operational frontend, leadership, attendance, and form choices.
- Cadet rank and cadet leadership role are maintained on Directory. Leadership refresh replaces all Directory-backed Leadership rows and republishes only active Directory rows with eligible command/advisor roles. This removes former leaders who are inactive, commissioned, dropped, or no longer assigned while preserving non-cadet/cadre/manual rows that do not originate in Directory.
- Leadership does not have separate flight or squadron columns. Flight and squadron commander routing comes from role names, so use explicit roles like `Alpha Flight Commander`, `Alpha Deputy Flight Commander`, and `Blue Squadron Commander`. Only the non-Abroad squadrons in the canonical squadron list are valid squadron-command routing roles; Mission Support Squadron Commander is not included.
- Sync Directory refreshes the frontend Data Legend and existing Directory Form list questions first—including all canonical dorm options without replacing question IDs—then clears stale frontend Directory validation, writes the v2 mirror, restores Photo Link chips only from authoritative backend URLs/file IDs, trims stale blank rows, removes legacy banded ranges, creates or updates real Sheets API tables named `Directory`, `Leadership`, `Attendance`, and `Data Legend`, resets their column types to `None`, and reapplies cell validation from the newest matching archive. With no archive, it creates equivalent strict Data Legend-backed rules through the Sheets API.
- Use `Rebuild Directory Form (archive responses)` only for structural repair or a transition. It archives and hides the linked raw response tab before rebuilding the supported Rank/Role and contact questions and linking a verified clean response tab.
- Formatting-only actions do not rewrite `Photo Link` content. If an earlier run converted chips to filename text, rerun Sync Directory or Sync all mapped tabs so the backend URLs/file IDs can recreate them.
- Prefer menu-driven sync/repair actions over ad hoc edits in the frontend.

### 5.2 Event maintenance
- Events are maintained in the backend.
- There is no active frontend Events tab; Events Backend drives Attendance columns and form choices.
- After an event change, run `Sync & Refresh → Refresh Events artifacts`. It rebuilds both attendance matrices, restores Attendance layout/validation and frontend protections once, then updates event choices in both Attendance and Excusals Forms. It preserves cadet questions and response history and does not run the unrelated full-frontend formatting or roster refresh.
- Validate that an added event appears in both matrices and both forms, and a removed event disappears from each. Repeating the action must not duplicate columns or questions. Missing configured forms stop the action before the matrix changes; repair configuration with setup first.
- If an older refresh timed out during final formatting, use `Reapply frontend protections` to restore protections before retrying. Reverting an event definition and refreshing again restores derived event choices; keep historical submissions intact.

### 5.3 Attendance processing
- Attendance submissions append to Attendance Backend.
- Authorized manual edits in frontend Attendance support single cells and rectangular pastes/clears. Each affected cadet/event is saved in Attendance Backend before the derived backend mirror is updated. Headers and fixed columns are excluded; stale/ambiguous event or identity mappings stop the operation. Check the failed execution and audit before retrying an uncertain append.
- Bulk fills and incremental attendance updates preserve existing cell formats and validation, including explicit text formats and blank clears. Verify changes to this write path in an isolated native workbook copy with mixed number formats; compare the production values, log and presentation before and after deployment. Do not test by changing repaired live attendance or by repeating a bulk fill solely for verification, since that adds new authoritative log records.
- If restored frontend values disagree with the attendance log after a refresh, preserve the restored workbook and follow [Attendance edit recovery](ATTENDANCE_EDIT_RECOVERY.md). Do not refresh again until every surviving mismatch has been reviewed. Pause alone does not stop Forms or weekly closeout.
- Transient Google failures while reading the responder email are retried up to three times before processing starts. Permission errors and exhausted retries remain failed executions; check the preserved response before recovering a missing submission. The retry never repeats attendance writes or notifications.
- Frontend Attendance matrix is derived; rebuild is available via admin menu.
- Treat frontend attendance as derived state. Rebuild it instead of manually patching formulas or event columns.
- Routine Directory changes synchronize Attendance Form roster choices in place, restore each cadet subsection to the canonical senior-to-junior AS-year order, and remove duplicated `AS` prefixes from legacy question labels without replacing question IDs. Do not use a structural form rebuild just to refresh choices.
- Attendance submission parsing accepts the canonical cadet question labels (`AS400`, `AF Civ`, and the other supported year labels) as well as legacy duplicated-`AS` labels.
- Within each training week, Attendance displays event columns as Mando, Secondary, then LLAB. POC Third Hour is retired and is removed from active Events, Attendance columns, and Attendance/Excusals form choices when event artifacts refresh. Form submissions reapply the Attendance dropdown rules and percentage gradient after their incremental value update.
- Periodic Directory reconciliation uses the complete Attendance rebuild path, including table-aware cell formatting, validation, and protection repair for any resized roster rows.
- Periodic Directory reconciliation also refreshes derived Leadership and Attendance Form choices. Backend multi-column pastes inspect every edited field when deciding which dependent views need rebuilding.
- Use `Rebuild Attendance Form (archive responses)` only when the form structure itself needs repair or at the transition phase that intentionally rebuilds it. The action briefly stops responses, keeps the former raw response tab as a hidden timestamped archive, verifies a fresh `Attendance Form Responses` destination, and restores the form's prior open/closed state.
- Google may take tens of seconds to create and backfill the new linked tab from the Form response store. Historical email addresses and response rows in that newly linked tab are expected; the Form collects responder email and retains its own response store independently of the spreadsheet archive.
- Use `Debug Attendance response columns` to review only header-count health. It does not log submission contents.
- Use `Repair Attendance Backend from responses` after a known submit-processing failure. It compares the preserved raw responses with Attendance Backend, appends replacement records for blank cadet lists and missing event rows while leaving every original log row unchanged. It projects current ordered log effects in one sparse batch per workbook, so a retry cannot replay an older Present over a later decision. A first-time delayed import that conflicts with newer records stops for review.
- V2 attendance codes are `P`, `T`, `A`, `R`, `D`, `U`, `E`, `ES`, `MED`, and `N/A`.
- `A` requires follow-up, `R` is pending leadership review, and `D` means a denied advance request where the cadet is still expected to attend.
- A withdrawal that restores blank must remain blank after a full rebuild. Rebuilds do not turn empty attendance effects into Present. Incremental writes match frontend rows by cadet identity and columns by event header.

### 5.4 Excusals processing
- Requests append via form using a stable receipt for each native response/event. Retrying the same saved response repairs incomplete review/attendance updates without duplicating requests or replacing decisions. An edited response that conflicts with an existing receipt requires review.
- The verified respondent email is retained even when Directory name fallback identifies the cadet. Ambiguous names or missing flight/squadron routing fail visibly rather than creating a request that cannot appear in commander review. Correct the Directory, then retry the saved response.
- New-request notifications run after durable processing. Recovery retries do not resend them; after a failed attempt, inspect delivery separately instead of assuming an email was sent. A sent email cannot be atomically committed with a spreadsheet update.
- Decisions are made in Excusals Backend by authorized staff or in the separate Excusals Management workbook by the applicable Blue/Gold squadron commander.
- In Excusals Management, link/domain sharing is private, squadron commanders are editors, the wing commander and canonical flight commanders/deputies are viewers, and only the applicable squadron commander's Decision cells are editable. Headers and request detail fields remain protected. Active Blue/Gold tabs are native Sheets tables using the frontend Directory table style. A hidden protected local Data Legend supplies strict Decision dropdown validation, with Approved green, Denied red, Withdrawn amber, and Superseded purple.
- Decisions drive notifications and attendance effects.
- Management sharing preserves backend administrators (including the backend owner) in workbook and range permissions. An access error must be repaired on the configured workbook by its owner; setup will not silently create a replacement. Permission recovery may require the owner to run setup/sharing once to repair older protected ranges.
- Sharing reads the paginated Drive permission list, including cross-domain administrators, before changing access. It refreshes the hidden decision legend's protection as well as both squadron tabs, then verifies editor access and all managed protections before reporting success. Unreadable or incomplete administrator permissions stop the repair.
- If the progress window immediately reports an invalid/expired run while multiple Google accounts are signed in, use a browser profile with only the intended account. Google [does not support multi-login for Apps Script](https://developers.google.com/apps-script/guides/projects). For owner sharing recovery, the owner can also select `shareExcusalsManagementSpreadsheet` in the Apps Script editor and run it there; this uses the same audit wrapper and records completion without a spreadsheet dialog. Check the selected editor account before running.
- Single-cell and multi-row Decision edits in both Excusals Backend and Excusals Management are processed row by row under a shared write lock. If any decided request is missing from Attendance, run `SHAMROCK → Excusals → Reconcile management decisions`; it repairs management/backend mismatches, compares every authoritative decided excusal with the effective Attendance Backend log, appends only missing corrective effects, and repairs affected cells without rebuilding either matrix or resending historical decision emails. Correct log entries with stale frontend `R` values are repaired too. Other differing frontend values are preserved and counted for review; inspect those conflicts before a full rebuild.
- If management dropdown edits stop reaching SHAMROCK, run `SHAMROCK → Excusals → Setup management spreadsheet`. The action removes stale or duplicate management edit triggers and installs the canonical trigger on the active management workbook; then run `Reconcile management decisions` once to recover decisions made while the trigger was missing.
- Repeating an already recorded decision repairs interrupted log/projection work without changing the original decision time or sending another decision email. A pending request continuation rechecks its decision under the shared write lock, so a delayed `R` cannot replace its approval.
- Reconciliation preserves independent attendance records newer than a decision, including actual attendance and a reopened pending request. Review its `Newer attendance records preserved` count; differences from an older approval are not automatically missing effects.
- Requested outcomes are `P`, `T`, `E`, `ES`, and `MED`.
- Confirm the Excusals Form's `Excusal Details` section explains all attendance codes and lists the allowed requested outcomes. `Refresh Excusals Form choices` reapplies this description without replacing question IDs.
- Routine setup and `Refresh Excusals Form choices` preserve existing question IDs. Use `Rebuild Excusals Form (archive responses)` only for structural repair or a transition; it archives the linked response tab and verifies a clean replacement.
- `Debug Excusals response columns` is read-only and reports header/duplicate counts without merging, deleting, or hiding response columns.
- Denied post-event absences become `U`; denied pre-event requests become `D` until attendance is taken or closeout marks the absence.
- Use cleanup/backfill actions only when repairing a known data issue. Compare native Forms responses with the linked response sheet and ordered attendance log before classifying a blank: missing processing, an explicit clear, and an omitted attendance selection have different meanings. Automatic closeout `A` records a missing attendance outcome under the existing policy; it is not independent proof of physical absence. Preserve source evidence and append reviewed corrections instead of rewriting historical log rows.
- Use `Share management spreadsheet` after an out-of-cycle Leadership change to remove stale access, refresh current editors/viewers, and reapply Decision-only protections. Verify the current wing commander has Viewer access after repeated refreshes and the former wing commander loses access unless another current role or administrator assignment still grants it.

### 5.5 Audit review
- Review Audit Backend after setup, repair, and bulk operator actions.
- Matching `started` and terminal rows with the same `run_id` indicate a menu action completed, failed, or was cancelled.
- Trigger failures from backend edits and periodic Directory reconciliation also have failed audit entries. The absence of failed menu rows alone does not establish that all trigger executions succeeded.

### 5.5.1 Regression validation after the October error review
- Run `npm run build`, `npm test`, and `git diff --check` locally.
- In a test environment, pause with a reason and verify edit propagation stays paused until resume; Forms and scheduled notices remain enabled.
- Refresh Attendance Form choices twice and confirm stable question IDs/order, including recovery from a temporary Forms read failure.
- Reinstall triggers twice and verify one form-submit trigger per configured form handler.
- Withdraw a controlled request whose prior code was blank; rebuild Attendance and verify both matrices remain blank. A newer actual attendance report must survive excusal reconciliation.
- In isolated workbooks, interrupt a decision after metadata, after log append, and between the two matrix writes; repeat the same decision and verify one durable effect, the original decision time, and no duplicate notice. Set a frontend cell to `R` while retaining its correct final log entry and confirm sparse reconciliation repairs it without changing other cells.
- Re-deliver the same Attendance and Excusals Form responses, including a failed append response, and verify stable receipts prevent duplicates. Sort or edit an affected matrix target between preparation and write; the operation must stop for review with its durable log retained. Google Sheets offers no atomic compare-and-set for human edits, so quiet repair windows and final readback remain necessary.
- Refresh management sharing as its owner and verify backend admins retain access, while flight viewers and commander Decision-only restrictions remain intact.
- See `docs/runbooks/ERROR_REVIEW_2026-10.md` for review coverage, known historical failures, and production validation limits.

### 5.6 Semester and academic-year transition

For the D1 web panel, follow [Import a semester](D1_ORGANIZATIONAL_CATALOG.md#import-a-semester)
to preview the OPLAN, plan Flight assignments and verify activation.
Use [semester authority checks](D1_TRANSITIONS.md#commands-and-authority)
for a rejected preparation. Reopen the draft and review it again after the
access issue is resolved. Full administrators confirm **Back up and activate**
after checking the prepared schedule. Monitor the [automatic handoff](D1_TRANSITIONS.md#production-semester-handoff)
and System tools. A pending proposal alone does not start a switch.
For live Leadership assignment validation use
[Wing chart permissions](D1_ROLE_PERMISSIONS.md#assignments-from-the-wing-chart).
Publish and verify the dedicated [managed Forms](D1_MANAGED_FORMS.md)
adapter that handles empty Flight assignments before the web release.
Rehearse [shared drafts](D1_ORGANIZATIONAL_CATALOG.md#share-a-semester-draft)
with fictional records and two authorized accounts. Reopen an incomplete
review after a restart, check its saved schedule and Flight placements and
verify that concurrent saves reject stale edits. Check that a scoped account
and View as cannot open a draft. A web rollback leaves the private draft key
intact. Restore a compatible build to resume it.
Test the planner with a partial roster, inspect unassigned counts and verify
a move, a swap and Undo. Close the preview without preparing a transition
during production smoke checks. Verify the current term and roster did not
change. Keep the compatible Forms publisher in place if reverting the web
release while any active cadets lack a Flight.

The workbook
instructions below apply to the legacy system.

Use the backend/admin workbook SHAMROCK menu:

- `Transfer to new semester (v2)` when cadet AS years should not advance.
- `Transfer to new academic year (v2)` when cadets should advance AS years and original AS400s should be marked `Commissioned` unless explicitly overridden.

Before starting:
- Confirm the backend Directory has current rank, role, AS year, flight, squadron, email, and phone data.
- Prepare dropped cadets as emails or `Last, First` identifiers.
- Prepare non-standard AS-year overrides as `identifier=AS500` or similar.
- Prepare leadership changes as `identifier=Role|Rank`.
- Know the Sunday date for the first generated training week and the weekly Mando PT and LLAB times.

During the wizard:
- The draft is saved after each prompt. Cancelling before final confirmation does not archive or rewrite workbook data.
- The final confirmation is the destructive boundary. After that point, the workflow archives current sheets (including hidden, locked term copies of active Excusals Management tabs in the restricted admin workbook), updates roster/events, clears current attendance/excusal logs and management queues, refreshes management access from new Leadership assignments, preserves all three raw response tabs as hidden timestamped archives during structural form rebuilds, and reinstalls triggers.
- After final confirmation, execution is phase-resumable. If Apps Script stops near its execution limit, wait for the continuation trigger or rerun the same transition menu action to resume remaining phases. Do not start a fresh transition.
- Frontend archives are named from the new target term: transferring into `YYYY-Fall` creates `Spring YYYY Leadership/Directory/Attendance`; transferring into `YYYY-Spring` creates `Fall YYYY-1 Leadership/Directory/Attendance`.
- Both semester and academic-year transitions clear Directory `Role`, `Flight`, and `Sqdn` assignments. Leadership roles must be reapplied through the wizard role-update prompt or backend edits after transition.
- Academic-year transitions mark listed dropped cadets as `Dropped`, advance cadet AS years from the archived pre-transition Directory snapshot, leave AF Civ unchanged, mark only original AS400s as `Commissioned` by default, and reset cadet rank from the resulting AS year.

After completion:
- Confirm hidden frontend archives exist for Leadership, Directory, and Attendance using the prior term label.
- Confirm hidden, locked prior-term Excusals Management tabs exist in the admin workbook and the active Blue/Gold management tabs have empty queues with current Leadership access.
- Confirm hidden backend rollback archives exist. They are automatically eligible for deletion after seven days.
- Confirm Events Backend has the new term and the expected training-week sequence.
- Confirm Directory AS-year advancement happened exactly once, role/flight/squadron are blank unless explicitly updated, and default ranks match AS year. AS500 remains GMC and resets to `C/3C`; AF Civ remains AF Civ, may use any class year, and has a blank cadet rank.
- Confirm Attendance and Excusals forms list only current-term events.
- Confirm the current Attendance, Directory, and Excusals response tabs have no duplicate header names and each prior raw tab is preserved as a hidden timestamped archive.
- Run one controlled attendance/excusal validation if this is a production transition.

## 6. Troubleshooting
### 6.1 Menus not appearing
Likely causes:
- Missing or broken onOpen trigger.
- Authorization required for the script.

Operator checks:
- Confirm the script has necessary permissions.
- Re-run “install triggers” / “setup” action.

### 6.2 Form submissions not reflected
Likely causes:
- Missing onFormSubmit trigger.
- Form is not the correct one for the environment.

Operator checks:
- Confirm form settings (verified responder emails).
- Confirm response destination is configured correctly if used.
- Re-run trigger installation.

### 6.3 Attendance response columns repeat
Likely cause:
- A historical structural rebuild deleted and recreated Form question items while the form remained linked. Google retained the old response columns and appended columns for the newly created items.

Operator checks:
- Run `Debug Attendance response columns` and record the current column and duplicate-header counts.
- Run `Rebuild Attendance Form (archive responses)` once. Do not manually merge or delete columns on the linked response tab.
- Confirm the original tab is now a hidden `Archived - Attendance Form Responses ...` tab and retains its rows.
- Confirm the new visible `Attendance Form Responses` tab has no duplicate header names.
- If Google is still backfilling the destination when the menu execution finishes, a temporary `Form Responses N` name may appear. SHAMROCK saves finalization state and schedules a continuation to rename and verify that exact `sheetId`; do not start another rebuild. Rerunning the same menu action only retries the saved finalization and must not archive or rebuild again. SHAMROCK never creates an empty placeholder response tab.
- Submit one controlled response and confirm both the new raw response row and the corresponding Attendance Backend rows.

### 6.4 Data validations not working
Likely causes:
- Data Legend ranges missing or renamed.
- Named ranges missing.
- Sheets advanced service unavailable, which prevents SHAMROCK from creating/updating Sheets API Table objects.
- Data validation is applied as cell metadata through the Sheets API. Directory and Attendance copy validation-only metadata from the newest matching frontend archive to retain the proven validation UI/color treatment; a fresh workbook falls back to Data Legend-backed `ONE_OF_RANGE` rules. SHAMROCK does not use Sheets Table dropdown column types.
- Attendance `Overall` and `LLAB` retain the archive summary gradient (red at 80%, amber at 90%, green at 100%); it is intentionally the only Attendance conditional-format color rule.
- Attendance display headers are left-aligned, event headers wrap, event/code cells use Plain text display with bold text, and `Overall`/`LLAB` percentage values are bold.

Operator checks:
- Re-run Sync Directory, Rebuild Attendance Matrix, Apply frontend formatting, or setup to reset table column types and recreate archive-style cell validation.
- After changing backend/admin workbook editors, run `SHAMROCK -> Formatting & Protections -> Reapply frontend protections`; confirm each explicit backend editor can edit protected frontend cells and sheets.
- Confirm Data Legend is present and populated.
- Confirm the frontend Data Legend includes the v2 `cadet_rank_options`, `rank_options`, and `honorific_options` columns.
- Confirm Directory `Rank` validates against cadet rank options with plain-text display, Leadership `Rank` validates against adjacent cadet rank, non-cadet rank, and honorific option columns with plain-text display, and Directory `Email` has no dropdown validation.
- Confirm the active Directory, Leadership, Attendance, and Data Legend surfaces show the native Google Sheets table affordance and not only header/banding formatting.
- Confirm Data Legend order follows the v2 Directory flow: AS year, flight, squadron, cadet rank, rank, honorific, university, dorm, academic options, home state, flight path, attendance codes, excusal decisions, excusal statuses, and excusal requested outcomes.

### 6.5 Attendance percentages look wrong
Likely causes:
- Event metadata missing or miscategorized.
- Attendance codes outside the allowed set.

Operator checks:
- Confirm Events Backend definitions.
- Run rebuild/regenerate attendance.

### 6.6 Dashboard chart source reports no numeric values
Likely cause:
- A long sync exhausted the per-user Sheets API read quota before Dashboard source headers were read. This is a presentation-stage failure; mapped backend/frontend data may already have synchronized successfully.

Operator checks:
- Confirm the log contains Sheets API `Read requests per minute per user` quota warnings before the Dashboard error.
- Re-run `Sync all mapped tabs` after deploying the quota-safe formatting path. SHAMROCK batches Data Legend reads and falls back to SpreadsheetApp for header discovery when the API is temporarily quota-limited.
- Confirm all four Dashboard charts render and frontend protections were restored.

## 7. Safety and Rollback
General rollback principles:
- Prefer disabling triggers and reverting derived views over deleting data.
- Avoid deleting backend logs.
- If an operation is destructive, preserve or export the affected backend state first unless the action is explicitly designed as a permanent cleanup.
- v2 transition backend rollback archives are temporary by design and are deleted after the seven-day rollback window by the archive cleanup trigger.

Emergency actions:
- Disable installable triggers.
- Freeze frontend changes by enforcing protections.
- Re-run provisioning to restore a known-good sheet structure.

## 8. Change Management Expectations
For any operational change:
- Update the public feature entry to describe new operator steps.
- Update the system spec if invariants changed.
- Add a validation checklist.
- Remove stale compatibility notes or migration instructions when the current baseline no longer supports them.

## Hosted School Login

Share `https://shamrock.afrotc.org/?join=1` for new-cadet onboarding.
Google and email/password share the same verified-email account. Existing profiles
connect automatically through audited self-enrollment; cadets do not click a
Directory-link action. Email codes verify initial setup, alternate addresses and
recovery. Follow the [account setup and acceptance checks](../../apps/admin/hosted/README.md#password-accounts-alternate-emails-and-onboarding).

Preserve the private `PASSWORD_PEPPER`, Google cookie-sealing secret, authentication
namespace, Access issuer/AUD and OTP-only policy. Passwords and aliases use the
existing control object's KV storage; there is no SQL schema migration or Apps
Script push. Removing the pepper disables passwords without deleting accounts;
restoring the same pepper restores them. A lost pepper requires inbox recovery.

Verify existing Google/code/password access and roles, automatic enrollment,
new-cadet profile questions, different-email recovery, duplicate prevention,
password reset, logout and revocation. Never merge profiles from a claimed name
or email. Monitor Access's free 50-user allowance for code verification; password
logins do not require a new code. No paid upgrade is automatic.

Optional Microsoft SSO endpoints remain configured but are not shown on the login
screen. A school's OAuth consent refusal still requires its IT administrator;
mailbox verification and password login do not require that application approval.
These web login methods do not provide Google Sheets or Forms access.
