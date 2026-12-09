// Run from the dedicated production adapter project as the SHAMROCK custodian.
function productionBindings_() {
  const project = ScriptApp.getScriptId();
  const account = Session.getEffectiveUser().getEmail();
  if (!account) throw Error('The custodian identity is unavailable.');
  const files = DriveApp.getFilesByName('SHAMROCK production bindings ' + project);
  if (!files.hasNext()) throw Error('Production bindings are missing.');
  const file = files.next();
  if (files.hasNext() || file.getOwner()?.getEmail() !== account || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      file.getEditors().some(user => user.getEmail() !== account) || file.getViewers().length ||
      file.getSize() > 32768) throw Error('Production bindings must be unique and custodian-private.');
  const config = JSON.parse(file.getBlob().getDataAsString());
  if (config.scriptId !== project || config.owner !== account || config.environment !== 'production') throw Error('Wrong production binding.');
  const roles = ['attendance', 'excusals', 'directory'];
  const ids = [config.mainId, config.backendId, config.managementId, ...roles.map(role => config.forms[role])];
  if (ids.some(id => typeof id !== 'string' || !/^[\w-]+$/.test(id)) || new Set(ids).size !== ids.length) throw Error('Invalid or duplicate binding.');
  return {config, account, project, roles, ids};
}

// Use the custodian's reviewed API project for Google REST requests. Never
// forward its quota attribution to the SHAMROCK Worker or other providers.
function productionGoogleHttp_(project) {
  if (project !== undefined && !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(project))
    throw Error('Invalid Google API project binding.');
  return {fetch(url, options) {
    if (!project || !/^https:\/\/(?:forms|sheets|www)\.googleapis\.com\//.test(url))
      return UrlFetchApp.fetch(url, options);
    return UrlFetchApp.fetch(url, {...options, headers:{...options.headers, 'X-Goog-User-Project':project}});
  }};
}

function inspectProductionApiAccess() {
  const {config} = productionOwner_();
  const api = productionGoogleHttp_(config.googleApiProject);
  const endpoints = [
    ['Forms', 'https://forms.googleapis.com/v1/forms/' + config.forms.attendance + '?fields=formId'],
    ['Sheets', 'https://sheets.googleapis.com/v4/spreadsheets/' + config.mainId + '?fields=spreadsheetId']
  ];
  for (const [name, url] of endpoints) {
    const result = api.fetch(url, {headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()},
      muteHttpExceptions:true,followRedirects:false});
    if (result.getResponseCode() !== 200) {
      const error = JSON.parse(result.getContentText()).error;
      const reason = error?.details?.find(d=>typeof d.reason==='string')?.reason || error?.errors?.[0]?.reason;
      throw Error(name + ' HTTP ' + result.getResponseCode() + ' (' + (/^[a-zA-Z_]{1,80}$/.test(reason || '') ? reason : 'unspecified') + ').');
    }
  }
  console.log('Original Forms and Sheets API access verified.');
}

function productionOwner_() {
  const bound = productionBindings_();
  if (Session.getActiveUser().getEmail() !== bound.account) throw Error('Use the custodian account in the script editor.');
  return bound;
}

function inspectProductionBindings() {
  const {config, project, roles, ids} = productionOwner_();
  const books = ids.slice(0, 3).map(id => {
    const book = SpreadsheetApp.openById(id);
    if (book.getId() !== id) throw Error('Workbook identity changed.');
    return {id, sheets: book.getSheets().map(sheet => sheet.getSheetId())};
  });
  const forms = roles.map(role => {
    const form = FormApp.openById(config.forms[role]);
    if (form.getId() !== config.forms[role] || form.getDestinationId() !== config.backendId) throw Error('Form or response destination changed.');
    return {role, id: form.getId(), destination: form.getDestinationId(), accepting: form.isAcceptingResponses(),
      items: form.getItems().map(item => {
        const result = {id: item.getId(), index: item.getIndex(), type: String(item.getType())};
        if (item.getType() === FormApp.ItemType.PAGE_BREAK) {
          const page = item.asPageBreakItem(), type = page.getPageNavigationType();
          result.continuation = type ? String(type) : null;
          result.target = type === FormApp.PageNavigationType.GO_TO_PAGE ? page.getGoToPage().getId() : null;
        }
        return result;
      })};
  });
  const receipt = {scriptId: project, generatedAt: new Date().toISOString(), books, forms,
    handlers: ScriptApp.getProjectTriggers().map(t => ({id:t.getUniqueId(), handler:t.getHandlerFunction()}))};
  DriveApp.createFile('SHAMROCK production binding receipt ' + project, JSON.stringify(receipt), MimeType.PLAIN_TEXT);
  console.log('Production workbooks, Form items, and section navigation verified. Receipt saved to your Drive.');
}


// Record original response references while the existing Google writer continues to operate.
// Each trigger is installed in this project under the custodian account. Re-running setup
// adopts a successfully created trigger after an interruption, without duplicating it.
function installProductionFormIntake() {
  const {config, roles, project} = productionOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    for (const role of roles) {
      const form = FormApp.openById(config.forms[role]);
      if (form.getId() !== config.forms[role] || form.getDestinationId() !== config.backendId)
        throw Error('Original Form identity or response destination changed.');
    }
    const props = PropertiesService.getScriptProperties();
    const name = 'receiveProductionForm';
    const existing = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === name);
    if (existing.some(t => !Object.values(config.forms).includes(t.getTriggerSourceId()) ||
        t.getTriggerSource() !== ScriptApp.TriggerSource.FORMS || t.getEventType() !== ScriptApp.EventType.ON_FORM_SUBMIT))
      throw Error('Unexpected production intake trigger binding.');
    const previous = props.getProperty('production.formIntake');
    if (previous) {
      const retained = JSON.parse(previous);
      if (retained.project !== project || retained.owner !== config.owner || !roles.every(role => {
        const b = retained.bindings[role];
        return b && b.formId === config.forms[role] && existing.some(t => t.getTriggerSourceId() === b.formId && String(t.getUniqueId()) === b.triggerUid);
      })) throw Error('The retained production intake binding changed.');
    }
    const bindings = {};
    for (const role of roles) {
      const id = config.forms[role], matches = existing.filter(t => t.getTriggerSourceId() === id);
      if (matches.length > 1) throw Error('Duplicate production intake triggers.');
      const trigger = matches[0] || ScriptApp.newTrigger(name).forForm(id).onFormSubmit().create();
      bindings[role] = {formId:id, triggerUid:String(trigger.getUniqueId())};
    }
    const readback = ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === name);
    if (readback.length !== roles.length || !roles.every(role => readback.some(t =>
        String(t.getUniqueId()) === bindings[role].triggerUid && t.getTriggerSourceId() === bindings[role].formId &&
        t.getTriggerSource() === ScriptApp.TriggerSource.FORMS && t.getEventType() === ScriptApp.EventType.ON_FORM_SUBMIT)))
      throw Error('Production intake trigger readback failed.');
    const pin = JSON.stringify({project,owner:config.owner,bindings});
    if (previous && previous !== pin) throw Error('The retained production intake binding changed.');
    props.setProperty('production.formIntake',pin);
    const receipt = {scriptId:project,mode:'capture-only',generatedAt:new Date().toISOString(),bindings};
    DriveApp.createFile('SHAMROCK production Form intake receipt ' + project, JSON.stringify(receipt), MimeType.PLAIN_TEXT);
    console.log('Verified three original Form intake triggers. Incoming response references will be retained.');
  } finally { lock.releaseLock(); }
}

