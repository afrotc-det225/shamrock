import test from 'node:test';
import assert from 'node:assert/strict';
import { buildExcusalPublicationTables, planExcusalPublication, frontendTimestampSerial, planDashboardPublication,
  verifyDashboardPublicationReadback, equivalentDashboardChart } from '../../.build/v3/apps/google-adapter/src/frontend-supplemental.js';
import { buildFrontendDashboard } from '../../.build/v3/apps/google-adapter/src/frontend-dashboard.js';
import { frontendLiteralCell, snapshotToFrontendReportingInput, verifyFrontendValidationReadback } from '../../.build/v3/apps/google-adapter/src/frontend-publication.js';
import { buildFrontendReporting } from '../../.build/v3/packages/domain/src/frontend-reporting.js';

function snapshot() {
  const people = ['a', 'b'].map((x, i) => ({ personId: `cadet-${x}`, firstName: `Sample ${x}`, lastName: 'Fictional', asYear: i ? 'AS300' : 'AS100', flightId: i ? 'flight-bravo' : 'flight-alpha', active: true,
    version: 1, flightPathStatus: 'Active 3/4', dateOfBirth: i ? null : '2005-03-01', email: '' }));
  return { contractVersion: 1, environment: 'local', generation: 1, revision: { operations: 3, administration: 2 }, people, leadership: [],
    flights: [{ flightId: 'flight-alpha', label: 'Alpha', squadronId: 'squadron-blue', rosterVersion: 1 }, { flightId: 'flight-bravo', label: 'Bravo', squadronId: 'squadron-gold', rosterVersion: 1 }],
    squadrons: [{ squadronId: 'squadron-blue', label: 'Blue' }, { squadronId: 'squadron-gold', label: 'Gold' }], terms: [{ termId: 'current', label: 'Spring 2027', isCurrent: true, sortOrder: 1 }],
    events: [{ eventId: 'event-llab', termId: 'current', label: 'LLAB', columnLabel: 'TW-1 LLAB', eventType: 'llab', trainingWeek: 1, displayOrder: 0, version: 1, eligiblePersonIds: ['cadet-a', 'cadet-b'] }],
    eventFlights: [], observations: [{ factId: 'present-a', personId: 'cadet-a', eventId: 'event-llab', order: 1, code: 'P' }], corrections: [], attendanceVersions: [], diagnostics: [],
    requests: ['a', 'b'].map((x, i) => ({ requestId: `request-${x}`, personId: `cadet-${x}`, eventId: 'event-llab', flightId: i ? 'flight-bravo' : 'flight-alpha', order: i + 2, status: i ? 'Submitted' : 'Approved', requestedOutcome: 'E', version: i ? 1 : 2, reason: 'Fictional scheduling conflict', submittedAt: '2027-01-12T13:00:00.000Z', submittedBy: `principal-${x}`, updatedAt: '2027-01-12T13:00:00.000Z', decidedAt: i ? null : '2027-01-12T13:00:00.000Z', decidedBy: null, decisionReason: null })) };
}
const binding = snapshot => ({ snapshot, blueSquadronId: 'squadron-blue', goldSquadronId: 'squadron-gold', timeZone: 'America/Indiana/Indianapolis' });
const dataRule = { strict: true, showCustomUi: true, condition: { type: 'ONE_OF_RANGE', values: [{ userEnteredValue: "='_Excusals Data Legend'!$A$3:$A$6" }] } };
function excusalInput(table, revision = { operations: 3, administration: 2 }) {
  return { generation: 1, revision, table, current: { sheetId: table.title === 'Blue' ? 201 : 202, tableId: `table-${table.title}`, gridRowCount: 502, gridColumnCount: 10,
    headers: table.columns.map(c => c.header), labels: table.columns.map(c => c.label), rows: table.rows.map(r => table.columns.map(c => frontendLiteralCell(r.values[c.header]))),
    range: { sheetId: table.title === 'Blue' ? 201 : 202, startRowIndex: 1, endRowIndex: table.rows.length + 2, startColumnIndex: 0, endColumnIndex: 10 }, hiddenColumns: [9], machineRowHidden: true },
    baseline: { generation: 1, revision, rows: structuredClone(table.rows) }, drafts: [], editFenceVerified: true,
    seeds: [{ key: 'excusal:decision', sheetId: 203, rowIndex: 2, columnIndex: 0, protected: true, hidden: true, nativeStyleVersion: 'decision-v1', expectedRule: dataRule, observedRule: dataRule }] };
}

