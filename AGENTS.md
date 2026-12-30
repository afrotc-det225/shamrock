# SHAMROCK contributor instructions

Read [CONTRIBUTING.md](CONTRIBUTING.md), [SECURITY.md](SECURITY.md) and the relevant [system contract](docs/system/SYSTEM_SPEC.md) before editing. Check `git status --short --branch` first. Preserve unrelated work. Use a clean worktree from `origin/main` for a new task.

## Supported system

The website and Google adapter use the Worker and D1. Follow [production operations](docs/runbooks/D1_PRODUCTION_CUTOVER.md) and [website releases](docs/runbooks/WEBSITE_RELEASES.md). Use the [staging runbook](docs/runbooks/D1_STAGING_RUNBOOK.md) only for isolated rehearsals. Never use a root clasp push. The former standalone Apps Script project is in the pre-cleanup Git history.

Use Wing, Squadron and Flight terminology. Preserve scoped authorization, idempotency, stable machine headers, validation, receipt verification, projections and audit. Keep test inputs fictional. Never publish real records, IDs, email addresses, credentials or local settings.

## Delivery

- Work on a short-lived branch, keep changes scoped and document operator-visible behavior. Follow the coding and test conventions in CONTRIBUTING.md.
- Run `npm run build`, `npm run check`, `git diff --check`, `git diff --cached --check` and inspect `git status --short`. Check all staged paths and added content for private material. Run relevant browser or provider checks.
- Unless the user asks for local-only work, commit and push reviewed changes to a branch and open a pull request against main. Use a draft for unfinished work. Never push directly to main.
- Routine production fixes have standing release authorization. Use a checked PR merge for a requested release. Respect required reviews and holds. Never deploy uncommitted code. Verify the active version and rollback point and report any remaining blockers.
- A release does not authorize changing assignments, grants, live data, enabling semesters, destructive operations or bypassing branch protections. Coordinate Google, schema and proxy updates through their separate procedures.
