import { assertProductionFormAudience } from './production-form-audience.js';
import { assertPublishedResponderAccess, assertNamedResponder, type NativeResponderAccess } from './form-responder-access.js';
import type {ScheduledHints} from './scheduled-runtime.js';
import {createNativeRetention,type NativeRetentionConfig} from './private-retention-native.js';
import {createFormCatalogArchive,compactFormsIntake} from './forms-retention.js';
/** Optional standalone Google host. Config and journals remain in automation-owned Drive JSON. */
import { createPrivateCheckpoint } from './private-checkpoint.js';
import type { PageContinuation } from './forms-layout.js';
import { AdapterError, type AdapterConfig, type Signer } from './index.js';
import { createGoogleSigner,createGoogleTransport } from './apps-script.js';
import {createPagedFrontendTransport} from './frontend-page-client.js';
import { HOST_PROPERTIES, parseStagingHostConfig } from './staging-host.js';
import { CONFIG_FILE_ID_PROPERTY } from './staging-config.js';
import { consumeFormsRefresh, type FormsClaim, type FormsState } from './forms-refresh.js';
import { resolvePublishedAnswers } from './forms-choice-labels.js';
import { formReadFingerprint, formsCanonical, type ManagedFormBinding, type NativeFormRead } from './forms-publication.js';
import { commandsFromManagedForm, directoryDraftFromManagedForm, directoryReviewCommand, verifyDirectoryPhoto,
  type DirectorySubmissionDraft, type FormIntakeBinding, type FormPrincipal, type VerifiedFormSubmission } from './forms-intake.js';
import type { DirectoryProfile } from '../../../packages/domain/src/admin.js';
import { assertClosedPublicationWindow, type ClosedPublicationWindow } from './closed-publication-window.js';
import type { NativeInputConfig } from './frontend-input-native.js';

