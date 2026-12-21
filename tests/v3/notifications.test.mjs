import test from 'node:test';
import assert from 'node:assert/strict';
import { planScheduledNotices, planExcusalNotices, noticeLocalClock, advanceDelivery } from '../../.build/v3/packages/domain/src/notifications.js';

const contact = n => ({ email: `${n}@example.invalid`, displayName: n });
const fixture = () => ({ now: '2026-11-06T10:00:00Z', mode: 'live',
  flights: [{ flightId: 'alpha', label: 'Alpha', operational: true, commander: contact('commander'), deputy: contact('deputy') },
    { flightId: 'abroad', label: 'Abroad', operational: false, commander: contact('abroad') }],
  events: [{ eventId: 'event1', termId: 'fall', label: 'TW-10 LLAB', type: 'LLAB', startsAt: '2026-11-06T20:00:00Z', status: 'active', flightIds: ['alpha', 'abroad'] }],
  attendance: [
    { eventId: 'event1', personId: 'p1', flightId: 'alpha', firstName: 'Cadet', lastName: 'One', eligible: true, code: 'P', pendingRequest: true },
    { eventId: 'event1', personId: 'p2', flightId: 'alpha', firstName: 'Cadet', lastName: 'Two', eligible: true, code: 'D', pendingRequest: false },
  ],
});

test('daily notices preserve commander/deputy routing and leave attendance evidence unchanged', () => {
  const x = fixture(), before = structuredClone(x), [notice] = planScheduledNotices(x);
  assert.deepEqual(x, before); assert.equal(notice.kind, 'event-day');
  assert.deepEqual(notice.to, ['commander@example.invalid']); assert.deepEqual(notice.cc, ['deputy@example.invalid']);
  assert.match(notice.body, /Pending excusal requests \(1\)\n  • Cadet One/);
  assert.match(notice.body, /Alpha Flight has 2 cadets on the roster for TW-10 LLAB\./);
  assert.doesNotMatch(notice.body, /Cadet Two|not yet marked|submit/i);
  assert.doesNotMatch(notice.body, /perfect attendance|all cadets are present|None recorded|Approved excusals/);
  const [legacy] = planScheduledNotices({ ...x, template: 1 });
  assert.equal(legacy.key, notice.key);
  assert.match(legacy.body, /Approved excusals:\nNone recorded/);
  assert.equal(planScheduledNotices(x).length, 1, 'nonoperational Abroad flight excluded');
  assert.equal(planScheduledNotices({ ...x, now: '2026-11-06T09:59:00Z' }).length, 0);
});

test('cancelled/inactive events and secondary PT do not generate event-day messages', () => {
  for (const patch of [{ status: 'cancelled' }, { status: 'inactive' }, { status: 'archived' }, { type: 'Secondary PT' }, { type: 'Other' }]) {
    const x = fixture(); Object.assign(x.events[0], patch); assert.deepEqual(planScheduledNotices(x), []);
  }
});

