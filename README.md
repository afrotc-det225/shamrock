# SHAMROCK

SHAMROCK is the system AFROTC Detachment 225 uses for the cadet directory, attendance, excusals, LLAB planning and Training Objective feedback. Cadets and staff use the website. Google Forms and Sheets connect to the same records through a signed adapter.

[Operator guide](docs/public/README.md) | [Set up another detachment](docs/ADOPTION.md) | [Contribute](CONTRIBUTING.md) | [Security](SECURITY.md)

## Try it locally

Use Node.js 26, npm 11 and Git. Clone the repository so the build can identify its source revision.

```sh
npm ci
npm ci --prefix apps/admin
npm run build
npm start
```

Open [the local website](http://127.0.0.1:4173). It uses fictional records. Keep this development server on loopback. The demo requires no detachment accounts, provider keys or live data.

Run `npm run check` for the full build and automated tests. Run `npm run demo:v3` for a disposable D1 scenario that exercises a submission through publication. The [website guide](apps/admin/README.md) covers browser tests.

## Where to work

| Area | Implementation |
| --- | --- |
| Website, sign-in, Assistant and hosting | [Web application](apps/admin) and [hosting notes](apps/admin/hosted/README.md) |
| Attendance, excusals, rosters and permissions | [Domain rules](packages/domain/src) and [Worker](apps/worker/src) |
| Operational records | [D1 migrations](database/migrations) |
| Sheets and Forms | [Google adapter](apps/google-adapter) and [Data Legend](config/legend.ts) |
| Public hostname | [Hostname proxy](apps/hostname-proxy) |
| Releases and recovery | [Website releases](docs/runbooks/WEBSITE_RELEASES.md), [Google and D1](docs/runbooks/D1_PRODUCTION_CUTOVER.md) |

D1 is authoritative for operational records. The original standalone Apps Script implementation and its tests are preserved in the [pre-cleanup release](https://github.com/afrotc-det225/shamrock/tree/web-2026.12.30-034443). The Google adapter in this tree remains in service.

## Development

Start a short-lived branch from `main`, push it and open a pull request. Check [open work](https://github.com/afrotc-det225/shamrock/pulls), [branches](https://github.com/afrotc-det225/shamrock/branches), [builds](https://github.com/afrotc-det225/shamrock/actions) and [verified releases](https://github.com/afrotc-det225/shamrock/releases). See [contributing](CONTRIBUTING.md) for what happens at merge.

The source is available under the [MIT license](LICENSE). Each detachment operates its own deployment and controls its own data.