test('Blue/Gold rows use stable request IDs, source flight scope, local timestamps and only decision input', () => {
  const source = snapshot(); source.people[0].flightId = 'flight-bravo'; // request was submitted through Alpha
  const tables = buildExcusalPublicationTables(binding(source));
  assert.deepEqual(tables.map(t => [t.title, t.rows[0].key]), [['Blue', 'request-a'], ['Gold', 'request-b']]);
  assert.equal(tables[0].rows[0].values.flight, 'Alpha'); assert.equal(tables[0].rows[0].values.decision, 'Approved');
  assert.equal(tables[1].rows[0].values.decision, null);
  assert.equal(tables[0].rows[0].commandBindings.decision.operation, 'excusal.decide');
  assert.equal(tables[0].rows[0].commandBindings.decision.expectedVersion, 2);
  assert.deepEqual(tables[0].columns.filter(c => c.editable).map(c => c.header), ['decision']);
  const expected = (Date.UTC(2027, 0, 12, 8) - Date.UTC(1899, 11, 30)) / 86400000;
  assert.equal(tables[0].rows[0].values.timestamp, expected);
  assert.throws(() => frontendTimestampSerial('2027-02-30T13:00:00Z', 'America/Indiana/Indianapolis'));
  const originalIntl = globalThis.Intl;
  try {
    globalThis.Intl = undefined;
    const native = buildExcusalPublicationTables({ ...binding(source), timestampSerial: (iso, zone) => {
      assert.equal(iso, '2027-01-12T13:00:00.000Z'); assert.equal(zone, 'America/Indiana/Indianapolis'); return expected;
    } });
    assert.equal(native[0].rows[0].values.timestamp, expected);
    assert.throws(() => buildExcusalPublicationTables({ ...binding(source), timestampSerial: () => NaN }));
  } finally { globalThis.Intl = originalIntl; }
});

test('decision publication preserves unsent edits and detects a recorded-version conflict', () => {
  const input = excusalInput(buildExcusalPublicationTables(binding(snapshot()))[0]);
  input.current.rows[0][1].userEnteredValue = { stringValue: 'Denied' };
  let plan = planExcusalPublication(input);
  assert.equal(plan.changedCells, 0); assert.equal(plan.complete, false); assert.equal(plan.retainedDrafts[0].command.entityId, 'request-a');
  assert.equal(plan.retainedDrafts[0].baseVersion, 2);
  input.table.rows[0].values.decision = 'Withdrawn'; input.table.rows[0].versions.decision = 3; input.table.rows[0].commandBindings.decision.expectedVersion = 3;
  plan = planExcusalPublication(input); assert.equal(plan.diagnostics[0].code, 'version-conflict');
  assert.equal(plan.expectedAfter.rows[0][1].userEnteredValue.stringValue, 'Denied');
});

test('original excusal publication moves appended requests to the top and keeps the unsent decision bound', () => {
  const source = snapshot();
  const older = source.requests[1];
  const input = excusalInput(buildExcusalPublicationTables(binding(source))[1]);
  input.baseline.slots = { headers: input.current.headers, keys: [older.requestId] };
  input.current.rows[0][1] = { userEnteredValue: {stringValue: 'Approved'}, note:'Original decision confirmation' };
  source.requests.push({ ...older, requestId: 'request-new', submittedAt: '2027-01-13T12:00:00.000Z' });
  input.table = buildExcusalPublicationTables(binding(source))[1];
  input.originalTimestampSerial = text => frontendTimestampSerial(text, binding(source).timeZone);
  const plan = planExcusalPublication(input);
  assert.deepEqual(plan.nextBaseline.slots.keys, ['request-new', older.requestId]);
  assert.equal(plan.expectedAfter.rows[1][1].note, 'Original decision confirmation');
  assert.equal(plan.retainedDrafts[0].key, older.requestId);
  assert.equal(plan.validationExpectations[0].startRowIndex, 2);
  assert.deepEqual(plan.requests.at(-1), {moveDimension:{source:{sheetId:202,dimension:'ROWS',startIndex:3,endIndex:4},destinationIndex:2}});
  const repeat = planExcusalPublication({ ...input, baseline: plan.nextBaseline, current: plan.expectedAfter, drafts: plan.retainedDrafts });
  assert.equal(repeat.requests.some(r => r.moveDimension),false);
});

