import { createPermissionContext } from './permissions-context.js';
import { INPUT_REORDER_PROPERTY } from './frontend-reorder-native.js';
import { assertClosedPublicationBook, assertClosedPublicationWindow, type ClosedPublicationWindow } from './closed-publication-window.js';
import { assertPermissionFenceClear, permissionPolicyAccess, PERMISSION_FENCE_PROPERTY } from './permissions-refresh.js';
import { createNativePermissionApi, desiredPermissionMemberships } from './permissions-native.js';
import type {ScheduledHints} from './scheduled-runtime.js';
/** Optional staging-only frontend consumer. All IO is explicit; loading performs no work. */
import {inspectOriginalWorkbook, type InheritedEditors, type OriginalWorkbookPin} from './original-workbook.js';
import { AdapterError, validateAdapterConfig, type AdapterConfig, type SignedRequest, type Signer, type Transport } from './index.js';
import { createGoogleSigner, createGoogleTransport, type ScriptLockPort, type UtilitiesPort } from './apps-script.js';
import {createPagedFrontendTransport} from './frontend-page-client.js';
import { parseReviewedRetainedHistory, type ReviewedRetainedHistory } from '../../../packages/domain/src/retained-history-summary.js';
import { HOST_PROPERTIES, parseStagingHostConfig, stagingTransportSpreadsheetIds } from './staging-host.js';
import { CONFIG_FILE_ID_PROPERTY } from './staging-config.js';
import { planFrontendProtections, verifyFrontendProtections, type FrontendProtectionAccess, type FrontendProtectionInput } from './frontend-protections.js';
import { planFrontendPublication, assertFrontendPublicationPreconditions, verifyFrontendPublicationReadback,
  buildFrontendPublicationModel, verifyFrontendValidationReadback,
  type FrontendPublicationModel, type FrontendPublicationBaseline, type FrontendPublicationPlan,
  type FrontendTableRead, type FrontendValidationSeed, type FrontendDraft,
  type FrontendValidationExpectation, type FrontendValidationRead } from './frontend-publication.js';
import type { FrontendSnapshot } from '../../../packages/domain/src/admin.js';
import { buildCoherentFrontendReporting, type FrontendDashboardSnapshot } from './frontend-history-summary.js';
import { excusalRowFormats, buildExcusalPublicationTables, planExcusalPublication, planDashboardPublication, verifyDashboardPublicationReadback, dashboardReadFingerprint,
  type DashboardPublicationPlan, type DashboardPublicationRead } from './frontend-supplemental.js';
import type { DashboardAction } from './frontend-dashboard.js';
import { createPrivateCheckpoint } from './private-checkpoint.js';
import { freezeFrontendPhotos, inspectFrontendPhotoPhase, splitFrontendPhotos, type FrozenPhotoCell } from './frontend-photos.js';
import type { SnapshotRevision } from '../../../packages/domain/src/admin.js';
import { readCatalogLegend, planCatalogLegend, catalogLegendMatches, assertCatalogLegendPlan, refreshCatalogValidation,
  type CatalogLegendPlan, type CatalogLegendRead } from './frontend-catalog-legend.js';

export const FRONTEND_PROPERTIES = { config: 'SHAMROCK_V3_FRONTEND_CONFIG', claim: 'SHAMROCK_V3_FRONTEND_CLAIM', pause: 'SHAMROCK_V3_FRONTEND_PAUSED', resumeReceipt: 'SHAMROCK_V3_FRONTEND_RESUME_RECEIPT' } as const;

/** An explicit owner-private operator request, consumed once before clearing a pause.
 * It cannot repeatedly override a later automatic/manual pause on timer invocations. */
export function consumeFrontendResume(input: {
  request: { requestId: string; sequence: number; stateSha256: string }; readStateSha256(): string;
  properties: { getProperty(key: string): string | null; setProperty(key: string, value: string): unknown; deleteProperty(key: string): unknown };
  lock: ScriptLockPort;
}): 'already-consumed' | 'resumed' {
  const { request, properties, lock } = input;
  if (!id(request?.requestId) || !natural(request?.sequence) || request.sequence < 1 || !/^[a-f0-9]{64}$/.test(request?.stateSha256 ?? '')
    || Object.keys(request).sort().join(',') !== 'requestId,sequence,stateSha256') fail('frontend_control', 'An exact reviewed resume request is required.');
  if (!lock.tryLock(10000)) fail('frontend_busy', 'Another adapter operation is active.');
  try {
    const prior = properties.getProperty(FRONTEND_PROPERTIES.resumeReceipt);
    if (prior === canonical(request)) return 'already-consumed';
    if (prior && (record(JSON.parse(prior)).sequence >= request.sequence || record(JSON.parse(prior)).requestId === request.requestId)) fail('frontend_control', 'A consumed resume request cannot change its checkpoint.');
    if (request.stateSha256 !== input.readStateSha256()) fail('frontend_control', 'The private checkpoint changed after operator review.');
    properties.setProperty(FRONTEND_PROPERTIES.resumeReceipt, canonical(request));
    if (properties.getProperty(FRONTEND_PROPERTIES.resumeReceipt) !== canonical(request)) fail('frontend_control', 'Resume consumption did not persist.');
    properties.deleteProperty(FRONTEND_PROPERTIES.pause);
    if (properties.getProperty(FRONTEND_PROPERTIES.pause) !== null) fail('frontend_control', 'The pause override did not clear. Submit a new reviewed resume request.');
    return 'resumed';
  } finally { lock.releaseLock(); }
}
type Kind = 'directory' | 'leadership' | 'attendance';
const KINDS: Kind[] = ['directory', 'leadership', 'attendance'];
type SquadronQueue = 'blue' | 'gold';
const QUEUES: SquadronQueue[] = ['blue', 'gold'];
export interface FrontendSupplementalState {
  dashboardRevision: SnapshotRevision;
  baselines: Record<SquadronQueue, FrontendPublicationBaseline>;
  drafts: Record<SquadronQueue, FrontendDraft[]>;
}
export interface FrontendSupplementalPlans {
  dashboard: DashboardPublicationPlan;
  excusals: Record<SquadronQueue, FrontendPublicationPlan>;
}
const MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
// A retained publication includes both the verified baseline and all pending Sheet plans.
const MAX_STATE_BYTES = 12 * 1024 * 1024;
const MAX_GOOGLE_BYTES = 1_800_000;
const MAX_BATCH_REQUESTS = 1000;
const LEASE_RESERVE_SECONDS = 45;
export interface FrontendRefreshClaim { effectId: string; kind: 'frontend.refresh'; claimToken: string; leaseExpiresAt: string }
export interface FrontendPublicationState {
  version: 1; environment: 'staging' | 'production'; generation: number;
  baselines: Record<Kind, FrontendPublicationBaseline>;
  drafts: Record<Kind, FrontendDraft[]>;
  supplemental?: FrontendSupplementalState;
  /** Frozen before Google writes. Large photo updates retain their exact original cells. */
  pending?: { claim: FrontendRefreshClaim; plans: Record<Kind, FrontendPublicationPlan>; supplemental?: FrontendSupplementalPlans; photos?: FrozenPhotoCell[]; catalog?: CatalogLegendPlan };
  completedClaim?: { effectId: string; claimToken: string };
  /** Exact committed input receipts applied to this checkpoint, for cross-file recovery. */
  inputReceipts?: Record<string, string>;
}
export interface FrontendRefreshPorts {
  config: AdapterConfig;
  workerId: string; principalId: string;
  signer: Signer; transport: Transport; lock: ScriptLockPort;
  recovery?: { recoveryId: string; checkpointSha256: string; previousExpiry: string };
  closedWindow?: ClosedPublicationWindow;
  enabled(): boolean;
  nowSeconds(): number;
  /** Verify owner, workbook isolation and private state storage before even claiming. */
  assertIsolation(): void;
  claimStore: { load(): FrontendRefreshClaim | undefined; save(claim: FrontendRefreshClaim): void; clear(claim: FrontendRefreshClaim): void };
  state: { load(): FrontendPublicationState; save(state: FrontendPublicationState): void };
  buildModel(snapshot: FrontendSnapshot): FrontendPublicationModel;
  /** Real native protections, not a script mutex, must exclude every ordinary editor. */
  fenceEdits(): void;
  assertFenced(): void;
  /** Invalidate operation-local read caches before preconditions or read-back. */
  refreshReads?(): void;
  readTable(kind: Kind): FrontendTableRead;
  readSeeds(): FrontendValidationSeed[];
  /** Read only newly copied validation intervals, checking every destination rule. */
  verifyValidation(plan: FrontendPublicationPlan): boolean;
  catalog?: { plan(snapshot: FrontendSnapshot): CatalogLegendPlan; read(): CatalogLegendRead };
  supplemental?: {
    plan(snapshot: FrontendSnapshot, state: FrontendSupplementalState): FrontendSupplementalPlans;
    readDashboard(): DashboardPublicationRead;
    readExcusal(queue: SquadronQueue): FrontendTableRead;
    verifyValidation(plan: FrontendPublicationPlan): boolean;
    writeAtomic(requests: Record<string, unknown>[]): void;
  };
  /** One atomic provider batch. Large photo phases use verified ten-chip batches under the same fence. */
  writeAtomic(requests: Record<string, unknown>[]): void;
  restoreEditPolicy(): void;
  assertEditPolicy(): void;
  pause(): void;
}
function fail(code: string, message: string): never { throw new AdapterError(code, message); }
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const canonical = (value: unknown): string => JSON.stringify(value, (_key, v) => v && typeof v === 'object' && !Array.isArray(v)
  ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);
const equal = (a: unknown, b: unknown) => canonical(a) === canonical(b);
const id = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(value);
const natural = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
function bytes(value: string): number { return encodeURIComponent(value).replace(/%[A-F0-9]{2}/g, 'x').length; }
function record(input: unknown): Record<string, any> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) fail('frontend_contract', 'Expected structured frontend data.');
  return input as Record<string, any>;
}
function parseClaim(value: unknown): FrontendRefreshClaim {
  const c = record(value);
  if (Object.keys(c).sort().join(',') !== 'claimToken,effectId,kind,leaseExpiresAt' || c.kind !== 'frontend.refresh'
    || !id(c.effectId) || !id(c.claimToken) || typeof c.leaseExpiresAt !== 'string'
    || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(c.leaseExpiresAt) || !Number.isFinite(Date.parse(c.leaseExpiresAt))) fail('frontend_claim', 'The frontend lease is invalid.');
  return clone(c) as FrontendRefreshClaim;
}
function validState(value: FrontendPublicationState, generation: number, environment: AdapterConfig['environment']): FrontendPublicationState {
  if (!value || value.version !== 1 || value.environment !== environment || value.generation !== generation
    || !value.baselines || !value.drafts || Object.keys(value.baselines).sort().join(',') !== KINDS.slice().sort().join(',')
    || Object.keys(value.drafts).sort().join(',') !== KINDS.slice().sort().join(',')) fail('frontend_state', 'Initialize the private frontend baseline before refreshing.');
  for (const kind of KINDS) if (value.baselines[kind].generation !== generation || !Array.isArray(value.baselines[kind].rows)
    || !Array.isArray(value.drafts[kind])) fail('frontend_state', 'The private frontend baseline is invalid.');
  if (value.supplemental) {
    const s = value.supplemental;
    if (!natural(s.dashboardRevision?.operations) || !natural(s.dashboardRevision?.administration)
      || Object.keys(s.baselines ?? {}).sort().join(',') !== 'blue,gold' || Object.keys(s.drafts ?? {}).sort().join(',') !== 'blue,gold') fail('frontend_state', 'The private supplemental baseline is invalid.');
    for (const queue of QUEUES) if (s.baselines[queue]?.generation !== generation || !Array.isArray(s.baselines[queue]?.rows) || !Array.isArray(s.drafts[queue])) fail('frontend_state', 'A squadron queue baseline is invalid.');
  }
  if (value.inputReceipts && (Object.keys(value.inputReceipts).length > 10000 || Object.entries(value.inputReceipts).some(([key, hash]) => !id(key) || !/^[a-f0-9]{64}$/.test(hash)))) fail('frontend_state', 'Applied input receipt evidence is invalid or needs archival.');
  if (bytes(JSON.stringify(value)) > MAX_STATE_BYTES) fail('frontend_capacity', 'The private frontend state exceeds its reviewed size.');
  return clone(value);
}

/** Reuses the adapter's exact HMAC canonical format, with a narrow administrative path allowlist. */
export function buildSignedFrontendRequest(action: 'claim' | 'project' | 'ack', input: {
  principalId: string; workerId: string; claim?: FrontendRefreshClaim; closedWindow?: ClosedPublicationWindow;
}, config: AdapterConfig, signer: Signer, nowSeconds: number): SignedRequest {
  validateAdapterConfig(config);
  if (!['claim', 'project', 'ack'].includes(action) || config.environment === 'local' || !natural(config.generation) || config.generation < 1
    || !/^https:\/\/[A-Za-z0-9.-]+$/.test(config.baseUrl) || !id(config.keyId) || !id(input.principalId) || !id(input.workerId)
    || !natural(nowSeconds) || nowSeconds < 1) fail('frontend_configuration', 'An isolated signed frontend request is required.');
  const claim = action === 'claim' ? undefined : parseClaim(input.claim);
  const path = `/v1/admin/effects/${action}`;
  const body = JSON.stringify({ environment: config.environment, generation: config.generation, principalId: input.principalId, workerId: input.workerId,
    ...(claim ? { effectId: claim.effectId, claimToken: claim.claimToken } : { kind: 'frontend.refresh',
      ...(input.closedWindow ? { expectedEffectId: input.closedWindow.frontendEffectId, expectedRevision: input.closedWindow.revision } : {}) }) });
  const hash = signer.sha256(body), timestamp = String(nowSeconds);
  if (!/^[a-f0-9]{64}$/.test(hash)) fail('invalid_signer', 'Frontend signing returned an invalid digest.');
  const signature = signer.hmacSha256(`POST\n${path}\n${timestamp}\n${hash}`);
  if (!/^[a-f0-9]{64}$/.test(signature)) fail('invalid_signer', 'Frontend signing returned an invalid signature.');
  return { url: config.baseUrl + path, method: 'POST', body, headers: { 'content-type': 'application/json',
    'x-shamrock-key-id': config.keyId, 'x-shamrock-timestamp': timestamp, 'x-shamrock-signature': signature } };
}