export const FORMS_PROPERTIES = { config: 'SHAMROCK_V3_FORMS_CONFIG', pause: 'SHAMROCK_V3_FORMS_PAUSED', intakePause: 'SHAMROCK_V3_FORM_INTAKE_PAUSED', setup: 'SHAMROCK_V3_FORMS_SETUP', controlReceipt: 'SHAMROCK_V3_FORMS_CONTROL_RECEIPT', intakeWork:'SHAMROCK_V3_FORM_INTAKE_WORK', publicationWork:'SHAMROCK_V3_FORMS_WORK' } as const;
export const MANAGED_FORM_HANDLERS = { attendance: 'shamrockV3ManagedAttendanceSubmit', excusals: 'shamrockV3ManagedExcusalSubmit', directory: 'shamrockV3ManagedDirectorySubmit' } as const;
export interface NativeFormsConfig {
  version: 1; environment: 'staging' | 'production'; generation: number; enabled: boolean; intakeEnabled: boolean;
  resourceReview: 'EXISTING_FORMS_REVIEWED_FOR_STAGING' | 'ORIGINAL_PRODUCTION_FORMS_REVIEWED'; principalId: string; workerId: string;
  stateFileId: string; intakeFileId: string; reviewResourceKey: string; principals: FormPrincipal[];
  retention?:NativeRetentionConfig;
  /** Required for enabled publication/intake; separate from trigger bindings and editor sharing. */
  responderAccess?: Record<ManagedFormBinding['key'], NativeResponderAccess>;
  controlRequest?: { requestId: string; sequence: number; action: 'setup' | 'resume-publication' | 'resume-intake' | 'pause' | 'review-replay'; stateSha256: string; intakeSha256: string; replay?: FormReplayReview };
  forms: (ManagedFormBinding & { allowedEditors: string[]; intake: FormIntakeBinding })[];
}
export interface FormReplayReview { intakeId: string; reviewId: string; sourceHash: string; entryHash: string; bindingHash: string; principalHash: string; reason: string }
type ReplayReviewer = { kind: 'active-account'; principalId: string; email: string } | { kind: 'private-control'; principalId: string; requestId: string; sequence: number };
interface FormReplayReceipt { request: FormReplayReview; requestHash: string; reviewedBy: ReplayReviewer; reviewedAt: string; previousIssue: string | null; result: 'queued' | 'pending-review'; issue?: string; commandHashes: string[] }
type CommandEntry = { command: any; path: '/v1/commands' | '/v1/admin/commands'; status: 'queued' | 'committed' | 'conflict' | 'rejected'; receipt?: unknown };
interface IntakeEntry {
  id: string; source: VerifiedFormSubmission; formKey: string; sourceHash: string;
  status: 'captured' | 'queued' | 'pending-review' | 'committed' | 'conflict' | 'rejected';
  commands: CommandEntry[]; directory?: DirectorySubmissionDraft; issue?: string; reviews?: FormReplayReceipt[];
}
interface IntakeState { version: 1; environment: 'staging' | 'production'; generation: number; entries: Record<string, IntakeEntry>; enrollments?: Record<string, {principalId: string; personId: string}> }
export interface NativeFormsServices {
  scheduled?: ScheduledHints;
  PropertiesService: { getScriptProperties(): { getProperty(k: string): string | null; setProperty(k: string, v: string): unknown } };
  Utilities: Parameters<typeof createGoogleSigner>[0] & { getUuid(): string };
  ScriptApp: any; Session: { getEffectiveUser(): { getEmail(): string }; getActiveUser(): { getEmail(): string } };
  UrlFetchApp: { fetch(url: string, options: Record<string, unknown>): { getResponseCode(): number; getContentText(): string } };
  FormApp: { PageNavigationType?: { SUBMIT: unknown }; openById(id: string): { isAcceptingResponses(): boolean; setAcceptingResponses(enabled: boolean): unknown; setPublished?(enabled: boolean): unknown; getItems?(): any[] } };
  LockService: { getScriptLock(): { tryLock(ms: number): boolean; releaseLock(): void } };
  now?: () => number;
}
function fail(code: string, message: string): never { throw new AdapterError(code, message); }
const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));
const bytes = (s: string) => encodeURIComponent(s).replace(/%[A-F0-9]{2}/g, 'x').length;
export interface OriginalFormsPin {
  project: string; owner: string; backendId: string; generation: number; keyId: string;
  forms: Record<ManagedFormBinding['key'],string>;
  triggers: Record<ManagedFormBinding['key'],string>;
  verifiedFrom: number; configFileId: string; publicationEnabled?: boolean;
}
/** Only the separately bound production script constructs this pin. */
export function productionFormsIntake(services: NativeFormsServices, pin: OriginalFormsPin) {
  if (!pin || pin.project !== services.ScriptApp.getScriptId() || !pin.owner || !pin.backendId ||
      !Number.isSafeInteger(pin.generation) || pin.generation < 2 || !/^production\.[A-Za-z0-9_.:-]{1,115}$/.test(pin.keyId) ||
      !Number.isSafeInteger(pin.verifiedFrom) || pin.verifiedFrom <= 0 || !pin.configFileId ||
      [pin.forms,pin.triggers].some(map => !map || Object.keys(map).sort().join(',') !== 'attendance,directory,excusals' ||
        Object.values(map).some(id => !id) || new Set(Object.values(map)).size !== 3))
    fail('forms_configuration', 'Invalid original Form intake binding.');
  const runtime = formsRuntime(services,pin);
  return {adoptClosedOriginals:runtime.adoptClosedOriginals,resumePublication:runtime.resumePublication,resumeIntake:runtime.resumeIntake,submit:runtime.submit,flush:runtime.flush,status:runtime.status,pendingReplayQueue:runtime.pendingReplayQueue,reviewReplay:runtime.reviewReplay,refresh:()=>runtime.refresh()};
}
export function createNativeFormsRuntime(services: NativeFormsServices) { return formsRuntime(services); }
function formsRuntime(services: NativeFormsServices, production?: OriginalFormsPin) {
  const props = services.PropertiesService.getScriptProperties(), now = services.now ?? Date.now;
  const api = (url: string, body?: unknown, method = 'post', additionalHeaders: Record<string, string> = {}) => {
    const response = services.UrlFetchApp.fetch(url, { method: body === undefined ? 'get' : method, headers: { Authorization: `Bearer ${services.ScriptApp.getOAuthToken()}`, ...additionalHeaders },
      ...(body === undefined ? {} : { contentType: 'application/json', payload: JSON.stringify(body) }), muteHttpExceptions: true, followRedirects: false, validateHttpsCertificates: true });
    if (response.getResponseCode() !== 200) fail('forms_google', `Google Form operation failed (HTTP ${response.getResponseCode()}).`);
    const text = response.getContentText(); if (bytes(text) > 5_000_000) fail('forms_capacity', 'Provider response exceeds the private state bound.');
    try { return JSON.parse(text); } catch { return fail('forms_google', 'Provider returned invalid JSON.'); }
  };
  const drive = (id: string) => `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(id)}`;
  const forms = (id: string) => `https://forms.googleapis.com/v1/forms/${encodeURIComponent(id)}`;
  function file(id: string, owner: string, editors: string[] = []) {
    const f = api(`${drive(id)}?fields=id,name,mimeType,size,version,trashed,owners(emailAddress),permissions(type,role,emailAddress,deleted)`);
    if (f.id !== id || f.trashed || f.owners?.length !== 1 || f.owners[0].emailAddress !== owner
      || f.permissions?.length !== new Set([owner, ...editors]).size || f.permissions.some((p: any) => p.deleted || p.type !== 'user'
        || ![owner, ...editors].includes(p.emailAddress) || p.role !== (p.emailAddress === owner ? 'owner' : 'writer'))) fail('forms_isolation', 'Exact Form or private-state ownership and sharing did not verify.');
    return f;
  }
  function privateJson(id: string, owner: string) {
    const metadata = file(id, owner); if (metadata.mimeType !== 'application/json' || Number(metadata.size) > 5_000_000) fail('forms_state', 'Private JSON storage is invalid.');
    return { metadata, value: api(`${drive(id)}?alt=media`) };
  }
  function context() {
    const rawHost = props.getProperty(HOST_PROPERTIES.config); if (!production && !rawHost) return undefined;
    const host = production ? {mode:'native-only' as const, expectedAutomationEmail:production.owner,
      generation:production.generation, keyId:production.keyId, workerOrigin:'https://shamrock.det225.workers.dev'} : parseStagingHostConfig(JSON.parse(rawHost!)), owner = services.Session.getEffectiveUser().getEmail().trim().toLowerCase();
    if (owner !== host.expectedAutomationEmail) fail('forms_identity', 'Use the configured SHAMROCK automation account.');
    let raw = production ? JSON.stringify({configFileId:production.configFileId}) : props.getProperty(FORMS_PROPERTIES.config), configurationFileId: string | undefined;
    if (!raw) { const id = props.getProperty(CONFIG_FILE_ID_PROPERTY); if (id) { raw = privateJson(id, owner).value[FORMS_PROPERTIES.config]; configurationFileId = id; } }
    if (!raw) return undefined;
    const document = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (document?.configFileId) configurationFileId = document.configFileId;
    const config = (document?.configFileId ? privateJson(document.configFileId, owner).value : document) as NativeFormsConfig;
    if (production && (configurationFileId !== production.configFileId || config.retention || (config.controlRequest && config.controlRequest.action !== 'resume-publication') || (config.enabled && production.publicationEnabled !== true) ||
        config.forms?.some(b=>b.formId!==production.forms[b.key] || b.linkedSheetId!==production.backendId) ||
        new Set(config.forms?.map(b=>b.key)).size!==3)) fail('forms_configuration','Original Form bindings differ from the reviewed intake.');
    if (config.version !== 1 || config.environment !== (production ? 'production' : 'staging') || config.generation !== host.generation || config.resourceReview !== (production ? 'ORIGINAL_PRODUCTION_FORMS_REVIEWED' : 'EXISTING_FORMS_REVIEWED_FOR_STAGING')
      || typeof config.enabled !== 'boolean' || typeof config.intakeEnabled !== 'boolean' || !Array.isArray(config.forms) || config.forms.length !== 3
      || !Array.isArray(config.principals) || config.principals.length > 1000 || new Set(config.principals.map(p => p.email.toLowerCase())).size !== config.principals.length
      || new Set([config.stateFileId, config.intakeFileId, ...config.forms.map(f => f.formId)]).size !== 5) fail('forms_configuration', 'Reviewed isolated Form configuration is required.');
    for (const b of config.forms) if ((!production && !b.expectedTitle.includes('Staging')) || b.intake.formId !== b.formId || b.intake.resourceKey !== b.resourceKey || b.intake.kind !== b.key) fail('forms_configuration', 'Native intake and publication must bind the same Forms.');
    const signer = createGoogleSigner(services.Utilities, props.getProperty(HOST_PROPERTIES.secret) ?? '');
    const adapter: AdapterConfig = { environment: config.environment, generation: config.generation, baseUrl: host.workerOrigin, keyId: host.keyId };
    if(config.retention&&[config.retention.indexFileId,config.retention.archiveFolderId].some(id=>[config.stateFileId,config.intakeFileId,...config.forms.map(f=>f.formId)].includes(id)))fail('forms_configuration','Retention storage must be separate from live resources.');
    const retention=config.retention?createNativeRetention(services,config.retention,owner,config.generation,signer):undefined;
    const catalogArchive=retention?createFormCatalogArchive(retention,signer):undefined;
    const transport=createPagedFrontendTransport(createGoogleTransport(services.UrlFetchApp),adapter,signer,()=>Math.floor(now()/1000),undefined,true);
    const enabled = () => props.getProperty(FORMS_PROPERTIES.pause) !== 'true' && config.enabled;
    const intakeEnabled = () => props.getProperty(FORMS_PROPERTIES.intakePause) !== 'true' && config.intakeEnabled && props.getProperty(HOST_PROPERTIES.enabled) !== 'true';
    function request(path: string, body: unknown) {
      const payload = JSON.stringify(body), timestamp = String(Math.floor(now() / 1000));
      if (bytes(payload) > 65_536) fail('forms_capacity', 'The frozen command exceeds the bounded D1 request size.');
      const response = transport.send({method:'POST',url:`${adapter.baseUrl}${path}`,body:payload,
        headers: { 'x-shamrock-key-id': adapter.keyId, 'x-shamrock-timestamp': timestamp, 'x-shamrock-signature': signer.hmacSha256(`POST\n${path}\n${timestamp}\n${signer.sha256(payload)}`) },
      });
      if(bytes(response.body)>5*1024*1024)fail('forms_capacity','The backend response exceeds its reviewed bound.');
      let responseBody: any; try { responseBody = JSON.parse(response.body); } catch { fail('forms_transport', 'The D1 response is ambiguous; retain the same command.'); }
      return { status: response.status, body: responseBody };
    }
    function effect(action: string, claim?: FormsClaim, window?: ClosedPublicationWindow) {
      const result = request(`/v1/admin/effects/${action}`, { environment: config.environment, generation: config.generation, principalId: config.principalId, workerId: config.workerId,
        ...(action === 'claim' ? { kind: 'forms.refresh', ...(window ? {expectedEffectId: window.formsEffectId, expectedRevision: window.revision} : {}) } : { effectId: claim!.effectId, claimToken: claim!.claimToken }) });
      if (result.status !== 200) fail('forms_effect', `D1 Form publication failed (HTTP ${result.status}).`); return result.body;
    }
    function storage<T>(id: string) {
      return createPrivateCheckpoint<T>({ version: () => String(file(id, owner).version),
        read: () => privateJson(id, owner).value,
        validate(value) { if (!value || typeof value !== 'object' || Array.isArray(value) || bytes(JSON.stringify(value)) > 5_000_000) fail('forms_state', 'Private Form storage is invalid or oversized.'); return value as T; },
        digest: value => signer.sha256(formsCanonical(value)),
        write(value) { api(`https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(id)}?uploadType=media&fields=id,version`, value, 'patch'); },
      });
    }
    function nativeItems(binding: ManagedFormBinding, response: { items: any[] }) {
      const items = services.FormApp.openById(binding.formId).getItems?.();
      if (!items || items.length !== response.items.length || items.some((item, index) => (response.items[index].pageBreakItem || response.items[index].itemId === binding.attendanceLayout?.questionTemplateItemId) && (item.getIndex() !== index
        || item.getTitle() !== (response.items[index].title ?? '')
        || Boolean(response.items[index].pageBreakItem) !== (String(item.getType()) === 'PAGE_BREAK')))) fail('forms_layout', 'Native Form item order, title or type changed during layout verification.');
      return items;
    }
    function read(binding: ManagedFormBinding): NativeFormRead {
      const response = api(forms(binding.formId));
      let navigation: Record<string, PageContinuation> | undefined;
      if (binding.attendanceLayout) {
        const items = nativeItems(binding, response); navigation = {};
        const templateIndex = response.items.findIndex((i: any) => i.itemId === binding.attendanceLayout!.questionTemplateItemId);
        const template = items[templateIndex]?.asCheckboxItem?.();
        if (!template || template.isRequired() || template.hasOtherOption()) fail('forms_layout', 'The reviewed optional checkbox template changed.');
        // FormApp exposes no validation getter. The reviewed source policy creates new
        // optional, unvalidated checkboxes; it never resets validation on existing items.
        for (let i = 0; i < response.items.length; i++) if (response.items[i].pageBreakItem) {
          const page = items[i].asPageBreakItem(), action = String(page.getPageNavigationType());
          if (!['CONTINUE', 'SUBMIT', 'RESTART', 'GO_TO_PAGE'].includes(action)) fail('forms_layout', 'A native section continuation is unsupported.');
          let targetSectionId: string | undefined;
          if (action === 'GO_TO_PAGE') { const target = page.getGoToPage(), targetIndex = target?.getIndex();
            if (!Number.isInteger(targetIndex) || !response.items[targetIndex]?.pageBreakItem) fail('forms_layout', 'A native continuation target is missing.');
            targetSectionId = response.items[targetIndex].itemId;
          }
          navigation[response.items[i].itemId] = { action: action as PageContinuation['action'], ...(targetSectionId ? { targetSectionId } : {}) };
        }
        if (api(`${forms(binding.formId)}?fields=revisionId`).revisionId !== response.revisionId) fail('forms_layout', 'The Form changed during native continuation readback.');
      }
      return { formId: response.formId, revisionId: response.revisionId, info: response.info, settings: response.settings,
        ...(response.linkedSheetId ? { linkedSheetId: response.linkedSheetId } : {}), items: response.items ?? [],
        acceptingResponses: services.FormApp.openById(binding.formId).isAcceptingResponses(), ...(navigation ? { pageBreakNavigation: navigation } : {}) };
    }
    function setSubmitContinuation(binding: ManagedFormBinding, sectionId: string) {
      if (!binding.attendanceLayout || !services.FormApp.PageNavigationType) fail('forms_layout', 'The native continuation provider is unavailable.');
      const form = services.FormApp.openById(binding.formId);
      if (form.isAcceptingResponses()) fail('forms_fence', 'Additive Form layout requires closed intake.');
      const response = api(forms(binding.formId));
      const index = response.items.findIndex((i: any) => i.itemId === sectionId && i.pageBreakItem);
      const items = form.getItems?.(), item = items?.[index];
      if (!items || items.length !== response.items.length || !item || item.getIndex() !== index
        || String(item.getType()) !== 'PAGE_BREAK' || item.getTitle() !== (response.items[index].title ?? '')) fail('forms_layout', 'The section changed before navigation was applied.');
      const page = item.asPageBreakItem(), action = String(page.getPageNavigationType());
      if (!['CONTINUE', 'SUBMIT'].includes(action) || api(`${forms(binding.formId)}?fields=revisionId`).revisionId !== response.revisionId) fail('forms_layout', 'A new section has unexpected continuation state.');
      if (action === 'CONTINUE') page.setGoToPage(services.FormApp.PageNavigationType.SUBMIT);
    }
    function isolation(requireResponders = false) {
      for (const b of config.forms) { const info = file(b.formId, owner, b.allowedEditors); if (info.name !== b.expectedTitle || info.mimeType !== 'application/vnd.google-apps.form') fail('forms_isolation', 'The bound Form changed.'); }
      if (production) {
        for (const b of config.forms) assertProductionFormAudience(b.formId, owner, b.allowedEditors, url=>api(url));
      } else if (requireResponders || enabled() || intakeEnabled()) {
        try {
          if (!config.responderAccess || Object.keys(config.responderAccess).sort().join(',') !== 'attendance,directory,excusals') fail('form_responder_access', 'Review all three named Form responder lists before resuming.');
          for (const b of config.forms) assertPublishedResponderAccess({formId:b.formId,ownerEmail:owner,policy:config.responderAccess[b.key],read:url=>api(url)});
        } catch (error) {
          paused(FORMS_PROPERTIES.pause); paused(FORMS_PROPERTIES.intakePause);
          // Ownership/editor isolation was verified for every bound Form above.
          for (const b of config.forms) { try { const form=services.FormApp.openById(b.formId);form.setAcceptingResponses(false);form.setPublished?.(false); } catch { /* Preserve the access failure; never dispatch or acknowledge. */ } }
          throw error;
        }
      }
      privateJson(config.stateFileId, owner); privateJson(config.intakeFileId, owner);
      retention?.get('retention-health-v1');
    }
    return { config, configurationFileId, adapter, owner, host, signer, enabled, intakeEnabled, request, effect, storage, read, isolation, setSubmitContinuation,retention,catalogArchive };
  }
  function paused(key: string) { props.setProperty(key, 'true'); if (props.getProperty(key) !== 'true') fail('forms_pause', 'The local pause did not persist.'); }
  function lock<T>(operation: () => T): T { const l = services.LockService.getScriptLock(); if (!l.tryLock(25_000)) fail('forms_busy', 'Form intake is busy; replay the retained native response.'); try { return operation(); } finally { l.releaseLock(); } }
  function reviewer(ctx: NonNullable<ReturnType<typeof context>>) {
    const email = services.Session.getActiveUser().getEmail().trim().toLowerCase();
    const actor = ctx.config.principals.find(p => p.email.toLowerCase() === email);
    if (!email || !actor) fail('confirmation_required', 'An authenticated Directory manager must perform this review.');
    const result = ctx.request('/v1/admin/directory/review-authorize', { environment: ctx.config.environment, generation: ctx.config.generation, principalId: actor.principalId });
    if (result.status !== 200 || result.body.authorized !== true) fail('confirmation_required', 'Current Wing Directory authority is required.');
    return actor;
  }
  type FormsContext = NonNullable<ReturnType<typeof context>>;
  function activeOwner(ctx: FormsContext): ReplayReviewer {
    const email = services.Session.getActiveUser().getEmail().trim().toLowerCase();
    if (!email || email !== ctx.owner) fail('confirmation_required', 'The active SHAMROCK automation account must review this retained response.');
    return {kind:'active-account', principalId:ctx.config.principalId, email};
  }
  function readNativeSubmission(ctx: FormsContext, binding: NativeFormsConfig['forms'][number], responseId: string): VerifiedFormSubmission {
    const metadata = ctx.read(binding);
    if (metadata.settings.emailCollectionType !== 'VERIFIED') fail('forms_identity', 'The Form no longer collects verified Google identity.');
    const native = api(`${forms(binding.formId)}/responses/${encodeURIComponent(responseId)}`);
    if (production && (!(Date.parse(native.createTime) >= production.verifiedFrom) ||
        !(Date.parse(native.lastSubmittedTime) >= Date.parse(native.createTime)) || metadata.linkedSheetId !== production.backendId))
      fail('forms_boundary','Response predates verified production intake or has a different destination.');
    if (native.responseId !== responseId) fail('forms_identity', 'Native response identity changed.');
    const answers: Record<string, string | string[]> = {};
    for (const [id, answer] of Object.entries(native.answers ?? {}) as [string, any][]) {
      if (answer.questionId !== id || !Array.isArray(answer.textAnswers?.answers)) fail('forms_answer', 'Unsupported native response answer type.');
      const values = answer.textAnswers.answers.map((a: any) => a.value);
      if (values.some((v: any) => typeof v !== 'string')) fail('forms_answer', 'Invalid native answer value.');
      const item = metadata.items.find(i => i.questionItem?.question?.questionId === id);
      answers[id] = item?.questionItem?.question?.choiceQuestion?.type === 'CHECKBOX' ? values : values.length === 1 ? values[0] : fail('forms_answer', 'Ambiguous scalar response.');
    }
    return { formId: binding.formId, responseId: native.responseId, lastSubmittedTime: native.lastSubmittedTime,
      respondentEmail: native.respondentEmail ?? '', verifiedResponder: typeof native.respondentEmail === 'string' && !!native.respondentEmail, answers };
  }
  function principals(ctx: FormsContext, journal: IntakeState): FormPrincipal[] {
    return [...ctx.config.principals.filter(p => p.personId || !journal.enrollments?.[p.email.toLowerCase()]),
      ...Object.entries(journal.enrollments ?? {}).filter(([email]) => !ctx.config.principals.some(p => p.personId && p.email.toLowerCase() === email)).map(([email,p]) => ({email,...p}))];
  }
  function interpretation(ctx: FormsContext, journal: IntakeState, binding: NativeFormsConfig['forms'][number], source: VerifiedFormSubmission) {
    // Published link access and eligibility to issue a command are checked separately.
    assertNamedResponder(ctx.config.responderAccess?.[binding.key],ctx.owner,source.respondentEmail);
    const catalog = ctx.storage<FormsState>(ctx.config.stateFileId).load();
    if (production && (catalog.environment !== 'production' || catalog.generation !== ctx.config.generation ||
        !catalog.choiceWindows?.[binding.key]?.some(w=>w.from>=production.verifiedFrom && w.from<=Date.parse(source.lastSubmittedTime))))
      fail('forms_binding','A production choice edition for this response time is required.');
    const submission = resolvePublishedAnswers(source, catalog.choiceWindows?.[binding.key],
      id => catalog.editions[id] ?? ctx.catalogArchive?.load(id));
    return { submission, binding:binding.intake, editions:ctx.catalogArchive ? ctx.catalogArchive.forSubmission(catalog,submission,binding.intake) : catalog.editions,
      principals:principals(ctx,journal), config:ctx.adapter, signer:ctx.signer };
  }
  function reviewHashes(ctx: FormsContext, journal: IntakeState, entry: IntakeEntry, binding: NativeFormsConfig['forms'][number]) {
    return { entryHash:ctx.signer.sha256(formsCanonical(entry)), bindingHash:ctx.signer.sha256(formsCanonical(binding.intake)),
      principalHash:ctx.signer.sha256(formsCanonical(principals(ctx,journal).filter(p => p.email.toLowerCase() === entry.source.respondentEmail.toLowerCase()))) };
  }
  function validateReview(input: FormReplayReview): void {
    if (!input || Object.keys(input).sort().join(',') !== 'bindingHash,entryHash,intakeId,principalHash,reason,reviewId,sourceHash'
      || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(input.reviewId)
      || ![input.intakeId,input.sourceHash,input.entryHash,input.bindingHash,input.principalHash].every(v => typeof v === 'string' && /^[a-f0-9]{64}$/.test(v))
      || typeof input.reason !== 'string' || input.reason.trim().length < 1 || input.reason.length > 500)
      fail('forms_review', 'Use an exact reviewed response, source, entry, binding and principal fingerprint with a short reason.');
  }
  function reviewPending(ctx: FormsContext, input: FormReplayReview, reviewedBy: ReplayReviewer) {
    validateReview(input);
    return lock(() => {
      ctx.isolation(); const store = ctx.storage<IntakeState>(ctx.config.intakeFileId), journal = store.load();
      if (journal.version !== 1 || journal.environment !== ctx.config.environment || journal.generation !== ctx.config.generation) fail('forms_state', 'The intake journal belongs to another generation.');
      const entry = journal.entries[input.intakeId] ?? ctx.retention?.get(`form-intake.${input.intakeId}`) as IntakeEntry | undefined;
      const requestHash = ctx.signer.sha256(formsCanonical(input));
      if (!entry) fail('forms_review', 'The retained response is unavailable.');
      const prior = entry.reviews?.find(r => r.request.reviewId === input.reviewId);
      if (prior) {
        if (prior.requestHash !== requestHash) fail('forms_review', 'A review identity cannot be reused with changed instructions.');
        return {status:entry.status,intakeId:entry.id,reviewId:input.reviewId,replayed:true};
      }
      const binding = ctx.config.forms.find(b => b.key === entry.formKey);
      if (!binding || binding.key === 'directory' || entry.status !== 'pending-review' || entry.commands.length !== 0 || entry.id !== input.intakeId || !journal.entries[input.intakeId])
        fail('forms_review', 'Only unresolved Attendance or Excusal responses with no prepared commands can be reviewed for replay.');
      if ((entry.reviews?.length ?? 0) >= 32) fail('forms_capacity', 'This response has reached its reviewed retry bound; preserve its history for maintainer investigation.');
      const hashes = reviewHashes(ctx,journal,entry,binding);
      if (input.sourceHash !== entry.sourceHash || entry.sourceHash !== ctx.signer.sha256(formsCanonical(entry.source))
        || input.entryHash !== hashes.entryHash || input.bindingHash !== hashes.bindingHash || input.principalHash !== hashes.principalHash)
        fail('forms_revision', 'The retained response or reviewed interpretation changed.');
      if (ctx.signer.sha256(formsCanonical(readNativeSubmission(ctx,binding,entry.source.responseId))) !== entry.sourceHash)
        fail('forms_revision', 'The native response changed; preserve this history and capture its new revision separately.');
      const receipt: FormReplayReceipt = {request:clone(input),requestHash,reviewedBy,reviewedAt:new Date(now()).toISOString(),previousIssue:entry.issue ?? null,result:'pending-review',commandHashes:[]};
      try {
        const commands = commandsFromManagedForm(interpretation(ctx,journal,binding,entry.source));
        receipt.commandHashes = commands.map(command => ctx.signer.sha256(formsCanonical(command)));
        entry.commands = commands.map(command => ({command,path:'/v1/commands',status:'queued'}));
        entry.status = 'queued'; delete entry.issue; receipt.result = 'queued';
      } catch (error) { entry.issue = error instanceof AdapterError ? error.code : 'forms_review'; receipt.issue = entry.issue; }
      entry.reviews ??= []; entry.reviews.push(receipt);
      // Queue only. The normal paused/registered consumer delivers these original-responder commands.
      markWork(FORMS_PROPERTIES.intakeWork); store.save(journal);
      return {status:entry.status,intakeId:entry.id,reviewId:input.reviewId,replayed:false};
    });
  }
  const idleMarker=(ctx:NonNullable<ReturnType<typeof context>>,fileId:string)=>'idle:'+ctx.signer.sha256(formsCanonical([ctx.config.generation,fileId]));
  function markWork(key:string,value='pending'){props.setProperty(key,value);if(props.getProperty(key)!==value)fail('forms_state','The private work marker did not persist.');}
  function flushIntakes(ctx: NonNullable<ReturnType<typeof context>>) {
    const store = ctx.storage<IntakeState>(ctx.config.intakeFileId), state = store.load();
    if (state.version !== 1 || state.environment !== ctx.config.environment || state.generation !== ctx.config.generation) fail('forms_state', 'The intake journal has another generation.');
    let sent = 0;
    for (const entry of Object.values(state.entries)) for (const c of entry.commands) {
      if (c.status !== 'queued' || sent >= 10) continue;
      const response = ctx.request(c.path, c.command); sent++;
      if (response.status === 200 && response.body.commandId === c.command.commandId && response.body.status === 'committed') { c.status = 'committed'; c.receipt = response.body;
        if (c.command.operation === 'directory.enroll') {
          const email = entry.source.respondentEmail.trim().toLowerCase(), principalId = `google.${ctx.signer.sha256(email)}`, personId = response.body.result?.targetId;
          if (c.command.actor.principalId !== principalId || response.body.operation !== 'directory.enroll' || typeof personId !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(personId)) fail('forms_receipt', 'Enrollment receipt identity did not verify.');
          state.enrollments ??= {}; const prior = state.enrollments[email];
          if (prior && (prior.principalId !== principalId || prior.personId !== personId)) fail('forms_receipt', 'Enrollment receipt conflicts with the retained account identity.');
          state.enrollments[email] = {principalId, personId};
          if (entry.directory) { entry.directory.personId = personId; entry.directory.baseVersion = response.body.result.version; }
        } }
      else if (response.status === 409) c.status = 'conflict';
      else if ([400, 403, 404, 422].includes(response.status)) c.status = 'rejected';
      else { store.save(state); continue; }
      entry.status = entry.commands.some(c => c.status === 'conflict') ? 'conflict' : entry.commands.some(c => c.status === 'rejected') ? 'rejected'
        : entry.commands.some(c => c.status === 'queued') ? 'queued' : entry.directory?.status === 'pending-review' ? 'pending-review' : 'committed';
      store.save(state);
    }
    if(ctx.retention){const compacted=compactFormsIntake(state,ctx.retention);if(compacted.archived){store.save(compacted.state);state.entries=compacted.state.entries;}}
    markWork(FORMS_PROPERTIES.intakeWork,Object.values(state.entries).some(e=>e.commands.some(c=>c.status==='queued'))?'pending':idleMarker(ctx,ctx.config.intakeFileId));
    return { attempted: sent };
  }
  function closedAccess(ctx: FormsContext, window: ClosedPublicationWindow, guard: () => void) {
    assertClosedPublicationWindow(window, Math.floor(now() / 1000));
    guard();
    const rootId = props.getProperty(CONFIG_FILE_ID_PROPERTY);
    if (ctx.host.mode !== 'native-only' || !rootId || !ctx.configurationFileId || ctx.config.enabled || ctx.config.intakeEnabled
      || props.getProperty(FORMS_PROPERTIES.pause) !== 'true' || props.getProperty(FORMS_PROPERTIES.intakePause) !== 'true') fail('forms_fence', 'Closed publication requires paused native Forms and intake.');
    const root = privateJson(rootId, ctx.owner).value;
    const ref = (key: string) => { const raw = root[key]; return typeof raw === 'string' ? JSON.parse(raw) : raw; };
    if (ref(FORMS_PROPERTIES.config)?.configFileId !== ctx.configurationFileId
      || formsCanonical(privateJson(ctx.configurationFileId, ctx.owner).value) !== formsCanonical(ctx.config)) fail('forms_configuration', 'The private Forms binding changed during publication.');
    const inputId = ref('SHAMROCK_V3_INPUT_CONFIG')?.configFileId;
    if (typeof inputId !== 'string' || !inputId) fail('forms_fence', 'The private confirmation Form binding is missing.');
    const input = privateJson(inputId, ctx.owner).value as NativeInputConfig;
    if (input.environment !== 'staging' || input.generation !== ctx.config.generation || input.enabled !== false || !input.confirmation?.expectedTitle.includes('Staging')) fail('forms_fence', 'The confirmation Form must remain paused.');
    const bindings = [...ctx.config.forms, input.confirmation];
    if (new Set(bindings.map(b => b.formId)).size !== 4) fail('forms_binding', 'The four reviewed Forms must be distinct.');
    for (const b of bindings) {
      const metadata = file(b.formId, ctx.owner);
      const g = api(`${forms(b.formId)}?fields=formId,info(title),settings(emailCollectionType),publishSettings`);
      const state = g.publishSettings?.publishState;
      // Google omits false protobuf fields from the explicit publishState object.
      if (metadata.mimeType !== 'application/vnd.google-apps.form' || metadata.name !== b.expectedTitle || g.formId !== b.formId
        || g.info?.title !== b.expectedTitle || g.settings?.emailCollectionType !== 'VERIFIED' || !state || typeof state !== 'object' || Array.isArray(state)
        || (state.isPublished !== undefined && state.isPublished !== false) || (state.isAcceptingResponses !== undefined && state.isAcceptingResponses !== false)
        || services.FormApp.openById(b.formId).isAcceptingResponses()) fail('forms_fence', 'All four Forms must be verified, closed and unpublished.');
      assertPublishedResponderAccess({formId: b.formId, ownerEmail: ctx.owner, policy: {version: 1, allowedEmails: [ctx.owner]}, read(url) {
        const page = api(url);
        if (!Array.isArray(page.permissions) || page.permissions.some((p: any) => !p || (!p.view && (p.deleted || p.type !== 'user' || p.role !== 'owner' || p.emailAddress !== ctx.owner)))) fail('forms_isolation', 'Only the automation owner may access these Forms.');
        return page;
      }});
    }
  }
  function publish(ctx: FormsContext, maintenance?: {window: ClosedPublicationWindow; guard: () => void}) {
    const recheck = () => { if (maintenance) closedAccess(ctx, maintenance.window, maintenance.guard); };
    const store = ctx.storage<FormsState>(ctx.config.stateFileId);
    return consumeFormsRefresh({config: ctx.adapter, enabled: maintenance ? () => true : ctx.enabled, intakeEnabled: maintenance ? () => false : ctx.intakeEnabled,
      now, signer: ctx.signer, bindings: ctx.config.forms, lock: services.LockService.getScriptLock(),
      ...(maintenance ? {closedWindow: {effectId: maintenance.window.formsEffectId, revision: maintenance.window.revision}} : {}),
      assertIsolation: maintenance ? recheck : ctx.isolation, state: store,
      ...(ctx.catalogArchive ? {retainCatalog: ctx.catalogArchive.retain} : {}),
      effects: {claim: () => ctx.effect('claim', undefined, maintenance?.window).effect, project: claim => ctx.effect('project', claim), ack(claim) {
        recheck(); if (ctx.effect('ack', claim).acknowledged !== true) fail('forms_effect', 'Form acknowledgement did not verify.');
      }},
      forms: {read: ctx.read, setSubmitContinuation(b, sectionId) { recheck(); ctx.setSubmitContinuation(b, sectionId); },
        setAccepting(b, open) {
          // setAcceptingResponses can change an unpublished Form's revision. Closed maintenance performs no intake or publication-setting writes.
          if (maintenance) { if (open || services.FormApp.openById(b.formId).isAcceptingResponses()) fail('forms_fence', 'Intake must remain closed throughout maintenance.'); }
          else services.FormApp.openById(b.formId).setAcceptingResponses(open);
        },
        write(b, requests, requiredRevisionId) { recheck(); api(`${forms(b.formId)}:batchUpdate`, {requests, writeControl: {requiredRevisionId}}); }},
      pause: () => paused(FORMS_PROPERTIES.pause)});
  }
  return {
    applyControl() {
      const ctx = context(), request = ctx?.config.controlRequest;
      if (!ctx || !request) return { status: 'none' };
      if (!/^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(request.requestId) || !Number.isSafeInteger(request.sequence) || request.sequence < 1
        || !['setup', 'resume-publication', 'resume-intake', 'pause', 'review-replay'].includes(request.action)
        || ![request.stateSha256, request.intakeSha256].every(h => /^[a-f0-9]{64}$/.test(h))
        || Object.keys(request).sort().join(',') !== (request.action === 'review-replay' ? 'action,intakeSha256,replay,requestId,sequence,stateSha256' : 'action,intakeSha256,requestId,sequence,stateSha256')) fail('forms_control', 'Use an exact reviewed Form control request.');
      if (request.action === 'review-replay') { if (!ctx.configurationFileId) fail('forms_control', 'Background replay requires an owner-only file-owned review request.'); validateReview(request.replay!); }
      const consume = lock(() => {
        const raw = props.getProperty(FORMS_PROPERTIES.controlReceipt);
        if (raw === formsCanonical(request)) return false;
        if (raw) { const prior = JSON.parse(raw); if (prior.sequence >= request.sequence || prior.requestId === request.requestId) fail('forms_control', 'Consumed Form requests cannot be reused.'); }
        ctx.isolation();
        const publication = ctx.storage<FormsState>(ctx.config.stateFileId).load();
        if (ctx.signer.sha256(formsCanonical(publication)) !== request.stateSha256
          || (!production && ctx.signer.sha256(formsCanonical(ctx.storage<IntakeState>(ctx.config.intakeFileId).load())) !== request.intakeSha256)) fail('forms_control', 'Private Form checkpoints changed after review.');
        if (production && (!ctx.config.enabled || publication.claim || publication.pending || publication.completed || publication.originalAccepting
          || ctx.config.forms.some(b => publication.published?.[b.key] !== formReadFingerprint(ctx.read(b)))))
          fail('forms_control', 'Reconcile the original Form publication before resuming it.');
        if (request.action === 'resume-publication') paused(FORMS_PROPERTIES.pause);
        else if (request.action !== 'review-replay') { paused(FORMS_PROPERTIES.intakePause); if (request.action !== 'resume-intake') paused(FORMS_PROPERTIES.pause); }
        props.setProperty(FORMS_PROPERTIES.controlReceipt, formsCanonical(request));
        if (props.getProperty(FORMS_PROPERTIES.controlReceipt) !== formsCanonical(request)) fail('forms_control', 'Control consumption did not persist.');
        return true;
      });
      if (!consume) return { status: 'already-consumed' };
      // Each operation reacquires the shared lock; failure retains its pause. A new
      // reviewed sequence is required after an interrupted control operation.
      if (request.action === 'review-replay') return reviewPending(ctx,request.replay!,{kind:'private-control',principalId:ctx.config.principalId,requestId:request.requestId,sequence:request.sequence});
      if (request.action === 'setup') return this.setup();
      if (request.action === 'resume-publication') return this.resumePublication();
      if (request.action === 'resume-intake') return this.resumeIntake();
      return this.pause();
    },
    refresh() {
      this.applyControl();
      if (props.getProperty(FORMS_PROPERTIES.pause) === 'true') return { status: 'disabled' };
      const ctx = context(); if (!ctx || !ctx.enabled()) return { status: 'disabled' };
      if (services.scheduled) {
        const available=services.scheduled.availability(ctx.config.principalId);
        if(!available.acceptingCommands)return{status:'disabled'};
        if(!services.scheduled.reconcile && props.getProperty(FORMS_PROPERTIES.publicationWork)===idleMarker(ctx,ctx.config.stateFileId) && !available.formsPending && !available.formsLeased)return{status:'idle'};
      }
      markWork(FORMS_PROPERTIES.publicationWork);
      const result = publish(ctx);
      markWork(FORMS_PROPERTIES.publicationWork,idleMarker(ctx,ctx.config.stateFileId));return result;
    },
    publishClosedMaintenance(window: ClosedPublicationWindow, guard: () => void) {
      assertClosedPublicationWindow(window, Math.floor(now() / 1000));
      guard();
      const ctx = context();
      if (!ctx || ctx.host.mode !== 'native-only' || ctx.config.enabled || ctx.config.intakeEnabled) fail('forms_fence', 'Use the paused native configuration.');
      paused(FORMS_PROPERTIES.pause); paused(FORMS_PROPERTIES.intakePause);
      return publish(ctx, {window, guard});
    },
    pause() { let failure: unknown; for (const key of [FORMS_PROPERTIES.pause, FORMS_PROPERTIES.intakePause]) { try { paused(key); } catch (e) { failure ??= e; } }
      try { const ctx = context(); if (ctx) for (const b of ctx.config.forms) { services.FormApp.openById(b.formId).setAcceptingResponses(false); if (ctx.read(b).acceptingResponses) fail('forms_pause', 'A managed Form did not close.'); } } catch (e) { failure ??= e; }
      if (failure) throw failure; return { status: 'paused' }; },
    resumePublication() { const ctx = context(); if (!ctx || !ctx.config.enabled) fail('forms_configuration', 'Enable the reviewed private publication configuration first.');
      return lock(() => { ctx.isolation(true); props.setProperty(FORMS_PROPERTIES.pause, 'false'); if (props.getProperty(FORMS_PROPERTIES.pause) !== 'false') fail('forms_pause', 'The publication gate did not persist.'); return { status: 'enabled' }; }); },
    resumeIntake() { const ctx = context(); if (!ctx || !ctx.config.intakeEnabled || props.getProperty(HOST_PROPERTIES.enabled) === 'true') fail('forms_configuration', 'Review the new intake gate and pause the original adapter before resuming.');
      return lock(() => { ctx.isolation(true); const state = ctx.storage<FormsState>(ctx.config.stateFileId).load();
        const setup = JSON.parse(props.getProperty(FORMS_PROPERTIES.setup) ?? 'null');
        if (state.pending || state.claim || !setup || setup.bindings !== ctx.signer.sha256(formsCanonical(ctx.config.forms))) fail('forms_setup', 'Finish publication and verified trigger setup before resuming intake.');
        for (const b of ctx.config.forms) if (!state.current[b.key] || state.published?.[b.key] !== formReadFingerprint(ctx.read(b))) fail('forms_setup', 'Publish and verify all configured Form choices before resuming intake.');
        try {
          props.setProperty(FORMS_PROPERTIES.intakePause, 'false'); if (props.getProperty(FORMS_PROPERTIES.intakePause) !== 'false') fail('forms_pause', 'The intake gate did not persist.');
          for (const b of ctx.config.forms) { const accept = state.canAccept?.[b.key] === true; services.FormApp.openById(b.formId).setAcceptingResponses(accept); if (ctx.read(b).acceptingResponses !== accept) fail('forms_pause', 'A managed Form did not retain its intake state.'); }
        } catch (error) { paused(FORMS_PROPERTIES.intakePause); for (const b of ctx.config.forms) { try { services.FormApp.openById(b.formId).setAcceptingResponses(false); } catch {} } throw error; }
        return { status: 'intake-enabled' };
      }); },
    flush() { const ctx = context(); if (!ctx || !ctx.intakeEnabled()) return { status: 'paused' };
      if(services.scheduled&&!services.scheduled.availability(ctx.config.principalId).acceptingCommands)return{status:'paused'};
      if(services.scheduled&&!services.scheduled.reconcile&&props.getProperty(FORMS_PROPERTIES.intakeWork)===idleMarker(ctx,ctx.config.intakeFileId))return{status:'idle',attempted:0};
      return lock(() => { ctx.isolation(); markWork(FORMS_PROPERTIES.intakeWork);return flushIntakes(ctx); }); },
    adoptClosedOriginals() {
      if (!production) fail('forms_setup', 'Use the dedicated original Form adapter.');
      const pin = production;
      return lock(() => {
        const ctx = context();
        if (!ctx || ctx.config.enabled || ctx.config.intakeEnabled) fail('forms_setup', 'Disable publication and intake before adoption.');
        ctx.isolation(true);
        const script = services.ScriptApp, originals = new Set(Object.values(pin.forms));
        const installed = script.getProjectTriggers().filter((t: any) =>
          t.getTriggerSource() === script.TriggerSource.FORMS && originals.has(t.getTriggerSourceId()));
        if (installed.length !== 3) fail('forms_setup', 'Verify the three original Form triggers before setup.');
        const store = ctx.storage<FormsState>(ctx.config.stateFileId), state = store.load();
        if (state.pending || state.claim || state.completed || state.environment !== 'production' || state.generation !== pin.generation)
          fail('forms_setup', 'The original publication checkpoint is unavailable.');
        const boundaries = new Set<number>();
        let emptyWindows = 0;
        for (const form of ctx.config.forms) {
          const uid = pin.triggers[form.key], editionId = state.current[form.key];
          const captured = installed.some((t: any) => t.getHandlerFunction() === 'receiveProductionForm' &&
            t.getTriggerSourceId() === form.formId && String(t.getUniqueId()) === uid && t.getEventType() === script.EventType.ON_FORM_SUBMIT);
          if (!captured) fail('forms_setup', 'The original Form trigger differs from its recorded binding.');
          const actual = ctx.read(form), edition = state.editions[editionId], windows = state.choiceWindows?.[form.key];
          if (actual.acceptingResponses || actual.settings.emailCollectionType !== 'VERIFIED')
            fail('forms_setup', 'Close the original Forms and verify Google email collection before setup.');
          if (!edition || edition.formId !== form.formId || edition.generation !== pin.generation || edition.resourceKey !== form.resourceKey ||
              actual.linkedSheetId !== pin.backendId || state.published?.[form.key] !== formReadFingerprint(actual) || !Array.isArray(windows))
            fail('forms_setup', 'Original Form choices or their response destination differ from the reviewed publication.');
          if (!windows.length) emptyWindows++;
          else if (windows.length === 1 && windows[0].editionId === editionId &&
              Number.isSafeInteger(windows[0].from) && windows[0].from > 0 && windows[0].from <= now()) boundaries.add(windows[0].from);
          else fail('forms_setup', 'The original Form already has a different submission boundary.');
        }
        if (emptyWindows !== 3 && (emptyWindows !== 0 || boundaries.size !== 1))
          fail('forms_setup', 'All original Forms must share one submission boundary.');
        const verifiedFrom = emptyWindows === 3 ? now() : [...boundaries][0];
        if (emptyWindows === 3) {
          for (const form of ctx.config.forms) state.choiceWindows![form.key].push({from:verifiedFrom,editionId:state.current[form.key]});
          store.save(state);
        }
        paused(FORMS_PROPERTIES.pause); paused(FORMS_PROPERTIES.intakePause);
        props.setProperty(FORMS_PROPERTIES.setup, JSON.stringify({bindings:ctx.signer.sha256(formsCanonical(ctx.config.forms)),ids:pin.triggers}));
        return {status:'ready-paused',triggers:installed.length,verifiedFrom};
      });
    },
    setup() {
      paused(FORMS_PROPERTIES.intakePause); markWork(FORMS_PROPERTIES.intakeWork);markWork(FORMS_PROPERTIES.publicationWork); const ctx = context(); if (!ctx) return fail('forms_configuration', 'Managed Forms are not configured.');
      return lock(() => { ctx.isolation(); const ids: Record<string, string> = {};
        for (const b of ctx.config.forms) {
          services.FormApp.openById(b.formId).setAcceptingResponses(false);
          if (ctx.read(b).settings.emailCollectionType !== 'VERIFIED') fail('forms_identity', 'All managed Forms must collect verified Google identity.');
          const handler = MANAGED_FORM_HANDLERS[b.key], triggers = services.ScriptApp.getProjectTriggers().filter((t: any) => t.getHandlerFunction() === handler);
          for (const t of triggers) {
            if (!ids[b.key] && t.getTriggerSourceId() === b.formId && t.getEventType() === services.ScriptApp.EventType.ON_FORM_SUBMIT && t.getTriggerSource() === services.ScriptApp.TriggerSource.FORMS) ids[b.key] = t.getUniqueId();
            else services.ScriptApp.deleteTrigger(t);
          }
          if (!ids[b.key]) ids[b.key] = services.ScriptApp.newTrigger(handler).forForm(b.formId).onFormSubmit().create().getUniqueId();
        }
        props.setProperty(FORMS_PROPERTIES.setup, JSON.stringify({ bindings: ctx.signer.sha256(formsCanonical(ctx.config.forms)), ids }));
        return { status: 'ready-paused', triggers: 3 };
      });
    },
    submit(key: ManagedFormBinding['key'], event: { source: { getId(): string }; response: { getId(): string }; triggerUid: string }) {
      const ctx = context(); if (!ctx || !ctx.intakeEnabled()) return { status: 'paused' };
      return lock(() => {
        ctx.isolation(); const binding = ctx.config.forms.find(b => b.key === key); if (!binding || event.source.getId() !== binding.formId) fail('forms_identity', 'Unexpected native Form source.');
        const setup = JSON.parse(props.getProperty(FORMS_PROPERTIES.setup) ?? 'null');
        if (production ? production.triggers[key] !== String(event.triggerUid) : (!setup || setup.bindings !== ctx.signer.sha256(formsCanonical(ctx.config.forms)) || setup.ids[key] !== event.triggerUid)) fail('forms_setup', 'Managed Form trigger setup must be verified.');
        const source = readNativeSubmission(ctx, binding, event.response.getId());
        if (production) {
          // The submit trigger retains the original reference until retry returns a terminal receipt.
          const pilot = props.getProperty('production.pilotRespondent');
          if (pilot !== null && (key === 'attendance' || !source.verifiedResponder ||
              !pilot || source.respondentEmail.trim().toLowerCase() !== pilot.trim().toLowerCase())) {
            return {status: 'awaiting-release'};
          }
        }
        const id = ctx.signer.sha256(formsCanonical([binding.formId, source.responseId, source.lastSubmittedTime]));
        const store = ctx.storage<IntakeState>(ctx.config.intakeFileId), journal = store.load();
        if (journal.version !== 1 || journal.environment !== ctx.config.environment || journal.generation !== ctx.config.generation) fail('forms_state', 'The intake journal belongs to another generation.');
        const previous=journal.entries[id]??ctx.retention?.get(`form-intake.${id}`) as IntakeEntry|undefined;
        if (previous) {
          if (previous.sourceHash !== ctx.signer.sha256(formsCanonical(source))) fail('forms_revision', 'A native response changed without a new revision.');
          if (previous.status !== 'captured') {
            if (production && previous.status === 'queued') {
              flushIntakes(ctx);
              return {status:store.load().entries[id].status,intakeId:id};
            }
            return { status:previous.status,intakeId:id };
          }
        }
        const entry: IntakeEntry = journal.entries[id] ?? { id, source, formKey: key, sourceHash: ctx.signer.sha256(formsCanonical(source)), status: 'captured', commands: [] };
        markWork(FORMS_PROPERTIES.intakeWork);journal.entries[id] = entry; store.save(journal); // Preserve even invalid or unenrolled submissions before interpretation.
        try {
          const input = interpretation(ctx, journal, binding, source);
          if (key === 'directory') {
            entry.directory = directoryDraftFromManagedForm(input);
            if (entry.directory.submitted.photoLink) verifyDirectoryPhoto(String(entry.directory.submitted.photoLink), (fileId, key) => api(`${drive(fileId)}?fields=id,mimeType,trashed`, undefined, 'get', key ? {'X-Goog-Drive-Resource-Keys': `${fileId}/${key}`} : {}));
            if (entry.directory.command) entry.commands.push({ command: entry.directory.command, path: '/v1/admin/commands', status: 'queued' });
            entry.status = entry.directory.status === 'pending-review' ? 'pending-review' : entry.commands.length ? 'queued' : 'committed';
          } else { entry.commands = commandsFromManagedForm(input).map(command => ({ command, path: '/v1/commands', status: 'queued' })); entry.status = 'queued'; }
        } catch (error) { entry.status = 'pending-review'; entry.issue = error instanceof AdapterError ? error.code : 'forms_review'; }
        store.save(journal); flushIntakes(ctx); const saved = store.load().entries[id] ?? ctx.retention?.get(`form-intake.${id}`) as IntakeEntry | undefined;
        if (!saved) fail('forms_state', 'The committed intake receipt is unavailable.'); return { status:saved.status, intakeId:id };
      });
    },
    replay(key: ManagedFormBinding['key'], responseId: string) {
      const ctx = context(); if (!ctx || !ctx.intakeEnabled()) return {status: 'paused'};
      const binding = ctx.config.forms.find(b => b.key === key), setup = JSON.parse(props.getProperty(FORMS_PROPERTIES.setup) ?? 'null');
      if (!binding || !setup?.ids?.[key]) fail('forms_setup', 'Verified managed trigger setup is required.');
      return this.submit(key, {source: {getId: () => binding.formId}, response: {getId: () => responseId}, triggerUid: setup.ids[key]});
    },
    reviewReplay(input: FormReplayReview) {
      const ctx = context(); if (!ctx) fail('forms_configuration', 'Managed Forms are not configured.');
      return reviewPending(ctx,input,activeOwner(ctx));
    },
    pendingReplayQueue() {
      const ctx = context(); if (!ctx) fail('forms_configuration', 'Managed Forms are not configured.'); activeOwner(ctx);
      return lock(() => { ctx.isolation(); const journal = ctx.storage<IntakeState>(ctx.config.intakeFileId).load();
        return Object.values(journal.entries).filter(e => e.formKey !== 'directory' && e.status === 'pending-review' && e.commands.length === 0).map(entry => {
          const binding = ctx.config.forms.find(b => b.key === entry.formKey); if (!binding) fail('forms_binding', 'A retained response has no reviewed Form binding.');
          return {...clone(entry),...reviewHashes(ctx,journal,entry,binding)};
        });
      });
    },
    reviewDirectory(input: { intakeId: string; reviewId: string; personId: string; expectedVersion: number; flightId: string | null; profile: DirectoryProfile }) {
      const ctx = context(); if (!ctx) fail('forms_configuration', 'Managed Forms are not configured.');
      return lock(() => {
        ctx.isolation(); const actor = reviewer(ctx);
        const store = ctx.storage<IntakeState>(ctx.config.intakeFileId), journal = store.load(), entry = journal.entries[input.intakeId];
        if (!entry || entry.formKey !== 'directory' || entry.commands.some(c => c.status === 'queued')) fail('forms_review', 'Resolve existing delivery before reviewing this Directory intake.');
        entry.directory ??= { draftId: `directory.${entry.id}`, source: entry.source, editionId: 'review-required', status: 'pending-review', submitted: {}, proposedFields: [] };
        if (input.profile.photoLink) verifyDirectoryPhoto(input.profile.photoLink, (id, key) => api(`${drive(id)}?fields=id,mimeType,trashed`, undefined, 'get', key ? {'X-Goog-Drive-Resource-Keys': `${id}/${key}`} : {}));
        const command = directoryReviewCommand({ ...input, draft: entry.directory, reviewerPrincipalId: actor.principalId, authenticatedReviewer: true,
          resourceKey: ctx.config.reviewResourceKey, config: ctx.adapter, signer: ctx.signer });
        if (entry.commands.some(c => c.command.commandId === command.commandId)) return { status: entry.status, intakeId: input.intakeId };
        markWork(FORMS_PROPERTIES.intakeWork);entry.commands.push({ command, path: '/v1/admin/commands', status: 'queued' }); entry.directory.status = 'ready'; entry.status = 'queued'; store.save(journal);
        return flushIntakes(ctx);
      });
    },
    directoryReviewQueue() { const ctx = context(); if (!ctx) fail('forms_configuration', 'Managed Forms are not configured.');
      return lock(() => { ctx.isolation(); reviewer(ctx); const journal = ctx.storage<IntakeState>(ctx.config.intakeFileId).load();
        return Object.values(journal.entries).filter(e => e.formKey === 'directory' && e.status !== 'committed').map(clone); }); },
    status() { const ctx = context(); if (!ctx) return { status: 'disabled' }; return lock(() => { ctx.isolation(); const journal = ctx.storage<IntakeState>(ctx.config.intakeFileId).load();
      return { enabled: ctx.enabled(), intakeEnabled: ctx.intakeEnabled(), counts: Object.values(journal.entries).reduce((out, e) => { out[e.status] = (out[e.status] ?? 0) + 1; return out; }, {} as Record<string, number>) }; }); },
  };
}