test('retired event requests leave active Blue/Gold queues and preserve pending cell edits for review', () => {
  const original = snapshot();
  for (const status of ['cancelled', 'inactive', 'archived']) {
    const source = structuredClone(original);
    source.events[0].status = status;
    const before = buildExcusalPublicationTables(binding(original)), after = buildExcusalPublicationTables(binding(source));
    assert.equal(source.requests.length, 2);
    for (const [i, queue] of after.entries()) {
      assert.deepEqual(queue.rows, []);
      const input = excusalInput(before[i]);
      input.baseline.slots = { headers: input.current.headers, keys: [before[i].rows[0].key] };
      input.table = queue;
      const clean = planExcusalPublication(input);
      assert.equal(clean.nextBaseline.rows[0].retired, true);
      assert.deepEqual(clean.nextBaseline.rows[0].commandBindings, {});
      input.current.rows[0][1] = frontendLiteralCell('Denied');
      const pending = planExcusalPublication(input);
      assert.equal(pending.diagnostics[0].code, 'retired-row-with-edit');
      assert.equal(pending.retainedDrafts[0].value, 'Denied');
      assert.deepEqual(pending.requests, []);
    }
  }
});

test('both squadron queues publish recorded decisions with a single value-only write and no rewrite on retry', () => {
  for (const table of buildExcusalPublicationTables(binding(snapshot()))) {
    const input = excusalInput(table);
    const row = table.rows[0];
    row.values.decision = 'Denied';
    row.versions.decision++;
    row.commandBindings.decision.expectedVersion = row.versions.decision;
    input.revision = { ...input.revision, operations: input.revision.operations + 1 };
    const plan = planExcusalPublication(input);
    assert.deepEqual(plan.requests, [{ updateCells: {
      range: { sheetId: input.current.sheetId, startRowIndex: 2, endRowIndex: 3, startColumnIndex: 1, endColumnIndex: 2 },
      rows: [{ values: [{ userEnteredValue: { stringValue: 'Denied' } }] }], fields: 'userEnteredValue',
    } }]);
    const retry = planExcusalPublication({ ...input, current: plan.expectedAfter, baseline: plan.nextBaseline });
    assert.deepEqual(retry.requests, []);
  }
});

test('new decision rows inherit the native arrow rule and require targeted validation read-back', () => {
  const table = buildExcusalPublicationTables(binding(snapshot()))[0], input = excusalInput(table);
  const added = structuredClone(table.rows[0]); added.key = 'request-second'; added.values.request_id = added.key; added.values.decision = null; added.versions.decision = 1; added.commandBindings.decision = { operation: 'excusal.decide', entityId: added.key, field: 'decision', expectedVersion: 1 }; table.rows.push(added);
  const plan = planExcusalPublication(input); assert.equal(plan.validationExpectations.length, 1);
  const formats = plan.requests.filter(request => request.repeatCell).map(request => request.repeatCell);
  assert.equal(formats.length, 2);
  assert.ok(formats.every(format => format.range.startRowIndex === input.current.range.endRowIndex));
  assert.equal(formats[1].cell.userEnteredFormat.numberFormat.type, 'DATE_TIME');
  const [{ expectedRule, ...range }] = plan.validationExpectations;
  assert.equal(verifyFrontendValidationReadback(plan, [{ ...range, rows: [[expectedRule]] }]), true);
  assert.equal(verifyFrontendValidationReadback(plan, [{ ...range, rows: [[null]] }]), false);
  assert.ok(plan.requests.filter(r => r.copyPaste).every(r => r.copyPaste.pasteType === 'PASTE_DATA_VALIDATION'));
});