test('morning email shows the roster size and exceptions without a roll call reminder', () => {
  const x = fixture(), flight = x.flights[0];
  flight.commander.lastName = 'Example';
  flight.deputy.lastName = 'Sample';
  x.attendance[0].code = 'R';
  x.attendance.push(...Array.from({ length: 12 }, (_, i) => ({
    ...x.attendance[1], personId: 'blank' + i, firstName: 'Unmarked', lastName: String(i), code: null,
  })));
  const [notice] = planScheduledNotices(x);
  assert.equal(notice.subject, 'TW-10 LLAB Attendance (Alpha Flight)');
  assert.match(notice.body, /^Good morning C\/Example and C\/Sample,\n\nAlpha Flight has 14 cadets on the roster for TW-10 LLAB\./);
  assert.equal(notice.body.match(/Cadet One/g).length, 1);
  assert.doesNotMatch(notice.body, /Cadet Two|marked|submit|status summary|Unmarked 0|workers\.dev/i);
  assert.match(notice.body, /https:\/\/shamrock\.afrotc\.org\/me\/flight\n\nVery respectfully,\nSHAMROCK Automations$/);
  const [late] = planScheduledNotices({ ...x, now: '2026-11-06T20:01:00Z' });
  assert.match(late.body, /12 cadets haven’t been marked yet/);
  assert.doesNotMatch(late.body, /submit|Unmarked 0/i);
  delete flight.commander;
  x.attendance[2].code = 'P';
  const [early] = planScheduledNotices(x);
  assert.match(early.body, /^Good morning C\/Sample,/);
  assert.doesNotMatch(early.body, /C\/Example|Unmarked 1|marked yet|submit/i);
  const [partial] = planScheduledNotices({ ...x, now: '2026-11-06T20:01:00Z' });
  assert.match(partial.body, /Attendance not yet marked \(12\)[\s\S]*Unmarked 1/);
  assert.doesNotMatch(partial.body, /C\/Example|submit/i);
  assert.match(planScheduledNotices({ ...x, attendance: [] })[0].body, /roster is empty/);
});

test('Mando PT and LLAB list known exceptions through the start time without treating blanks as attendance', () => {
  for (const type of ['Mando PT', 'LLAB']) {
    const x = fixture();
    Object.assign(x.events[0], { type, label: type });
    x.attendance = ['E', 'R', null, 'A', 'U'].map((code, i) => ({
      ...x.attendance[0], code, pendingRequest: false, personId: 'p' + i, lastName: String(i),
    }));
    for (const now of [x.now, x.events[0].startsAt]) {
      const [notice] = planScheduledNotices({ ...x, now });
      assert.ok(notice.body.includes(`Alpha Flight has 5 cadets on the roster for ${type}.`));
      assert.match(notice.body, /Approved excusals \(1\)\n  • Cadet 0\n\nPending excusal requests \(1\)\n  • Cadet 1/);
      assert.match(notice.body, /Absent \(1\)\n  • Cadet 3\n\nUnexcused \(1\)\n  • Cadet 4/);
      assert.doesNotMatch(notice.body, /Cadet 2|marked|submit|present/i);
    }
    const [clear] = planScheduledNotices({ ...x, attendance: [x.attendance[2]] });
    assert.ok(clear.body.includes(`1 cadet on the roster for ${type}. No excusals, pending requests or absences to report.`));
    assert.doesNotMatch(clear.body, /Cadet 2|marked|submit|present/i);
  }
});

test('missing commander falls back to deputy; missing both leaves a visible blocked intent', () => {
  const x = fixture(); delete x.flights[0].commander;
  const [fallback] = planScheduledNotices(x); assert.deepEqual(fallback.to, ['deputy@example.invalid']); assert.deepEqual(fallback.cc, []);
  delete x.flights[0].deputy;
  const [blocked] = planScheduledNotices(x); assert.equal(blocked.state, 'blocked'); assert.equal(blocked.blockedReason, 'missing-recipient');
});

test('local-day keys are stable through retries and DST uses local wall-clock scheduling', () => {
  const x = fixture(); assert.equal(planScheduledNotices(x)[0].key, planScheduledNotices({ ...x, now: '2026-11-06T10:55:00Z' })[0].key);
  assert.deepEqual(noticeLocalClock('2026-03-08T09:00:00Z'), { date: '2026-03-08', hour: 5, weekday: 0 });
  assert.deepEqual(noticeLocalClock('2026-11-01T10:00:00Z'), { date: '2026-11-01', hour: 5, weekday: 0 });
  assert.deepEqual(noticeLocalClock('2026-01-01T02:00:00Z'), { date: '2025-12-31', hour: 21, weekday: 3 });
});

