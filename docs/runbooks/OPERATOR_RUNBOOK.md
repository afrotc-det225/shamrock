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

For [website releases](WEBSITE_RELEASES.md), verify the active version before rolling out a candidate. For Google and D1 recovery, see the [production runbook](D1_PRODUCTION_CUTOVER.md).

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
