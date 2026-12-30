# Contributing to SHAMROCK

## From branch to release

1. Fetch the current main branch. Check for local edits before switching. Use a separate worktree when someone else has work in progress.
2. Make a focused branch such as `feat/feedback-search`, `fix/attendance-total` or `docs/operator-handoff`. Push early and open a draft PR when work spans sessions.
3. Add a regression test and update the affected operator guide. Run the checks below. Inspect the staged patch, including file names and new fixtures.
4. Push each reviewed commit. Open or update the PR against `main`. Describe the user-visible result, test evidence and recovery path. Resolve review conversations and rerun checks after updating the branch.
5. A merge to `main` authorizes a website release. Keep unfinished work in draft PRs. Use `dev` for shared integration when several branches need a rehearsal together. Never deploy a feature branch or `dev` to production.
6. Check the [release procedure](docs/runbooks/WEBSITE_RELEASES.md) and the live release record. A green build alone does not establish that traffic switched. Keep the previous verified release available.

## After a merge

GitHub automatically deletes the merged topic branch in this repository. The pull request keeps the discussion and diff. Both `main` and `dev` are protected from deletion. Closing an unmerged PR leaves its branch available.

Run `git fetch origin --prune` to clear stale remote references. Your local branches and worktrees stay in place. Check `git status` and `git worktree list` before removing a local branch. Start new work from the latest `origin/main`.

## Start a change

```sh
git status --short --branch
git fetch origin --prune --tags
git switch -c fix/short-description origin/main
npm ci
npm ci --prefix apps/admin
npm run check
git diff --check
git diff --cached --check
# Stage only the files you reviewed, then commit and publish.
git push -u origin HEAD
gh pr create --base main --draft
```

For a UI change run the [browser tests](apps/admin/README.md) with fictional records. Verify a phone-sized viewport, keyboard navigation, empty and error states, and the affected permission levels. For a release build, run `npm run build:hosted --prefix apps/admin -- --release` from a clean commit.

## Code conventions

- Keep domain rules in strict TypeScript under `packages/domain`. Keep provider IO in the Worker or Google adapter. Use ES modules and the existing component and test patterns. Prefer named, single-purpose helpers and explicit types at boundaries. Avoid unrelated formatting or dependency churn.
- Use Wing, Squadron and Flight terminology. Match existing form controls, focus treatment and responsive layouts. Keep UI messages short and actionable.
- Validate at the server boundary. Recheck authorization and scope, handle stale and repeated writes, and preserve the audit trail. Include negative tests. Use additive, ordered migrations and a recovery plan.
- Keep provider credentials and operational data out of source, examples, issue bodies, logs, screenshots and test fixtures. Follow [security guidance](SECURITY.md).
- Use small commits such as `fix(feedback): retain the selected LLAB on reload`. Update the relevant [operator guide](docs/public/README.md) and [system contract](docs/system/SYSTEM_SPEC.md) alongside behavior changes.

A website release does not apply SQL, install Google code, alter grants, change a semester or publish the hostname proxy. Coordinate those changes explicitly and verify each affected service.
