import test from 'node:test';
import assert from 'node:assert/strict';
import { observePublication } from '../../.build/v3/apps/google-adapter/src/publication-monitor.js';
import { receivePublisherReport } from '../../.build/v3/apps/worker/src/system-monitor.js';

test('publisher reports safe outcomes, preserves original failures, and tolerates a monitoring outage', () => {
  const reports = [],
    record = (...args) => reports.push(args);
  const published = { status: 'published-with-drafts', retainedDrafts: 1 };
  assert.equal(
    observePublication(() => published, record),
    published,
  );
  const failure = Object.assign(Error('private provider details'), { code: 'frontend_readback' });
  assert.throws(
    () =>
      observePublication(() => {
        throw failure;
      }, record),
    (e) => e === failure,
  );
  assert.deepEqual(reports, [
    ['drafts-retained', null],
    ['failed', 'readback'],
  ]);
  assert.equal(
    observePublication(
      () => ({ status: 'idle' }),
      () => {
        throw Error();
      },
    ).status,
    'idle',
  );
});

test('publisher ingress requires the current production publisher and accepts only allowlisted report fields', async () => {
  const at = Date.now(),
    input = {
      environment: 'production',
      generation: 2,
      principalId: 'service:google-projection',
      at,
      state: 'failed',
      reason: 'provider',
    };
  let allowed = true;
  const received = [],
    env = {
      ENVIRONMENT: 'production',
      GENERATION: '2',
      recordPublisherReport: (r) => received.push(r),
      DB: {
        prepare: () => ({ bind: () => ({ first: async () => (allowed ? { acceptingCommands: 1 } : null) }) }),
      },
    };
  await receivePublisherReport(env, input);
  assert.deepEqual(received, [{ at, state: 'failed', reason: 'provider' }]);
  for (const patch of [
    { principalId: 'other' },
    { generation: 3 },
    { environment: 'staging' },
    { reason: 'private message' },
    { detail: 'extra' },
    { at: 0 },
  ])
    await assert.rejects(receivePublisherReport(env, { ...input, ...patch }));
  allowed = false;
  await assert.rejects(receivePublisherReport(env, input), (e) => e.status === 403);
  assert.equal(received.length, 1);
});