test('Sunday review covers the preceding Sunday–Saturday and never infers an unexcused absence', () => {
  const x = fixture(); x.now = '2026-11-08T22:00:00Z';
  const [review] = planScheduledNotices(x); assert.equal(review.kind, 'weekly-review'); assert.match(review.subject, /Week of Nov 1/);
  assert.match(review.body, /Nov 1 through Nov 7/); assert.equal(x.attendance[1].code, 'D');
  const initial = review.key; x.events[0].termId = 'other-term'; assert.equal(planScheduledNotices(x)[0].key, initial, 'catalog corrections do not create a second weekly send');
  x.events = []; x.attendance = []; assert.deepEqual(planScheduledNotices(x), [], 'no eligible events means no fabricated success message');
});

test('all non-live modes suppress intents durably; resuming cannot release historical mail', () => {
  for (const mode of ['staging', 'shadow', 'import', 'replay']) assert.equal(planScheduledNotices({ ...fixture(), mode })[0].state, 'suppressed');
  assert.throws(() => advanceDelivery('suppressed', 'routing-repaired'));
  assert.throws(() => advanceDelivery('suppressed', 'claim'));
});

test('excusal notices give the cadet and commander separate instructions', () => {
  const x = { mode: 'live', now: '2026-11-06T10:00:00Z', requestId: 'r1', version: 1, squadronId: 'blue', eventLabel: 'LLAB',
    cadet: contact('cadet'), commander: contact('squadron'), status: 'Submitted', reason: 'Academic conflict' };
  const [confirmation, review] = planExcusalNotices(x);
  assert.deepEqual(confirmation.to, ['cadet@example.invalid']);
  assert.deepEqual(confirmation.cc, []);
  assert.match(confirmation.subject, /^Excusal Request Received for LLAB$/);
  assert.match(confirmation.body, /My excusals/);
  assert.doesNotMatch(confirmation.body, /Academic conflict|review the request/);
  assert.deepEqual(review.to, ['squadron@example.invalid']);
  assert.deepEqual(review.cc, []);
  assert.equal(review.replyTo, 'cadet@example.invalid');
  assert.match(review.body, /Please review the excusal request/);
  const [unroutedConfirmation, unroutedReview] = planExcusalNotices({ ...x, commander: undefined });
  assert.deepEqual(unroutedConfirmation, confirmation);
  assert.equal(unroutedReview.state, 'blocked');

  const [decision] = planExcusalNotices({ ...x, version: 2, status: 'Approved' });
  assert.match(decision.subject, /^Excusal Approved for LLAB$/);
  assert.doesNotMatch(decision.body, /Academic conflict|Decision explanation/);
  assert.deepEqual(planExcusalNotices({ ...x, version: 2, status: 'Approved', commander: undefined }), [decision]);
  const [revision] = planExcusalNotices({ ...x, version: 3, status: 'Denied', decisionReason: 'The class time changed.' });
  assert.match(revision.body, /has now been denied/);
  assert.match(revision.body, /Reviewer’s note\nThe class time changed/);
  assert.match(revision.body, /SHAMROCK Automations$/);
  const [legacy] = planExcusalNotices(x, 1);
  assert.equal(legacy.key, confirmation.key);
  assert.deepEqual(legacy.cc, ['cadet@example.invalid']);
  assert.match(legacy.body, /Review this request in the squadron excusal sheet/);
});

test('uncertain provider delivery is never retried automatically; only proven no-send retries', () => {
  assert.equal(advanceDelivery('queued', 'claim'), 'sending'); assert.equal(advanceDelivery('sending', 'confirmed'), 'sent');
  assert.equal(advanceDelivery('sending', 'known-not-sent'), 'queued'); assert.equal(advanceDelivery('sending', 'lost-result'), 'uncertain');
  assert.throws(() => advanceDelivery('uncertain', 'claim')); assert.throws(() => advanceDelivery('sent', 'claim'));
  assert.equal(advanceDelivery('queued', 'quota-exhausted'), 'blocked'); assert.throws(() => advanceDelivery('sending', 'quota-exhausted'));
});