/** The API explicitly defines absent person/event version entries as zero. Values
 * present in the snapshot remain authoritative; audit sequence is not recomputed here.
 */
export function buildCoherentFrontendModel(snapshot: FrontendDashboardSnapshot, asOfDate: string): FrontendPublicationModel {
  if (!Array.isArray(snapshot.attendanceVersions) || !Array.isArray(snapshot.corrections)
    || !Array.isArray(snapshot.diagnostics) || snapshot.diagnostics.some(d => d.count > 0)) fail('frontend_snapshot_incomplete', 'Complete the explicit roster, event and profile records before publishing the frontend.');
  const result = buildCoherentFrontendReporting(snapshot, asOfDate);
  const versions = new Map<string, number>();
  for (const entry of snapshot.attendanceVersions) {
    const key = JSON.stringify([entry.personId, entry.eventId]);
    if (!id(entry.personId) || !id(entry.eventId) || !natural(entry.version) || versions.has(key)) fail('frontend_contract', 'Attendance version tokens are invalid or ambiguous.');
    versions.set(key, entry.version);
  }
  const current = result.matrices.find(m => m.termId === result.currentTermId)!;
  const attendanceVersions = current.rows.flatMap(row => current.eventColumns.map(event => ({ personId: row.personId, eventId: event.eventId,
    version: versions.get(JSON.stringify([row.personId, event.eventId])) ?? 0 })));
  const model = buildFrontendPublicationModel({ snapshot, reporting: { revision: snapshot.revision, result }, attendanceVersions });
  const prior: Record<string, number> = {};
  const seen = new Set(snapshot.events.map(e => e.eventId));
  for (const term of snapshot.dashboardHistory?.terms ?? []) {
    for (const event of term.events ?? []) {
      if (term.retainedSource || term.rosterSource !== 'snapshot' || !id(event.eventId) || seen.has(event.eventId)
        || !natural(event.version) || !event.version) fail('frontend_contract', 'Invalid prior semester event binding.');
      seen.add(event.eventId);
      prior['event:' + event.eventId] = event.version;
    }
  }
  if (seen.size > snapshot.events.length) model.tables.find(t => t.kind === 'attendance')!.priorEventVersions = prior;
  return model;
}

/** Map field locks only through the protected key and verified private baseline.
 * Empty Table placeholders remain closed; names and physical row numbers are not identities.
 */
export function frontendRowLocks(kind: Kind | 'excusal', table: FrontendTableRead, baseline: FrontendPublicationBaseline): { rowIndex: number; headers: string[] }[] {
  const keyHeader = kind === 'leadership' ? 'contact_id' : kind === 'excusal' ? 'request_id' : 'person_id', keyColumn = table.headers.indexOf(keyHeader);
  if (keyColumn < 0) fail('frontend_state', 'Protected stable frontend identity is required before restoring edits.');
  const rows = new Map(baseline.rows.map(row => [row.key, row])); const seen = new Set<string>();
  if (rows.size !== baseline.rows.length) fail('frontend_state', 'The published field policy contains duplicate identities.');
  return table.rows.map((cells, index) => {
    const key = cells[keyColumn]?.userEnteredValue?.stringValue;
    if (!key) {
      if (cells.some(c => Object.keys(c.userEnteredValue ?? {}).length || c.chipRuns?.length)) fail('frontend_state', 'A populated frontend row lost its protected identity.');
      return { rowIndex: index + 2, headers: [...table.headers] };
    }
    const row = rows.get(key);
    if (!id(key) || !row || seen.has(key)) fail('frontend_state', 'Frontend row identity differs from the private published policy.');
    seen.add(key);
    if (kind === 'leadership' && !Array.isArray(row.readonlyHeaders)) fail('frontend_state', 'Leadership requires an explicit per-contact field ownership policy.');
    const headers = [...new Set([...(row.readonlyHeaders ?? []), ...(row.withheldHeaders ?? [])])];
    if (!Array.isArray(headers) || new Set(headers).size !== headers.length || headers.some(h => !table.headers.includes(h))) fail('frontend_state', 'The published field ownership policy is invalid.');
    return { rowIndex: index + 2, headers: [...headers] };
  }).filter(row => row.headers.length > 0);
}

/** Targeted native validation reads. Bounded chunks avoid re-reading validation for
 * every existing matrix cell; omitted rules become null and fail exact verification.
 */
export function readFrontendValidationRanges(expectations: readonly FrontendValidationExpectation[], io: {
  sheetTitle(sheetId: number): string;
  read(ranges: string[]): { sheets?: Record<string, any>[] };
}): FrontendValidationRead[] {
  if (!Array.isArray(expectations) || expectations.length > MAX_BATCH_REQUESTS) fail('frontend_validation', 'The validation read plan exceeds its bound.');
  const result: FrontendValidationRead[] = [];
  type Slice = { index: number; start: number; end: number; a1: string; cells: number };
  const slices: Slice[] = [];
  const column = (index: number) => { let text = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) text = String.fromCharCode(65 + (n - 1) % 26) + text; return text; };
  let totalCells = 0;
  expectations.forEach((range, index) => {
    if (!natural(range.sheetId) || !natural(range.startRowIndex) || range.startRowIndex < 2
      || !natural(range.endRowIndex) || range.endRowIndex > 502 || range.endRowIndex <= range.startRowIndex
      || !natural(range.startColumnIndex) || !natural(range.endColumnIndex) || range.endColumnIndex > 160
      || range.endColumnIndex <= range.startColumnIndex) fail('frontend_validation', 'A copied validation interval exceeds its exact frontend bounds.');
    const width = range.endColumnIndex - range.startColumnIndex, height = range.endRowIndex - range.startRowIndex;
    totalCells += width * height;
    if (totalCells > 80_000) fail('frontend_validation', 'Copied validation exceeds the reviewed per-table cell bound.');
    const title = io.sheetTitle(range.sheetId);
    if (typeof title !== 'string' || !title || title.length > 100) fail('frontend_validation', 'A validation destination sheet is missing.');
    result.push({ sheetId: range.sheetId, startRowIndex: range.startRowIndex, endRowIndex: range.endRowIndex,
      startColumnIndex: range.startColumnIndex, endColumnIndex: range.endColumnIndex,
      rows: Array.from({ length: height }, () => Array.from({ length: width }, () => null)) });
    const step = Math.floor(2000 / width), quoted = `'${title.replace(/'/g, "''")}'`;
    for (let start = range.startRowIndex; start < range.endRowIndex; start += step) {
      const end = Math.min(start + step, range.endRowIndex);
      slices.push({ index, start, end, cells: (end - start) * width,
        a1: `${quoted}!${column(range.startColumnIndex)}${start + 1}:${column(range.endColumnIndex - 1)}${end}` });
    }
  });
  let offset = 0;
  while (offset < slices.length) {
    const batch: Slice[] = []; let cells = 0, queryBytes = 0;
    while (offset < slices.length) {
      const slice = slices[offset], size = encodeURIComponent(slice.a1).length + 8;
      if (batch.length && (batch.length >= 12 || cells + slice.cells > 2000 || queryBytes + size > 1300)) break;
      if (size > 1300) fail('frontend_validation', 'A validation range exceeds the Google request URL bound.');
      batch.push(slice); cells += slice.cells; queryBytes += size; offset++;
    }
    const data = io.read(batch.map(slice => slice.a1));
    if (!Array.isArray(data.sheets)) fail('frontend_validation', 'Google omitted validation read-back metadata.');
    for (const slice of batch) {
      const expected = expectations[slice.index], matches = data.sheets.filter(sheet => sheet.properties?.sheetId === expected.sheetId);
      if (matches.length !== 1 || !Array.isArray(matches[0].data)) fail('frontend_validation', 'Google omitted or duplicated a validation destination.');
      const blocks = matches[0].data.filter((block: any) => (block.startRow ?? 0) === slice.start && (block.startColumn ?? 0) === expected.startColumnIndex);
      if (blocks.length !== 1) fail('frontend_validation', 'Validation read-back bounds do not match the exact request.');
      for (let row = slice.start; row < slice.end; row++) for (let col = expected.startColumnIndex; col < expected.endColumnIndex; col++) {
        result[slice.index].rows[row - expected.startRowIndex][col - expected.startColumnIndex] =
          blocks[0].rowData?.[row - slice.start]?.values?.[col - expected.startColumnIndex]?.dataValidation ?? null;
      }
    }
  }
  return result;
}

/** Read only existing physical columns; the planner receives a padded canvas for future growth. */
export function readFrontendDashboardValues(input: {
  canvas: { sheetId: number; title: string; rowCount: number; columnCount: number };
  data: { sheetId: number; title: string; rowCount: number; columnCount: number };
}, read: (ranges: string[]) => { sheets?: Record<string, any>[] }): Pick<DashboardPublicationRead, 'canvas' | 'data'> {
  const specs = [{ key: 'canvas' as const, binding: input.canvas, width: 12, maxRows: 602 },
    { key: 'data' as const, binding: input.data, width: 16, maxRows: 1002 }];
  const ranges = specs.map(({ binding: b, width, maxRows }) => {
    if (!natural(b.sheetId) || !natural(b.rowCount) || b.rowCount < 1 || b.rowCount > maxRows
      || !natural(b.columnCount) || b.columnCount < 1 || b.columnCount > width
      || typeof b.title !== 'string' || !b.title || b.title.length > 100) fail('frontend_dashboard', 'Dashboard read bounds differ from the physical grid.');
    return `'${b.title.replace(/'/g, "''")}'!A1:${String.fromCharCode(64 + b.columnCount)}${b.rowCount}`;
  });
  const response = read(ranges);
  const cells = specs.map(({ binding: b, width }) => {
    const sheets = response.sheets?.filter(s => s.properties?.sheetId === b.sheetId);
    const blocks = sheets?.length === 1 ? sheets[0].data : undefined;
    if (!Array.isArray(blocks) || blocks.length !== 1 || (blocks[0].startRow ?? 0) !== 0 || (blocks[0].startColumn ?? 0) !== 0)
      fail('frontend_dashboard', 'Dashboard read-back has invalid bounds.');
    return Array.from({ length: b.rowCount }, (_, r) => Array.from({ length: width }, (_, c) =>
      c < b.columnCount ? blocks[0].rowData?.[r]?.values?.[c] ?? {} : {}));
  });
  return { canvas: cells[0], data: cells[1] };
}

/** Narrow growth-layout allowlist: no values, colors, validation or unrelated tabs. */
export function assertNativeAttendanceLayoutRequest(request: Record<string, any>, attendanceSheetId: number): void {
  const entries = Object.entries(request);
  if (entries.length !== 1) fail('frontend_request', 'Attendance layout must have one bounded operation.');
  const [operation, body] = entries[0], r = body?.range;
  if (!r || r.sheetId !== attendanceSheetId) fail('frontend_request', 'Attendance layout targets an unbound sheet.');
  if (operation === 'updateDimensionProperties') {
    if (body.fields !== 'pixelSize' || Object.keys(body.properties ?? {}).join(',') !== 'pixelSize'
      || !natural(r.startIndex) || !natural(r.endIndex) || r.endIndex <= r.startIndex) fail('frontend_request', 'Attendance size update is invalid.');
    const pixels = body.properties.pixelSize;
    const allowed = r.dimension === 'ROWS'
      ? (r.startIndex === 1 && r.endIndex === 2 && ([21, 30].includes(pixels) || natural(pixels) && pixels >= 40 && pixels <= 76))
        || (r.startIndex >= 2 && r.endIndex <= 502 && [21, 23, 30].includes(pixels))
      : r.dimension === 'COLUMNS' && r.endIndex <= 160 && r.endIndex === r.startIndex + 1 && [60, 75, 80, 85, 90, 95, 100, 110, 115].includes(pixels);
    if (!allowed) fail('frontend_request', 'Attendance dimension size exceeds the approved compact layout.');
    return;
  }
  const allowedFields = ['textFormat.fontFamily', 'textFormat.fontSize', 'textFormat.bold', 'verticalAlignment', 'wrapStrategy', 'horizontalAlignment', 'numberFormat'];
  if (operation !== 'repeatCell' || !natural(r.startRowIndex) || r.startRowIndex < 1 || !natural(r.endRowIndex) || r.endRowIndex > 502 || r.endRowIndex <= r.startRowIndex
    || !natural(r.startColumnIndex) || !natural(r.endColumnIndex) || r.endColumnIndex > 160 || r.endColumnIndex <= r.startColumnIndex
    || typeof body.fields !== 'string' || !body.fields.split(',').every((field: string) => allowedFields.some(allowed => field === `userEnteredFormat.${allowed}`))
    || Object.keys(body.cell ?? {}).join(',') !== 'userEnteredFormat') fail('frontend_request', 'Attendance formatting exceeds the approved field masks.');
  const style = body.cell.userEnteredFormat, font = style.textFormat;
  if (Object.keys(style).some(key => !['textFormat', 'verticalAlignment', 'wrapStrategy', 'horizontalAlignment', 'numberFormat'].includes(key))
    || (font && (Object.keys(font).some(key => !['fontFamily', 'fontSize', 'bold'].includes(key)) || (font.fontFamily !== undefined && font.fontFamily !== 'Roboto')
      || (font.fontSize !== undefined && ![5, 7, 8, 9, 10].includes(font.fontSize)) || (font.bold !== undefined && typeof font.bold !== 'boolean')))
    || (style.verticalAlignment !== undefined && style.verticalAlignment !== 'MIDDLE') || (style.horizontalAlignment !== undefined && !['LEFT', 'CENTER'].includes(style.horizontalAlignment))
    || (style.wrapStrategy !== undefined && !['WRAP', 'CLIP'].includes(style.wrapStrategy))
    || (style.numberFormat && !equal(style.numberFormat, { type: 'TEXT' }) && !equal(style.numberFormat, { type: 'PERCENT', pattern: '0.0%' }))) fail('frontend_request', 'Attendance formatting differs from the compact native layout.');
}