function receiveProductionForm(event) {
  const props = PropertiesService.getScriptProperties();
  const pin = JSON.parse(props.getProperty('production.formIntake') || 'null');
  if (!pin || pin.project !== ScriptApp.getScriptId() || pin.owner !== Session.getEffectiveUser().getEmail())
    throw Error('Production Form intake binding is unavailable.');
  const formId = event.source.getId(), uid = String(event.triggerUid);
  const matches = Object.entries(pin.bindings).filter(([,b]) => b.formId === formId && b.triggerUid === uid);
  if (matches.length !== 1) throw Error('Unknown production Form trigger.');
  const responseId = event.response.getId(), time = event.response.getTimestamp().toISOString();
  if (typeof responseId !== 'string' || !responseId || responseId.length > 512) throw Error('Missing native response identity.');
  const reference = JSON.stringify({role:matches[0][0],formId,responseId,time});
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, reference, Utilities.Charset.UTF_8);
  const key = 'production.response.' + Utilities.base64EncodeWebSafe(bytes);
  // Duplicate deliveries write exactly the same value. Google's original Forms retain all answers.
  props.setProperty(key,reference);
  if (props.getProperty('production.dispatch')) productionForwardReference_(key, JSON.parse(reference), pin, props);
}

// Each managed attendance section consists of the roster checkboxes for one report.
// Google stores its exit on the *following* break. The last page submits naturally.
function productionRosterExits_(items) {
  const exits = [];
  let section = null;
  let questions = [];
  for (const item of items) {
    const type = item.getType();
    if (type !== FormApp.ItemType.PAGE_BREAK) {
      questions.push(type);
      continue;
    }
    if (section && questions.length && questions.every(t => t === FormApp.ItemType.CHECKBOX)) {
      exits.push({section:section.getId(), boundary:item.asPageBreakItem()});
    }
    section = item;
    questions = [];
  }
  return exits;
}

function finishProductionAttendanceNavigation() {
  const {config, project} = productionOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const form = FormApp.openById(config.forms.attendance);
    if (form.getId() !== config.forms.attendance || form.getDestinationId() !== config.backendId || form.isAcceptingResponses())
      throw Error('Expected the closed original Attendance Form.');
    const name = 'SHAMROCK production Attendance navigation ' + project;
    const files = DriveApp.getFilesByName(name);
    if (!files.hasNext()) throw Error('Reviewed Attendance navigation is missing.');
    const file = files.next();
    if (files.hasNext() || file.getOwner()?.getEmail() !== config.owner || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
        file.getEditors().some(u => u.getEmail() !== config.owner) || file.getViewers().length || file.getSize() > 65536)
      throw Error('Navigation plan must be unique and custodian-private.');
    const plan = JSON.parse(file.getBlob().getDataAsString());
    const items = form.getItems();
    const ids = items.map(i => i.getId() >>> 0);
    const exits = productionRosterExits_(items);
    const pairs = exits.map(e => [e.section >>> 0, e.boundary.getId() >>> 0]);
    if (plan.scriptId !== project || plan.formId !== form.getId() ||
        JSON.stringify(plan.itemIds) !== JSON.stringify(ids) || JSON.stringify(plan.rosterExits) !== JSON.stringify(pairs))
      throw Error('Original questions or reviewed roster navigation changed.');
    const allowed = [FormApp.PageNavigationType.CONTINUE, FormApp.PageNavigationType.SUBMIT];
    if (exits.some(e => !allowed.includes(e.boundary.getPageNavigationType()) && e.boundary.getPageNavigationType() != null))
      throw Error('A roster exit has an unexpected directed navigation.');
    // FormApp stores these exits independently of the REST question document.
    // Retain the first observation across partial writes and repeated publication.
    const props = PropertiesService.getScriptProperties();
    const restoreKey = 'production.attendanceNavigationBefore';
    const before = {project, formId:form.getId(), itemIds:ids,
      exits:exits.map(e => [e.boundary.getId() >>> 0, String(e.boundary.getPageNavigationType() || FormApp.PageNavigationType.CONTINUE)])};
    const saved = props.getProperty(restoreKey);
    if (!saved) {
      const serialized = JSON.stringify(before);
      props.setProperty(restoreKey, serialized);
      if (props.getProperty(restoreKey) !== serialized) throw Error('Could not retain the prior roster exits.');
    } else {
      const original = JSON.parse(saved);
      if (original.project !== project || original.formId !== before.formId ||
          JSON.stringify(original.itemIds) !== JSON.stringify(ids) ||
          JSON.stringify(original.exits.map(e => e[0])) !== JSON.stringify(before.exits.map(e => e[0])))
        throw Error('Retained roster exits belong to a different publication.');
    }
    for (const exit of exits) {
      if (exit.boundary.getPageNavigationType() !== FormApp.PageNavigationType.SUBMIT)
        exit.boundary.setGoToPage(FormApp.PageNavigationType.SUBMIT);
    }
    const actual = productionRosterExits_(form.getItems());
    if (form.isAcceptingResponses() || actual.length !== exits.length ||
        actual.some((e,i) => e.section !== exits[i].section || e.boundary.getId() !== exits[i].boundary.getId() ||
            e.boundary.getPageNavigationType() !== FormApp.PageNavigationType.SUBMIT))
      throw Error('Native roster exit readback failed.');
    DriveApp.createFile('SHAMROCK production Attendance navigation receipt ' + project,
      JSON.stringify({scriptId:project,formId:form.getId(),itemIds:ids,rosterExits:pairs,generatedAt:new Date().toISOString()}), MimeType.PLAIN_TEXT);
  } finally { lock.releaseLock(); }
}

// Before resuming legacy intake, restore the page exits while the reviewed
// post-publication questions are still present. The operator then restores REST items.
function restoreProductionAttendanceNavigation() {
  const {config, project} = productionOwner_();
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const props = PropertiesService.getScriptProperties();
    if (props.getProperty('production.dispatch')) throw Error('Disarm production intake before restoring legacy navigation.');
    const saved = JSON.parse(props.getProperty('production.attendanceNavigationBefore') || 'null');
    const form = FormApp.openById(config.forms.attendance);
    if (!saved || saved.project !== project || saved.formId !== form.getId() || form.getId() !== config.forms.attendance ||
        form.getDestinationId() !== config.backendId || form.isAcceptingResponses())
      throw Error('Expected reviewed navigation for the closed original Attendance Form.');
    const items = form.getItems(), exits = productionRosterExits_(items);
    if (JSON.stringify(items.map(i => i.getId() >>> 0)) !== JSON.stringify(saved.itemIds) ||
        exits.length !== saved.exits.length || exits.some((e,i) => {
          const [id, mode] = saved.exits[i];
          const current = String(e.boundary.getPageNavigationType() || FormApp.PageNavigationType.CONTINUE);
          return id !== (e.boundary.getId() >>> 0) || !['CONTINUE','SUBMIT'].includes(mode) ||
            (current !== mode && current !== 'SUBMIT');
        })) throw Error('The original roster or its navigation changed.');
    for (const [i, exit] of exits.entries()) {
      const mode = saved.exits[i][1];
      if (String(exit.boundary.getPageNavigationType() || FormApp.PageNavigationType.CONTINUE) !== mode)
        exit.boundary.setGoToPage(FormApp.PageNavigationType[mode]);
    }
    const actual = productionRosterExits_(form.getItems()).map(e => [e.boundary.getId() >>> 0,
      String(e.boundary.getPageNavigationType() || FormApp.PageNavigationType.CONTINUE)]);
    if (form.isAcceptingResponses() || JSON.stringify(actual) !== JSON.stringify(saved.exits))
      throw Error('Roster exit restoration could not be verified.');
    console.log('Verified the prior roster exits. The Attendance Form is still closed.');
  } finally { lock.releaseLock(); }
}