test('excusal publication rejects missing targets, ambiguous bindings and unsupported decisions', () => {
  const source = snapshot();
  assert.throws(() => buildExcusalPublicationTables({ ...binding(source), blueSquadronId: 'squadron-gold' }));
  source.requests[0].status = 'Unknown'; assert.throws(() => buildExcusalPublicationTables(binding(source)));
  source.requests[0].status = 'Approved'; source.requests[0].personId = 'missing'; assert.throws(() => buildExcusalPublicationTables(binding(source)));
  const input = excusalInput(buildExcusalPublicationTables(binding(snapshot()))[0]); input.drafts = [{ key: 'request-a', header: 'decision', baseVersion: 2, value: '' }];
  assert.throws(() => planExcusalPublication(input));
});

function dashboardInput(source = snapshot()) {
  const result = buildFrontendReporting(snapshotToFrontendReportingInput(source, '2027-01-12'));
  const actions = [{ label: 'Attendance', url: '#gid=104' }];
  const layout = buildFrontendDashboard({ sheetId: 101, dataSheetId: 106, actions,
    metrics: Array.from({ length: 6 }, (_, i) => ({ label: `Metric ${i}`, value: 0 })),
    charts: [0, 5, 8, 11].map((sourceColumn, i) => ({ title: `Old chart ${i}`, axis: 'Flight', sourceColumn, sourceEndRow: 2 })) });
  const canvas = Array.from({ length: 70 }, () => Array.from({ length: 12 }, () => ({})));
  for (const r of layout) if (r.updateCells) canvas[r.updateCells.start.rowIndex][r.updateCells.start.columnIndex] = r.updateCells.rows[0].values[0];
  const charts = layout.filter(r => r.addChart).map((r, i) => ({ chartId: i + 301, ...r.addChart.chart }));
  const current = { sheetId: 101, dataSheetId: 106, canvas, data: Array.from({ length: 52 }, () => Array.from({ length: 16 }, () => ({}))), canvasGrid: { rowCount: 1000, columnCount: 12 }, dataGrid: { rowCount: 1000, columnCount: 16 }, dataHidden: true,
    merges: layout.filter(r => r.mergeCells).map(r => r.mergeCells.range), charts };
  return { revision: source.revision, previousRevision: structuredClone(source.revision), reporting: { revision: source.revision, result }, current, chartIds: charts.map(c => c.chartId), actions, editFenceVerified: true };
}
const cell = (plan, row, col) => plan.expectedAfter.canvas[row][col].userEnteredValue;

test('Dashboard trims empty AS years independently and retains zero and historical attendance', () => {
  const input = dashboardInput(), { dashboard } = input.reporting.result;
  const attendance = (asYear, current, previous) => ({ asYear, terms: [
    { label: 'Current', percentage: current }, { label: 'Previous', percentage: previous },
  ] });
  dashboard.attendanceByYear = [attendance('AS100', null, null), attendance('AS200', 0, null),
    attendance('AS300', null, null), attendance('AS400', null, 0.75)];
  dashboard.rosterByYear = [{ asYear: 'AS100', cadets: 0 }, { asYear: 'AS200', cadets: 3 },
    { asYear: 'AS300', cadets: 2 }, { asYear: 'AS400', cadets: 0 }];

  const ends = chart => {
    const { domains, series } = chart.spec.basicChart;
    return [domains[0].domain, ...series.map(s => s.series)].map(s => s.sourceRange.sources[0].endRowIndex);
  };
  const first = planDashboardPublication(input).expectedAfter;
  assert.deepEqual(first.data.slice(1, 3).map(row => row[0].userEnteredValue.stringValue), ['AS200', 'AS400']);
  assert.deepEqual(first.data.slice(1, 3).map(row => row[11].userEnteredValue.stringValue), ['AS200', 'AS300']);
  assert.equal(first.data[1][1].userEnteredValue.numberValue, 0);
  assert.equal(first.data[2][2].userEnteredValue.numberValue, 0.75);
  assert.deepEqual(ends(first.charts[0]), [3, 3, 3]);
  assert.deepEqual(ends(first.charts[3]), [3, 3]);

  input.current = first;
  dashboard.attendanceByYear = [attendance('AS100', null, null)];
  dashboard.rosterByYear = [{ asYear: 'AS100', cadets: 0 }];
  const empty = planDashboardPublication(input).expectedAfter;
  assert.deepEqual(empty.data[0].slice(0, 3).map(c => c.userEnteredValue.stringValue), ['AS Year', 'Current', 'Previous']);
  for (const row of empty.data.slice(1)) {
    for (const column of [0, 1, 2, 11, 12]) assert.equal(row[column].userEnteredValue, undefined);
  }
  assert.deepEqual(ends(empty.charts[0]), [2, 2, 2]);
  assert.deepEqual(ends(empty.charts[3]), [2, 2]);
});