/** Unhiding requires both the old protected binding and the exact retained reactivation plan. */
export function assertNativeFrontendVisibilityRequest(body: Record<string, any>, sheetIds: ReadonlySet<number>, attendance?: {
  binding: { sheetId: number; tableId: string }; before?: FrontendPublicationBaseline; plan?: FrontendPublicationPlan;
  read(): FrontendTableRead;
}): void {
  const range = body.range, hide = body.properties?.hiddenByUser;
  if (body.fields !== 'hiddenByUser' || typeof hide !== 'boolean' || !sheetIds.has(range?.sheetId)
    || !['ROWS', 'COLUMNS'].includes(range.dimension) || !natural(range.startIndex) || !natural(range.endIndex)
    || range.endIndex <= range.startIndex || range.endIndex > 160) fail('frontend_request', 'A retained frontend visibility update is invalid.');
  if (hide) return;
  const index = range.startIndex, header = attendance?.before?.slots?.headers[index], plan = attendance?.plan;
  if (!attendance || !plan || !header?.startsWith('event:') || range.sheetId !== attendance.binding.sheetId
    || range.dimension !== 'COLUMNS' || range.endIndex !== index + 1
    || !attendance.before?.retiredEventColumns?.some(c => c.header === header && c.wasHidden === false)
    || plan.nextBaseline.slots?.headers[index] !== header || plan.nextBaseline.retiredEventColumns?.some(c => c.header === header)
    || plan.expectedAfter.sheetId !== range.sheetId || plan.expectedAfter.tableId !== attendance.binding.tableId
    || plan.expectedAfter.headers[index] !== header || plan.expectedAfter.hiddenColumns.includes(index)
    || !plan.requests.some(r => equal(r.updateDimensionProperties, body))) fail('frontend_request', 'Only a verified reactivated Attendance event may be made visible.');
  const current = attendance.read();
  if (current.sheetId !== range.sheetId || current.tableId !== attendance.binding.tableId
    || current.headers[index] !== header || !current.hiddenColumns.includes(index)) fail('frontend_request', 'The hidden Attendance slot changed before reactivation.');
}

/** One effect per run. A failed write never releases the edit fence or discards a claim. */
export function consumeFrontendRefresh(runtime: FrontendRefreshPorts): { status: 'disabled' | 'idle' | 'published' | 'published-with-drafts'; changedCells?: number; retainedDrafts?: number } {
  if (!runtime.enabled()) return { status: 'disabled' };
  if (!runtime.lock.tryLock(100)) fail('frontend_busy', 'Another frontend publication is in progress.');
  let fenced = false, verifiedContentPersisted = false;
  try {
    if (!runtime.enabled()) return { status: 'disabled' };
    runtime.assertIsolation();
    let state = validState(runtime.state.load(), runtime.config.generation, runtime.config.environment);
    const window = runtime.closedWindow;
    const fencePublication = () => { if (!window) runtime.fenceEdits(); runtime.assertFenced(); };
    const finishPolicy = () => {
      if (window) runtime.assertFenced();
      else { runtime.restoreEditPolicy(); runtime.assertEditPolicy(); }
    };
    const assertClosedPlans = () => {
      if (!window) return;
      assertClosedPublicationWindow(window, runtime.nowSeconds());
      const retained = [...Object.values(state.drafts), ...Object.values(state.supplemental?.drafts ?? {})];
      if (retained.some(drafts => drafts.length)) fail('frontend_state', 'Closed publication requires empty native input drafts.');
      if (state.pending && (state.pending.claim.effectId !== window.frontendEffectId || !state.pending.supplemental
        || [...Object.values(state.pending.plans), ...Object.values(state.pending.supplemental.excusals)].some(p =>
          !equal(p.nextBaseline.revision, window.revision) || !p.complete || p.retainedDrafts.length || p.diagnostics.length)))
        fail('frontend_state', 'Closed publication requires clean plans at the exact reviewed revision.');
    };
    assertClosedPlans();
    if (Boolean(runtime.supplemental) !== Boolean(state.supplemental)) fail('frontend_state', 'The configured visible surfaces and private baseline must agree before claiming.');
    const boundedRequests = (requests: Record<string, unknown>[]) => {
      if (requests.length > MAX_BATCH_REQUESTS || bytes(JSON.stringify({ requests })) > MAX_GOOGLE_BYTES) fail('frontend_capacity', 'Publication exceeds one atomic workbook batch. Retain its fence for review.');
      return requests;
    };
    const send = (action: 'claim' | 'project' | 'ack', claim?: FrontendRefreshClaim): Record<string, any> => {
      if (!runtime.enabled()) fail('frontend_paused', 'Frontend publication was paused; retained work needs review.');
      if (window) {
        assertClosedPublicationWindow(window, runtime.nowSeconds());
        if (claim && claim.effectId !== window.frontendEffectId) fail('frontend_claim', 'The retained claim is outside the closed publication window.');
      }
      const response = runtime.transport.send(buildSignedFrontendRequest(action, { workerId: runtime.workerId, principalId: runtime.principalId, claim, closedWindow: window }, runtime.config, runtime.signer, runtime.nowSeconds()));
      if (response.status !== 200) fail('frontend_delivery', `The frontend ${action} request did not complete (HTTP ${response.status}). Retained work needs review.`);
      if (typeof response.body !== 'string' || bytes(response.body) > MAX_RESPONSE_BYTES) fail('frontend_contract', 'The frontend response exceeds its reviewed bound.');
      try { return record(JSON.parse(response.body)); } catch { return fail('frontend_contract', 'The frontend response is invalid.'); }
    };
    let claim = runtime.claimStore.load();
    if (!claim) {
      if (state.pending) fail('frontend_claim', 'A pending publication lost its durable claim; reconcile before continuing.');
      const response = send('claim');
      if (Object.keys(response).join(',') !== 'effect') fail('frontend_claim', 'The frontend claim response is invalid.');
      if (response.effect === null) return { status: 'idle' };
      claim = parseClaim(response.effect);
      if (window && claim.effectId !== window.frontendEffectId) fail('frontend_claim', 'The closed publication claim differs from the requested effect.');
      runtime.claimStore.save(claim);
      if (!equal(runtime.claimStore.load(), claim)) fail('frontend_claim', 'The frontend lease did not persist.');
    } else claim = parseClaim(claim);
    if (window && claim.effectId !== window.frontendEffectId) fail('frontend_claim', 'A different publication claim is still retained.');
    if (Date.parse(claim.leaseExpiresAt) <= (runtime.nowSeconds() + LEASE_RESERVE_SECONDS) * 1000
      || state.pending && !equal(state.pending.claim, claim)) {
      const recovery = runtime.recovery;
      if (!recovery || !id(recovery.recoveryId) || recovery.previousExpiry !== (state.pending?.claim.leaseExpiresAt ?? claim.leaseExpiresAt)
        || runtime.signer.sha256(canonical(state)) !== recovery.checkpointSha256) fail('frontend_lease_expired', 'Review the retained checkpoint and submit an explicit lease recovery request.');
      if (state.pending && (state.pending.claim.effectId !== claim.effectId || state.pending.claim.claimToken !== claim.claimToken)) fail('frontend_claim', 'Recovery cannot replace another publication claim.');
      fenced = true; fencePublication(); runtime.refreshReads?.();
      const completedThisClaim = state.completedClaim?.effectId === claim.effectId;
      if (completedThisClaim && state.completedClaim!.claimToken !== claim.claimToken)
        fail('frontend_claim', 'The completed publication token does not match this claim.');
      let providerState: 'before' | 'after' | 'partial' | 'completed' = completedThisClaim ? 'completed' : 'before';
      if (state.pending) {
        const { plans, supplemental } = state.pending;
        const catalog = state.pending.catalog;
        if (catalog && !runtime.catalog) fail('frontend_state', 'Retained catalog publication requires its native reader.');
        const catalogRead = catalog ? runtime.catalog!.read() : undefined;
        const catalogAfter = !catalog || catalogLegendMatches(catalog, catalogRead!, 'after');
        const reads = Object.fromEntries(KINDS.map(kind => [kind, runtime.readTable(kind)])) as Record<Kind, FrontendTableRead>;
        const dashboard = supplemental ? runtime.supplemental!.readDashboard() : undefined;
        const mainAfter = KINDS.every(k => verifyFrontendPublicationReadback(plans[k], reads[k]))
          && (!supplemental || verifyDashboardPublicationReadback(supplemental.dashboard, dashboard!)) && catalogAfter;
        const photoIntermediate = !mainAfter && state.pending.photos
          && inspectFrontendPhotoPhase(plans, state.pending.photos, reads).ready
          && (!supplemental || verifyDashboardPublicationReadback(supplemental.dashboard, dashboard!)) && catalogAfter;
        if (!mainAfter && !photoIntermediate) {
          KINDS.forEach(k => assertFrontendPublicationPreconditions(plans[k], reads[k]));
          if (supplemental && dashboardReadFingerprint(dashboard!) !== supplemental.dashboard.expectedRead) fail('frontend_readback', 'Recovery found mixed Main state.');
          if (catalog && !catalogLegendMatches(catalog, catalogRead!, 'before')) fail('frontend_readback', 'Recovery found changed catalog source values.');
        } else if (KINDS.some(k => !runtime.verifyValidation(plans[k]))) fail('frontend_validation', 'Recovery must verify copied Main controls.');
        let queuesAfter = mainAfter;
        if (supplemental) {
          const reads = Object.fromEntries(QUEUES.map(q => [q, runtime.supplemental!.readExcusal(q)])) as Record<SquadronQueue, FrontendTableRead>;
          queuesAfter = QUEUES.every(q => verifyFrontendPublicationReadback(supplemental.excusals[q], reads[q]));
          if (!queuesAfter) QUEUES.forEach(q => assertFrontendPublicationPreconditions(supplemental.excusals[q], reads[q]));
          else if (QUEUES.some(q => !runtime.supplemental!.verifyValidation(supplemental.excusals[q]))) fail('frontend_validation', 'Recovery must verify copied decision controls.');
        }
        providerState = mainAfter && queuesAfter ? 'after' : mainAfter || queuesAfter || photoIntermediate ? 'partial' : 'before';
      }
      // Reuse the validated identity/config/clock, but sign the exact recovery path/body.
      const signed = buildSignedFrontendRequest('project', { workerId: runtime.workerId, principalId: runtime.principalId, claim }, runtime.config, runtime.signer, runtime.nowSeconds());
      const body = JSON.stringify({ environment: runtime.config.environment, generation: runtime.config.generation, principalId: runtime.principalId,
        workerId: runtime.workerId, recoveryId: recovery.recoveryId, effectId: claim.effectId, claimToken: claim.claimToken,
        previousExpiry: recovery.previousExpiry, checkpointSha256: recovery.checkpointSha256, providerState, producerFenced: true, exclusiveWriter: true });
      const path = '/v1/admin/effects/recover';
      signed.url = runtime.config.baseUrl + path; signed.body = body;
      signed.headers['x-shamrock-signature'] = runtime.signer.hmacSha256(`POST\n${path}\n${signed.headers['x-shamrock-timestamp']}\n${runtime.signer.sha256(body)}`);
      const response = runtime.transport.send(signed);
      if (response.status !== 200 || typeof response.body !== 'string' || bytes(response.body) > 8192) fail('frontend_recovery', 'Lease recovery did not return a verified receipt.');
      const receipt = record(JSON.parse(response.body));
      if (receipt.status !== 'renewed' || receipt.recoveryId !== recovery.recoveryId || receipt.effectId !== claim.effectId || receipt.workerId !== runtime.workerId
        || receipt.claimToken !== claim.claimToken || receipt.checkpointSha256 !== recovery.checkpointSha256 || receipt.providerState !== providerState) fail('frontend_recovery', 'Recovery receipt does not match the frozen request.');
      claim = parseClaim({ ...claim, leaseExpiresAt: receipt.leaseExpiresAt });
      runtime.claimStore.save(claim);
      if (!equal(runtime.claimStore.load(), claim)) fail('frontend_recovery', 'Renewed claim did not persist.');
      if (state.pending) { state.pending.claim = clone(claim); runtime.state.save(state); if (!equal(runtime.state.load(), state)) fail('frontend_recovery', 'Renewed private checkpoint did not persist.'); }
    }
    const lease = claim;
    const checkLease = () => { if (Date.parse(lease.leaseExpiresAt) <= (runtime.nowSeconds() + LEASE_RESERVE_SECONDS) * 1000) fail('frontend_lease_expired', 'The frontend lease needs reconciliation before further writes.'); };
    checkLease();
    if (state.completedClaim?.effectId === claim.effectId && state.completedClaim.claimToken === claim.claimToken) {
      // The receipt belongs to content already verified and saved for this exact claim.
      // The signed ACK rechecks authority without rereading a newer live snapshot.
      if (window && !equal(state.baselines.attendance.revision, window.revision))
        fail('frontend_contract', 'The completed publication belongs to another reviewed revision.');
      verifiedContentPersisted = !window;
      finishPolicy();
    } else {
      const projected = send('project', claim);
      if (window && !equal(projected.snapshot?.revision, window.revision)) fail('frontend_contract', 'The projection revision differs from the reviewed maintenance snapshot.');
      if (!projected.effect || projected.effect.effectId !== claim.effectId || projected.effect.kind !== 'frontend.refresh'
        || projected.snapshot?.contractVersion !== 1 || projected.snapshot.environment !== runtime.config.environment
        || projected.snapshot.generation !== runtime.config.generation) fail('frontend_contract', 'The snapshot does not match the leased effect.');
      fenced = true; fencePublication(); checkLease();
      if (state.pending) {
        if (!equal(state.pending.claim, claim)) fail('frontend_claim', 'A pending publication belongs to another lease.');
      } else {
        const model = runtime.buildModel(projected.snapshot as FrontendSnapshot);
        if (model.generation !== runtime.config.generation || !equal(model.revision, projected.snapshot.revision)
          || model.tables.length !== 3 || new Set(model.tables.map(t => t.kind)).size !== 3) fail('frontend_contract', 'Frontend projections must share one coherent snapshot.');
        const seeds = runtime.readSeeds(); runtime.refreshReads?.(); const plans = {} as Record<Kind, FrontendPublicationPlan>;
        const initialReads = {} as Record<Kind, FrontendTableRead>;
        for (const kind of KINDS) {
          const table = model.tables.find(t => t.kind === kind);
          if (!table) fail('frontend_contract', 'A required frontend table is missing.');
          initialReads[kind] = runtime.readTable(kind);
          plans[kind] = planFrontendPublication({ generation: model.generation, revision: model.revision, table,
            current: initialReads[kind], baseline: state.baselines[kind], drafts: state.drafts[kind], seeds, editFenceVerified: true });
        }
        state.pending = { claim: clone(claim), plans };
        if (runtime.catalog) {
          state.pending.catalog = runtime.catalog.plan(projected.snapshot as FrontendSnapshot);
          refreshCatalogValidation(state.pending.catalog, plans.directory, seeds);
        }
        const photos = freezeFrontendPhotos(plans, initialReads);
        if (photos) state.pending.photos = photos;
        if (runtime.supplemental) {
          const extra = runtime.supplemental.plan(projected.snapshot as FrontendSnapshot, state.supplemental!);
          if (!equal(extra.dashboard.revision, model.revision) || QUEUES.some(queue => extra.excusals[queue].nextBaseline.generation !== model.generation
            || !equal(extra.excusals[queue].nextBaseline.revision, model.revision))) fail('frontend_contract', 'Every visible frontend surface must use the same coherent snapshot.');
          state.pending.supplemental = extra;
        }
        boundedRequests([...(state.pending.catalog?.requests ?? []), ...KINDS.flatMap(kind => plans[kind].requests), ...(state.pending.supplemental?.dashboard.requests ?? [])]);
        if (state.pending.supplemental) boundedRequests(QUEUES.flatMap(queue => state.pending!.supplemental!.excusals[queue].requests));
        assertClosedPlans();
        runtime.state.save(validState(state, runtime.config.generation, runtime.config.environment));
        if (!equal(runtime.state.load(), state)) fail('frontend_state', 'The pending publication did not persist.');
      }
      const plans = state.pending!.plans;
      const supplemental = state.pending!.supplemental;
      const catalog = state.pending!.catalog;
      if (catalog && !runtime.catalog) fail('frontend_state', 'Retained catalog publication requires its native reader.');
      if (Boolean(runtime.supplemental) !== Boolean(supplemental)) fail('frontend_state', 'The retained publication has a different visible-surface contract.');
      runtime.refreshReads?.();
      const reads = Object.fromEntries(KINDS.map(kind => [kind, runtime.readTable(kind)])) as Record<Kind, FrontendTableRead>;
      const dashboardRead = supplemental ? runtime.supplemental!.readDashboard() : undefined;
      const catalogRead = catalog ? runtime.catalog!.read() : undefined;
      const catalogAfter = !catalog || catalogLegendMatches(catalog, catalogRead!, 'after');
      const alreadyWritten = KINDS.every(kind => verifyFrontendPublicationReadback(plans[kind], reads[kind]))
        && (!supplemental || verifyDashboardPublicationReadback(supplemental.dashboard, dashboardRead!)) && catalogAfter;
      const photos = state.pending!.photos;
      const photoIntermediate = !alreadyWritten && photos && inspectFrontendPhotoPhase(plans, photos, reads).ready
        && (!supplemental || verifyDashboardPublicationReadback(supplemental.dashboard, dashboardRead!)) && catalogAfter;
      if (!alreadyWritten && !photoIntermediate) {
        for (const kind of KINDS) assertFrontendPublicationPreconditions(plans[kind], reads[kind]);
        if (supplemental && dashboardReadFingerprint(dashboardRead!) !== supplemental.dashboard.expectedRead) fail('frontend_readback', 'Main is neither the frozen original nor the complete planned publication.');
        if (catalog && !catalogLegendMatches(catalog, catalogRead!, 'before')) fail('frontend_readback', 'Data Legend is neither the frozen original nor the complete planned catalog.');
        runtime.assertFenced(); checkLease();
        const requests = boundedRequests([...(catalog?.requests ?? []), ...(photos ? splitFrontendPhotos(plans).core : KINDS.flatMap(kind => plans[kind].requests)), ...(supplemental?.dashboard.requests ?? [])]);
        if (requests.length) runtime.writeAtomic(requests);
      }
      if (photos && !alreadyWritten) {
        // Derive remaining work from exact readback, including after a lost response.
        // Nonphoto cells and stable identities must already match the frozen plan.
        for (let batch = 0; batch < 50; batch++) {
          runtime.assertFenced(); checkLease(); runtime.refreshReads?.();
          const fresh = Object.fromEntries(KINDS.map(kind => [kind, runtime.readTable(kind)])) as Record<Kind, FrontendTableRead>;
          const phase = inspectFrontendPhotoPhase(plans, photos, fresh);
          if (!phase.ready || supplemental && !verifyDashboardPublicationReadback(supplemental.dashboard, runtime.supplemental!.readDashboard())
            || catalog && !catalogLegendMatches(catalog, runtime.catalog!.read(), 'after')) fail('frontend_photos', 'Photo publication requires the complete frozen Main values and identities.');
          if (!phase.batches.length) break;
          runtime.writeAtomic(boundedRequests(phase.batches[0]));
        }
      }
      runtime.assertFenced(); runtime.refreshReads?.();
      for (const kind of KINDS) if (!verifyFrontendPublicationReadback(plans[kind], runtime.readTable(kind))) fail('frontend_readback', 'Published frontend cells did not read back exactly; the edit fence is retained.');
      for (const kind of KINDS) if (!runtime.verifyValidation(plans[kind])) fail('frontend_validation', 'Copied native validation did not read back exactly; the edit fence is retained.');
      if (catalog && !catalogLegendMatches(catalog, runtime.catalog!.read(), 'after')) fail('frontend_readback', 'Published catalog values or Table choices did not read back exactly; the edit fence is retained.');
      if (supplemental) {
        const extra = runtime.supplemental!;
        if (!verifyDashboardPublicationReadback(supplemental.dashboard, extra.readDashboard())) fail('frontend_readback', 'Dashboard publication did not verify; both workbook fences are retained.');
        runtime.refreshReads?.();
        const queueReads = Object.fromEntries(QUEUES.map(queue => [queue, extra.readExcusal(queue)])) as Record<SquadronQueue, FrontendTableRead>;
        if (!QUEUES.every(queue => verifyFrontendPublicationReadback(supplemental.excusals[queue], queueReads[queue]))) {
          for (const queue of QUEUES) assertFrontendPublicationPreconditions(supplemental.excusals[queue], queueReads[queue]);
          runtime.assertFenced(); checkLease();
          const requests = boundedRequests(QUEUES.flatMap(queue => supplemental.excusals[queue].requests));
          if (requests.length) extra.writeAtomic(requests);
        }
        runtime.assertFenced(); runtime.refreshReads?.();
        for (const queue of QUEUES) {
          if (!verifyFrontendPublicationReadback(supplemental.excusals[queue], extra.readExcusal(queue)) || !extra.verifyValidation(supplemental.excusals[queue])) fail('frontend_readback', 'Squadron publication or validation did not verify; both workbook fences are retained.');
        }
        state.supplemental = { dashboardRevision: clone(supplemental.dashboard.revision),
          baselines: Object.fromEntries(QUEUES.map(queue => [queue, clone(supplemental.excusals[queue].nextBaseline)])) as FrontendSupplementalState['baselines'],
          drafts: Object.fromEntries(QUEUES.map(queue => [queue, clone(supplemental.excusals[queue].retainedDrafts)])) as FrontendSupplementalState['drafts'] };
      }
      checkLease();
      for (const kind of KINDS) { state.baselines[kind] = clone(plans[kind].nextBaseline); state.drafts[kind] = clone(plans[kind].retainedDrafts); }
      // Persist accepted baselines before reopening editable fields. Keep the pending
      // material until the complete edit policy has been verified as restored.
      runtime.state.save(validState(state, runtime.config.generation, runtime.config.environment));
      if (!equal(runtime.state.load(), state)) fail('frontend_state', 'The verified publication baseline did not persist.');
      state.completedClaim = { effectId: claim.effectId, claimToken: claim.claimToken }; delete state.pending;
      runtime.state.save(validState(state, runtime.config.generation, runtime.config.environment));
      if (!equal(runtime.state.load(), state)) fail('frontend_state', 'The completed frontend checkpoint did not persist.');
      verifiedContentPersisted = !window;
      finishPolicy(); fenced = false;
    }
    checkLease();
    const ack = send('ack', claim);
    if (Object.keys(ack).join(',') !== 'acknowledged' || ack.acknowledged !== true) fail('frontend_ack', 'The frontend acknowledgement is ambiguous.');
    runtime.claimStore.clear(claim);
    if (runtime.claimStore.load() !== undefined) fail('frontend_claim', 'The acknowledged frontend claim could not be cleared.');
    const retainedDrafts = KINDS.reduce((sum, kind) => sum + state.drafts[kind].length, 0)
      + (state.supplemental ? QUEUES.reduce((sum, queue) => sum + state.supplemental!.drafts[queue].length, 0) : 0);
    return { status: retainedDrafts ? 'published-with-drafts' : 'published', retainedDrafts };
  } catch (error) {
    // Until the complete checkpoint is verified, partial writes require review.
    // Afterward a later tick can safely retry the exact edit policy and ACK from
    // that checkpoint, without moving or republishing any request rows.
    if (fenced && !verifiedContentPersisted) runtime.pause();
    throw error;
  } finally { runtime.lock.releaseLock(); }
}

