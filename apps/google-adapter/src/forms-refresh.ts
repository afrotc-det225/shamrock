import type { FormCatalogSnapshot } from './forms-publication.js';
/** Resumable all-Form publication. A private checkpoint precedes every native mutation. */
import { AdapterError, type AdapterConfig, type Signer } from './index.js';
import type { SnapshotRevision } from '../../../packages/domain/src/admin.js';
import { formReadFingerprint, formsCanonical, planNativeFormPublication, retainFormEdition, verifyNativeFormPlan, verifyFormBeforeContinuations,
  type FormEdition, type ManagedFormBinding, type NativeFormPlan, type NativeFormRead } from './forms-publication.js';

export interface FormsClaim { effectId: string; claimToken: string; kind: 'forms.refresh'; leaseExpiresAt: string }
export interface FormsState {
  version: 1; environment: AdapterConfig['environment']; generation: number;
  editions: Record<string, FormEdition>; current: Record<string, string>;
  /** Closed-window activation times; delayed triggers resolve the edition visible at submission. */
  choiceWindows?: Record<string, { from: number; editionId: string; initialLabels?: Record<string, string> }[]>;
  published?: Record<string, string>;
  canAccept?: Record<string, boolean>;
  claim?: FormsClaim;
  originalAccepting?: Record<string, boolean>;
  resumeAttendanceAfterPlacement?: boolean;
  pending?: { plans: NativeFormPlan[]; previouslyAccepting: Record<string, boolean>; fencedForms?: string[] };
  completed?: { claim: FormsClaim; reopen: Record<string, boolean>; closedRevision?: SnapshotRevision; fencedForms?: string[] };
}
export interface FormsRefreshPorts {
  config: AdapterConfig; enabled(): boolean; intakeEnabled(): boolean; now(): number;
  signer: Signer; bindings: ManagedFormBinding[];
  lock: { tryLock(milliseconds: number): boolean; releaseLock(): void };
  assertIsolation(): void;
  state: { load(): FormsState; save(state: FormsState): void };
  /** Archive exact catalogs before reducing active history; preserve all pending plans. */
  retainCatalog?(state:FormsState,incoming:FormEdition[]):Record<string,FormEdition>;
  effects: { claim(): FormsClaim | null; project(claim: FormsClaim): { effect: { effectId: string; kind: string }; snapshot: FormCatalogSnapshot }; ack(claim: FormsClaim): void };
  forms: { read(binding: ManagedFormBinding): NativeFormRead; setAccepting(binding: ManagedFormBinding, enabled: boolean): void;
    write(binding: ManagedFormBinding, requests: Record<string, unknown>[], requiredRevisionId: string): void;
    setSubmitContinuation?(binding: ManagedFormBinding, sectionId: string): void };
  pause(): void;
  closedWindow?: { effectId: string; revision: SnapshotRevision };
}
function fail(code: string, message: string): never { throw new AdapterError(code, message); }
const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x));
/** Recognize only the numeric ID spelling returned for a previously checkpointed createItem.
 * Every choice, title and unrelated field must match the frozen post-write expectation.
 */
export function legacyLayoutReadback(plan: NativeFormPlan, actual: NativeFormRead): boolean {
  const aliases = new Map<string, string>();
  for (const request of plan.requests) {
    const item = (request.createItem as {item?: {itemId: string; questionItem?: {question: {questionId: string}}}} | undefined)?.item;
    if (!item) continue;
    for (const id of [item.itemId, item.questionItem?.question.questionId]) {
      if (id && /^[0-9a-f]{7}$/.test(id)) aliases.set(id, id.padStart(8, '0'));
    }
  }
  if (!aliases.size) return false;
  const expected = copy(plan.expectedAfter);
  const padded = (id: string) => aliases.get(id) ?? id;
  for (const item of expected.items) {
    item.itemId = padded(item.itemId);
    const question = item.questionItem?.question;
    if (question) question.questionId = padded(question.questionId);
    for (const option of question?.choiceQuestion?.options ?? []) if (option.goToSectionId) option.goToSectionId = padded(option.goToSectionId);
  }
  if (expected.pageBreakNavigation) expected.pageBreakNavigation = Object.fromEntries(Object.entries(expected.pageBreakNavigation).map(([id, target]) =>
    [padded(id), target.targetSectionId ? {...target, targetSectionId:padded(target.targetSectionId)} : target]));
  const normalized = {...plan, expectedAfter:expected, continuations:plan.continuations?.map(padded)};
  return verifyNativeFormPlan(normalized, actual) || verifyFormBeforeContinuations(normalized, actual);
}