test('Dashboard keeps compact layout and four chart identities while publishing real metrics, sources and birthdays', () => {
  const input = dashboardInput(), before = structuredClone(input), plan = planDashboardPublication(input);
  assert.deepEqual(input, before); assert.deepEqual(plan.expectedAfter.charts.map(c => c.chartId), [301, 302, 303, 304]);
  assert.deepEqual(plan.expectedAfter.charts.map(c => c.position), input.current.charts.map(c => c.position));
  assert.ok(plan.requests.every(r => !r.addChart && !r.deleteEmbeddedObject && !r.updateTable && !r.setDataValidation));
  assert.equal(cell(plan, 3, 4).numberValue, 2); assert.equal(cell(plan, 6, 4).numberValue, 1);
  assert.equal(plan.birthdayCount, 1); assert.equal(cell(plan, 49, 0).stringValue, 'Birthday calendar');
  assert.equal(cell(plan, 51, 0).stringValue, 'Fictional'); assert.match(cell(plan, 51, 3).stringValue, /C\/Fictional \(3\/1\)/);
  assert.equal(plan.expectedAfter.data[0][5].userEnteredValue.stringValue, 'Term');
  assert.equal(plan.expectedAfter.charts[0].spec.hiddenDimensionStrategy, 'SHOW_ALL');
  assert.equal(verifyDashboardPublicationReadback(plan, structuredClone(plan.expectedAfter)), true);
  const reordered = structuredClone(plan.expectedAfter);
  reordered.merges = reordered.merges.map(r => Object.fromEntries(Object.entries(r).reverse()));
  assert.equal(verifyDashboardPublicationReadback(plan, reordered), true);
  const missingChart = structuredClone(plan.expectedAfter); missingChart.charts.pop();
  assert.equal(verifyDashboardPublicationReadback(plan, missingChart), false);
  const bad = structuredClone(plan.expectedAfter); bad.canvas[3][4].userEnteredValue.numberValue = 99;
  assert.equal(verifyDashboardPublicationReadback(plan, bad), false);
});

test('Dashboard has honest empty states, clears old birthdays, and does not fabricate a zero average', () => {
  const source = snapshot(); source.people.forEach(p => p.dateOfBirth = null);
  const input = dashboardInput(source); input.current.canvas[55][0] = frontendLiteralCell('Old birthday output');
  let plan = planDashboardPublication(input); assert.equal(cell(plan, 51, 0).stringValue, 'No birthdays recorded.');
  assert.equal(cell(plan, 55, 0), undefined); assert.match(cell(plan, 47, 0).stringValue, /no counted attendance/);
  source.people.forEach(p => p.active = false); const empty = dashboardInput(source); plan = planDashboardPublication(empty);
  assert.equal(cell(plan, 6, 4), undefined); assert.equal(cell(plan, 3, 4).numberValue, 0);
});

