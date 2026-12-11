# Production website releases

The public site at `shamrock.afrotc.org` uses the `shamrock` application Worker and the `shamrock-hostname-proxy` Worker. They can ship independently. The application also serves `shamrock.det225.workers.dev`. Google Apps Script deployments have their own release process.

## Find a deployed version

```sh
git fetch origin --tags
git tag --list 'web-*' --sort=-refname
git show --no-patch --format=fuller <tag>
```

Each annotated tag points at the exact source commit. The annotation gives the Worker name, Cloudflare version ID and verification evidence. A proxy version that also ships static assets records the application commit used to build those assets.

Read the Worker’s deployment from its owning Cloudflare account to identify the version serving traffic now. Match that version ID to the Git tag. A rollback can put an older tag back in service, so tag order alone cannot identify the live version.

## Record a new release

1. Build from a clean, committed checkout. Record the full source SHA and keep the application’s `.build/admin/hosted-release.json` with the release evidence. For the proxy, also record the application commit whenever the upload includes its static assets.
2. Reserve a UTC timestamp as the release identifier. Use `web-YYYY.MM.DD-HHMMSS` for the application and `web-proxy-YYYY.MM.DD-HHMMSS` for the proxy. Check the name against the remote tags. Apply the same identifier to the Cloudflare version during the existing authorized upload, with the full source SHA in the version message. Wrangler’s version upload accepts `--tag` and `--message`. For an API upload, set `workers/tag` and `workers/message` in the version annotations.
3. After the authorized rollout, read the target’s deployment and version metadata. Confirm that the version is serving 100% of production traffic, its source matches the build, and the affected host or hosts pass smoke checks. For an application release, compare the public JavaScript and CSS with the build manifest. If proxy assets changed, include the public hostname in that check.
4. Create and push the matching annotated Git tag after verification. Keep upload-only versions and partial rollouts in Cloudflare’s deployment history. For rollbacks, record the traffic change in Cloudflare and refer to the existing release tag.
5. Publish a GitHub Release from the verified application tag. Include the user-facing changes, any operator action, and a link to the source diff from the previous application release. Link the proxy tag when it shipped with the app. Keep a standalone proxy fix in the tag history unless it changes something users need to know.

```sh
wrangler deployments list --config "$worker_config" --json
wrangler versions view "$version_id" --config "$worker_config" --json

git tag -a "$release_tag" "$source_sha" \
  -m "SHAMROCK production website release" \
  -m "Worker: $worker_name
Cloudflare version: $version_id
Verified at 100%: $verified_at
Verification: $verification"
git push origin "refs/tags/$release_tag"
```

Add an `Application assets source` line when tagging a proxy upload that includes application assets. Use only release metadata in annotations. Keep credentials, account configuration and operational data out of Git.

Historical tags use the UTC timestamp of surviving release evidence when the upload time is unavailable. Some historical versions lack a verified source mapping. Backfill those when a deployed version ID and exact source commit can both be established.

When publishing historical release notes, put the original deployment date in the title and leave the current release marked Latest.