export interface NativeFrontendConfig {
  inheritedMainEditors?: InheritedEditors;
  version: 1; environment: 'staging' | 'production'; generation: number; enabled: boolean;
  resourceReview: 'EXISTING_FICTIONAL_FRONTEND_REVIEWED_FOR_STAGING' | 'EXISTING_REAL_DATA_FRONTEND_REVIEWED_FOR_STAGING' | 'ORIGINAL_FRONTEND_REVIEWED_FOR_PRODUCTION';
  workerId: string; principalId: string; stateFileId: string;
  resumeRequest?: { requestId: string; sequence: number; stateSha256: string };
  leaseRecovery?: { recoveryId: string; checkpointSha256: string; previousExpiry: string };
  closedPublication?: ClosedPublicationWindow;
  main: { spreadsheetId: string; expectedTitle: string; sheets: Record<Kind, { sheetId: number; tableId: string }> };
  allowedFileEditors: string[];
  access: FrontendProtectionAccess;
  seeds: { key: string; sheetId: number; rowIndex: number; columnIndex: number; nativeStyleVersion: string; expectedRule: unknown }[];
  supplemental?: { enabled: false } | {
    enabled: true;
    dashboard: { sheetId: number; dataSheetId: number; chartIds: number[]; actions: DashboardAction[]; reviewedRetainedHistory?: ReviewedRetainedHistory };
    excusals: { spreadsheetId: string; expectedTitle: string; allowedFileEditors: string[]; access: FrontendProtectionAccess;
      sheets: Record<SquadronQueue, { sheetId: number; tableId: string; squadronId: string }>;
      seeds: NativeFrontendConfig['seeds']; };
  };
}
/** Explicit setup may resume a previously verified closed fence; ordinary edits require the open field policy. */
export function assertInputSessionPolicy(ports:{assertEditPolicy():void;assertFenced():void},allowPausedSetup:boolean):void {
  try{ports.assertEditPolicy();}catch(error){if(!allowPausedSetup)throw error;ports.assertFenced();}
}
export interface NativeFrontendInputSession {
  config: NativeFrontendConfig; automationEmail: string; adapter: AdapterConfig;
  signer: Signer; transport: Transport; nowSeconds(): number;
  state: FrontendPublicationState;
  read(surface: 'directory'|'leadership'|'attendance'|'blue'|'gold',fresh?:boolean,includeNotes?:boolean): FrontendTableRead;
  save(state: FrontendPublicationState): void;
  fence(): void; restore(): void;
  /** Verified field mapping reused under the held native lock for permission fencing. */
  protectionInput?(spreadsheetId:string):FrontendProtectionInput;
  verifyOriginalSharing?(): void;
}
export interface OriginalFrontendPin {
  project: string; owner: string; generation: number; keyId: string; configFileId: string; backendId: string;
  main: OriginalWorkbookPin; excusals: OriginalWorkbookPin;
  permissionConfigId?: string;
  inputConfigId?: string; confirmationId?: string;
}

export interface NativeFrontendServices {
  scheduled?: ScheduledHints;
  PropertiesService: { getScriptProperties(): { getProperty(key: string): string | null; setProperty(key: string, value: string): unknown; deleteProperty(key: string): unknown } };
  Utilities: UtilitiesPort & { formatDate?(date: Date, timeZone: string, format: string): string };
  UrlFetchApp: { fetch(url: string, options: { method: 'get' | 'post' | 'patch' | 'delete'; headers: Record<string, string>; payload?: string; contentType?: string;
    muteHttpExceptions: true; followRedirects: false; validateHttpsCertificates: true }): { getResponseCode(): number; getContentText(): string } };
  ScriptApp: { getOAuthToken(): string; getScriptId?(): string };
  Session: { getEffectiveUser(): { getEmail(): string } };
  LockService: { getScriptLock(): ScriptLockPort };
  nowSeconds?: () => number;
}

/** Native binding deliberately accepts a pure domain model builder. It must use the
 * coherent snapshot's declared policy and actual versions; no endpoint fetches inside it.
 * The root host wires snapshotToFrontendReportingInput/buildFrontendReporting here.
 */