test('Dashboard refuses stale snapshots, an unfenced refresh or a mismatched native canvas', () => {
  for (const mutate of [x => x.editFenceVerified = false, x => x.previousRevision.operations++, x => x.current.merges.pop(), x => x.chartIds[0] = 999,
    x => x.actions[0].url = 'https://example.invalid']) {
    const input = dashboardInput(); mutate(input); assert.throws(() => planDashboardPublication(input));
  }
});

test('native chart readback accepts observed defaults and keyed axes while retaining exact chart semantics', () => {
  const plan = planDashboardPublication(dashboardInput());
  const actual = structuredClone(plan.expectedAfter);
  const encoded = color => Object.fromEntries(Object.entries(color).map(([k, v]) => [k, Math.fround(Math.floor(v * 255 + 0.00001) / 255)]));
  for (const chart of actual.charts) {
    const spec = chart.spec;
    delete spec.backgroundColor; // Sheets omits the default white background.
    spec.titleTextFormat.fontFamily = spec.fontName;
    spec.titleTextFormat.foregroundColor = encoded(spec.titleTextFormat.foregroundColor);
    spec.titleTextFormat.foregroundColorStyle = { rgbColor: structuredClone(spec.titleTextFormat.foregroundColor) };
    for (const axis of spec.basicChart.axis) {
      assert.equal(axis.title, ''); delete axis.title;
      axis.format = { fontFamily: spec.fontName }; axis.viewWindowOptions ??= {};
    }
    // Native BAR readback orders axes by position; their scale options stay attached.
    spec.basicChart.axis.sort((a, b) => a.position.localeCompare(b.position));
    for (const series of spec.basicChart.series) {
      series.colorStyle.rgbColor = encoded(series.colorStyle.rgbColor);
      series.color = structuredClone(series.colorStyle.rgbColor);
      if (spec.basicChart.chartType === 'LINE') { assert.equal(series.pointStyle.shape, 'CIRCLE'); delete series.pointStyle.shape; }
    }
  }
  const untouched = structuredClone(actual);
  assert.equal(verifyDashboardPublicationReadback(plan, actual), true);
  assert.deepEqual(actual, untouched);
  for (const mutate of [
    x => x.charts[0].spec.basicChart.axis[1].viewWindowOptions.viewWindowMax = 99,
    x => x.charts[0].spec.basicChart.axis[0].format.fontFamily = 'Arial',
    x => x.charts[0].spec.basicChart.series[0].series.sourceRange.sources[0].endRowIndex++,
    x => x.charts[0].spec.basicChart.domains[0].domain.sourceRange.sources[0].startColumnIndex++,
    x => x.charts[0].spec.basicChart.series[0].color.red = 0.9,
    x => x.charts[0].spec.backgroundColor = { red: 0, green: 0, blue: 0 },
    x => x.charts[0].spec.hiddenDimensionStrategy = 'SKIP_HIDDEN_ROWS_AND_COLUMNS',
    x => x.charts[1].spec.basicChart.series[0].pointStyle.shape = 'DIAMOND',
    x => x.charts[1].spec.basicChart.series[0].pointStyle.size++,
    x => x.charts[1].spec.basicChart.series[0].lineStyle.width++,
    x => x.charts[3].spec.basicChart.axis[0].viewWindowOptions.viewWindowMin = 1,
    x => x.charts[3].spec.basicChart.axis[1].viewWindowOptions = x.charts[3].spec.basicChart.axis[0].viewWindowOptions,
    x => x.charts[3].spec.basicChart.series[0].targetAxis = 'LEFT_AXIS',
    x => x.charts[3].spec.basicChart.axis[0].title = 'Changed scale',
    x => x.charts[3].spec.basicChart.axis[1].position = 'BOTTOM_AXIS',
  ]) {
    const changed = structuredClone(actual); mutate(changed);
    assert.equal(verifyDashboardPublicationReadback(plan, changed), false);
  }
  const next = dashboardInput(); next.current = actual;
  assert.equal(planDashboardPublication(next).requests.some(r => r.updateChartSpec), false);
});