// Apps Script and the Forms REST API can issue different IDs for the same response.
function productionRestResponseId_(formId, response, project) {
  const time = response.getTimestamp().getTime();
  const email = String(response.getRespondentEmail() || '').trim().toLowerCase();
  if (!email || !Number.isFinite(time)) throw Error('A timestamp and verified respondent are required.');
  const api = productionGoogleHttp_(project), matches = new Set();
  const base = 'https://forms.googleapis.com/v1/forms/' + encodeURIComponent(formId) +
    '/responses?pageSize=500&fields=nextPageToken,responses(responseId,lastSubmittedTime,respondentEmail)&filter=' +
    encodeURIComponent('timestamp >= ' + new Date(time).toISOString());
  let token = '';
  for (let page=0; page<10; page++) {
    const result = api.fetch(base + (token ? '&pageToken=' + encodeURIComponent(token) : ''), {
      headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true, followRedirects:false
    });
    if (result.getResponseCode() !== 200) throw Error('Cannot verify original Form response metadata.');
    const data = JSON.parse(result.getContentText());
    for (const row of data.responses || []) {
      if (row.responseId && Date.parse(row.lastSubmittedTime) === time &&
          String(row.respondentEmail || '').trim().toLowerCase() === email) matches.add(row.responseId);
    }
    token = data.nextPageToken;
    if (!token) {
      if (matches.size !== 1) throw Error('A unique original Form response could not be verified.');
      return [...matches][0];
    }
  }
  throw Error('Original Form response verification exceeded its page budget.');
}

// The owner arms dispatch only at the fenced boundary. Historical captures belong to the baseline.
function productionForwardReference_(key, ref, intake, props) {
  const settings = JSON.parse(props.getProperty('production.dispatch') || 'null');
  if (!settings) return;
  const binding = intake.bindings[ref.role];
  if (!binding || binding.formId !== ref.formId || intake.project !== ScriptApp.getScriptId() ||
      intake.owner !== Session.getEffectiveUser().getEmail() || settings.project !== intake.project ||
      settings.owner !== intake.owner || !Number.isSafeInteger(settings.verifiedFrom) || !Number.isFinite(Date.parse(ref.time)))
    throw Error('The production response boundary changed.');
  if (Date.parse(ref.time) < settings.verifiedFrom) return;
  const runtime = productionFormsRuntime_(settings);
  const delivered = FormApp.openById(ref.formId).getResponse(ref.responseId);
  if (delivered.getId() !== ref.responseId || delivered.getTimestamp().toISOString() !== ref.time)
    throw Error('The retained original Form response changed.');
  const {config} = productionBindings_();
  const restId = productionRestResponseId_(ref.formId, delivered, config.googleApiProject);
  const result = runtime.submit(ref.role,{source:{getId:()=>ref.formId},response:{getId:()=>restId},triggerUid:binding.triggerUid});
  // The private Drive journal retains the source, exact command and receipt or review disposition.
  if (['committed','conflict','rejected','pending-review'].includes(result.status) && result.intakeId)
    props.deleteProperty(key);
  return result.status;
}

function retryProductionIntake(deadline = Date.now() + 90000) {
  const props = PropertiesService.getScriptProperties(), raw=props.getProperty('production.dispatch');
  if (!raw) return;
  const settings=JSON.parse(raw), intake=JSON.parse(props.getProperty('production.formIntake'));
  const entries=Object.entries(props.getProperties()).filter(([key])=>key.startsWith('production.response.'))
    .map(([key,value])=>({key,ref:JSON.parse(value)})).filter(e=>Date.parse(e.ref.time)>=settings.verifiedFrom)
    .sort((a,b)=>a.ref.time.localeCompare(b.ref.time) || a.key.localeCompare(b.key));
  const cursor=props.getProperty('production.retryCursor');
  const start=(entries.findIndex(e=>e.key===cursor)+1)%Math.max(1,entries.length);
  let errors=0;
  for(let n=0;n<Math.min(entries.length,3) && Date.now()<deadline;n++){
    const e=entries[(start+n)%entries.length];
    try{productionForwardReference_(e.key,e.ref,intake,props);}catch{errors++;}
    props.setProperty('production.retryCursor',e.key);
  }
  if(errors) throw Error('Production intake retained responses for another attempt.');
}

// Install only the disabled workbook configuration. The original writer is
// still authoritative until the separate production handoff.
function prepareProductionWorkbookControls() {
  const {project, account, config} = productionOwner_();
  const properties = PropertiesService.getScriptProperties();
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const files = DriveApp.getFilesByName('SHAMROCK production workbook controls ' + project);
    if (!files.hasNext()) throw Error('The reviewed workbook configuration is missing.');
    const bound = files.next();
    if (files.hasNext()) throw Error('The reviewed workbook configuration is ambiguous.');
    function readPrivate(file) {
      if (file.isTrashed() || file.getMimeType() !== 'application/json' || file.getSize() > 65536 ||
          file.getOwner()?.getEmail() !== account || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
          file.getViewers().length || file.getEditors().some(user => user.getEmail() !== account))
        throw Error('Use only the custodian-private workbook configuration.');
      return JSON.parse(file.getBlob().getDataAsString());
    }
    const pin = readPrivate(bound);
    const bridge = JSON.parse(properties.getProperty('production.bridgeReceipt') || 'null');
    if (!bridge || pin.project !== project || pin.owner !== account || bridge.project !== project ||
        pin.generation !== bridge.generation || pin.keyId !== bridge.keyId || pin.backendId !== config.backendId ||
        pin.main?.id !== config.mainId || pin.excusals?.id !== config.managementId)
      throw Error('The workbook configuration differs from the original resource bindings.');
    const ids = [bound.getId(),pin.configFileId,pin.inputConfigId,pin.permissionConfigId,pin.confirmationId,
      config.mainId,config.managementId,config.backendId,...Object.values(config.forms)];
    if (ids.some(id => typeof id !== 'string' || !/^[\w-]+$/.test(id)) || new Set(ids).size !== ids.length)
      throw Error('Each original resource and private control needs its own binding.');
    const configs = [pin.configFileId,pin.inputConfigId,pin.permissionConfigId].map(id => readPrivate(DriveApp.getFileById(id)));
    if (configs.some(c => c.enabled !== false || c.environment !== 'production' || c.generation !== pin.generation))
      throw Error('Only disabled production controls may be installed here.');
    const [front,input,permissions] = configs;
    const storage = [...ids,front.stateFileId,input.journalFileId,permissions.stateFileId];
    if (storage.some(id => typeof id !== 'string' || !/^[\w-]+$/.test(id)) || new Set(storage).size !== storage.length ||
        front.main.spreadsheetId !== config.mainId || front.supplemental?.excusals?.spreadsheetId !== config.managementId ||
        input.confirmation?.formId !== pin.confirmationId || permissions.resourceReview !== 'ORIGINAL_WORKBOOK_PERMISSIONS_REVIEWED')
      throw Error('Verify the independent journals, confirmation Form and workbook targets.');
    const value = JSON.stringify(pin);
    const prior = properties.getProperty('production.workbooks');
    if (prior && prior !== value) throw Error('The installed workbook bindings differ. Review the change.');
    if (!prior) properties.setProperty('production.workbooks',value);
    if (properties.getProperty('production.workbooks') !== value) throw Error('Workbook binding readback failed.');
    console.log('Disabled workbook controls verified.');
  } finally { lock.releaseLock(); }
}