export function createNativeFrontendRuntime(services: NativeFrontendServices,
  modelBuilder?: (snapshot: FrontendSnapshot) => FrontendPublicationModel, original?: OriginalFrontendPin,
  retireExcusalEditEvents?: () => void) {
  const properties = services.PropertiesService.getScriptProperties();
  const pauseFrontend = () => {
    properties.setProperty(FRONTEND_PROPERTIES.pause, 'true');
    if (properties.getProperty(FRONTEND_PROPERTIES.pause) !== 'true') fail('frontend_state', 'The frontend pause override did not persist.');
  };
  const now = services.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const account = () => services.Session.getEffectiveUser().getEmail().trim().toLowerCase();
  function api(url: string, body?: unknown, patch = false, max = MAX_RESPONSE_BYTES): Record<string, any> {
    const token = services.ScriptApp.getOAuthToken(); if (!token) fail('frontend_google_auth', 'Authorize the automation account.');
    const payload = body === undefined ? undefined : JSON.stringify(body);
    if (payload && bytes(payload) > max) fail('frontend_capacity', 'The bounded Google request is too large.');
    let response: ReturnType<NativeFrontendServices['UrlFetchApp']['fetch']>;
    try { response = services.UrlFetchApp.fetch(url, { method: patch ? 'patch' : body === undefined ? 'get' : 'post',
      headers: { Authorization: `Bearer ${token}` }, ...(payload === undefined ? {} : { payload, contentType: 'application/json' }),
      muteHttpExceptions: true, followRedirects: false, validateHttpsCertificates: true }); }
    catch { return fail('frontend_google_transport', 'A Google request was ambiguous; retained frontend work needs review.'); }
    if (response.getResponseCode() !== 200) fail('frontend_google_response', `Google frontend operation failed (HTTP ${response.getResponseCode()}). Retained work needs review.`);
    const text = response.getContentText(); if (bytes(text) > max) fail('frontend_capacity', 'The Google frontend response exceeds its bound.');
    try { return record(JSON.parse(text)); } catch { return fail('frontend_google_response', 'Google returned invalid frontend metadata.'); }
  }
  const driveUrl = (fileId: string) => `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(fileId)}`;
  const sheetsUrl = (fileId: string) => `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(fileId)}`;
  const email = (value: unknown): string => {
    if (typeof value !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) fail('frontend_configuration', 'A configured editor identity is invalid.');
    return value.trim().toLowerCase();
  };
  const fileId = (value: unknown): string => { if (typeof value !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(value)) fail('frontend_configuration', 'A configured resource identity is invalid.'); return value; };
  function inspectFile(file: string, owner: string, editors: readonly string[] = [], managedSharing = false): Record<string, any> {
    const metadata = api(`${driveUrl(file)}?fields=${encodeURIComponent('id,name,mimeType,size,version,trashed,driveId,owners(emailAddress),permissions(type,role,emailAddress,deleted)')}`);
    if (metadata.id !== file || metadata.trashed || metadata.driveId || metadata.owners?.length !== 1 || email(metadata.owners[0].emailAddress) !== owner
      || !managedSharing && (!Array.isArray(metadata.permissions) || metadata.permissions.length !== new Set([owner, ...editors]).size
      || metadata.permissions.some((p: any) => p.deleted || p.type !== 'user' || ![owner, ...editors].includes(email(p.emailAddress))
        || p.role !== (email(p.emailAddress) === owner ? 'owner' : 'writer')))) fail('frontend_isolation', 'Frontend ownership and exact private sharing could not be verified.');
    return metadata;
  }
  function configuration() {
    const rawHost = properties.getProperty(HOST_PROPERTIES.config);
    if (original && (original.project !== services.ScriptApp.getScriptId?.() || !original.project || rawHost
      || new Set([original.backendId,original.main.id,original.excusals.id,original.configFileId].map(fileId)).size !== 4))
      fail('frontend_isolation','Use the dedicated original-file project and its distinct workbook bindings.');
    if (!original && !rawHost) return undefined;
    const host = original ? { environment:'production' as const, mode:'native-only' as const,
      expectedAutomationEmail:email(original.owner), workerOrigin:'https://shamrock.det225.workers.dev',
      generation:original.generation, keyId:original.keyId } : parseStagingHostConfig(JSON.parse(rawHost!));
    if (account() !== host.expectedAutomationEmail) fail('frontend_identity', 'Run frontend publication under the automation account.');
    let raw = original ? null : properties.getProperty(FRONTEND_PROPERTIES.config);
    if (!raw) {
      const configFile = original?.configFileId ?? properties.getProperty(CONFIG_FILE_ID_PROPERTY); if (!configFile) return undefined;
      const info = inspectFile(fileId(configFile), host.expectedAutomationEmail);
      if (info.mimeType !== 'application/json' || Number(info.size) > 65536) fail('frontend_configuration', 'Use the reviewed private configuration file.');
      const map = api(`${driveUrl(configFile)}?alt=media`, undefined, false, 65536);
      raw = original ? JSON.stringify(map) : map[FRONTEND_PROPERTIES.config]; if (raw === undefined) return undefined;
    }
    if (typeof raw !== 'string' || bytes(raw) > 16000) fail('frontend_configuration', 'Frontend configuration is invalid or too large.');
    const f = record(JSON.parse(raw)) as NativeFrontendConfig;
    if (f.version !== 1 || f.environment !== host.environment || f.generation !== host.generation || typeof f.enabled !== 'boolean'
      || !(original ? f.resourceReview === 'ORIGINAL_FRONTEND_REVIEWED_FOR_PRODUCTION' : ['EXISTING_FICTIONAL_FRONTEND_REVIEWED_FOR_STAGING', 'EXISTING_REAL_DATA_FRONTEND_REVIEWED_FOR_STAGING'].includes(f.resourceReview)) || !id(f.workerId) || !id(f.principalId)
      || !f.main || !f.main.sheets || typeof f.main.expectedTitle !== 'string' || f.main.expectedTitle.length > 200 || (original ? f.main.spreadsheetId !== original.main.id || f.main.expectedTitle !== original.main.title : !/staging/i.test(f.main.expectedTitle))
      || !f.access || email(f.access.ownerEmail) !== host.expectedAutomationEmail
      || email(f.access.automationEmail) !== host.expectedAutomationEmail || !Array.isArray(f.allowedFileEditors)
      || f.allowedFileEditors.length > 50 || !Array.isArray(f.seeds) || f.seeds.length > 30) fail('frontend_configuration', 'Frontend bindings must match the reviewed isolated host.');
    fileId(f.stateFileId); fileId(f.main.spreadsheetId);
    if (original && (!f.supplemental?.enabled || f.closedPublication || f.stateFileId === original.configFileId))
      fail('frontend_configuration','Bind the original dashboard and both squadron queues.');
    const transportBooks = host.environment === 'production' ? [original!.backendId, original!.configFileId] : stagingTransportSpreadsheetIds(host);
    if (f.stateFileId === f.main.spreadsheetId || transportBooks.includes(f.main.spreadsheetId)
      || f.stateFileId === properties.getProperty(CONFIG_FILE_ID_PROPERTY)) fail('frontend_configuration', 'Frontend state, user sheets and existing transport resources must stay separate.');
    if (new Set(f.allowedFileEditors.map(email)).size !== f.allowedFileEditors.length || f.allowedFileEditors.includes(host.expectedAutomationEmail)) fail('frontend_configuration', 'Frontend sharing must list distinct non-owner editors.');
    if (Object.keys(f.main.sheets).sort().join(',') !== KINDS.slice().sort().join(',') || new Set(KINDS.map(k => f.main.sheets[k]?.sheetId)).size !== 3) fail('frontend_configuration', 'Bind all three distinct frontend Tables.');
    for (const kind of KINDS) if (!natural(f.main.sheets[kind].sheetId) || typeof f.main.sheets[kind].tableId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(f.main.sheets[kind].tableId)) fail('frontend_configuration', 'A frontend Table binding is invalid.');
    if (f.supplemental !== undefined && typeof f.supplemental?.enabled !== 'boolean') fail('frontend_configuration', 'Supplemental publication requires an explicit gate.');
    if (f.supplemental?.enabled) {
      const { dashboard: d, excusals: e } = f.supplemental;
      if (d?.reviewedRetainedHistory !== undefined) parseReviewedRetainedHistory(d.reviewedRetainedHistory);
      if (!d || !natural(d.sheetId) || !natural(d.dataSheetId) || new Set([d.sheetId, d.dataSheetId, ...KINDS.map(k => f.main.sheets[k].sheetId)]).size !== 5
        || !Array.isArray(d.chartIds) || d.chartIds.length !== 4 || new Set(d.chartIds).size !== 4 || d.chartIds.some(v => !natural(v))
        || !Array.isArray(d.actions) || d.actions.length > 6 || !e || typeof e.expectedTitle !== 'string' || e.expectedTitle.length > 200 || (original ? e.spreadsheetId !== original.excusals.id || e.expectedTitle !== original.excusals.title : !/staging/i.test(e.expectedTitle))
        || !e.access || email(e.access.ownerEmail) !== host.expectedAutomationEmail || email(e.access.automationEmail) !== host.expectedAutomationEmail
        || !Array.isArray(e.allowedFileEditors) || e.allowedFileEditors.length > 50 || new Set(e.allowedFileEditors.map(email)).size !== e.allowedFileEditors.length
        || e.allowedFileEditors.includes(host.expectedAutomationEmail) || !Array.isArray(e.seeds) || e.seeds.length > 30
        || Object.keys(e.sheets ?? {}).sort().join(',') !== 'blue,gold') fail('frontend_configuration', 'Full visible-sheet publication bindings are incomplete.');
      fileId(e.spreadsheetId);
      if ([f.main.spreadsheetId, f.stateFileId, ...transportBooks, properties.getProperty(CONFIG_FILE_ID_PROPERTY)].includes(e.spreadsheetId)
        || new Set(QUEUES.map(queue => e.sheets[queue]?.sheetId)).size !== 2 || new Set(QUEUES.map(queue => e.sheets[queue]?.squadronId)).size !== 2) fail('frontend_configuration', 'Excusals must bind its own reviewed workbook and distinct squadron queues.');
      for (const queue of QUEUES) if (!natural(e.sheets[queue].sheetId) || !id(e.sheets[queue].squadronId)
        || typeof e.sheets[queue].tableId !== 'string' || !/^[A-Za-z0-9_-]{1,200}$/.test(e.sheets[queue].tableId)) fail('frontend_configuration', 'A squadron Table binding is invalid.');
    }
    return { frontend: clone(f), host };
  }
  function verifyClosedWindow(window: ClosedPublicationWindow, loaded: NonNullable<ReturnType<typeof configuration>>) {
    assertClosedPublicationWindow(window, now());
    const { frontend: config, host } = loaded, owner = host.expectedAutomationEmail;
    if (host.mode !== 'native-only' || config.enabled || !config.supplemental?.enabled || config.allowedFileEditors.length
      || config.supplemental.excusals.allowedFileEditors.length || account() !== owner || properties.getProperty(PERMISSION_FENCE_PROPERTY) !== 'pending'
      || properties.getProperty(HOST_PROPERTIES.enabled) === 'true' || properties.getProperty(INPUT_REORDER_PROPERTY) !== null
      || properties.getProperty('SHAMROCK_V3_INPUT_PAUSED') !== 'true' || properties.getProperty('SHAMROCK_V3_FORM_INTAKE_PAUSED') !== 'true'
      || properties.getProperty(FRONTEND_PROPERTIES.config) !== null) fail('closed_publication', 'The private input and access fences must already be closed.');
    const privateJson = (id: string) => {
      const file = inspectFile(fileId(id), owner);
      if (file.mimeType !== 'application/json' || Number(file.size) > MAX_RESPONSE_BYTES) fail('closed_publication', 'A bound private JSON checkpoint is required.');
      return api(`${driveUrl(id)}?alt=media`);
    };
    const root = privateJson(fileId(properties.getProperty(CONFIG_FILE_ID_PROPERTY)));
    if (!equal(JSON.parse(root[FRONTEND_PROPERTIES.config]), config) || !equal(config.closedPublication, window)
      || !equal(JSON.parse(root[HOST_PROPERTIES.config]), JSON.parse(properties.getProperty(HOST_PROPERTIES.config)!)))
      fail('closed_publication', 'The owner-private maintenance binding changed.');
    const readBinding = (key: string) => {
      if (properties.getProperty(key) !== null) fail('closed_publication', 'The owner-private root must supply every maintenance binding.');
      return privateJson(fileId(JSON.parse(root[key]).configFileId));
    };
    const input = readBinding('SHAMROCK_V3_INPUT_CONFIG'), forms = readBinding('SHAMROCK_V3_FORMS_CONFIG'), permissions = readBinding('SHAMROCK_V3_PERMISSION_CONFIG');
    if ([input, forms, permissions].some(c => c.enabled !== false || c.environment !== 'staging' || c.generation !== config.generation)
      || forms.intakeEnabled !== false) fail('closed_publication', 'Ordinary publishers, intake and permission changes must be disabled.');
    for (const id of [input.journalFileId, forms.intakeFileId]) {
      const journal = privateJson(fileId(id));
      if (journal.environment !== 'staging' || journal.generation !== config.generation
        || !journal.entries || Object.keys(journal.entries).length || Object.keys(journal.held ?? {}).length)
        fail('closed_publication', 'Reconcile the spreadsheet and Form intake journals before closed publication.');
    }
    assertClosedPublicationBook({ spreadsheetId: config.main.spreadsheetId, expectedTitle: config.main.expectedTitle, access: config.access, owner, read: api });
    const book = config.supplemental.excusals;
    assertClosedPublicationBook({ spreadsheetId: book.spreadsheetId, expectedTitle: book.expectedTitle, access: book.access, owner, read: api });
  }
  function refresh(inputOperation?: (session: NativeFrontendInputSession) => unknown, allowPausedInput = false, permissionRepair = false, window?: ClosedPublicationWindow) {
    if (original && (window || permissionRepair && !original.permissionConfigId)) fail('frontend_configuration','The original workbooks use their reviewed access policy.');
    const loaded = configuration();
    if (!inputOperation && properties.getProperty(INPUT_REORDER_PROPERTY) !== null) return { status: 'maintenance-paused' as const };
    // Only explicit input setup/control may inspect a disabled publisher. Ordinary
    // refresh and edit delivery retain both independent publication gates.
    if (!loaded || !loaded.frontend.enabled && !(inputOperation && allowPausedInput) && !window) return { status: 'disabled' as const };
    const { frontend: config, host } = loaded;
    const supplemental = config.supplemental?.enabled ? config.supplemental : undefined;
    const signer = createGoogleSigner(services.Utilities, properties.getProperty(HOST_PROPERTIES.secret) ?? '');
    if (config.resumeRequest && !window) {
      consumeFrontendResume({ request: config.resumeRequest, properties, lock: services.LockService.getScriptLock(), readStateSha256() {
        const info = inspectFile(config.stateFileId, host.expectedAutomationEmail);
        if (info.mimeType !== 'application/json' || Number(info.size) > MAX_STATE_BYTES) fail('frontend_state', 'A private bounded checkpoint is required for resume.');
        const state = api(`${driveUrl(config.stateFileId)}?alt=media`, undefined, false, MAX_STATE_BYTES);
        validState(state as FrontendPublicationState, config.generation, config.environment);
        return signer.sha256(canonical(state));
      } });
    }
    if (properties.getProperty(FRONTEND_PROPERTIES.pause) === 'true' && !allowPausedInput && !window) return { status: 'disabled' as const };
    if (!inputOperation && !window && services.scheduled) {
      const available=services.scheduled.availability(config.principalId);
      if (!available.acceptingCommands) return {status:'disabled' as const};
      if (!services.scheduled.reconcile && !properties.getProperty(FRONTEND_PROPERTIES.claim) && !available.frontendPending && !available.frontendLeased) return {status:'idle' as const};
    }
    const permissionContext=createPermissionContext(services,original), permissionConfiguration=permissionContext.load();
    if(!permissionRepair && !window)assertPermissionFenceClear(properties);
    const appliedPermissions=permissionRepair || window?undefined:permissionContext.applied();
    if(appliedPermissions){config.access=permissionPolicyAccess(config.access,appliedPermissions,permissionConfiguration?.config.webOnlyEditors);if(supplemental)supplemental.excusals.access=permissionPolicyAccess(supplemental.excusals.access,appliedPermissions,permissionConfiguration?.config.webOnlyEditors);}
    const nativePermissionApi=createNativePermissionApi(services,()=>fail('frontend_permissions','A permission repair session is required.'));
    function inspectFrontendBook(bookId:string,editors:string[],kind:'main'|'excusals'){
      if (original) return inspectOriginalWorkbook(kind === 'main' ? original.main : original.excusals, api, signer.sha256, kind === 'main' ? config.inheritedMainEditors : undefined);
      const managed=permissionRepair||!!appliedPermissions,metadata=inspectFile(bookId,host.expectedAutomationEmail,editors,managed);
      if(appliedPermissions&&permissionConfiguration){
        const book={spreadsheetId:bookId,kind,fixedReaders:kind==='main'?permissionConfiguration.config.mainReaders:permissionConfiguration.config.excusalReaders,fixedAccess:kind==='main'?config.access:supplemental!.excusals.access};
        const expected=desiredPermissionMemberships(book,appliedPermissions.policy),actual=nativePermissionApi.readPermissions(bookId).filter(p=>p.role!=='owner');
        if(actual.length!==expected.size||actual.some(p=>p.deleted||p.type!=='user'||expected.get((p.emailAddress??'').toLowerCase())!==p.role))fail('frontend_permissions','Current named permission membership has not been applied.');
      }
      return metadata;
    }
    let publishedBaselines: FrontendPublicationState['baselines'] | undefined;
    let pendingAttendancePlan: FrontendPublicationPlan | undefined;
    let publishedSupplemental: FrontendSupplementalState | undefined;
    let pendingCatalog: CatalogLegendPlan | undefined, catalogCache: CatalogLegendRead | undefined;
    let metadataCache: Record<string, any> | undefined, cellsCache: Record<string, any> | undefined;
    let excusalMetadataCache: Record<string, any> | undefined, excusalCellsCache: Record<string, any> | undefined, dashboardCache: DashboardPublicationRead | undefined;
    const invalidateReads = () => { metadataCache = undefined; cellsCache = undefined; excusalMetadataCache = undefined; excusalCellsCache = undefined; dashboardCache = undefined; catalogCache = undefined; };
    const readMetadata = () => metadataCache ??= api(`${sheetsUrl(config.main.spreadsheetId)}?fields=${encodeURIComponent('spreadsheetId,sheets(properties,tables,protectedRanges,merges,charts,filterViews)')}`);
    const readExcusalMetadata = () => excusalMetadataCache ??= api(`${sheetsUrl(supplemental!.excusals.spreadsheetId)}?fields=${encodeURIComponent('spreadsheetId,sheets(properties,tables,protectedRanges)')}`);
    const column = (index: number) => { let result = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) result = String.fromCharCode(65 + (n - 1) % 26) + result; return result; };
    const quoted = (title: string) => `'${title.replace(/'/g, "''")}'`;
    function readTable(kind: Kind, freshInput = false, includeNotes = false): FrontendTableRead {
      const metadata = readMetadata(), binding = config.main.sheets[kind];
      const sheet = metadata.sheets?.find((s: any) => s.properties?.sheetId === binding.sheetId);
      const table = sheet?.tables?.find((t: any) => t.tableId === binding.tableId);
      if (!sheet || sheet.tables.length !== 1 || !table || table.range.startRowIndex !== 1 || (table.range.startColumnIndex ?? 0) !== 0
        || !natural(table.range.endRowIndex) || table.range.endRowIndex > 502 || !natural(table.range.endColumnIndex) || table.range.endColumnIndex > 160) fail('frontend_table', 'A configured native frontend Table is missing or exceeds its bound.');
      let data = cellsCache;
      if (!data || freshInput) {
        const ranges = (freshInput ? [kind] : KINDS).map(k => {
          const bound = config.main.sheets[k], s = metadata.sheets?.find((entry: any) => entry.properties?.sheetId === bound.sheetId);
          const t = s?.tables?.find((entry: any) => entry.tableId === bound.tableId);
          if (!t || !natural(t.range.endRowIndex) || t.range.endRowIndex > 502 || !natural(t.range.endColumnIndex) || t.range.endColumnIndex > 160) fail('frontend_table', 'A configured frontend Table exceeds its bound.');
          return `${quoted(s.properties.title)}!A1:${column(t.range.endColumnIndex - 1)}${t.range.endRowIndex}`;
        });
        data = api(`${sheetsUrl(config.main.spreadsheetId)}?${ranges.map(a1 => `ranges=${encodeURIComponent(a1)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent(`sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue,chipRuns${includeNotes ? ',note' : ''})),rowMetadata(hiddenByUser),columnMetadata(hiddenByUser)))`)}`);
        if (!freshInput) cellsCache = data;
      }
      const source = data.sheets?.find((s: any) => s.properties?.sheetId === binding.sheetId)?.data?.[0];
      if (!source || (source.startRow ?? 0) !== 0 || (source.startColumn ?? 0) !== 0) fail('frontend_table', 'Frontend cell read-back has invalid bounds.');
      const width = table.range.endColumnIndex;
      const row = (r: number) => Array.from({ length: width }, (_, c) => source.rowData?.[r]?.values?.[c] ?? {});
      const headers = row(0).map((c: any) => c.userEnteredValue?.stringValue ?? ''), labels = row(1).map((c: any) => c.userEnteredValue?.stringValue ?? '');
      return { sheetId: binding.sheetId, tableId: binding.tableId, gridRowCount: sheet.properties.gridProperties.rowCount,
        gridColumnCount: sheet.properties.gridProperties.columnCount, headers, labels, filterViews: sheet.filterViews ?? [], rows: Array.from({ length: table.range.endRowIndex - 2 }, (_, r) => row(r + 2)),
        range: { ...table.range, startColumnIndex: 0 }, hiddenColumns: Array.from({ length: width }, (_, c) => c).filter(c => source.columnMetadata?.[c]?.hiddenByUser === true), machineRowHidden: source.rowMetadata?.[0]?.hiddenByUser === true };
    }
    function readExcusal(queue: SquadronQueue, freshInput = false, includeNotes = false): FrontendTableRead {
      includeNotes ||= Boolean(retireExcusalEditEvents);
      const book = supplemental!.excusals, metadata = readExcusalMetadata(), binding = book.sheets[queue];
      const sheet = metadata.sheets?.find((s: any) => s.properties?.sheetId === binding.sheetId);
      const table = sheet?.tables?.find((t: any) => t.tableId === binding.tableId);
      if (!sheet || sheet.tables.length !== 1 || !table || table.range.startRowIndex !== 1 || (table.range.startColumnIndex ?? 0) !== 0
        || !natural(table.range.endRowIndex) || table.range.endRowIndex > 502 || !natural(table.range.endColumnIndex) || table.range.endColumnIndex > 160) fail('frontend_table', 'A squadron queue Table is missing or exceeds its bound.');
      let data = excusalCellsCache;
      if (!data || freshInput) {
        const ranges = (freshInput ? [queue] : QUEUES).map(q => {
          const b = book.sheets[q], s = metadata.sheets?.find((entry: any) => entry.properties?.sheetId === b.sheetId), t = s?.tables?.find((entry: any) => entry.tableId === b.tableId);
          if (!t || !natural(t.range.endRowIndex) || t.range.endRowIndex > 502 || !natural(t.range.endColumnIndex) || t.range.endColumnIndex > 160) fail('frontend_table', 'A squadron queue read exceeds its bound.');
          return `${quoted(s.properties.title)}!A1:${column(t.range.endColumnIndex - 1)}${t.range.endRowIndex}`;
        });
        data = api(`${sheetsUrl(book.spreadsheetId)}?${ranges.map(a1 => `ranges=${encodeURIComponent(a1)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent(`sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue,chipRuns${includeNotes ? ',note' : ''})),rowMetadata(hiddenByUser),columnMetadata(hiddenByUser)))`)}`);
        if (!freshInput) excusalCellsCache = data;
      }
      const source = data.sheets?.find((s: any) => s.properties?.sheetId === binding.sheetId)?.data?.[0];
      if (!source || (source.startRow ?? 0) !== 0 || (source.startColumn ?? 0) !== 0) fail('frontend_table', 'Squadron queue read-back bounds are invalid.');
      const width = table.range.endColumnIndex, row = (r: number) => Array.from({ length: width }, (_, c) => source.rowData?.[r]?.values?.[c] ?? {});
      return { sheetId: binding.sheetId, tableId: binding.tableId, gridRowCount: sheet.properties.gridProperties.rowCount, gridColumnCount: sheet.properties.gridProperties.columnCount,
        headers: row(0).map((c: any) => c.userEnteredValue?.stringValue ?? ''), labels: row(1).map((c: any) => c.userEnteredValue?.stringValue ?? ''),
        rows: Array.from({ length: table.range.endRowIndex - 2 }, (_, r) => row(r + 2)), range: { ...table.range, startColumnIndex: 0 },
        hiddenColumns: Array.from({ length: width }, (_, c) => c).filter(c => source.columnMetadata?.[c]?.hiddenByUser === true), machineRowHidden: source.rowMetadata?.[0]?.hiddenByUser === true };
    }
    function readDashboard(): DashboardPublicationRead {
      if (dashboardCache) return dashboardCache;
      const bound = supplemental!.dashboard, metadata = readMetadata();
      const canvas = metadata.sheets?.find((s: any) => s.properties?.sheetId === bound.sheetId), data = metadata.sheets?.find((s: any) => s.properties?.sheetId === bound.dataSheetId);
      if (!canvas || !data || canvas.tables?.length || data.tables?.length || canvas.properties.gridProperties.columnCount !== 12
        || canvas.properties.gridProperties.rowCount > 602 || data.properties.gridProperties.rowCount > 1002 || data.properties.gridProperties.columnCount > 16) fail('frontend_dashboard', 'Dashboard managed bounds differ from the reviewed canvas.');
      const cells = readFrontendDashboardValues({
        canvas: { sheetId: bound.sheetId, title: canvas.properties.title, ...canvas.properties.gridProperties },
        data: { sheetId: bound.dataSheetId, title: data.properties.title, ...data.properties.gridProperties },
      }, ranges => api(`${sheetsUrl(config.main.spreadsheetId)}?${ranges.map(r => `ranges=${encodeURIComponent(r)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent('sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue))))')}`));
      const grid = (s: any) => ({ rowCount: s.properties.gridProperties.rowCount, columnCount: s.properties.gridProperties.columnCount });
      const ranges = (value: any): any => {
        if (Array.isArray(value)) return value.map(ranges);
        if (!value || typeof value !== 'object') return value;
        const result = Object.fromEntries(Object.entries(value).map(([key, child]) => [key, ranges(child)]));
        return natural(result.sheetId) && natural(result.endRowIndex) && natural(result.endColumnIndex)
          ? { ...result, startRowIndex: result.startRowIndex ?? 0, startColumnIndex: result.startColumnIndex ?? 0 } : result;
      };
      dashboardCache = { sheetId: bound.sheetId, dataSheetId: bound.dataSheetId, ...cells,
        canvasGrid: grid(canvas), dataGrid: grid(data), dataHidden: data.properties.hidden === true, merges: ranges(canvas.merges ?? []), charts: ranges(canvas.charts ?? []) };
      return dashboardCache;
    }
    function readNativeSeeds(bookId: string, metadata: Record<string, any>, seeds: NativeFrontendConfig['seeds']): FrontendValidationSeed[] {
      const located = seeds.map(seed => {
        const sheet = metadata.sheets.find((s: any) => s.properties.sheetId === seed.sheetId);
        if (!sheet || !natural(seed.rowIndex) || seed.rowIndex < 2 || !natural(seed.columnIndex)) fail('frontend_seed', 'The native validation seed binding is invalid.');
        return { seed, sheet, a1: `${quoted(sheet.properties.title)}!${column(seed.columnIndex)}${seed.rowIndex + 1}` };
      });
      if (!located.length) return [];
      const data = api(`${sheetsUrl(bookId)}?${located.map(item => `ranges=${encodeURIComponent(item.a1)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent('sheets(properties(sheetId),data(startRow,startColumn,rowData(values(dataValidation))))')}`);
      return located.map(({ seed, sheet }) => {
        const block = data.sheets?.find((s: any) => s.properties.sheetId === seed.sheetId)?.data?.find((b: any) => (b.startRow ?? 0) === seed.rowIndex && (b.startColumn ?? 0) === seed.columnIndex);
        return { ...seed, hidden: sheet.properties.hidden === true, protected: true, observedRule: block?.rowData?.[0]?.values?.[0]?.dataValidation };
      });
    }
    function readNativeCatalog(): CatalogLegendRead {
      return catalogCache ??= readCatalogLegend({ seeds: config.seeds, metadata: readMetadata(), tables: KINDS.map(kind=>readTable(kind)),
        businessSheetIds: [...KINDS.map(k => config.main.sheets[k].sheetId), ...(supplemental ? [supplemental.dashboard.sheetId, supplemental.dashboard.dataSheetId] : [])],
        readCells(bindings) {
          const ranges = bindings.map(({ title, range: r }) => `${quoted(title)}!${column(r.startColumnIndex)}${r.startRowIndex + 1}:${column(r.endColumnIndex - 1)}${r.endRowIndex}`);
          return api(`${sheetsUrl(config.main.spreadsheetId)}?${ranges.map(a1 => `ranges=${encodeURIComponent(a1)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent('sheets(properties(sheetId),data(startRow,startColumn,rowData(values(userEnteredValue,chipRuns))))')}`, undefined, false, MAX_GOOGLE_BYTES);
        } });
    }
    function verifyNativeValidation(plan: FrontendPublicationPlan, bookId: string, metadata: Record<string, any>, sheetIds: number[]): boolean {
      const observations = readFrontendValidationRanges(plan.validationExpectations, {
        sheetTitle(sheetId) {
          if (!sheetIds.includes(sheetId)) fail('frontend_validation', 'Validation read-back targets an unbound sheet.');
          return metadata.sheets?.find((sheet: any) => sheet.properties?.sheetId === sheetId)?.properties.title;
        },
        read(ranges) { return api(`${sheetsUrl(bookId)}?${ranges.map(a1 => `ranges=${encodeURIComponent(a1)}`).join('&')}&includeGridData=true&fields=${encodeURIComponent('sheets(properties(sheetId),data(startRow,startColumn,rowData(values(dataValidation))))')}`, undefined, false, MAX_GOOGLE_BYTES); },
      });
      return verifyFrontendValidationReadback(plan, observations);
    }
    function protectionInput(closed: boolean): FrontendProtectionInput {
      const metadata = readMetadata();
      const access = closed ? { ...config.access, supportEditors: [], permissionManagers: [], directoryEditors: [], leadershipEditors: [], attendanceEditors: [], squadronCommanders: [] } : config.access;
      // A closed sheet has no editable holes, so cell reads cannot add assurance.
      // Verify its complete native guard from metadata alone on every fence check.
      if (closed) return { access, metadata, surfaces: metadata.sheets.map((s: any) => ({ kind: 'readonly', sheetId: s.properties.sheetId,
        headers: [], dataEndRow: 2, gridRowCount: s.properties.gridProperties.rowCount, gridColumnCount: s.properties.gridProperties.columnCount })) };
      const tables = Object.fromEntries(KINDS.map(kind => [kind, readTable(kind)])) as Record<Kind, FrontendTableRead>;
      return { access, metadata, surfaces: metadata.sheets.map((s: any) => {
        const kind = KINDS.find(k => config.main.sheets[k].sheetId === s.properties.sheetId), grid = s.properties.gridProperties;
        if (!kind) return { kind: 'readonly', sheetId: s.properties.sheetId, headers: [], dataEndRow: 2, gridRowCount: grid.rowCount, gridColumnCount: grid.columnCount };
        const t = tables[kind]; return { kind, sheetId: s.properties.sheetId, headers: t.headers, dataEndRow: t.range.endRowIndex,
          gridRowCount: grid.rowCount, gridColumnCount: grid.columnCount,
          ...(!closed ? { readonlyCells: frontendRowLocks(kind, t, publishedBaselines?.[kind] ?? fail('frontend_state', 'Load the published field policy before restoring edits.')) } : {}),
          ...(kind === 'attendance' ? { eventColumns: t.headers.filter(h => h.startsWith('event:')
            && !publishedBaselines?.attendance.retiredEventColumns?.some(c => c.header === h)).map(h => ({ header: h, eventId: h.slice(6) })) } : {}) };
      }) };
    }
    function excusalProtectionInput(closed: boolean): FrontendProtectionInput {
      const book = supplemental!.excusals, metadata = readExcusalMetadata();
      const access = closed ? { ...book.access, supportEditors: [], permissionManagers: [], directoryEditors: [], leadershipEditors: [], attendanceEditors: [], squadronCommanders: [] } : book.access;
      if (closed) return { access, metadata, surfaces: metadata.sheets.map((s: any) => ({ kind: 'readonly', sheetId: s.properties.sheetId,
        headers: [], dataEndRow: 2, gridRowCount: s.properties.gridProperties.rowCount, gridColumnCount: s.properties.gridProperties.columnCount })) };
      return { access, metadata, surfaces: metadata.sheets.map((s: any) => {
        const queue = QUEUES.find(q => book.sheets[q].sheetId === s.properties.sheetId), grid = s.properties.gridProperties;
        if (!queue) return { kind: 'readonly', sheetId: s.properties.sheetId, headers: [], dataEndRow: 2, gridRowCount: grid.rowCount, gridColumnCount: grid.columnCount };
        const table = readExcusal(queue);
        return { kind: 'excusal', sheetId: s.properties.sheetId, headers: table.headers, dataEndRow: table.range.endRowIndex,
          gridRowCount: grid.rowCount, gridColumnCount: grid.columnCount, squadronId: book.sheets[queue].squadronId,
          ...(!closed ? { readonlyCells: frontendRowLocks('excusal', table, publishedSupplemental?.baselines[queue] ?? fail('frontend_state', 'Load the squadron queue baseline before restoring decisions.')) } : {}) };
      }) };
    }
    const applyRequests = (requests: Record<string, unknown>[], bookId = config.main.spreadsheetId) => {
      if (requests.length > MAX_BATCH_REQUESTS) fail('frontend_capacity', 'Frontend batch exceeds its request bound.');
      try { api(`${sheetsUrl(bookId)}:batchUpdate`, { requests }, false, MAX_GOOGLE_BYTES); }
      finally { invalidateReads(); }
    };
    const writeContent = (requests: Record<string, unknown>[], excusals = false) => {
      const bookId = excusals ? supplemental!.excusals.spreadsheetId : config.main.spreadsheetId;
      const bindings = excusals ? QUEUES.map(q => supplemental!.excusals.sheets[q]) : KINDS.map(kind => config.main.sheets[kind]);
      const seeds = excusals ? supplemental!.excusals.seeds : config.seeds;
      const sheetIds = new Set(bindings.map(b => b.sheetId));
      const tableIds = new Set(bindings.map(b => b.tableId));
      const boundedRange = (range: any) => range && sheetIds.has(range.sheetId) && natural(range.startRowIndex ?? 0)
        && natural(range.endRowIndex) && range.endRowIndex <= 502 && range.endRowIndex > (range.startRowIndex ?? 0)
        && natural(range.startColumnIndex ?? 0) && natural(range.endColumnIndex) && range.endColumnIndex <= 160
        && range.endColumnIndex > (range.startColumnIndex ?? 0);
      for (const request of requests) {
        const entries = Object.entries(request); if (entries.length !== 1) fail('frontend_request', 'A retained frontend request is invalid.');
        const [operation, raw] = entries[0], body = record(raw);
        if (!excusals && pendingCatalog?.requests.some(r => equal(r, request))) {
          assertCatalogLegendPlan(pendingCatalog);
          const actual = readNativeCatalog();
          if (!catalogLegendMatches(pendingCatalog, actual, 'before') && !catalogLegendMatches(pendingCatalog, actual, 'after')) fail('frontend_request', 'Retained catalog writes do not match the protected native source.');
          continue;
        }
        const dashboard = !excusals ? supplemental?.dashboard : undefined;
        const dashboardSheet = body.range?.sheetId ?? body.properties?.sheetId;
        if (dashboard && (operation === 'updateChartSpec' || [dashboard.sheetId, dashboard.dataSheetId].includes(dashboardSheet))) {
          const isData = dashboardSheet === dashboard.dataSheetId, maxRows = isData ? 1002 : 602, maxColumns = isData ? 16 : 12;
          const inRange = (r: any) => r && [dashboard.sheetId, dashboard.dataSheetId].includes(r.sheetId) && natural(r.startRowIndex ?? 0)
            && natural(r.endRowIndex) && r.endRowIndex > (r.startRowIndex ?? 0) && r.endRowIndex <= maxRows
            && natural(r.startColumnIndex ?? 0) && natural(r.endColumnIndex) && r.endColumnIndex > (r.startColumnIndex ?? 0) && r.endColumnIndex <= maxColumns;
          if (operation === 'updateCells') {
            if (!inRange(body.range) || body.fields !== 'userEnteredValue' || !Array.isArray(body.rows)
              || body.rows.length !== body.range.endRowIndex - (body.range.startRowIndex ?? 0)
              || body.rows.some((row: any) => !Array.isArray(row.values) || row.values.length !== body.range.endColumnIndex - (body.range.startColumnIndex ?? 0)
                || row.values.some((cell: any) => cell.userEnteredValue?.formulaValue
                  && !dashboard.actions.some(a => cell.userEnteredValue.formulaValue === `=HYPERLINK("${a.url}","Open →")`)))) fail('frontend_request', 'Dashboard cell write is outside its approved bounds or links.');
          } else if (operation === 'updateChartSpec') {
            if (!dashboard.chartIds.includes(body.chartId) || !body.spec?.basicChart) fail('frontend_request', 'An unbound Dashboard chart update was retained.');
            const chart = body.spec.basicChart;
            const sources = [...(chart.domains ?? []).map((d: any) => d.domain), ...(chart.series ?? []).map((s: any) => s.series)];
            if (!sources.length || sources.some((s: any) => !Array.isArray(s?.sourceRange?.sources) || s.sourceRange.sources.some((r: any) => r.sheetId !== dashboard.dataSheetId || !natural(r.startRowIndex ?? 0) || !natural(r.endRowIndex) || r.endRowIndex > 1002 || !natural(r.startColumnIndex ?? 0) || !natural(r.endColumnIndex) || r.endColumnIndex > 16))) fail('frontend_request', 'Dashboard charts must use the bound hidden source sheet.');
          } else if (operation === 'mergeCells' || operation === 'unmergeCells') {
            if (isData || !inRange(body.range) || body.range.startRowIndex < 47 || (operation === 'mergeCells' && body.mergeType !== 'MERGE_ALL')) fail('frontend_request', 'Dashboard merge is outside the owned footer.');
          } else if (operation === 'repeatCell') {
            if (!inRange(body.range) || !['userEnteredFormat.textFormat.fontFamily,userEnteredFormat.textFormat.fontSize,userEnteredFormat.wrapStrategy,userEnteredFormat.verticalAlignment', 'userEnteredFormat.textFormat.bold', 'userEnteredFormat.numberFormat'].includes(body.fields)) fail('frontend_request', 'Dashboard formatting exceeds the approved field masks.');
          } else if (operation === 'updateDimensionProperties') {
            if (isData || body.range.dimension !== 'ROWS' || !natural(body.range.startIndex) || body.range.startIndex < 51 || !natural(body.range.endIndex) || body.range.endIndex > 602 || body.fields !== 'pixelSize' || body.properties?.pixelSize !== 30) fail('frontend_request', 'Dashboard birthday layout exceeds its bounds.');
          } else if (operation === 'updateSheetProperties') {
            if (body.fields === 'hidden') { if (!isData || body.properties.hidden !== true) fail('frontend_request', 'Only the Dashboard data sheet may be hidden.'); }
            else if (body.fields !== 'gridProperties.rowCount,gridProperties.columnCount' || !natural(body.properties.gridProperties?.rowCount) || body.properties.gridProperties.rowCount > maxRows || body.properties.gridProperties.columnCount !== maxColumns) fail('frontend_request', 'Dashboard grid update exceeds its approved bounds.');
          } else fail('frontend_request', 'Unsupported operation on the Dashboard.');
          continue;
        }
        if (operation === 'updateCells') {
          if (!boundedRange(body.range) || !['userEnteredValue', 'userEnteredValue,chipRuns'].includes(body.fields)
            || !Array.isArray(body.rows) || body.rows.length !== body.range.endRowIndex - (body.range.startRowIndex ?? 0)
            || body.rows.some((r: any) => !Array.isArray(r.values) || r.values.length !== body.range.endColumnIndex - (body.range.startColumnIndex ?? 0))) fail('frontend_request', 'A retained frontend cell write exceeds its exact target.');
        } else if (!excusals && ['addFilterView', 'updateFilterView'].includes(operation)) {
          const view = body.filter, spec = view?.filterSpecs?.[0], criterion = spec?.filterCriteria?.condition;
          const kinds = KINDS.filter(k => ['directory', 'attendance'].includes(k) && config.main.sheets[k].tableId === view?.tableId);
          if (kinds.length !== 1 || !natural(view.filterViewId) || Object.keys(view).some(k => !['filterViewId', 'title', 'tableId', 'filterSpecs'].includes(k))
            || view.filterSpecs?.length !== 1 || spec.columnIndex !== readTable(kinds[0]).headers.indexOf('flight')
            || Object.keys(spec).sort().join(',') !== 'columnIndex,filterCriteria' || Object.keys(spec.filterCriteria).join(',') !== 'condition'
            || criterion?.type !== 'TEXT_EQ' || criterion.values?.length !== 1 || typeof criterion.values[0].userEnteredValue !== 'string'
            || !criterion.values[0].userEnteredValue.trim() || criterion.values[0].userEnteredValue.length > 80
            || (operation === 'updateFilterView' ? body.fields !== 'filterSpecs' : view.title !== `${criterion.values[0].userEnteredValue} Flight`)) fail('frontend_request', 'Flight filter update exceeds its bound Table and equality criterion.');
        } else if (operation === 'updateTable') {
          if (body.fields !== 'range' || !tableIds.has(body.table?.tableId) || !boundedRange(body.table?.range)) fail('frontend_request', 'A retained frontend Table write is outside the approved bindings.');
        } else if (operation === 'updateSheetProperties') {
          if (body.fields !== 'gridProperties.rowCount,gridProperties.columnCount' || !sheetIds.has(body.properties?.sheetId)
            || !natural(body.properties?.gridProperties?.rowCount) || body.properties.gridProperties.rowCount < 3 || body.properties.gridProperties.rowCount > 10002
            || !natural(body.properties?.gridProperties?.columnCount) || body.properties.gridProperties.columnCount < 1 || body.properties.gridProperties.columnCount > 512) fail('frontend_request', 'A retained frontend grid update is invalid.');
        } else if (excusals && retireExcusalEditEvents && operation === 'moveDimension') {
          const from = body.source, destination = body.destinationIndex;
          if (!from || !sheetIds.has(from.sheetId) || from.dimension !== 'ROWS' || !natural(from.startIndex) ||
            from.endIndex !== from.startIndex + 1 || from.endIndex > 502 || !natural(destination) || destination < 2 || destination >= from.startIndex)
            fail('frontend_request', 'The excusal sort exceeds the protected queue body.');
        } else if (excusals && operation === 'repeatCell') {
          if (!boundedRange(body.range)) fail('frontend_request', 'Unbound excusal format target.');
          const queue = QUEUES.find(key => supplemental?.excusals.sheets[key].sheetId === body.range.sheetId);
          if (queue && retireExcusalEditEvents && body.fields === 'note') {
            const decision = readExcusal(queue).headers.indexOf('decision');
            if (body.range.startRowIndex < 2 || body.range.endRowIndex !== body.range.startRowIndex + 1 ||
              body.range.startColumnIndex !== decision || body.range.endColumnIndex !== decision + 1 ||
              typeof body.cell?.note !== 'string' || !body.cell.note.includes('SHAMROCK: Review and confirm these frozen changes: see '))
              fail('frontend_request', 'The repositioned confirmation note is outside the decision column.');
            continue;
          }
          if (!queue || !excusalRowFormats(body.range.sheetId, body.range.startRowIndex, body.range.endRowIndex, readExcusal(queue).headers)
            .some(format => canonical(format) === canonical(request))) fail('frontend_request', 'Unexpected excusal format or field mask.');
        } else if (!excusals && (operation === 'repeatCell' || (operation === 'updateDimensionProperties' && body.fields === 'pixelSize'))) {
          assertNativeAttendanceLayoutRequest(request, config.main.sheets.attendance.sheetId);
        } else if (operation === 'updateDimensionProperties') {
          assertNativeFrontendVisibilityRequest(body, sheetIds, excusals ? undefined : { binding: config.main.sheets.attendance,
            before: publishedBaselines?.attendance, plan: pendingAttendancePlan, read: () => readTable('attendance') });
        } else if (operation === 'copyPaste') {
          const source = body.source;
          if (!boundedRange(body.destination) || body.pasteType !== 'PASTE_DATA_VALIDATION' || body.pasteOrientation !== 'NORMAL'
            || !seeds.some(seed => source?.sheetId === seed.sheetId && source.startRowIndex === seed.rowIndex && source.endRowIndex === seed.rowIndex + 1
              && source.startColumnIndex === seed.columnIndex && source.endColumnIndex === seed.columnIndex + 1)) fail('frontend_request', 'A retained validation copy is outside its protected seed binding.');
        } else fail('frontend_request', 'Unsupported operation in the retained frontend publication.');
      }
      if (excusals && requests.some(request => request.moveDimension)) retireExcusalEditEvents!();
      applyRequests(requests, bookId);
    };
    const assertPolicy = (closed: boolean) => {
      invalidateReads();
      if (!verifyFrontendProtections(protectionInput(closed)).ready || (supplemental && !verifyFrontendProtections(excusalProtectionInput(closed)).ready)) fail('frontend_protection', 'The exact frontend edit protection policy is not verified across its configured books.');
    };
    const setPolicy = (closed: boolean) => {
      if(!closed&&!permissionRepair)assertPermissionFenceClear(properties);
      const plan = planFrontendProtections(protectionInput(closed)); if (plan.requests.length) applyRequests(plan.requests);
      if (supplemental) { const other = planFrontendProtections(excusalProtectionInput(closed)); if (other.requests.length) applyRequests(other.requests, supplemental.excusals.spreadsheetId); }
    };
    const checkpoint = createPrivateCheckpoint<FrontendPublicationState>({
      version() { const info = inspectFile(config.stateFileId, host.expectedAutomationEmail);
        if (Number(info.size) > MAX_STATE_BYTES) fail('frontend_state', 'The private state file exceeds its bound.'); return String(info.version); },
      read: () => api(`${driveUrl(config.stateFileId)}?alt=media`, undefined, false, MAX_STATE_BYTES),
      write(value) { const updated = api(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(config.stateFileId)}?uploadType=media&fields=id,version`, value, true, MAX_STATE_BYTES);
        if (updated.id !== config.stateFileId || !updated.version) fail('frontend_state', 'Private state persistence was not acknowledged.'); },
      validate: value => validState(value as FrontendPublicationState, host.generation, host.environment), digest: value => signer.sha256(canonical(value)),
    });
    const runtime: FrontendRefreshPorts = {
      config: { baseUrl: host.workerOrigin, keyId: host.keyId, environment: host.environment, generation: host.generation }, workerId: config.workerId, principalId: config.principalId,
      recovery: config.leaseRecovery,
      signer, transport: createPagedFrontendTransport(createGoogleTransport(services.UrlFetchApp), {environment:host.environment,generation:config.generation,baseUrl:host.workerOrigin,keyId:host.keyId},signer,now,supplemental?.dashboard.reviewedRetainedHistory), lock: services.LockService.getScriptLock(), nowSeconds: now,
      ...(window ? {closedWindow:window} : {}),
      enabled: () => window ? !config.enabled && properties.getProperty(PERMISSION_FENCE_PROPERTY) === 'pending'
        : config.enabled && properties.getProperty(FRONTEND_PROPERTIES.pause) !== 'true',
      assertIsolation() {
        if (window) verifyClosedWindow(window, loaded);
        if (account() !== host.expectedAutomationEmail) fail('frontend_identity', 'Frontend execution identity changed.');
        const book = inspectFrontendBook(config.main.spreadsheetId, config.allowedFileEditors, 'main');
        if (book.mimeType !== 'application/vnd.google-apps.spreadsheet' || book.name !== config.main.expectedTitle) fail('frontend_isolation', 'The frontend binding is not the reviewed native spreadsheet.');
        if (supplemental) {
          const other = inspectFrontendBook(supplemental.excusals.spreadsheetId, supplemental.excusals.allowedFileEditors, 'excusals');
          if (other.mimeType !== 'application/vnd.google-apps.spreadsheet' || other.name !== supplemental.excusals.expectedTitle) fail('frontend_isolation', 'The Excusals binding is not the reviewed native spreadsheet.');
        }
        const state = inspectFile(config.stateFileId, host.expectedAutomationEmail);
        if (state.mimeType !== 'application/json' || Number(state.size) > MAX_STATE_BYTES) fail('frontend_state', 'The private frontend state file is invalid or oversized.');
      },
      claimStore: {
        load() { const raw = properties.getProperty(FRONTEND_PROPERTIES.claim); return raw ? parseClaim(JSON.parse(raw)) : undefined; },
        save(claim) { properties.setProperty(FRONTEND_PROPERTIES.claim, JSON.stringify(claim)); },
        clear(claim) { const raw = properties.getProperty(FRONTEND_PROPERTIES.claim); if (!raw || !equal(JSON.parse(raw), claim)) fail('frontend_claim', 'The retained frontend claim changed.'); properties.deleteProperty(FRONTEND_PROPERTIES.claim); },
      },
      state: {
        load() { const verified = checkpoint.load();
          publishedBaselines = clone(verified.baselines); publishedSupplemental = verified.supplemental ? clone(verified.supplemental) : undefined;
          pendingAttendancePlan = verified.pending?.plans.attendance;
          pendingCatalog = verified.pending?.catalog ? clone(verified.pending.catalog) : undefined; return verified; },
        save(value) { checkpoint.save(value); publishedBaselines = clone(value.baselines);
          pendingAttendancePlan = value.pending?.plans.attendance;
          publishedSupplemental = value.supplemental ? clone(value.supplemental) : undefined;
          pendingCatalog = value.pending?.catalog ? clone(value.pending.catalog) : undefined; },
      },
      buildModel: modelBuilder ?? (snapshot => {
        if (!services.Utilities.formatDate) fail('frontend_configuration', 'A detachment-local calendar date provider is required.');
        return buildCoherentFrontendModel(snapshot, services.Utilities.formatDate(new Date(now() * 1000), 'America/Indiana/Indianapolis', 'yyyy-MM-dd'));
      }), fenceEdits: () => { if (!window) setPolicy(true); }, assertFenced: () => window ? verifyClosedWindow(window, loaded) : assertPolicy(true), readTable, refreshReads: invalidateReads,
      readSeeds() { assertPolicy(true); return readNativeSeeds(config.main.spreadsheetId, readMetadata(), config.seeds); },
      verifyValidation: plan => verifyNativeValidation(plan, config.main.spreadsheetId, readMetadata(), KINDS.map(kind => config.main.sheets[kind].sheetId)),
      writeAtomic: requests => writeContent(requests), restoreEditPolicy: () => { if (!window) setPolicy(false); },
      assertEditPolicy: () => window ? verifyClosedWindow(window, loaded) : assertPolicy(false),
      pause: pauseFrontend,
    };
    if (config.seeds.some(s => ['directory:flight', 'directory:squadron'].includes(s.key))) runtime.catalog = {
      plan: snapshot => planCatalogLegend(snapshot, readNativeCatalog()), read: readNativeCatalog,
    };
    if (supplemental) runtime.supplemental = {
      plan(snapshot, state) {
        if (!services.Utilities.formatDate) fail('frontend_configuration', 'A detachment-local date provider is required.');
        const reporting = { revision: snapshot.revision, result: buildCoherentFrontendReporting(snapshot,
          services.Utilities.formatDate(new Date(now() * 1000), 'America/Indiana/Indianapolis', 'yyyy-MM-dd')) };
        const dashboard = planDashboardPublication({ revision: snapshot.revision, previousRevision: state.dashboardRevision, reporting,
          current: readDashboard(), chartIds: supplemental.dashboard.chartIds, actions: supplemental.dashboard.actions, editFenceVerified: true });
        const timeZone = 'America/Indiana/Indianapolis';
        const timestampSerial = (iso: string) => {
            const local = services.Utilities.formatDate!(new Date(iso), timeZone, 'yyyy-MM-dd HH:mm:ss');
            if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(local)) fail('frontend_contract', 'The native timestamp formatter returned invalid calendar fields.');
            return (Date.parse(local.replace(' ', 'T') + 'Z') - Date.UTC(1899, 11, 30)) / 86400000;
        };
        const models = buildExcusalPublicationTables({ snapshot, blueSquadronId: supplemental.excusals.sheets.blue.squadronId,
          goldSquadronId: supplemental.excusals.sheets.gold.squadronId, timeZone, timestampSerial });
        const seeds = readNativeSeeds(supplemental.excusals.spreadsheetId, readExcusalMetadata(), supplemental.excusals.seeds);
        const excusals = Object.fromEntries(QUEUES.map(queue => {
          const table = models.find(model => model.squadronId === supplemental.excusals.sheets[queue].squadronId)!;
          return [queue, planExcusalPublication({ generation: snapshot.generation, revision: snapshot.revision, table, current: readExcusal(queue),
            baseline: state.baselines[queue], drafts: state.drafts[queue], seeds, editFenceVerified: true,
            ...(retireExcusalEditEvents ? { originalTimestampSerial: timestampSerial } : {}) })];
        })) as FrontendSupplementalPlans['excusals'];
        return { dashboard, excusals };
      },
      readDashboard, readExcusal,
      verifyValidation: plan => verifyNativeValidation(plan, supplemental.excusals.spreadsheetId, readExcusalMetadata(), QUEUES.map(q => supplemental.excusals.sheets[q].sheetId)),
      writeAtomic: requests => writeContent(requests, true),
    };
    if (inputOperation) {
      if (!runtime.lock.tryLock(25_000)) fail('frontend_busy', 'Another adapter operation is active.');
      try {
        if (!runtime.enabled() && !allowPausedInput) return {status: 'disabled' as const};
        runtime.assertIsolation(); const state = runtime.state.load();
        if (runtime.claimStore.load() || state.pending) fail('frontend_input_fenced', 'Finish the retained publication before processing spreadsheet input.');
        runtime.refreshReads?.(); if(!permissionRepair)assertInputSessionPolicy(runtime,allowPausedInput);
        return inputOperation({config, automationEmail: host.expectedAutomationEmail, adapter: runtime.config, signer, transport: runtime.transport, nowSeconds: now, state,
          ...(original ? {verifyOriginalSharing() {
            inspectOriginalWorkbook(original.main, api, signer.sha256, config.inheritedMainEditors);
            inspectOriginalWorkbook(original.excusals, api, signer.sha256);
          }} : {}),
          ...{protectionInput:(bookId:string)=>{invalidateReads();if(bookId===config.main.spreadsheetId)return protectionInput(false);if(supplemental&&bookId===supplemental.excusals.spreadsheetId)return excusalProtectionInput(false);return fail('frontend_permissions','Unknown permission workbook.');}},
          read: (surface,fresh,includeNotes) => {
            if(fresh)invalidateReads();
            if(surface==='blue'||surface==='gold')return supplemental?readExcusal(surface,fresh,includeNotes):fail('frontend_configuration','The squadron queue is not bound.');
            return readTable(surface,fresh,includeNotes);
          },
          save: value => { runtime.state.save(value); if (!equal(runtime.state.load(), value)) fail('frontend_state', 'The input checkpoint did not persist.'); },
          fence: () => { runtime.fenceEdits(); runtime.assertFenced(); runtime.refreshReads?.(); },
          restore: () => { if(properties.getProperty(PERMISSION_FENCE_PROPERTY)!==null){runtime.assertFenced();return;}runtime.restoreEditPolicy(); runtime.assertEditPolicy(); runtime.refreshReads?.(); },
        });
      } finally { runtime.lock.releaseLock(); }
    }
    return consumeFrontendRefresh(runtime);
  }
  return { refresh: () => refresh(),
    closedPublicationWindow: () => configuration()?.frontend.closedPublication,
    assertClosedMaintenance(window: ClosedPublicationWindow) { const loaded = configuration(); if (!loaded) fail('closed_publication', 'Maintenance resources have not been configured.'); verifyClosedWindow(window, loaded); },
    publishClosedMaintenance: (window: ClosedPublicationWindow) => refresh(undefined,false,false,window),
    permissionSession:(operation:(session:NativeFrontendInputSession)=>unknown)=>refresh(operation,true,true), inputSession: (operation: (session: NativeFrontendInputSession) => unknown, options: {allowPaused?: boolean} = {}) => refresh(operation, options.allowPaused === true),
    pause() { pauseFrontend(); return { status: 'paused' as const }; },
    resume() {
      const configured = configuration(); if (!configured || !configured.frontend.enabled) fail('frontend_configuration', 'Enable only a reviewed frontend configuration.');
      properties.deleteProperty(FRONTEND_PROPERTIES.pause);
      if (properties.getProperty(FRONTEND_PROPERTIES.pause) !== null) fail('frontend_state', 'The frontend pause override could not be cleared.');
      return { status: 'ready-for-staging-retry' as const };
    },
  };
}
