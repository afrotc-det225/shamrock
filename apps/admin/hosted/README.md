# SHAMROCK web application

Use **https://shamrock.afrotc.org/** for cadets and staff. Existing bookmarks to **https://shamrock.det225.workers.dev/** also work. Google returns to `/auth/callback`; configured Microsoft sign-in returns to `/auth/microsoft/callback`. The same Worker serves the panel, static files and the signed `/v1/` API. Internal panel reads call the records handler in-process. Only the hourly panel cleanup is scheduled. The live Google Sheets installation remains independently operated until cutover.

Use `wrangler.canonical.jsonc` as the template for the named Worker. Supply the existing private binding IDs, secrets and key IDs from the installation. Preserve the authentication Durable Object namespace, its original installation origin, and the original receipt-binding origin on upgrades. Those values identify existing sessions and receipts. The persisted command environment and generation must still match D1.

The fictional regression database is reachable only with its independently verified adapter signature. It has separate credentials, storage and mail settings. Browser accounts always use the cadet database. Older Google adapter configurations keep their saved checkpoints and send signed API calls to the canonical address. Verify both signers, all signed-out denials, Google’s exact callback, the health of the existing control store, and closed write gates after deployment.

The instructions below record the earlier separate-Worker installation for maintainers restoring a rehearsal. Use the configuration above for releases to the current site.

## Public hostname on the domain owner's account

The public `https://shamrock.afrotc.org/` address uses the [hostname Worker](../../hostname-proxy/wrangler.jsonc)
in the account that owns `afrotc.org`. The two HTTPS hosts have independent
browser cookies and use their own callbacks. They share the existing directory,
accounts, sessions store and receipt bindings. Keep the `workers.dev` hostname,
its sign-in methods and its signed `/v1/` API online for current bookmarks,
Apps Script and Forms. Leave the app, backend, auth-store and receipt origins
in the canonical Worker config at their existing values.