// Installed only on the two original workbooks and the verified editor confirmation Form.
function productionWorkbooks_(scheduled) {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('production.workbooks');
  if (!raw) return null;
  const {config, project, account} = productionBindings_();
  const pin = JSON.parse(raw);
  if (pin.project !== project || pin.owner !== account || pin.backendId !== config.backendId ||
      pin.main?.id !== config.mainId || pin.excusals?.id !== config.managementId ||
      !Number.isSafeInteger(pin.generation) || pin.generation < 2 || !/^production\./.test(pin.keyId))
    throw Error('The production workbook bindings changed.');
  return SHAMROCKProduction.productionWorkbookAdapter({PropertiesService, Utilities, ScriptApp, Session, UrlFetchApp:productionGoogleHttp_(config.googleApiProject), FormApp, LockService, scheduled}, pin);
}

function shamrockV3NativeFrontendEdit(event) {
  return productionWorkbooks_()?.edit(event);
}

function shamrockV3NativeFrontendConfirm(event) {
  const props = PropertiesService.getScriptProperties();
  const pin = JSON.parse(props.getProperty('production.workbooks') || 'null');
  if (!pin || event.source.getId() !== pin.confirmationId) throw Error('Unexpected confirmation Form.');
  const ref = {formId:pin.confirmationId, responseId:event.response.getId(), time:event.response.getTimestamp().toISOString(), triggerUid:String(event.triggerUid)};
  if (typeof ref.responseId !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(ref.responseId))
    throw Error('Missing original Sheet confirmation response identity.');
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(ref), Utilities.Charset.UTF_8);
  const key = 'production.sheetConfirmation.' + Utilities.base64EncodeWebSafe(digest);
  props.setProperty(key,JSON.stringify(ref));
  return forwardProductionSheetConfirmation_(props,key,ref,productionWorkbooks_(),event.response);
}

function forwardProductionSheetConfirmation_(props,key,ref,books,response) {
  const pin = JSON.parse(props.getProperty('production.workbooks') || 'null');
  if (!pin || ref.formId!==pin.confirmationId || !books) throw Error('Original Sheet confirmation binding changed.');
  const {config} = productionBindings_();
  const form = FormApp.openById(ref.formId);
  const original = response || form.getResponse(ref.responseId);
  if (original.getId()!==ref.responseId || original.getTimestamp().toISOString()!==ref.time)
    throw Error('The retained Sheet confirmation response changed.');
  const id = productionRestResponseId_(ref.formId,original,config.googleApiProject);
  const result = books.confirm({source:form,triggerUid:ref.triggerUid,response:{getId:()=>id}});
  if (['committed','conflict','rejected','superseded'].includes(result?.status)) props.deleteProperty(key);
  return result;
}

function retryProductionSheetConfirmations_(props,books) {
  const entries = Object.entries(props.getProperties()).filter(([key])=>key.startsWith('production.sheetConfirmation.'));
  if (!entries.length) return;
  entries.sort(([a],[b])=>a.localeCompare(b));
  const cursorKey = 'production.lastSheetConfirmation';
  const offset = (entries.findIndex(([key])=>key===props.getProperty(cursorKey))+1)%entries.length;
  let deferred = false;
  for (let n=0;n<Math.min(entries.length,2);n++) {
    const [key,raw] = entries[(offset+n)%entries.length];
    try { forwardProductionSheetConfirmation_(props,key,JSON.parse(raw),books); }
    catch { deferred = true; }
    props.setProperty(cursorKey,key);
  }
  if (deferred) throw Error('Original Sheet confirmations remain queued for retry.');
}

// Replay one Google-verified response through the same frozen-edit and authority checks.
function retryProductionSheetConfirmation() {
  const {config} = productionOwner_();
  const pin = JSON.parse(PropertiesService.getScriptProperties().getProperty('production.workbooks') || 'null');
  const review = config.reviewedSheetConfirmation;
  if (!pin || !review || review.formId !== pin.confirmationId || review.generation !== pin.generation ||
      typeof review.responseId !== 'string' || !/^[A-Za-z0-9_-]{1,512}$/.test(review.responseId))
    throw Error('Select a verified response from the original Sheet confirmation Form.');
  const result = productionWorkbooks_().replayConfirmation(review.responseId);
  if (result?.status !== 'committed') throw Error('The confirmation is still pending. Inspect its original receipt before retrying.');
  console.log('Verified the committed spreadsheet decision against the original confirmation.');
}

// Install the vector mark's bundled PNG once. The regular publisher owns only cell values and charts.
function installProductionDashboardMark() {
  return embedProductionDashboardMark_(productionOwner_().config.mainId);
}

function embedProductionDashboardMark_(mainId) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const sheet = SpreadsheetApp.openById(mainId).getSheetByName('Dashboard');
    if (!sheet || sheet.getRange('A1').getValue() !== 'SHAMROCK Dashboard') throw Error('Unexpected Dashboard header.');
    const anchor = sheet.getRange('L1');
    const legacy = '=IMAGE("https://raw.githubusercontent.com/afrotc-det225/shamrock/a3925c35ba08a50c3d5bfb78af539ed0c7698d52/assets/brand/shamrock.png",4,36,35)';
    if (!anchor.isBlank() && anchor.getFormula() !== legacy) throw Error('Review the occupied logo cell.');
    const title = 'SHAMROCK Dashboard mark';
    const atAnchor = () => sheet.getImages().filter(image => image.getAnchorCell().getA1Notation() === 'L1');
    const images = atAnchor();
    if (images.length > 1 || (images.length && images[0].getAltTextTitle() !== title))
      throw Error('Review the existing Dashboard image.');
    const image = images[0] || sheet.insertImage(Utilities.newBlob(
      Utilities.base64Decode(SHAMROCKProduction.dashboardMarkPng()), 'image/png', 'shamrock.png'), 12, 1).setAltTextTitle(title);
    image.setWidth(35).setHeight(36).setAnchorCellXOffset(Math.max(0, Math.floor((sheet.getColumnWidth(12) - 35) / 2)))
      .setAnchorCellYOffset(Math.max(0, Math.floor((sheet.getRowHeight(1) - 36) / 2)));
    SpreadsheetApp.flush();
    const saved = atAnchor();
    if (saved.length !== 1 || saved[0].getAltTextTitle() !== title || saved[0].getWidth() !== 35 || saved[0].getHeight() !== 36)
      throw Error('The embedded Dashboard mark did not verify.');
    if (anchor.getFormula() === legacy) anchor.clearContent();
    SpreadsheetApp.flush();
    if (!anchor.isBlank()) throw Error('The logo cell still contains a value.');
    PropertiesService.getScriptProperties().setProperty('production.embeddedDashboardMark', mainId);
    console.log('Verified one embedded Dashboard mark and an empty logo cell.');
  } finally { lock.releaseLock(); }
}