test('chart comparison rejects ambiguous axis positions even when both inputs repeat them', () => {
  const original = planDashboardPublication(dashboardInput()).expectedAfter.charts[3].spec;
  for (const position of ['BOTTOM_AXIS', 'AXIS_POSITION_UNSPECIFIED', null]) {
    const changed = structuredClone(original); changed.basicChart.axis[0].position = position;
    // BOTTOM_AXIS duplicates the second BAR axis; unknown/null cannot establish a key.
    assert.equal(equivalentDashboardChart(changed, structuredClone(changed)), false);
  }
});

test('adopted historical excusals keep their original values and cannot receive new decisions', () => {
  const table = buildExcusalPublicationTables(binding(snapshot()))[0],
    input = excusalInput(table);
  const row = input.baseline.rows[0];
  input.baseline.slots = { headers: input.current.headers, keys: [row.key] };
  Object.assign(row, {
    retired: true,
    retainedLegacyExcusal: true,
    readonlyHeaders: [...input.current.headers],
    commandBindings: {}
  });
  assert.throws(() => planExcusalPublication(input), /read-only slot/);
  input.table = { ...table, rows: [] };
  const first = planExcusalPublication(input);
  const retry = planExcusalPublication({ ...input, baseline: first.nextBaseline, current: first.expectedAfter });
  assert.deepEqual(retry.expectedAfter.rows, input.current.rows);
  assert.equal(retry.nextBaseline.rows[0].retainedLegacyExcusal, true);
  input.current.rows[0][1] = frontendLiteralCell('Denied');
  assert.throws(() => planExcusalPublication(input), /changed and needs review/);
});

test('Dashboard adoption uses original chart IDs and rebinds the links on the legacy canvas', async () => {
  const { prepareNativeDashboard, verifyAdoptedDashboard } = await import('../../scripts/lib/native-cutover-dashboard.mjs');
  const { importDigest } = await import('../../scripts/lib/import-capture.mjs');
  const input = dashboardInput(),
    c = input.current;
  const names = [
    'Overall Attendance by AS Year — Current vs Historical',
    'Detachment Attendance Trend by Term',
    'Current Overall Attendance by Flight',
    'Current Roster by AS Year'
  ];
  c.charts.forEach((chart, i) => {
    chart.spec.title = names[i];
  });
  const canvas = {
    metadata: {
      properties: { sheetId: c.sheetId, gridProperties: { rowCount: 70, columnCount: 12 } },
      charts: c.charts,
      merges: c.merges
    },
    rows: c.canvas
  };
  const data = {
    metadata: { properties: { sheetId: c.dataSheetId, gridProperties: { rowCount: 52, columnCount: 16 }, hidden: true } },
    rows: c.data
  };
  const capture = {
    consistent: true,
    manifestSha256: 'manifest',
    resources: [{ providerId: 'original', kind: 'workbook', sheets: [canvas, data] }]
  };
  capture.snapshotSha256 = importDigest(capture);
  const packet = {
    books: {
      main: {
        spreadsheetId: 'original',
        tabs: { Dashboard: { sheetId: c.sheetId }, 'Dashboard Data': { sheetId: c.dataSheetId } }
      }
    },
    rows: { snapshotSha256: capture.snapshotSha256, revision: input.revision },
    dashboardActions: input.actions
  };
  const plan = prepareNativeDashboard(packet, capture, input.reporting);
  assert.deepEqual(plan.chartIds, input.chartIds);
  assert.ok(plan.requests.every((r) => !r.deleteSheet && !r.addChart && !r.deleteEmbeddedObject));
  const expected = plan.expectedAfter;
  canvas.rows = expected.canvas;
  canvas.metadata.charts = expected.charts.map((chart) => ({ ...chart, position: plan.positions[chart.chartId] }));
  canvas.metadata.merges = expected.merges;
  data.rows = expected.data;
  delete capture.snapshotSha256;
  capture.snapshotSha256 = importDigest(capture);
  verifyAdoptedDashboard(plan, capture);
  canvas.metadata.charts[0].position = structuredClone(plan.positions[input.chartIds[1]]);
  delete capture.snapshotSha256;
  capture.snapshotSha256 = importDigest(capture);
  assert.throws(() => verifyAdoptedDashboard(plan, capture), /position differs/);
});