Keep Bot Fight Mode enabled. For each public HTML response, the application
Worker supplies a fresh script nonce in the Content Security Policy header.
Cloudflare copies it onto [JavaScript Detections](https://developers.cloudflare.com/bots/get-started/bot-fight-mode/).
Enable automatic [Web Analytics](https://developers.cloudflare.com/web-analytics/)
on the domain owner’s account. Limit the `shamrock_disable_rum` configuration
rule to requests for this hostname that do not accept HTML. The publisher
compares raw documents without the browser beacon. Browser navigations load
the Cloudflare Insights beacon and report to the same host at `/cdn-cgi/rum`.
Only the beacon script paths are allowed as an external script source. Keep
the rest of the domain’s settings unchanged.

1. Identify the deployed SHAMROCK version and bindings before releasing the
   application Worker. Install the same generated 32-byte hex secret as
   `HOSTNAME_PROXY_SECRET` in both Workers through private Worker secret
   bindings. Deploy the existing application Worker with its current resources
   and the hostname support first. Confirm its old host still works.
2. Add `https://shamrock.afrotc.org/auth/callback` to the Google OAuth client's
   authorized redirect URIs. Add `https://shamrock.afrotc.org/auth/microsoft/callback`
   to the Entra Web app registration when Microsoft is configured. Keep the
   existing redirect URIs in both providers.
3. In the account that owns `afrotc.org`, create an OTP-only Access app for
   `shamrock.afrotc.org/auth/email/callback` with the original school-domain
   allowlist and the same 15-minute application session described below. Set
   `PUBLIC_EMAIL_ACCESS_ISSUER` and `PUBLIC_EMAIL_ACCESS_AUD` on the existing
   SHAMROCK Worker from that app. The new host's email flow is disabled until
   these are supplied. The original Access app and bindings continue serving
   the old host.
4. Build the panel with `npm --prefix apps/admin run build` and release the
   resulting `apps/admin/dist` on the application Worker and `apps/hostname-proxy/dist`
   on the hostname Worker from that same build. The public
   hostname serves matching fingerprinted assets and the logo through Workers
   Static Assets. HTML, sign-in, API requests and asset misses go through the
   proxy. Releasing the application first lets the proxy forward requests for
   a new fingerprint until its own asset upload finishes. An asset missing from both
   releases returns HTTP 404 with caching disabled.
   Deploy the hostname Worker using `apps/hostname-proxy/wrangler.jsonc` in
   the domain-owning account. Confirm DNS, HTTPS, signed-out denial, onboarding,
   Google, enabled Microsoft and email callbacks, password sign-in and sign-out
   on both addresses. Check a read-only signed bridge call through the existing
   `workers.dev` address before publishing the new public link. Complete a
   real school-account sign-in before declaring the new hostname ready.
5. To roll back the new entrance, detach its custom domain from the proxy.
   The original Worker and bridge address remain reachable throughout.

## School sign-in (Google and Microsoft)

Google remains at `/auth/login` and `/auth/callback`. Microsoft work/school
accounts use `/auth/microsoft/login` and `/auth/microsoft/callback`.
`GET /auth/providers` reports availability without returning client IDs or secrets.
The login page offers Google and email/password, with email codes as a fallback
and one school-email instruction. After two consecutive credential failures for
the same address, the reset link moves to the error. Changing the email or
leaving the form clears the count. Only after mailbox verification does
**Create account** check whether the account already has a password. If so,
it signs the user in. Explicit password resets still open password setup.
Microsoft SSO endpoints remain configured for direct use, but are not shown on the
login screen because university consent can block them. Use email codes instead.

| School | Student email domain | Current provider |
| --- | --- | --- |
| Notre Dame | `nd.edu` | Google |
| Saint Mary’s | `saintmarys.edu` | Google |
| Holy Cross | `hcc-nd.edu` | Microsoft 365 |
| Trine | `my.trine.edu` | Microsoft 365 |
| Valparaiso | `valpo.edu` | Google |

Checked against the schools’ published student technology guidance:
[Notre Dame](https://oit.nd.edu/services/new-to-nd/),
[Saint Mary’s](https://ask.saintmarys.edu/TDClient/277/Portal/Requests/Service/3080/Email-Gmail),
[Holy Cross](https://www.hcc-nd.edu/provided-services/),
[Trine](https://www.trine.edu/admission-aid/dual-enrollment/getting-started/student.aspx),
and [Valparaiso](https://www.valpo.edu/student-life/resources/checklist/).
These are login guidance, not provider-based grants. Either provider can verify
an accepted school domain if a school changes its platform.

Before enabling Microsoft on a release:

1. Create a project-owned Microsoft Entra **Web** app registration supporting
   accounts in **any organizational directory** (work/school accounts, not personal
   Microsoft accounts). Register the exact redirect URI
   `https://shamrock.det225.workers.dev/auth/microsoft/callback`.
   For a separate staging host register that host’s exact callback independently.
2. Add the ID-token optional claims `email` and `xms_edov` in Token configuration
   (or the app manifest). The callback requires the boolean `xms_edov: true`;
   it never substitutes `preferred_username`, UPN or an unverified email.
   See Microsoft’s [optional claims reference](https://learn.microsoft.com/en-us/entra/identity-platform/optional-claims-reference).
3. Store `MICROSOFT_CLIENT_ID` and `MICROSOFT_CLIENT_SECRET` as private Worker
   secrets. Preserve them on subsequent releases. Keep the existing Google secret,
   which also seals school-session cookies. No new database migration is required.
4. Request only `openid email profile`. No Graph, mailbox, offline or refresh-token
   permissions are used. A university may require its administrator to approve
   the application under its tenant consent policy; do not weaken verification
   to bypass a refusal.
5. After an explicitly authorized deployment, exercise a real Trine and Holy Cross
   school login, the matching Directory profile, logout and revoked access.
   Recheck Google login and confirm `/auth/providers` reports Microsoft available.
   Local signed-token tests do not prove university consent or hosted login.

Microsoft tokens require an RS256 signature, matching audience, exact tenant issuer,
matching signing-key issuer, nonce, bounded age/expiry, tenant ID, immutable object
ID and a domain-verified email in the existing school-domain allowlist. The stored
subject is `microsoft.<tenant-id>.<object-id>` in the existing `google_sub` column;
that legacy column is an opaque identity key. Provider-tagged state retains the
existing browser binding, single-use callback, PKCE, limits and session protections.

The verified school email resolves to the same active account for Google,
Microsoft, email codes and passwords. Existing school and legacy Google bindings
are reused; changing sign-in method does not create another cadet or require a
“connect account” step. Independently attested legacy staff mappings may also be
resumed by their exact verified email. Revoked bindings are never reactivated;
ambiguous or conflicting records fail closed. No new staff grant is created.

## School email codes

The login page also offers **Email me a sign-in code** at `/auth/email/login`.
This works with all five accepted school domains, including Trine and Holy Cross,
without Microsoft application consent. Cloudflare Access sends a one-time PIN to
that school inbox; the code expires after ten minutes. Google and configured
Microsoft SSO remain available. Mailbox login does not grant Google Sheets or
Forms access, and Directory matching and backend staff grants remain authoritative.

Configuration (project-owned Cloudflare account):

1. Enable a Zero Trust organization and an explicit **One-time PIN** identity
   provider. Use the existing free plan; no paid subscription is needed for its
   first 50 Access users. Monitor that account-wide seat allowance before wider
   rollout; Google/Microsoft SSO does not consume these email-login seats. Do not
   upgrade a subscription automatically.
2. Create one self-hosted Access app protecting **only**
   `shamrock.det225.workers.dev/auth/email/callback`, with a 15-minute application
   session. Select only the One-time PIN provider. Its Allow policy includes the
   exact domains `nd.edu`, `saintmarys.edu`, `hcc-nd.edu`, `my.trine.edu` and
   `valpo.edu`, and requires that OTP login method. No bypass, service-token or
   alternative identity provider policy is permitted for this application.
   Keep unmatched requests public and do not protect the entire Worker.
3. Set private deployment bindings `EMAIL_ACCESS_ISSUER` to the exact HTTPS team
   origin (no trailing slash) and `EMAIL_ACCESS_AUD` to that app's AUD tag.
   Preserve both on releases; never infer them from a request or JWT. No sender
   password, custom email API key or database migration is needed. Keep the
   existing Google secret, which seals every school-session cookie.
4. Verify `/auth/providers` reports `email: true`. Exercise the full hosted flow
   with a school mailbox: receive a code, reach the matching cadet profile, sign
   out, and confirm revoked access fails. Test a wrong/expired code and signed-out
   API denials. Confirm `/`, Google and Microsoft remain outside Access protection.
   Local signed-JWT tests do not establish real email delivery.
5. Codes come from `noreply@notify.cloudflare.com`. If delivery is blocked, check
   junk/quarantine or ask the school's mail administrator to allow that sender.
   The university does not need to approve an OAuth application for this flow.

The Worker verifies the Access assertion's RS256 signature, fixed issuer and app
AUD, token type, subject, age/expiry and exact school domain. A separate ten-minute,
provider-tagged state binds completion to the browser and is consumed atomically.
The existing auth limits, session lifetimes below and sealed email cookie apply.
First login uses the existing active school/Google binding or creates one
`school.<email-hash>` principal. Email/password sessions retain the same stored
identity as the existing account, including its role and revocation checks.
Ordinary cadets never see a “connect my Directory record” action: their first
workspace read completes that existing audited enrollment automatically when
submissions are open. Existing profile fields, Flight assignments and staff grants
are preserved. Paused submissions stay paused; no enrollment bypass is added.

To disable email codes, remove `EMAIL_ACCESS_AUD` from the Worker and redeploy;
provider discovery hides the button and email routes fail closed. Keep Google and
Microsoft credentials and the control store. Do not delete the Access app while
its AUD remains configured. See Cloudflare's [OTP setup](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
and [JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).

### Password accounts, alternate emails and onboarding

New cadets can choose **Create account** on the sign-in page or open
`https://shamrock.afrotc.org/?join=1` directly. They can continue with their
school Google account or verify their school email to set a password. Returning
password users do not need an email code on each sign-in.

When testing registration, complete both steps of **Create profile**. Check
that the profile confirmation stays visible when the welcome guide opens.
In **My profile**, **Save changes** becomes available after an edit and turns
off again if the cadet restores the original information.

| Situation | Result |
| --- | --- |
| Existing profile, same verified school email | Open that profile and its existing permissions automatically. |
| Existing profile, already verified alternate email | Resume the same account using either email. |
| Existing profile, unfamiliar school email | Choose **Use my existing profile**, verify the original school inbox, and return to that profile; the new address becomes a verified alternate. |
| New cadet, accepted school email | Verify the email once, optionally set a password, then complete Directory onboarding. |
| Wrong password, unsupported email, duplicate/revoked identity or another person's profile | Deny access with a relevant sign-in/recovery action; never match by name alone or silently merge records. |

**Account settings** manages passwords and up to five verified school sign-in
emails. Adding an address proves both the signed-in account and the new mailbox;
existing unrelated Directory profiles cannot be attached. Contact email in the
Directory remains a presentation field and is never evidence of login ownership.
A new-email registration matching an existing first name, last name and birth date
asks the cadet to recover their existing profile instead of creating a duplicate.
That check does not reveal the old email or establish identity.

The optional Signature Block middle name or initial uses private control-store
storage keyed to the verified school account, including its verified sign-in
aliases. View as sessions cannot read or change the saved value. The preference
does not appear in Directory, Sheets or Forms.

Before enabling password sign-in, create one independent random `PASSWORD_PEPPER`
Worker secret with at least 32 random bytes. Preserve it on releases and in the
project's secret recovery process; do not derive it from, or rotate it with, Google
OAuth credentials. The provider endpoint reports `password: true` only when the
secret and private account-store interface are available. Password hashes and
verified email aliases live in the existing SQLite Durable Object's private KV
storage; the pinned SQL schema and its inventory are unchanged. No new database,
namespace, paid provider, subscription or Apps Script deployment is required.

Passwords use a random per-password salt and native scrypt (`N=32768`, `r=8`,
`p=3`, 64-byte output), with an HMAC pre-hash using the independent pepper.
Passwords accept 15–128 characters without mandatory character-class rules.
Hashing is serialized in the Durable Object with a bounded queue. Limits are 10
attempts per email, 20 per IP, and 500 globally per ten minutes; setup/reset is
limited to five per account per hour. Unknown accounts run the same derivation
and return the same invalid-credential message. Never log passwords, hashes,
pepper, cookies or verification tokens.

Creation/recovery requires a recent verified Google/Microsoft/email proof or the
current password. Recovery uses the school inbox and then replaces the password;
old passwords and account sessions stop working. Every password session also
checks the stored credential version. Browser state and proof consumption are
single-use, account changes use origin and CSRF checks, and account settings are
unavailable in View as. Alternate-email/recovery flows clear both Cloudflare
Access cookies through its documented logout redirects so the intended mailbox
can be chosen without an extra logout screen.

Validate same-email Google/code/password login, automatic Directory enrollment,
new-cadet onboarding, different-email recovery, unrelated-profile refusal,
password reset, wrong passwords, CSRF/origin denial, revocation, and cold restart
with password/alias persistence. Verify old authentication and SQL fingerprints
remain intact. To disable passwords, remove `PASSWORD_PEPPER` from the Worker;
Google/email recovery and stored aliases remain. Restoring the same pepper
restores password verification. Losing/changing it requires password recovery;
never restore disabled accounts or alter staff grants to recover a password.

### Email login branding

The Cloudflare Access organization uses the free built-in login-page branding:
SHAMROCK organization name, the public `/shamrock.png` logo on the canonical
Worker, navy background `#0c2340`, white surrounding text `#ffffff`, no custom
header, and footer `Sign in with the school email listed in SHAMROCK.`
Maintain these in **Zero Trust → Reusable components → Custom pages → Access
login page**, or the organization's `login_design` API field. These settings
apply to every Access application in that account and survive Worker deployments.
Cloudflare's own logo and built-in controls remain; no paid HTML template is used.

Keep the logo URL public and outside the protected callback path. After changing
branding, open email sign-in in a signed-out browser and verify the logo loads,
text contrast, school-email field and send-code button. Preserve the organization
auth domain, application AUD, OTP-only policy and existing session settings.
Rollback appearance by clearing `login_design`; do not recreate the organization
or application to change its branding.

### Browser cache policy

The browser can reuse fingerprinted Vite assets under `/assets/` without revalidation. Keep fixed-name assets outside that folder. After a release, check that a fingerprinted JavaScript or CSS response has the immutable cache policy and that the HTML and authenticated API responses still use `no-store`.

## Archived separate-Worker rehearsal setup

Coordinate with the main migration release owner. Use the existing free Workers
plan, its SQLite Durable Object allowance, free operational D1 capacity, and a workers.dev address; no Cloudflare Access subscription,
paid model, custom domain or GitHub subscription is required.

1. Build with `node apps/admin/build-domain.mjs`,
   `npm run build --prefix apps/admin`, and
   `node apps/admin/build-hosted.mjs --release` from a committed checkout. The
   generated `.build/admin/hosted-release.json` pins source, Worker, schema and
   every static asset by SHA-256; release mode refuses dirty imported source.
2. Bind `AUTH_STORE` to `StagingPanelStore` with a `new_sqlite_classes` migration,
   as shown in `wrangler.example.jsonc`. Use SQLite storage, not the paid-only
   legacy key/value Durable Object backend. Set `AUTH_STORE_VERSION=1`. The
   object name includes the exact HTTPS `APP_ORIGIN` and numeric `GENERATION`;
   do not reuse an installation's object for another origin or generation.
3. Make a private resolved copy of `wrangler.example.jsonc`. Its origin, backend
   service, bridge key ID, generation and source must agree with the reviewed
   staging release. The main file is `.build/admin/hosted-worker.mjs`; static
   assets are `apps/admin/dist/`. Resolve paths relative to the private config.
   Bootstrap the control store through the reviewed migration below. There is
   no public bootstrap, enrollment, database query or maintenance endpoint.
4. Register a distinct `test` source named `admin-staging-web` in the fictional
   backend. Do not impersonate a Google spreadsheet source. A future production
   release needs a dedicated web/admin source contract, migration and audit tests.
5. Create a Google OAuth **Web application** client in the project-owned Google
   Cloud project. The exact callback is
   `https://shamrock-admin-staging.det225.workers.dev/auth/callback`.
   Only `openid email` scopes are requested; no Sheets, Drive, Forms, refresh
   token or offline access. No browser Google SDK or JavaScript origin is required
   for this server-side flow. Follow Google's consent-screen test-user settings
   while the client remains in Testing.
6. Store `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `BRIDGE_SECRET` as Worker
   secrets from the shared vault. Never add them to source, a public config, logs,
   chat or the browser bundle. Provider settings are the runtime configuration;
   successors do not need to inherit an environment file.
7. Map the operator's **verified Google subject** to the reviewed existing D1
   principal in `identity_bindings`. Obtain the subject through a verified Google
   identity flow; never infer it from a submitted email. The same operational
   principal must be active and hold the required backend grants. For a reviewed
   new staging login, the one-time invitation below obtains the subject during
   that account holder's actual hosted sign-in. There is no public enrollment or
   grant endpoint.
8. Deploy only the separate administrator staging Worker and verify the checks
   below. Preserve the original production resources and command gates. Resume
   only the fictional staging mutation gate when the coordinated test requires it.

The target hosted compatibility date is November 16, 2026. The locally installed
workerd currently supports an older date; emulator tests use the existing July 1
baseline. Those tests are not evidence for the hosted compatibility date. Verify
the actual deployed Worker through the hosted acceptance checks.

For the private real-data preview, set `STAGING_DATASET=real` and
`BACKEND_SERVICE_NAME` to the reviewed isolated service ending in `-real-parity`.
Its exact HTTPS origin must be that service's first hostname label under the
account's `workers.dev` subdomain, without a port or path. Verify the actual
`BACKEND` service binding matches this name, then bind the matching bridge key,
generation and verified administrator principal. These are private deployment
settings, never browser inputs. The fictional default retains its separate
staging backend. Do not rebind an existing Google subject based on a supplied
email, merge fictional receipts into real history, or enable operational intake
merely to view records. Record the data capture date and import comparison in the
private release evidence; a real dataset flag does not establish currentness.

### Migrate the existing panel control store

Authentication state, identity bindings, invitations, previews, proposals and
proposal leases share one SQLite Durable Object. They must stay together:
preview entry and proposal application use atomic SQL fences across those tables.
Moving only sessions would introduce a preview/apply race. Cadet records,
attendance, operational grants and audit receipts remain in the separate D1
backend. The production Apps Script system is untouched.

The migration is a deliberate brief staging sign-in interruption:

1. Preserve the old panel D1 database and its deployment evidence. Reconcile any
   proposal in `applying` state before migration, even when its lease expired.
   Determine its backend command receipt and retain the original command ID;
   never reset or clear an uncertain apply merely to allow migration.
2. Deploy the reviewed DO-backed Worker with version 2 cookies and **no**
   bootstrap secret. Static assets remain available; authentication fails closed.
   Wait for old requests to finish and verify the old runtime is fenced before
   taking the final source snapshot. Do not run an older panel concurrently.
3. Capture the exact `identity_bindings`, `login_invitations` and `proposals`
   rows from the old panel database with bounded private reads. Capture twice
   and verify stability. Preserve inactive identities, expired/consumed
   invitations, command IDs, results and lease fields exactly. Review destination,
   source commit, row counts and hashes. Reject any applying proposal or
   unexpired proposal lease. Do not import sessions, OAuth states, request limits
   or preview state; every browser must authenticate again.
4. Construct the private `AUTH_STORE_BOOTSTRAP` secret below from that reviewed
   capture. The SHA-256 is over the exact UTF-8 `JSON.stringify(payload)` bytes,
   without a newline. It is an integrity/destination check on a private secret,
   not a substitute for reviewing the source. The capture must be under 30
   minutes old when the empty object initializes.
5. Install the secret using an immediate Worker update. Verify `/health` reports
   `controlStore.ready=true` and the expected schema and bootstrap hashes. Then
   remove the bootstrap secret using another immediate update and verify again,
   including a cold object restart. A default deferred DO update may retain old
   bindings for several minutes; do not treat a warm status read as proof that
   secret removal or a configuration change has reached a cold instance.
6. Test Google login, `/api/session`, logout and revoked access independently of
   operational records. Retain the old database as private evidence until the
   migration and recovery rehearsal are accepted. No operational D1 row changes
   are needed for this control-store migration.

Secret envelope (replace every placeholder privately):

```json
{
  "sha256": "SHA256_OF_EXACT_SERIALIZED_PAYLOAD",
  "payload": {
    "contractVersion": 1,
    "environment": "staging",
    "origin": "https://panel-staging.example.invalid",
    "generation": 1,
    "sourceCommit": "FORTY_CHARACTER_REVIEWED_COMMIT_HASH",
    "capturedAt": "ISO_TIMESTAMP_OF_REVIEWED_CAPTURE",
    "tables": {
      "identity_bindings": [],
      "login_invitations": [],
      "proposals": []
    }
  }
}
```

Each row must include exactly its table's existing column names, including null
fields. Initialization creates the pinned schema, imports all rows, compares exact
readback, and writes installation metadata in one synchronous SQL transaction.
Any failure rolls back the complete import. Existing unknown tables, a changed
schema inventory, a mismatched origin/generation or another bootstrap fingerprint
fail closed. An initialized object works after the secret is removed; a fresh
object cannot initialize without it. There is no automatic fallback to D1.
The schema fingerprint includes the base schema, all three control migrations
and installation metadata. Future schema changes need an explicit reviewed
control-store migration; editing those files alone intentionally fails closed
against an already initialized object.

The seed is bounded to 5,000 UTF-8 bytes. Never truncate records to fit that bound.
A larger import or later restore requires a separately reviewed private operator
transfer with equivalent destination, completeness and transaction checks. The
initial seed is not a general backup format. Preserve source evidence until that
recovery rehearsal is complete.

### One-time reviewed staging login

Invitations now live in the private control object, not the legacy panel D1
copy. New invitations and identity revocation require a reviewed private operator
binding/maintenance operation; there is no browser enrollment or SQL endpoint.
Changing the old D1 copy after migration has no effect. The bootstrap may carry
existing reviewed invitations unchanged. Do not put personal identities or
operator SQL into the public configuration or deploy an unprotected maintenance
Worker to administer them.

A reviewed invitation contains the SHA-256 of the account email lowercased
without whitespace, an existing appropriately scoped operational principal, and
integer `created`/`expires` milliseconds. Expiry is at most 24 hours after creation.
Both consumption fields start null. Keep the invitation count below 2,000, remove
expired unused invitations during reviewed maintenance, and retain consumed rows
as private enrollment evidence. No UI or public API creates invitations.

The account holder uses hosted Google login (`openid email`) or configured
Microsoft school login (`openid email profile`). After signature, issuer, audience, nonce, PKCE and verified-email checks,
the callback hashes the provider’s verified school/email claim and atomically creates the subject
binding and consumes the matching unexpired invitation. No subject is inferred
from email. An existing subject is never replaced or reactivated, and a principal
that already has a login binding cannot acquire another through this mechanism.
Wrong, missing, unverified, expired or previously consumed invitations do not grant
access. Concurrent claims admit one subject; a failed consume rolls back its new
binding. Normal later sign-ins use the established subject, independently of the
invitation's expiry. This step does not create backend roles or prove native
Google Sheet/Form access.

## Identity and request protections

- Authorization code flow uses a browser-bound, ten-minute, single-use state,
  PKCE S256, and nonce. Login invalidates the browser's old session before account
  selection to prevent account confusion on a denied sign-in.
- `jose` verifies RS256 signatures from Google's fixed JWKS endpoint, issuer,
  client audience, authorized party, token age/expiry, nonce, verified-email claim
  and subject. Only the subject maps to the operational principal.
- Opaque sessions (30 days of inactivity for ordinary Google sign-in or email with Remember me, otherwise eight fixed hours) are hashed in the SQLite Durable Object; version 2 cookies are Secure, HttpOnly,
  host-only and SameSite=Lax. Every request rechecks the active identity binding.
  The same indexed query reads the session's preview mode, avoiding a second storage
  round trip without caching authorization between requests.
  Logout deletes the session. Removing a binding immediately blocks later requests.
- Same-origin checks and a constant-time CSRF check protect writes. The Worker
  never trusts a browser-supplied principal, email, operation grant or bridge key.
- The backend independently checks the principal, exact operation grant, source,
  generation, mutation fence and optimistic record version. A Google login by
  itself grants no operational authority.
- Proposals are scoped to the principal and backend binding. A database lease
  prevents simultaneous application; ambiguous failures preserve the exact command
  for idempotent retry. A stale or rejected command requires a new review.
- Snapshot transfer and requests are bounded. Semester capture proceeds in saved
  batches; the UI continues those batches without requiring the operator to manage
  cursors. Large transfers that exceed the free-tier request budget fail closed.
- Display reporting runs in the browser using the shared pure reporting module,
  the fresh authenticated snapshot and a server timestamp interpreted in Eastern
  time. This avoids Worker ICU initialization and duplicate report serialization.
  These display results never authorize commands or supply trusted calculations
  to D1. Backend authorization, version checks and business validation still run
  for every change; no cross-user snapshot cache is used.
- The hosted Assistant uses its own project key and spending ledger. The CRC client stays local. See [website changes from Assistant](../../../docs/runbooks/OPERATOR_RUNBOOK.md#website-changes-from-assistant) for owner setup, isolated repository checks, automatic GitHub publication, production releases and Google adapter verification.

Hourly cleanup removes bounded batches of expired authentication material only.
Unfinished/uncertain proposals are retained. Unsubmitted/rejected/cancelled records
expire after 30 days; completed panel receipts after 90 days. Operational audit
receipts remain in the backend. Authentication tables are capped at 2,000 rows;
sessions additionally at 20 per subject, and proposals at 2,000 total/500 per
principal with a 128 KB record bound. Limits fail closed without upgrading billing.
All request logging and tracing are disabled because
OAuth callback URLs contain transient authorization codes. Do not enable automatic
URL/body/header tracing on authentication routes. Operator data changes remain
audited in the operational backend; add only redacted event-code logs if needed.

Authentication no longer reads operational or legacy panel D1. OAuth request
limits, browser-bound state, subject bindings, sessions, CSRF, logout and preview
mode are served by the independent control object. `/api/session` confirms the
verified session with `authenticated=true` and `hosted=true`, without claiming
that records are available or that the account currently holds an operational
grant. The operational backend still checks current authority on every data read
or write. This separation does not bypass access revocation.

If operational D1 reaches its daily read/write limit, signed-in API requests
return HTTP 503 with `SERVICE_LIMIT_REACHED` and a bounded `Retry-After`.
The operational Worker must classify the original D1 failure before sanitizing
it, and the hosted bridge preserves only an integer retry delay of 1–86,400
seconds. An ordinary SQL or network failure must not be mislabeled as a daily
limit. The panel retains a signed-in shell and stops automatic/focus-triggered data refreshes
until that delay or the next midnight UTC reset. The operator can still sign out
and sign in. There is no automatic repeated polling, billing upgrade, identity
cache or bypass. An unavailable control object returns `AUTH_STORE_UNAVAILABLE`
and fails closed; static assets remain available. Workers request/CPU limits,
Durable Object request/duration/storage limits and operational D1 limits are
independent. Independent authentication does not make operational records usable
when D1 has stopped serving them.

Use one SQLite object per staging installation, lazy RPC calls, and the existing
bounded hourly cleanup. No alarms, persistent sockets, busy polling, warmup timer
or extra paid provider is needed. Verify real provider usage and cold-start/login
CPU before claiming capacity: emulator success establishes transaction behavior,
not a free-tier capacity guarantee.

## Hosted acceptance

- Public page loads the designed sign-in interface; anonymous `/api/state` and
  `/api/session` requests cannot access records or mint an authenticated session.
- Login redirects only to Google or Microsoft, with the provider-specific exact callback and minimal scopes.
  Sign in as the explicitly authorized operator. Confirm the correct principal
  appears in backend audit evidence after a fictional change.
- An unregistered Google account is refused. Wrong nonce/audience/signature,
  expired or reused state, missing browser cookie, cross-origin writes and forged
  identity headers must fail. Automated tests cover these without live credentials.
- Rename a fictional event, read back D1, and verify attendance/excusal identifiers
  remain linked. Repeat a saved command and verify one mutation. Test a stale edit,
  a revoked backend grant and a revoked identity binding.
- Verify native Sheet/Form delivery separately using the main migration's paused
  rehearsals. Database acceptance alone does not establish Google publication.
- Verify login/session/logout while the operational backend is unavailable, and
  cold control-store restart after removing the bootstrap secret. Old cookie
  names and old session tokens must not become valid in the new store.
- Verify free-tier request/CPU/D1/Durable Object usage in the provider for the real hosted flow;
  never upgrade a plan automatically when a limit is encountered.
- Test sign-out and a fresh browser; there must be no local-owner bypass on the
  hosted Worker. Inspect logs for absence of tokens, callback query strings and PII.

## Recovery and handoff

### Verified staging evidence (November 16, 2026)

Release `fed4946` was deployed to the separate administrator staging Worker.
Public page and health checks returned 200; anonymous state/session requests
returned 401. A real Google account-selection/callback flow successfully opened
the panel with the explicitly registered staging operator. The dashboard showed
the fictional backend's 16 cadets, six events and three pending excusals;
attendance rows and percentages loaded. Signing out returned to the sign-in page.
Automated authentication, authorization and proposal tests passed (15 tests),
alongside browser workflow and mobile-layout checks. This evidence does not
establish production readiness or live spreadsheet publication parity.

The initial release had a measured state response above the free-plan CPU budget.
Display reporting was subsequently moved to the browser; its free-tier headroom
must be measured again on the hosted release before capacity is claimed.

OAuth credentials are held in 1Password under
`SHAMROCK administrator staging OAuth` in the SHAMROCK vault and deployed as
Worker secrets. Successor access to that vault still needs a separate handoff
check; creating the vault alone does not establish shared access.

Keep the signed-in administrator panel and all ordinary operations independent of
CRC. A successor needs the project-owned Cloudflare/Google accounts, shared vault,
and an explicitly registered personal Google subject with backend grants.

For an access incident, immediately revoke the backend principal/grants to stop
operational access. Use the reviewed private operator binding to deactivate the
control-store identity and delete its sessions; changing the old panel D1 copy
does not revoke a current sign-in. Pausing backend mutations is the
independent stop switch. Preserve proposal records when troubleshooting interrupted
writes; retry the same command only after checking its receipt. Do not clear an
active proposal lease to force a second write.

To roll back a presentation release, use a reviewed Worker/assets version with
its compatible control-store schema and binding. Do not overwrite the operational
D1 database. Do not reactivate the legacy D1-backed authentication release after
migration without fencing the new runtime, reconciling all newer proposals and
identity revocations, and invalidating all old sessions/OAuth states. A stale
control-state rollback can restore revoked access or repeat an uncertain command.
A control-store restore requires a reviewed private export/restore procedure;
start a new cookie/object generation, omit every old session/OAuth/preview row,
and preserve original command IDs/results for idempotent recovery.

The main interface intentionally omits development badges. Its separate staging
hostname and these release records identify the environment. This presentation
choice does not connect production data or remove staging isolation.

## Paged panel transport and scoped commands

`/api/state` returns a fresh panel manifest and display metadata after session
bootstrap. The initial administrator Events list reads only verified terms/events
through an explicit `events-list-v1` profile (four page requests for the local
fixture, five for a 47-event fixture). Editors, the account-preview selector and
other current-data screens request a complete snapshot on demand. History can
load independently after authorization. These local counts are not hosted CPU
or end-to-end latency measurements.

At most two bounded `/api/page` requests run concurrently; each section's cursor
remains sequential. Exact zero counts in a strictly validated manifest eliminate
redundant empty pages. Completed profiles/captures publish only after final
revision verification; superseded navigation invalidates and aborts earlier work,
including waiters on the same session/bootstrap or capture promise. Full-capture
limits remain 512 pages and 16 MiB; no partial snapshot
or cross-user cache is displayed. An unchanged manifest reuses only this tab's
verified in-memory capture, keyed by backend/principal binding, generation, scope
and authority revision. Sign-in, logout or authorization errors clear it; every
refresh still asks the server for current authority and revision. A conditional
request supplies only its previous binding/revision for comparison. The server
revalidates the signed-in account (and both actor and target for View as) before
answering unchanged; the browser then reuses its own captured manifest/records.
No record counts, personal data or authorization decision come from the browser.
Full administrator reads check the current panel
access fingerprint before and after every full-data page, including private lifetime
Directory/contact catalogs. Scoped reads use only the backend's panel pages;
request-only people stay in the excusal queue rather than entering the roster.
Changes to records or authority invalidate the capture. Session identity always
comes from the verified Google subject binding, never request JSON.

The private `/v1/admin/panel/access` and `/v1/admin/panel/view-as/access` routes
reuse the same bounded authority queries and double-read drift fence without
counting eleven data sections. Full pages, History pages and receipts use these
checks before and after reading. Preview access additionally revalidates the
original audit entry and account mapping inside each batch; it neither replays
entry audit nor changes the independent snapshot/catalog/History transfer tokens.

Local D1 measurement against the isolated 113-profile, 47-event, 356-request
export, including hosted backend guards, measured 27,734 reads for the initial
state, 28,681 for its Events pages, 313,991 for a complete capture, and 66 for an
unchanged refresh. Reading all six retained reports (510 rows) took 87,783 reads.
Previously, the History wrapper counted the complete panel before and after each
page; provider analytics attributed over 20 million reads to those count queries
in a single rehearsal minute. These local improvements do not establish a passed
daily free-tier budget. Complete captures remain significant, and normal usage
still needs a measured daily workload before production cutover.

Scoped navigation exposes separate Attendance and Excusals pages. Each requests its own authorized data. Flight Commanders can see
their authorized Flights without receiving private Directory/contact fields.
All panel views, including Wing admin, show decision controls only when D1
reports decision authority for the individual request. If access changes during
review, the panel explains the denial while keeping the records open.
Attendance correction controls follow the separate Flight capability.
The full explicit Wing operations bundle includes Wing-wide excusal review in
the panel. The default queue shows pending requests by submission time,
newest first. Squadron Google Sheet decisions retain their existing ownership
and verified confirmation workflow.
Hiding controls is not authorization: both preview and apply check fresh backend
authority, and scoped decisions/corrections use `/v1/admin/panel/commands`, whose
scope predicate is checked inside the mutation transaction and on receipt replay.
Other management proposals and transition reads require current full panel access.
Existing Google Sheets permissions are unchanged.

Hosted proposals show parsed proposed values, not a claimed before/after diff.
They do not collect the full dataset to build a preview. Decision/correction
preflight checks the target versions; all actual writes retain the saved expected
versions and the backend's business validation. Apply never rebases a draft.
Semester previews show training weeks and proposed people changes; backend
preparation validates the actual roster. Each apply continuation captures at most
one preparation step. Interrupted operations retain the same command for retry.

These changes reduce per-request work; local tests do not establish the live
Workers Free CPU budget. Measure cold and warm `/api/state`, both page surfaces,
proposal/apply and transition continuation requests after each hosted release.
Do not raise billing tiers or claim production capacity from successful HTTP codes.

### Paged release rehearsal — 2026-11-17

The hosted administrator panel was updated through release `7cb46ed`, following
`8539c3b`'s paged transport and scoped UI. An existing authenticated owner browser
loaded the final page with the supplied shamrock and without the breadcrumb bar.
HTML, JavaScript, CSS and JPEG responses had the expected MIME types; unauthenticated
state requests returned 401. The HTML entry explicitly retains `text/html` even
when the asset-upload service retains stale binary metadata; `nosniff` stays on.

A programmatic five-minute session used only the already verified owner binding
for a fictional-data read/command rehearsal. Full capture returned 16 people,
7 events and 9 requests in 19 browser API requests. A saved decision preserved its
existing decision and reason, advanced its version once, and returned an identical
receipt on retry. Receipts omitted submitter/decider identity fields. Temporary
sessions and local session tokens were removed afterward. This was not a new
Google OAuth login test or a live ordinary-cadet access test.

Cloudflare's sampled request CPU maxima were 7.273 ms in the read window,
6.744 ms in the command/replay window for the panel, and 8.929 ms for its fictional
backend in the command window. Startup CPU was reported separately. All measured
successful operation requests returned 200. These bounded fictional rehearsals
met the 10 ms request target; they do not establish full real-data capacity, all
semester-transition paths, long-term daily quotas or every cold-start outcome.
Private operations records retain the request windows, release hashes and metrics.

All 25 admin tests passed, including scoped route denial, access revocation during
capture, atomic command scope, replay revocation and unchanged-data refresh. Local
Chromium desktop/mobile tests exercised the workflows, document scrolling, sticky
headers and reduced motion. A real non-owner Google account with a reviewed Flight
assignment is still needed for the final hosted scoped-account acceptance check.
Production remains unchanged.

### Account preview release gate

`View as` remains disabled until its operational backend and separate control
store are deployed and exercised together. Durable Object initialization includes
both `0002_view_as.sql` and `0003_preview_intents.sql`; do not apply those files to
the operational D1 database. The preview-intent schema saves
entry/exit audit request IDs before network calls, fences pending entry against
command apply leases, and prevents delayed entry responses from restoring an
exited session. Missing schema fails closed, including when the feature flag is off.

The browser carries a separate consistency token for each snapshot, catalog or
historical report. These tokens never choose the actor or target; the verified
session and server-side preview record do. Full-target state bootstraps the full
snapshot reader, whereas scoped targets use the scoped panel reader. Catalogs
start independent transfers and must still match the enclosing data revision.
The actual administrator remains the audit actor throughout. Local tests cover
real backend full/scoped transfers, wrong-entry tokens, revocation, pending entry,
interrupted entry/exit retries and delayed-entry cancellation. They do not prove
hosted CPU or another cadet's Google sign-in.

The Cadets table and View as selector use the same seniority, last-name,
first-name ordering as the spreadsheet Directory. Leadership keeps its separate
cadre, operational-role and rank ordering. Sorting is local to the displayed
list and never changes stable record IDs, snapshot paging or authorization.


### Session activity

Foreground visits and trusted interactions send a same-origin, CSRF-checked
POST to `/api/session/activity` at most once per minute per tab during normal
use. The handler extends the active session and reissues the cookies with the
original verification time and password version. Background reads, automatic
refreshes and idle tabs never send a periodic heartbeat. Sign-out and password
reset still revoke the server record. The administrator selector remains separate.
