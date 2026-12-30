# Running SHAMROCK at another detachment

Start by trying the [fictional local site](../README.md#try-it-locally). Run `npm run demo:v3` to exercise the D1 path. These tools need no production credentials. The website uses fictional users locally. Hosted authentication, Google publication, mail and photo archiving require separate setup.

## Prepare an independent installation

1. Fork or clone the source into your organization's repository. Keep production automation disabled until your own identities and resources are verified. Use a private operations store for manifests, credentials, recovery material and real data. Retain the MIT notice.
2. Review [Data Legend options](system/DATA_LEGEND_RANGES.md) and [the source lists](../config/legend.ts). Adapt school domains, identity verification, organizational catalog, term dates, branding and permission rules. Run `node scripts/sync-profile-choices.mjs` after changing profile choices and commit the generated catalog. Check the [organizational catalog](runbooks/D1_ORGANIZATIONAL_CATALOG.md) and [permissions](runbooks/D1_ROLE_PERMISSIONS.md) before enrolling anyone.
3. Create isolated resources in your own account. Review the [staging runbook](runbooks/D1_STAGING_RUNBOOK.md), [hosting guide](../apps/admin/hosted/README.md) and [example bindings](../apps/admin/hosted/wrangler.example.jsonc). Apply ordered D1 migrations to a disposable database first. Configure independent authentication storage, sign-in providers, callback origins, session secrets, service bindings and access grants.
4. Search the source for `det225`, `afrotc-det225`, `afrotc.org` and school domains. The canonical Worker, hostname proxy, publisher and Assistant workflows are specific to the original deployment. Replacing a logo or a single variable is insufficient. Use your own verified hostnames and disable optional integrations until you have separate resources and consent.
5. If using Sheets or Forms, provision separate files and an automation identity. Follow [Google authorization](runbooks/D1_GOOGLE_AUTHORIZATION.md) and [native bootstrap](runbooks/D1_NATIVE_BOOTSTRAP.md). Verify signing, responder identity, permissions and publication readback. The [original cutover](runbooks/D1_PRODUCTION_CUTOVER.md) documents how an existing installation retained its bookmarks.
6. Rehearse enrollment, attendance, an excusal, a Flight-scoped read, denied access outside that Flight and a backup restore with fictional records. Verify audit entries and retries. Review retention and access policies before admitting real cadets. Authorize email, AI and Drive separately.

## Maintain your fork

Use feature branches, required pull request checks and a separate protected release environment. Compare upstream releases on a branch, rerun the rehearsal with your configuration and review new migrations before merging. This repository provides the source and tests. Each detachment must operate and verify its own hosted system.