function publishProductionWorkbooks() {
  return productionWorkbooks_()?.publish();
}

function retryProductionSheetEdits() {
  return productionWorkbooks_()?.flush();
}

function refreshProductionPermissions() {
  return productionWorkbooks_()?.refreshPermissions();
}

function applyProductionPermissionControl() {
  productionOwner_();
  return productionWorkbooks_()?.permissionControl();
}

function resumeProductionSheetInput() {
  productionOwner_();
  const runtime = productionWorkbooks_();
  if (!runtime) throw Error('Bind the original workbooks before resuming input.');
  return runtime.resume();
}

function installProductionSheetInput() {
  productionOwner_();
  const runtime = productionWorkbooks_();
  if (!runtime) throw Error('Bind the original workbooks and private checkpoint first.');
  return runtime.setup();
}

// Probe the same quota used by normal operational notifications without dispatching mail.
function inspectProductionMailQuota() {
  const {project} = productionOwner_();
  const remainingRecipients = MailApp.getRemainingDailyQuota();
  if (!Number.isSafeInteger(remainingRecipients) || remainingRecipients < 0)
    throw Error('Google did not return the remaining recipient allowance.');
  const result = {project, checkedAt: new Date().toISOString(), remainingRecipients};
  PropertiesService.getScriptProperties().setProperty('production.mailQuotaReceipt', JSON.stringify(result));
  console.log('Production mail quota verified. Remaining recipient allowance: ' + remainingRecipients);
  return remainingRecipients;
}

// The clock trigger is installed only after the legacy sender is retired.
// A missing release property is a cheap no-op during rehearsal and rollback.
// Activate normal intake and the verified mail checkpoint after the original-file pilot.
function finishProductionPilot() {
  const {account,project,config} = productionOwner_();
  const props = PropertiesService.getScriptProperties();
  const release = config.operationalRelease;
  const dispatch = JSON.parse(props.getProperty('production.dispatch') || 'null');
  if (!release || !dispatch || dispatch.owner !== account || dispatch.project !== project ||
      dispatch.generation !== release.generation || dispatch.backendId !== config.backendId ||
      !release.verifiedRequest || !release.directoryCommand || !release.pilotEmail)
    throw Error('Verify the native pilot and production bindings before release.');
  const pilot = props.getProperty('production.pilotRespondent');
  if (pilot !== null && pilot !== release.pilotEmail) throw Error('Unexpected pilot account.');
  const stateFile = DriveApp.getFileById(release.mailStateFileId);
  if (stateFile.isTrashed() || stateFile.getOwner()?.getEmail() !== account ||
      stateFile.getSharingAccess() !== DriveApp.Access.PRIVATE || stateFile.getViewers().length ||
      stateFile.getEditors().some(user=>user.getEmail()!==account) || stateFile.getSize()>1048576)
    throw Error('Verify the private production mail checkpoint.');
  const state = JSON.parse(stateFile.getBlob().getDataAsString());
  if (state.project!==project || state.generation!==dispatch.generation || state.environment!=='production' ||
      !state.delivery || typeof state.delivery!=='object' || Array.isArray(state.delivery))
    throw Error('Verify the production mail checkpoint generation.');
  const mail = JSON.stringify({project,owner:account,backendId:config.backendId,generation:dispatch.generation,
    principalId:'service:production-notices',keyId:dispatch.keyId,stateFileId:release.mailStateFileId});
  const previous = props.getProperty('production.mail');
  if (previous !== null && previous !== mail) throw Error('Another mail checkpoint is bound.');
  if (!previous) props.setProperty('production.mail',mail);
  props.deleteProperty('production.pilotRespondent');
  if (props.getProperty('production.pilotRespondent') !== null || props.getProperty('production.mail') !== mail)
    throw Error('Normal production controls did not persist.');
  console.log('Normal original Form intake and the private mail checkpoint are ready.');
}

function runProductionNotices() {
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty('production.mail');
  if (!raw) return {state:'paused'};
  const pin = JSON.parse(raw);
  const {account,project,config} = productionBindings_();
  if (pin.project !== project || pin.owner !== account || pin.backendId !== config.backendId ||
      pin.principalId !== 'service:production-notices' || !Number.isSafeInteger(pin.generation) || pin.generation < 2 ||
      !/^production\.[\w.-]+$/.test(pin.keyId) || !/^[\w-]+$/.test(pin.stateFileId)) throw Error('Invalid production mail binding.');
  const api = {
    config:{environment:'production',generation:pin.generation,baseUrl:'https://shamrock.det225.workers.dev',keyId:pin.keyId},
    principalId:pin.principalId,workerId:'original-google-mail',
    signer:SHAMROCKProduction.createGoogleSigner(Utilities,props.getProperty('SHAMROCK_V3_BRIDGE_SECRET')),
    transport:SHAMROCKProduction.createGoogleTransport(UrlFetchApp),nowSeconds:()=>Math.floor(Date.now()/1000)
  };
  function file() {
    const f=DriveApp.getFileById(pin.stateFileId);
    if(f.isTrashed() || f.getOwner()?.getEmail()!==account || f.getSharingAccess()!==DriveApp.Access.PRIVATE ||
       f.getViewers().length || f.getEditors().some(u=>u.getEmail()!==account) || f.getSize()>1048576)
      throw Error('The production mail checkpoint must be custodian-private.');
    return f;
  }
  function validate(value) {
    if (value?.environment!=='production' || value.generation!==pin.generation || value.project!==project ||
        !value.delivery || typeof value.delivery!=='object' || Array.isArray(value.delivery))
      throw Error('The mail checkpoint belongs to a different release.');
    return value;
  }
  const drive = productionGoogleHttp_(config.googleApiProject);
  const checkpointPath = '/drive/v3/files/' + encodeURIComponent(pin.stateFileId);
  function checkpointRequest(path, options = {}) {
    const response = drive.fetch('https://www.googleapis.com' + path, {
      ...options, headers:{Authorization:'Bearer ' + ScriptApp.getOAuthToken()}, muteHttpExceptions:true, followRedirects:false
    });
    if (response.getResponseCode() !== 200) throw Error('The production mail checkpoint request failed (HTTP ' + response.getResponseCode() + ').');
    return JSON.parse(response.getContentText());
  }
  const store=SHAMROCKProduction.createPrivateCheckpoint({
    version:()=>{file();return checkpointRequest(checkpointPath+'?fields=version').version;},
    read:()=>checkpointRequest(checkpointPath+'?alt=media'),
    write(value) {
      const receipt=checkpointRequest('/upload'+checkpointPath+'?uploadType=media&fields=id,version',
        {method:'patch',contentType:'application/json',payload:JSON.stringify(value)});
      if (receipt.id!==pin.stateFileId || !receipt.version) throw Error('The production mail checkpoint write was not acknowledged.');
    },
    validate,digest:value=>api.signer.sha256(JSON.stringify(value))
  });
  const enabled=()=>props.getProperty('production.mail')===raw;
  // Sunday closeout owns that week's reminder and final attendance decisions.
  const source={kind:'sheet',resourceKey:'sheet-main'};
  if(enabled()) SHAMROCKProduction.advanceSundayCloseout(api,source);
  SHAMROCKProduction.planNotificationWork(api,source,enabled(),true);
  const ports={
    api,lock:LockService.getScriptLock(),enabled,assertPrivateState:file,
    state:{load:()=>store.load().delivery,save:delivery=>store.save({environment:'production',generation:pin.generation,project,delivery})},
    newClaimId:()=>Utilities.getUuid(),provider:SHAMROCKProduction.createMailAppProvider(MailApp)
  };
  // One scheduled run can deliver the six Flight summaries before training.
  const until=Date.now()+180000;
  let result;
  for(let i=0;i<6 && Date.now()<until;i++){
    result=SHAMROCKProduction.flushNotificationDelivery(ports);
    if(result.state!=='sent' && result.state!=='routing-or-content-changed') return result;
  }
  return result;
}

