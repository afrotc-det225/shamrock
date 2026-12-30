import { adminIdentifier } from '../../../packages/domain/src/admin.js';
import { HttpError } from './http-error.js';
import { wingPanelAdministratorSql } from './panel-read.js';
import { adminEffectAvailability } from './effect-availability.js';

interface Environment {
  DB: D1Database;
  ENVIRONMENT: string;
  GENERATION: string;
}
export const publisherStates = ['idle', 'published', 'drafts-retained', 'paused', 'failed'] as const;
export const publisherFailures = ['readback', 'permissions', 'lease', 'provider'] as const;
export interface PublisherReport {
  at: number;
  state: (typeof publisherStates)[number];
  reason: (typeof publisherFailures)[number] | null;
}

export async function receivePublisherReport(
  env: Environment & { recordPublisherReport?: (r: PublisherReport) => Promise<void> },
  input: unknown,
) {
  const r = input as Record<string, unknown>;
  if (
    !r ||
    Object.keys(r).sort().join(',') !== 'at,environment,generation,principalId,reason,state' ||
    r.principalId !== 'service:google-projection' ||
    r.environment !== 'production' ||
    env.ENVIRONMENT !== 'production' ||
    r.generation !== Number(env.GENERATION) ||
    !publisherStates.some((state) => state === r.state) ||
    (r.state === 'failed' ? !publisherFailures.some((reason) => reason === r.reason) : r.reason !== null) ||
    typeof r.at !== 'number' ||
    !Number.isSafeInteger(r.at) ||
    Math.abs(r.at - Date.now()) > 300_000
  )
    throw new HttpError(400, 'INVALID_REPORT', 'Invalid workbook publisher report.');
  if (!env.recordPublisherReport)
    throw new HttpError(503, 'MONITOR_UNAVAILABLE', 'Publisher monitoring is unavailable.');
  // This route is signed by the bridge. Also verify the current publisher grant and generation.
  await adminEffectAvailability(env, {
    environment: r.environment,
    generation: r.generation,
    principalId: r.principalId,
  });
  await env.recordPublisherReport({
    at: r.at,
    state: r.state as PublisherReport['state'],
    reason: r.reason as PublisherReport['reason'],
  });
  return { received: true };
}

const day = 86_400_000;
export async function systemMonitor(env: Environment, input: unknown, now = Date.now()) {
  const r = input as Record<string, unknown>;
  if (
    !r ||
    Object.keys(r).sort().join(',') !== 'environment,generation,principalId' ||
    r.environment !== env.ENVIRONMENT ||
    r.generation !== Number(env.GENERATION)
  )
    throw new HttpError(400, 'INVALID_REQUEST', 'Select the current installation.');
  const db = env.DB,
    iso = (ms: number) => new Date(ms).toISOString();
  const gate = db
    .prepare(
      `WITH actor AS (SELECT ? AS id)
    SELECT accepting_commands AS accepting FROM system_control WHERE singleton=1 AND environment=? AND generation=?
      AND ${wingPanelAdministratorSql('(SELECT id FROM actor)')}`,
    )
    .bind(adminIdentifier(r.principalId), env.ENVIRONMENT, r.generation);
  // Reject unauthorized requests before the reporting reads, then recheck in their transaction.
  if (!(await gate.first()))
    throw new HttpError(403, 'NOT_AUTHORIZED', 'System monitoring requires Wing administrator access.');
  const kinds = ['frontend.refresh', 'forms.refresh'];
  const queue = kinds.map((kind) =>
    db
      .prepare(
        `SELECT state, count(*) AS n, min(created_at) AS oldest,
      sum(CASE WHEN lease_expires_at<=? THEN 1 ELSE 0 END) AS expired FROM (
        SELECT * FROM (SELECT state,created_at,lease_expires_at FROM admin_effects INDEXED BY admin_effects_kind_lease
          WHERE kind=? AND state='pending' ORDER BY rowid LIMIT 101)
        UNION ALL SELECT * FROM (SELECT state,created_at,lease_expires_at FROM admin_effects INDEXED BY admin_effects_kind_lease
          WHERE kind=? AND state='leased' ORDER BY rowid LIMIT 101)
      ) GROUP BY state
      UNION ALL SELECT state, 1 AS n, completed_at AS oldest, 0 AS expired FROM (
        SELECT state,completed_at FROM admin_effects INDEXED BY admin_effects_kind_lease
        WHERE kind=? AND state='done' ORDER BY rowid DESC LIMIT 1)`,
      )
      .bind(iso(now), kind, kind, kind),
  );
  const mail = db
    .prepare(
      `SELECT count(*) AS n FROM (SELECT 1 FROM notification_intents
    WHERE state IN ('blocked','uncertain') AND environment=? AND generation=?
    AND (environment<>'production' OR mode='production') LIMIT 101)`,
    )
    .bind(env.ENVIRONMENT, r.generation);
  const start = Math.floor(now / day) * day - 6 * day;
  const dates = Array.from({ length: 7 }, (_, i) => iso(start + i * day).slice(0, 10));
  // Each day's count stops at 1,001, even after a retry storm. The state/date index excludes older work.
  const activity = dates.map((_, i) =>
    db
      .prepare(
        `SELECT
    (SELECT count(*) FROM (SELECT 1 FROM admin_effects INDEXED BY admin_effects_pending
      WHERE state IN ('pending','leased','done') AND created_at>=?1 AND created_at<?2 LIMIT 1001)) AS n,
    (SELECT count(*) FROM (SELECT 1 FROM notification_intents INDEXED BY notification_state_created
      WHERE state IN ('queued','sending','sent','blocked','uncertain','suppressed') AND created_at>=?1 AND created_at<?2
      AND environment=?3 AND generation=?4 AND (environment<>'production' OR mode='production') LIMIT 1001)) AS notices`,
      )
      .bind(iso(start + i * day), iso(Math.min(now + 1, start + (i + 1) * day)), env.ENVIRONMENT, r.generation),
  );
  const [access, sheets, forms, notices, ...daily] = await db.batch<{
    accepting: number;
    state: string;
    n: number;
    notices: number;
    oldest: string;
    expired: number;
  }>([gate, ...queue, mail, ...activity]);
  if (!access.results[0])
    throw new HttpError(403, 'NOT_AUTHORIZED', 'System monitoring requires Wing administrator access.');
  const summary = (source: typeof sheets) => {
    const pending = source.results.find((row) => row.state === 'pending'),
      active = source.results.find((row) => row.state === 'leased');
    return {
      waiting: pending?.n ?? 0,
      working: active?.n ?? 0,
      expired: active?.expired ?? 0,
      oldestWaiting: pending?.oldest ?? null,
      confirmedAt: source.results.find((row) => row.state === 'done')?.oldest ?? null,
    };
  };
  return {
    checkedAt: now,
    accepting: !!access.results[0].accepting,
    sheets: summary(sheets),
    forms: summary(forms),
    mailAttention: notices.results[0].n,
    activity: dates.map((date, i) => ({
      date,
      requests: daily[i].results[0].n,
      notices: daily[i].results[0].notices,
    })),
  };
}