export function consumeFormsRefresh(io: FormsRefreshPorts): { status: 'disabled' | 'idle' | 'published'; forms?: number } {
  if (!io.enabled()) return { status: 'disabled' };
  if (!io.lock.tryLock(100)) fail('forms_busy', 'Another Form operation is in progress.');
  let fencedForms: string[] = [];
  let keepClosedOnFailure = false;
  try {
    if (!io.enabled()) return { status: 'disabled' };
    io.assertIsolation();
    const bindings = io.bindings;
    if (bindings.length !== 3 || new Set(bindings.map(b => b.key)).size !== 3 || new Set(bindings.map(b => b.formId)).size !== 3) fail('forms_binding', 'Three distinct reviewed Forms are required.');
    let state = io.state.load();
    if (state.version !== 1 || state.environment !== io.config.environment || state.generation !== io.config.generation || !state.editions || !state.current) fail('forms_state', 'The private Form state belongs to another generation.');
    const allKeys = bindings.map(b => b.key);
    if (state.pending || state.completed) fencedForms = state.pending?.fencedForms ?? state.completed?.fencedForms ?? allKeys;
    keepClosedOnFailure = !!state.pending || (!!state.completed && io.config.environment !== 'production');
    const save = () => { if (formsCanonical(state).length > 5_000_000) fail('forms_capacity', 'Private Form history needs reviewed archival.'); io.state.save(copy(state)); };
    if (!state.claim && (state.originalAccepting || state.pending || state.completed)) fail('forms_state', 'A retained Form checkpoint is missing its original claim.');
    const matchesWindow = (claim: FormsClaim) => {
      if (io.closedWindow && claim.effectId !== io.closedWindow.effectId) fail('forms_claim', 'The private window binds a different Form publication.');
    };
    if (!state.claim) { const claim = io.effects.claim(); if (!claim) return { status: 'idle' }; matchesWindow(claim); state.claim = claim; save(); }
    const claim = state.claim;
    matchesWindow(claim);
    const currentClaim = () => { if (claim.kind !== 'forms.refresh' || !claim.effectId || !claim.claimToken || !Number.isFinite(Date.parse(claim.leaseExpiresAt)) || Date.parse(claim.leaseExpiresAt) <= io.now()) fail('forms_lease', 'The retained Form lease requires operator reconciliation.'); };
    currentClaim();
    const bound = (key: string) => bindings.find(b => b.key === key) ?? fail('forms_binding', 'A retained Form binding is unavailable.');
    if (!state.completed) {
      if (!state.pending) {
        const projected = io.effects.project(claim);
        if (projected.effect.effectId !== claim.effectId || projected.effect.kind !== 'forms.refresh' || projected.snapshot.environment !== io.config.environment || projected.snapshot.generation !== io.config.generation) fail('forms_snapshot', 'Form publication requires one coherent matching snapshot.');
        if (io.closedWindow && formsCanonical(projected.snapshot.revision) !== formsCanonical(io.closedWindow.revision)) fail('forms_snapshot', 'The reviewed Form revision has changed.');
        const reads = bindings.map(b => io.forms.read(b));
        const production = io.config.environment === 'production';
        // Plan against the content expected after closing. The live revision and
        // closed state are checked again immediately before any native write.
        const plans = bindings.map((binding, i) => planNativeFormPublication({ snapshot: projected.snapshot, binding,
          current: production ? { ...reads[i], acceptingResponses: false } : reads[i], signer: io.signer,
          plainLabels: !!state.choiceWindows?.[binding.key], previousEdition: state.editions[state.current[binding.key]] }));
        const plannedFences = production ? plans.filter(plan => plan.requests.length || plan.continuations?.length
          || !plan.canAccept || state.current[plan.binding.key] !== plan.edition.editionId).map(plan => plan.binding.key) : allKeys;
        // Catalog history is frozen alongside the plans before a respondent can see a new token.
        if(io.retainCatalog)state.editions=io.retainCatalog(state,plans.map(p=>p.edition));
        else for (const plan of plans) state.editions = retainFormEdition(state.editions, plan.edition);
        const accepting=state.originalAccepting ?? Object.fromEntries(bindings.map((b, i) => [b.key, reads[i].acceptingResponses]));
        // Remember only an automatic attendance closure caused by a missing
        // roster. A separately closed Form or disabled intake stays closed.
        const attendance=plans.find(p=>p.binding.key==='attendance');
        if(attendance && !io.closedWindow && io.intakeEnabled()) {
          if(state.resumeAttendanceAfterPlacement && state.canAccept?.attendance===false)
            accepting.attendance=true;
          state.resumeAttendanceAfterPlacement=!!accepting.attendance && !attendance.canAccept &&
            !projected.snapshot.people.some(p=>p.active && p.flightId!==null);
        } else delete state.resumeAttendanceAfterPlacement;
        state.pending = { plans, previouslyAccepting: accepting,
          fencedForms: plannedFences };
        delete state.originalAccepting;
        save();
        fencedForms = plannedFences;
      }
      const pending = state.pending;
      if (pending.plans.length !== 3 || pending.plans.some(p => formsCanonical(p.binding) !== formsCanonical(bound(p.binding.key)))) fail('forms_state', 'Retained publication bindings changed.');
      if (io.closedWindow && (Object.values(pending.previouslyAccepting).some(Boolean) || pending.plans.some(p => formsCanonical(p.edition.revision) !== formsCanonical(io.closedWindow!.revision)))) fail('forms_state', 'The retained Form publication belongs to another revision or intake window.');
      currentClaim();
      keepClosedOnFailure = true;
      for (const key of fencedForms) io.forms.setAccepting(bound(key), false);
      const verify = (plan: NativeFormPlan, read: NativeFormRead) => fencedForms.includes(plan.binding.key)
        ? verifyNativeFormPlan(plan, read)
        : formReadFingerprint(read) === formReadFingerprint(plan.expectedAfter);
      for (let index = 0; index < pending.plans.length; index++) {
        let plan = pending.plans[index];
        if (!fencedForms.includes(plan.binding.key)) continue;
        currentClaim(); const read = io.forms.read(plan.binding);
        if (verify(plan, read)) continue; // An ambiguous successful write is not repeated.
        if (read.acceptingResponses) fail('forms_fence', 'A Form did not close for safe publication.');
        if (io.closedWindow && !state.current[plan.binding.key] && legacyLayoutReadback(plan, read)) {
          const projected = io.effects.project(claim);
          if (projected.effect.effectId !== claim.effectId || projected.effect.kind !== claim.kind ||
              projected.snapshot.generation !== io.config.generation || projected.snapshot.environment !== io.config.environment ||
              formsCanonical(projected.snapshot.revision) !== formsCanonical(io.closedWindow.revision)) fail('forms_snapshot', 'The original publication revision is required.');
          const original = {...JSON.parse(plan.expectedBefore), revisionId:plan.requiredRevisionId, acceptingResponses:false};
          const replacement = planNativeFormPublication({snapshot:projected.snapshot, binding:plan.binding, current:original, signer:io.signer, plainLabels:!!state.choiceWindows?.[plan.binding.key]});
          // Existing items are verified above. Only the edition-dependent options need rewriting.
          replacement.requests = replacement.requests.filter(request => !request.createItem);
          if (replacement.requests.some(request => (request.updateItem as {updateMask?:string})?.updateMask !== 'questionItem.question.choiceQuestion.options')) fail('forms_state', 'Unexpected layout recovery mutation.');
          replacement.expectedBefore = formReadFingerprint(read);
          replacement.requiredRevisionId = read.revisionId;
          pending.plans[index] = replacement;
          state.editions = io.retainCatalog ? io.retainCatalog(state,pending.plans.map(p=>p.edition)) : retainFormEdition(state.editions,replacement.edition);
          save();
          plan = replacement;
        }
        if (!verifyFormBeforeContinuations(plan, read)) {
          if (formReadFingerprint(read) !== plan.expectedBefore) fail('forms_changed', 'A Form changed outside the retained publication plan.');
          if (plan.requests.length) io.forms.write(plan.binding, plan.requests, read.revisionId);
        }
        let after = io.forms.read(plan.binding);
        if (plan.continuations?.length && !verifyNativeFormPlan(plan, after)) {
          if (!verifyFormBeforeContinuations(plan, after) || !io.forms.setSubmitContinuation) fail('forms_readback', 'Additive Form content or continuation provider did not verify.');
          for (const sectionId of plan.continuations) {
            currentClaim();
            if (after.pageBreakNavigation?.[sectionId]?.action !== 'SUBMIT') io.forms.setSubmitContinuation(plan.binding, sectionId);
          }
          after = io.forms.read(plan.binding);
        }
        if (!verifyNativeFormPlan(plan, after)) fail('forms_readback', 'Native Form choices did not verify; intake remains closed.');
      }
      currentClaim();
      for (const plan of pending.plans) if (!verify(plan, io.forms.read(plan.binding))) fail('forms_readback', 'One Form changed before the shared checkpoint.');
      state.published ??= {};
      state.canAccept ??= {};
      for (const plan of pending.plans) {
        const windows = state.choiceWindows?.[plan.binding.key];
        if (windows && windows.at(-1)?.editionId !== plan.edition.editionId) windows.push({from: io.now(), editionId: plan.edition.editionId});
        state.current[plan.binding.key] = plan.edition.editionId; state.published[plan.binding.key] = formReadFingerprint(plan.expectedAfter); state.canAccept[plan.binding.key] = plan.canAccept; }
      state.completed = { claim: copy(claim), reopen: Object.fromEntries(pending.plans.map(p => [p.binding.key, pending.previouslyAccepting[p.binding.key] && p.canAccept])), fencedForms, ...(io.closedWindow ? {closedRevision: copy(io.closedWindow.revision)} : {}) };
      delete state.pending; save();
    }
    if (formsCanonical(state.completed.claim) !== formsCanonical(claim)) fail('forms_claim', 'The completed Form checkpoint does not match its lease.');
    if (io.closedWindow && formsCanonical(state.completed.closedRevision) !== formsCanonical(io.closedWindow.revision)) fail('forms_state', 'The completed Form checkpoint belongs to another maintenance revision.');
    currentClaim();
    for (const b of bindings) {
      if (!fencedForms.includes(b.key)) continue;
      const actual = io.forms.read(b);
      if (state.published?.[b.key] !== formReadFingerprint(actual)) fail('forms_changed', 'A completed Form changed before reopening or acknowledgement.');
      const reopen = !io.closedWindow && io.intakeEnabled() && state.completed.reopen[b.key] === true;
      if (actual.acceptingResponses !== reopen) {
        io.forms.setAccepting(b, reopen);
        if (io.forms.read(b).acceptingResponses !== reopen) fail('forms_fence', 'The verified intake state could not be restored.');
      }
    }
    if (io.config.environment === 'production') keepClosedOnFailure = false; // Only the queue receipt remains.
    io.effects.ack(claim); delete state.claim; delete state.completed; save();
    return { status: 'published', forms: bindings.length };
  } catch (error) {
    for (const binding of io.bindings) if (keepClosedOnFailure && fencedForms.includes(binding.key)) {
      try { io.forms.setAccepting(binding, false); } catch { /* retain durable plan and report original failure */ }
    }
    io.pause(); throw error;
  } finally { io.lock.releaseLock(); }
}