function productionFormsRuntime_(settings, scheduled) {
  const props=PropertiesService.getScriptProperties();
  const {project,account,config,roles}=productionBindings_();
  const intake=JSON.parse(props.getProperty('production.formIntake')||'null');
  if (project!==settings.project || account!==settings.owner || settings.backendId!==config.backendId ||
      intake?.owner!==account || intake.project!==project ||
      roles.some(role=>intake.bindings[role]?.formId!==config.forms[role])) throw Error('Production Form publication binding changed.');
  const pin={...settings,forms:config.forms,triggers:Object.fromEntries(roles.map(role=>[role,intake.bindings[role].triggerUid]))};
  return SHAMROCKProduction.productionFormsIntake({PropertiesService,Utilities,ScriptApp,Session,UrlFetchApp:productionGoogleHttp_(config.googleApiProject),FormApp,LockService,scheduled},pin);
}

// Run after publishing and checking all original Forms, while they are closed.
function adoptProductionFormIntake() {
  const {project,account,config,roles}=productionOwner_();
  const props=PropertiesService.getScriptProperties(), lock=LockService.getScriptLock();
  let settings;
  lock.waitLock(20000);
  try {
    const bridge=JSON.parse(props.getProperty('production.bridgeReceipt')||'null');
    if (!bridge || bridge.project!==project) throw Error('Verify the installed production bridge first.');
    const files=DriveApp.getFilesByName('SHAMROCK production Form configuration');
    if (!files.hasNext()) throw Error('Missing private Form configuration.');
    const file=files.next();
    if (files.hasNext() || file.isTrashed() || file.getMimeType()!=='application/json' ||
        file.getOwner()?.getEmail()!==account || file.getSharingAccess()!==DriveApp.Access.PRIVATE ||
        file.getViewers().length || file.getEditors().some(u=>u.getEmail()!==account))
      throw Error('Verify the unique custodian-private Form configuration.');
    for (const role of roles) {
      const form=FormApp.openById(config.forms[role]);
      if (form.getId()!==config.forms[role] || form.getDestinationId()!==config.backendId || form.isAcceptingResponses())
        throw Error('Close the three original Forms at their existing response destination before adoption.');
    }
    const stable={project,owner:account,backendId:config.backendId,generation:bridge.generation,
      keyId:bridge.keyId,configFileId:file.getId(),publicationEnabled:true,
      ...(config.googleApiProject ? {googleApiProject:config.googleApiProject} : {})};
    const previous=props.getProperty('production.dispatch');
    settings=previous ? JSON.parse(previous) : {...stable,verifiedFrom:Date.now()};
    if (Object.entries(stable).some(([k,v])=>settings[k]!==v) || !Number.isSafeInteger(settings.verifiedFrom) || settings.verifiedFrom<=0)
      throw Error('The recorded production intake boundary differs.');
  } finally {lock.releaseLock();}
  const result=productionFormsRuntime_(settings).adoptClosedOriginals();
  const raw=JSON.stringify({...settings,verifiedFrom:result.verifiedFrom});
  const previous=props.getProperty('production.dispatch');
  if (previous && previous!==raw) throw Error('The adoption boundary changed during verification.');
  props.setProperty('production.dispatch',raw);
  if (props.getProperty('production.dispatch')!==raw) throw Error('Production dispatch binding readback failed.');
  return result;
}

function resumeProductionFormIntake() {
  productionOwner_();
  const settings=JSON.parse(PropertiesService.getScriptProperties().getProperty('production.dispatch')||'null');
  if (!settings) throw Error('Adopt the original Form intake before resuming it.');
  const runtime=productionFormsRuntime_(settings);
  runtime.resumePublication();
  return runtime.resumeIntake();
}

function refreshProductionFormChoices() {
  const settings=JSON.parse(PropertiesService.getScriptProperties().getProperty('production.dispatch')||'null');
  if (!settings?.publicationEnabled) return {status:'disabled'};
  return productionFormsRuntime_(settings).refresh();
}

// Run interactively as the custodian. Only response references leave the private intake journal.
function exportHeldProductionResponses() {
  const {account,project} = productionOwner_();
  const props = PropertiesService.getScriptProperties();
  const settings = JSON.parse(props.getProperty('production.dispatch') || 'null');
  if (!settings) return {status:'disabled'};
  const entries = productionFormsRuntime_(settings).pendingReplayQueue().map(entry => ({
    form:entry.formKey, responseId:entry.source.responseId, submittedAt:entry.source.lastSubmittedTime,
    verifiedEmail:entry.source.respondentEmail, issue:entry.issue, intakeId:entry.id,
    sourceHash:entry.sourceHash, entryHash:entry.entryHash, bindingHash:entry.bindingHash, principalHash:entry.principalHash
  }));
  const title = 'SHAMROCK held original Form responses ' + project;
  const files = DriveApp.getFilesByName(title);
  const file = files.hasNext() ? files.next() : DriveApp.createFile(title,'[]',MimeType.PLAIN_TEXT);
  if (files.hasNext() || file.getOwner()?.getEmail() !== account || file.getSharingAccess() !== DriveApp.Access.PRIVATE ||
      file.getEditors().some(user=>user.getEmail()!==account) || file.getViewers().length)
    throw Error('The held-response report must be unique and custodian-private.');
  file.setContent(JSON.stringify(entries,null,2));
  console.log('Held responses in the private report: ' + entries.length);
}

function reviewHeldProductionResponse() {
  productionOwner_();
  const props = PropertiesService.getScriptProperties();
  const settings = JSON.parse(props.getProperty('production.dispatch') || 'null');
  if (!settings) return {status:'disabled'};
  const review = JSON.parse(props.getProperty('production.responseReview') || 'null');
  const runtime = productionFormsRuntime_(settings);
  const result = runtime.reviewReplay(review);
  if (result.status === 'queued') runtime.flush();
  return {status:runtime.reviewReplay(review).status};
}

