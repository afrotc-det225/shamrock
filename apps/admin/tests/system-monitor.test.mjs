import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Miniflare } from "miniflare";
import { createLocalBackend } from "../backend.mjs";
import { databaseUsage } from "../hosted/database-usage.mjs";

test("manager monitor reads the real publication queues, bounded activity and current write control", async (t) => {
  const { db, backend, dispose } = await createLocalBackend();
  t.after(dispose);
  const read = (overrides = {}) =>
    backend.post("/v1/admin/system/status", { ...backend.identity(), ...overrides });
  const initial = await read();
  assert.equal(initial.activity.length, 7);
  assert(initial.sheets.waiting > 0);
  assert.equal(initial.sheets.expired, 0);
  assert(initial.activity.at(-1).requests > 0);
  assert.equal(initial.activity.at(-1).notices, 0);
  await db
    .prepare("UPDATE admin_effects SET state='leased',lease_expires_at=? WHERE kind='frontend.refresh'")
    .bind(new Date(Date.now() - 60000).toISOString())
    .run();
  await db.prepare("UPDATE system_control SET accepting_commands=0").run();
  const paused = await read();
  assert.equal(paused.accepting, false);
  assert.equal(paused.sheets.expired, initial.sheets.waiting);
  assert.equal(paused.sheets.waiting, 0);
  const confirmedAt = new Date().toISOString();
  await db
    .prepare("UPDATE admin_effects SET state='done',completed_at=? WHERE kind='frontend.refresh'")
    .bind(confirmedAt)
    .run();
  assert.equal((await read()).sheets.confirmedAt, confirmedAt);
  await assert.rejects(read({ principalId: "missing-manager" }), (e) => e.status === 403);
  await assert.rejects(read({ generation: 2 }), (e) => e.status === 400);
});

test("analytics use only the selected database and distinguish missing days, zero and provider errors", async () => {
  const env = {
    CF_ANALYTICS_TOKEN: "fixture",
    CF_ANALYTICS_ACCOUNT_ID: "account",
    CF_ANALYTICS_DATABASE_ID: "database",
  };
  const now = Date.UTC(2026, 11, 9, 12);
  const data = await databaseUsage(env, now, async (url, options) => {
    assert.equal(new URL(url).hostname, "api.cloudflare.com");
    assert.deepEqual(JSON.parse(options.body).variables, {
      account: "account",
      database: "database",
      start: "2026-12-03",
      end: "2026-12-09",
    });
    return Response.json({
      data: {
        viewer: {
          accounts: [
            { days: [{ dimensions: { date: "2026-12-08" }, sum: { rowsRead: 123, rowsWritten: 0 } }] },
          ],
        },
      },
    });
  });
  assert.equal(data.days.length, 7);
  assert.deepEqual(data.days[5], { date: "2026-12-08", rowsRead: 123, rowsWritten: 0 });
  assert.equal(data.days[6].rowsRead, null);
  assert.equal((await databaseUsage({}, now)).state, "unconfigured");
  assert.equal(
    (await databaseUsage(env, now, async () => Response.json({ errors: [{}] }))).state,
    "unavailable",
  );
});

test("the Workers runtime reads D1 analytics and never follows a provider redirect", async (t) => {
  const calls = [];
  const mf = new Miniflare({
    compatibilityDate: "2026-07-01",
    modules: true,
    script: readFileSync(new URL("../hosted/database-usage.mjs", import.meta.url), "utf8") + `
      export default {
        async fetch(request, env) {
          return Response.json(await databaseUsage(env, Date.UTC(2026, 11, 9, 12)));
        },
      };
    `,
    bindings: {
      CF_ANALYTICS_TOKEN: "fixture",
      CF_ANALYTICS_ACCOUNT_ID: "account",
      CF_ANALYTICS_DATABASE_ID: "database",
    },
    outboundService(request) {
      calls.push(request.url);
      if (calls.length === 2) return Response.redirect("https://redirect.invalid/", 307);
      return Response.json({
        data: { viewer: { accounts: [{ days: [
          { dimensions: { date: "2026-12-08" }, sum: { rowsRead: 42, rowsWritten: 2 } },
        ] }] } },
      });
    },
  });
  t.after(() => mf.dispose());
  const read = async () => (await mf.dispatchFetch("https://monitor.test/")).json();
  const usage = await read();
  assert.equal(usage.state, "ready");
  assert.deepEqual(usage.days[5], { date: "2026-12-08", rowsRead: 42, rowsWritten: 2 });
  assert.deepEqual(await read(), { state: "unavailable" });
  assert.deepEqual(calls, Array(2).fill("https://api.cloudflare.com/client/v4/graphql"));
});