test('excusal mail keeps real notes private to the cadet and omits automatic web and spreadsheet text', () => {
  const base = { mode: 'live', now: '2026-12-04T20:30:00Z', requestId: 'r1', version: 1, squadronId: 'blue',
    eventLabel: 'TW-16 LLAB', cadet: { ...contact('cadet'), firstName: 'Test', lastName: 'Sample' },
    commander: { ...contact('reviewer'), lastName: 'Example' }, status: 'Submitted', reason: 'Private reason' };
  const [receipt, review] = planExcusalNotices(base);
  assert.match(receipt.body, /^Good afternoon C\/Sample,/);
  assert.match(review.body, /^Good afternoon C\/Example,\n\nPlease review the excusal request from Test Sample for TW-16 LLAB\./);
  assert.equal(review.subject, 'Review Excusal Request for TW-16 LLAB');
  assert.ok(review.body.includes('https://shamrock.afrotc.org/me/excusals'));
  for (const status of ['Approved', 'Denied', 'Withdrawn', 'Superseded']) {
    for (const decisionReason of [status + ' in the Excusals queue.', 'Spreadsheet excusal decision.', 'Decision selected in the spreadsheet.']) {
      const notices = planExcusalNotices({ ...base, version: 2, status, decisionReason });
      assert.equal(notices.length, 1);
      const [decision] = notices;
      assert.deepEqual(decision.to, receipt.to);
      assert.deepEqual(decision.cc, []);
      assert.doesNotMatch(decision.body, /Private reason|queue|[Ss]preadsheet|Reviewer’s note/);
      assert.doesNotMatch(decision.subject, /—|Sample|Example/);
      assert.ok(decision.body.includes('https://shamrock.afrotc.org/me/requests'));
    }
  }
  const [updated] = planExcusalNotices({ ...base, now: '2026-12-05T00:00:00Z', version: 3, status: 'Approved', decisionReason: 'Schedule confirmed.' });
  assert.match(updated.body, /^Good evening C\/Sample,/);
  assert.match(updated.body, /Reviewer’s note\nSchedule confirmed\./);
  assert.equal(updated.subject, 'Excusal Approved for TW-16 LLAB (Updated)');
  assert.doesNotMatch(receipt.body + review.body + updated.body, /Private reason|workers\.dev/);
});

test('retained template 2 keeps its original wording and URLs under the same delivery keys', () => {
  const x = fixture();
  const [old] = planScheduledNotices({ ...x, template: 2 });
  assert.equal(old.key, planScheduledNotices(x)[0].key);
  assert.match(old.body, /Pending excusal requests:\n- One, Cadet/);
  assert.equal(old.subject, "Today's attendance — TW-10 LLAB");
  assert.match(old.body, /Verify your roster and submit attendance after the event\.\nhttps:\/\/shamrock\.det225\.workers\.dev\/me\/flight/);
  const request = { mode: 'live', now: x.now, requestId: 'r1', version: 1, squadronId: 'blue', eventLabel: 'LLAB',
    cadet: contact('cadet'), commander: contact('squadron'), status: 'Submitted', reason: 'Private reason' };
  const retained = planExcusalNotices(request, 2);
  assert.deepEqual(retained.map(n => n.key), planExcusalNotices(request).map(n => n.key));
  assert.equal(retained[1].subject, 'New excusal to review — LLAB');
  assert.ok(retained.every(n => n.body.includes('https://shamrock.det225.workers.dev/me/')));
});

test('ambiguous or malformed facts and header injection fail before planning mail', () => {
  const x = fixture(); x.attendance.push({ ...x.attendance[0] }); assert.throws(() => planScheduledNotices(x));
  const y = fixture(); y.flights[0].commander.email = 'a@example.invalid\nBcc:b@example.invalid'; assert.throws(() => planScheduledNotices(y));
  const z = fixture(); z.events[0].label = 'LLAB\nInjected'; assert.throws(() => planScheduledNotices(z));
});