// One-use transfer to this project's Script Properties while original Google is
// authoritative. No active publisher, intake, scheduler or mail flag is set.
function prepareProductionBridge() {
  const {project,account,config}=productionOwner_();
  const props=PropertiesService.getScriptProperties(), lock=LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    if (['production.dispatch','production.workbooks','production.mail'].some(k=>props.getProperty(k)))
      throw Error('Use the running production configuration for an active deployment.');
    const files=DriveApp.getFilesByName('SHAMROCK private bridge transfer '+project);
    if(!files.hasNext()) throw Error('The one-use credential transfer is missing.');
    const file=files.next();
    if(files.hasNext() || file.getOwner()?.getEmail()!==account || file.getSharingAccess()!==DriveApp.Access.PRIVATE ||
       file.getViewers().length || file.getEditors().some(u=>u.getEmail()!==account) || file.getSize()>8192)
      throw Error('The credential transfer must be unique and custodian-private.');
    const value=JSON.parse(file.getBlob().getDataAsString()),now=Date.now();
    if(value.project!==project || value.owner!==account || value.backendId!==config.backendId || value.environment!=='production' ||
       !Number.isSafeInteger(value.generation) || value.generation<2 || value.keyId!=='production.google-web.g'+value.generation ||
       value.origin!=='https://shamrock.det225.workers.dev' || !/^[A-Za-z0-9]{64}$/.test(value.secret) ||
       !Number.isSafeInteger(value.expiresAt) || value.expiresAt<=now || value.expiresAt>now+1800000)
      throw Error('The credential transfer is expired or belongs to another deployment.');
    const key='SHAMROCK_V3_BRIDGE_SECRET',prior=props.getProperty(key);
    if(prior && prior!==value.secret) throw Error('A different production key is already installed.');
    props.setProperty(key,value.secret);
    if(props.getProperty(key)!==value.secret) throw Error('Production credential readback failed.');
    const digest=SHAMROCKProduction.createGoogleSigner(Utilities,value.secret).sha256(value.secret);
    props.setProperty('production.bridgeReceipt',JSON.stringify({project,generation:value.generation,keyId:value.keyId,digest,at:new Date().toISOString()}));
    file.setTrashed(true);
    if(!file.isTrashed()) throw Error('Verify cleanup of the private credential transfer.');
    console.log('Production bridge credential installed. Live inputs remain on their current writer.');
  } finally {lock.releaseLock();}
}

// Read the candidate through the same signed, paged transport used by the native publisher.
function verifyProductionCandidate() {
  const {project, account} = productionOwner_();
  const files = DriveApp.getFilesByName('SHAMROCK production candidate check ' + project);
  if (!files.hasNext()) throw Error('Candidate check configuration is missing.');
  const file = files.next();
  if (files.hasNext() || file.isTrashed() || file.getOwner()?.getEmail() !== account ||
      file.getSharingAccess() !== DriveApp.Access.PRIVATE || file.getViewers().length ||
      file.getEditors().some(user => user.getEmail() !== account) || file.getSize() > 8192)
    throw Error('Use one custodian-private candidate check file.');
  const pin = JSON.parse(file.getBlob().getDataAsString());
  const props = PropertiesService.getScriptProperties();
  const bridge = JSON.parse(props.getProperty('production.bridgeReceipt') || 'null');
  if (!bridge || bridge.project !== project || pin.project !== project || pin.generation !== bridge.generation ||
      pin.keyId !== bridge.keyId || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(pin.version) ||
      !/^google\.[a-f0-9]{64}$/.test(pin.inactivePrincipal) || !/^\d{4}-\d{2}-\d{2}$/.test(pin.asOfDate))
    throw Error('Candidate check bindings are invalid.');
  const config = {environment:'production', baseUrl:'https://shamrock.det225.workers.dev', generation:pin.generation, keyId:pin.keyId};
  const signer = SHAMROCKProduction.createGoogleSigner(Utilities, props.getProperty('SHAMROCK_V3_BRIDGE_SECRET'));
  const direct = SHAMROCKProduction.createGoogleTransport(UrlFetchApp);
  const pinned = {send: req => direct.send({...req, headers:{...req.headers,
    'Cloudflare-Workers-Version-Overrides':'shamrock="' + pin.version + '"'}})};
  const clock = () => Math.floor(Date.now()/1000);
  const service = 'service:google-projection', page = '/v1/admin/snapshot/page';
  const base = {environment:config.environment, generation:config.generation, principalId:service};
  function probe(transport, overrides, validKey) {
    const body = JSON.stringify({...base, ...overrides, section:'manifest', sections:[], offset:0, revision:null});
    const timestamp = String(clock()), signature = signer.hmacSha256(['POST',page,timestamp,signer.sha256(body)].join('\n'));
    return transport.send({method:'POST', url:config.baseUrl+page, body, headers:{'x-shamrock-key-id':config.keyId,
      'x-shamrock-timestamp':timestamp,'x-shamrock-signature':validKey ? signature : '0'.repeat(64)}}).status;
  }
  const checks = [probe(direct,{},true), probe(pinned,{},false), probe(pinned,{generation:pin.generation-1},true),
    probe(pinned,{principalId:pin.inactivePrincipal},true), probe(pinned,{},true)];
  if (JSON.stringify(checks) !== '[401,401,409,403,200]') throw Error('Candidate routing and authorization returned HTTP ' + checks.join(', '));
  const reader = SHAMROCKProduction.createPagedFrontendTransport(pinned,config,signer,clock);
  const snapshot = JSON.parse(reader.send({method:'POST',url:config.baseUrl+'/v1/admin/snapshot',body:JSON.stringify(base),headers:{}}).body);
  const report = SHAMROCKProduction.buildCoherentFrontendReporting(snapshot,pin.asOfDate);
  const rows = report.matrices.find(m => m.termId === report.currentTermId).rows;
  const marks = [], rates = [];
  for (const row of rows) {
    for (const cell of row.cells) marks.push(JSON.stringify([row.personId,cell.eventId,cell.effectiveCode]));
    rates.push(JSON.stringify([row.personId,...[row.overall.percentage,row.llab.percentage].map(v => v === null ? null : Math.round(v*1e9))]));
  }
  const result = {version:pin.version,revision:snapshot.revision,checks,at:new Date().toISOString(),marks:marks.length,
    rates:rates.length*2,requests:snapshot.requests.length,contacts:snapshot.leadership.length,
    marksDigest:signer.sha256(JSON.stringify(marks.sort())),ratesDigest:signer.sha256(JSON.stringify(rates.sort()))};
  file.setContent(JSON.stringify({...pin,result}));
  console.log('Candidate attendance and access checks finished. Comparison receipt saved.');
}

// Install after the original-file handoff. A retained trigger must match the
// current project and owner before it may run or be reused by the installer.
function installProductionSchedules() {
  const {project, account} = productionOwner_();
  const props = PropertiesService.getScriptProperties();
  const bridge = JSON.parse(props.getProperty('production.bridgeReceipt') || 'null');
  const dispatch = JSON.parse(props.getProperty('production.dispatch') || 'null');
  const books = JSON.parse(props.getProperty('production.workbooks') || 'null');
  if (!bridge || ![dispatch, books].every(p => p && p.project === project &&
      p.owner === account && p.generation === bridge.generation && p.keyId === bridge.keyId))
    throw Error('Adopt the original Forms and workbooks before scheduling maintenance.');
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    for (const [handler, minutes] of [['runProductionPublication',5], ['runScheduledProductionNotices',15]]) {
      const key = 'production.clock.' + handler;
      const retained = props.getProperty(key);
      const find = () => ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === handler);
      const valid = t => t.getTriggerSource() === ScriptApp.TriggerSource.CLOCK && t.getEventType() === ScriptApp.EventType.CLOCK;
      const current = find();
      if (current.length > 1 || current.some(t => !valid(t)) ||
          (retained && (current.length !== 1 || String(current[0].getUniqueId()) !== retained)))
        throw Error('The scheduled production trigger differs from its receipt.');
      if (!current.length) ScriptApp.newTrigger(handler).timeBased().everyMinutes(minutes).create();
      const actual = find();
      if (actual.length !== 1 || !valid(actual[0])) throw Error('Scheduled trigger installation was not verified.');
      props.setProperty(key, String(actual[0].getUniqueId()));
    }
  } finally { lock.releaseLock(); }
}

function productionClock_(handler, event) {
  const retained = PropertiesService.getScriptProperties().getProperty('production.clock.' + handler);
  if (!retained || !event || String(event.triggerUid) !== retained)
    throw Error('Use the installed production clock trigger.');
}

function runScheduledProductionNotices(event) {
  productionClock_('runScheduledProductionNotices', event);
  return runProductionNotices();
}

function runProductionPublication(event) {
  productionClock_('runProductionPublication', event);
  try { rotateProductionBridgeFromPrivateFile_(); } catch (_) { console.warn('Bridge rotation pickup remains unverified.'); }
  const props = PropertiesService.getScriptProperties();
  const pin = JSON.parse(props.getProperty('production.dispatch') || 'null');
  if (!pin) return {status:'paused'};
  const config = {environment:'production', baseUrl:'https://shamrock.det225.workers.dev',
    generation:pin.generation, keyId:pin.keyId};
  const hour = String(Math.floor(Date.now()/3600000));
  const scheduled = {reconcile:props.getProperty('production.publicationHour') !== hour,
    availability:SHAMROCKProduction.createEffectAvailabilityProbe({PropertiesService, Utilities, UrlFetchApp}, () => Math.floor(Date.now()/1000), config)};
  if (!scheduled.availability('service:google-projection').acceptingCommands) return {status:'paused'};
  const books = productionWorkbooks_(scheduled);
  if (!books) throw Error('The production workbook publisher is unbound.');
  const forms = productionFormsRuntime_(pin, scheduled);
  return runProductionPublicationStages_(props, books, forms, pin, scheduled, hour);
}

// Do not start another provider stage after the soft budget. A provider request
// already in progress can still run until Google's hard timeout.
function runProductionPublicationStages_(props, books, forms, pin, scheduled, hour) {
  const started = Date.now();
  const mayStart = () => Date.now() - started < 120000;
  const deferred = [], failures = [];
  function stage(name, work) {
    if (!mayStart()) { deferred.push(name); return; }
    try { return work(); }
    catch (error) {
      const code = error?.code;
      const safeCode = typeof code === 'string' && /^[a-z_]{1,64}$/.test(code) ? ' (' + code + ')' : '';
      failures.push(name + safeCode);
    }
  }

  stage('original Form intake', () => retryProductionIntake(started + 45000));
  stage('queued Form deliveries', () => forms.flush());
  stage('reviewed spreadsheet permission controls', () => books.permissionControl());
  const permissions = stage('spreadsheet permissions', () => books.refreshPermissions());
  if (permissions?.status === 'superseded')
    stage('current spreadsheet permissions', () => books.refreshPermissions());

  function workbookStages() {
    if (props.getProperty('SHAMROCK_V3_PERMISSION_FENCED') !== null) {
      deferred.push('workbook publication');
      return;
    }
    const frontend = stage('workbook publication', () => books.publish());
    stage('spreadsheet edits', () => books.flush({force:frontend?.status === 'published-with-drafts'}));
    stage('spreadsheet confirmations', () => retryProductionSheetConfirmations_(props,books));
  }

  const formsFirst = props.getProperty('production.formsRefreshDeferred') === 'true';
  const formRefresh = () => {
    if (!pin.publicationEnabled) return;
    if (!mayStart()) { deferred.push('Form choices'); props.setProperty('production.formsRefreshDeferred','true'); return; }
    props.deleteProperty('production.formsRefreshDeferred');
    stage('Form choices', () => forms.refresh());
  };
  if (formsFirst) formRefresh();
  workbookStages();
  if (!formsFirst) formRefresh();

  const mainId = JSON.parse(props.getProperty('production.workbooks')).main.id;
  if (props.getProperty('production.embeddedDashboardMark') !== mainId)
    stage('Dashboard mark', () => embedProductionDashboardMark_(mainId));
  if (failures.length) throw Error('Production automation needs attention: ' + failures.join(', ') + '.');
  if (deferred.length) return {status:'deferred', stages:deferred};
  if (scheduled.reconcile) props.setProperty('production.publicationHour', hour);
  return {status:'complete'};
}

// Temporary owner-only bridge credential transition. Remove after pickup.
function rotateProductionBridgeFromPrivateFile_() {
  const project = ScriptApp.getScriptId();
  const files = DriveApp.getFilesByName('SHAMROCK production bridge rotation ' + project);
  if (!files.hasNext()) return;
  const file = files.next();
  if (file.isTrashed()) return;
  const {account} = productionBindings_();
  if (files.hasNext() || file.getOwner()?.getEmail() !== account ||
      file.getSharingAccess() !== DriveApp.Access.PRIVATE || file.getViewers().length ||
      file.getEditors().some(editor => editor.getEmail() !== account) || file.getSize() > 4096) return;
  const request = JSON.parse(file.getBlob().getDataAsString());
  if (request.status !== 'prepared' || request.project !== project || request.generation !== 2 ||
      !Number.isSafeInteger(request.expires) || request.expires <= Date.now() ||
      !/^[a-f0-9]{64}$/.test(request.secret)) return;
  const properties = PropertiesService.getScriptProperties();
  const pin = JSON.parse(properties.getProperty('production.dispatch') || 'null');
  if (!pin || pin.generation !== request.generation || pin.project !== project || pin.keyId !== request.keyId) return;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return;
  try {
    const path = '/v1/admin/effects/availability';
    const body = JSON.stringify({environment:'production',generation:pin.generation,principalId:'service:google-projection'});
    const stamp = String(Math.floor(Date.now() / 1000));
    const signer = SHAMROCKProduction.createGoogleSigner(Utilities, request.secret);
    const reply = UrlFetchApp.fetch('https://shamrock.det225.workers.dev' + path,{
      method:'post',contentType:'application/json',payload:body,
      headers:{'x-shamrock-key-id':pin.keyId,'x-shamrock-timestamp':stamp,
        'x-shamrock-signature':signer.hmacSha256('POST\n'+path+'\n'+stamp+'\n'+signer.sha256(body))},
      muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true
    });
    if (reply.getResponseCode() !== 200 || JSON.parse(reply.getContentText()).acceptingCommands !== true) return;
    const property = 'SHAMROCK_V3_BRIDGE_SECRET';
    properties.setProperty(property,request.secret);
    if (properties.getProperty(property) !== request.secret) throw Error('Credential readback failed.');
    file.setContent(JSON.stringify({status:'applied',project,generation:pin.generation,at:new Date().toISOString()}));
  } finally {
    lock.releaseLock();
  }
}
