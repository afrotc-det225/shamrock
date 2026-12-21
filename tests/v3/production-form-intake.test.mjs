import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import test from 'node:test';

const source=await readFile(new URL('../../apps/google-adapter/production/Cutover.gs',import.meta.url),'utf8');
function fixture() {
  const forms={attendance:'form-a',excusals:'form-e',directory:'form-d'};
  const triggers=[], properties=new Map(), receipts=[];
  const config={scriptId:'project',owner:'custodian@example.invalid',environment:'production',mainId:'main',backendId:'back',managementId:'manage',forms};
  const user={getEmail:()=>config.owner};
  const file={getOwner:()=>user,getSharingAccess:()=>'private',getEditors:()=>[],getViewers:()=>[],getSize:()=>200,getBlob:()=>({getDataAsString:()=>JSON.stringify(config)})};
  let interrupt=false;
  const script={getScriptId:()=>config.scriptId,TriggerSource:{FORMS:'FORMS'},EventType:{ON_FORM_SUBMIT:'SUBMIT'},getProjectTriggers:()=>triggers.slice(),
    newTrigger:handler=>({forForm:id=>({onFormSubmit:()=>({create:()=>{
      if(interrupt && triggers.length===1)throw Error('interrupted');
      const uid='uid-'+id;
      const t={getHandlerFunction:()=>handler,getTriggerSourceId:()=>id,getTriggerSource:()=>'FORMS',getEventType:()=>'SUBMIT',getUniqueId:()=>uid};
      triggers.push(t);return t;
    }})})})};
  const ctx=vm.createContext({ScriptApp:script,Session:{getEffectiveUser:()=>user,getActiveUser:()=>user},
    DriveApp:{Access:{PRIVATE:'private'},getFilesByName:()=>{let next=true;return {hasNext:()=>next,next:()=>{next=false;return file;}};},createFile:(name,data)=>receipts.push(JSON.parse(data))},
    FormApp:{openById:id=>({getId:()=>id,getDestinationId:()=>config.backendId})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})},MimeType:{PLAIN_TEXT:'text/plain'},
    Utilities:{DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(alg,s)=>createHash(alg).update(s).digest(),base64EncodeWebSafe:b=>b.toString('base64url')},
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)})}});
  vm.runInContext(source,ctx);
  return {ctx,forms,triggers,properties,receipts,interrupt:value=>{interrupt=value;}};
}

test('owner installs three capture-only triggers, resumes partial installation, and deduplicates genuine deliveries',()=>{
  const f=fixture();
  f.interrupt(true);assert.throws(()=>f.ctx.installProductionFormIntake(),/interrupted/);
  assert.equal(f.triggers.length,1);assert.equal(f.properties.size,0);
  f.interrupt(false);f.ctx.installProductionFormIntake();f.ctx.installProductionFormIntake();
  assert.equal(f.triggers.length,3);assert.equal(f.receipts.at(-1).mode,'capture-only');
  const event={source:{getId:()=>f.forms.excusals},triggerUid:'uid-'+f.forms.excusals,
    response:{getId:()=>'fictional-response',getTimestamp:()=>new Date('2026-01-02T03:04:05Z')}};
  f.ctx.receiveProductionForm(event);f.ctx.receiveProductionForm(event);
  assert.equal(f.properties.size,2);
  assert.throws(()=>f.ctx.receiveProductionForm({...event,triggerUid:'wrong'}),/Unknown/);
  assert.equal(f.properties.size,2);
  f.triggers.pop();
  assert.throws(()=>f.ctx.installProductionFormIntake(),/retained/);assert.equal(f.triggers.length,2);
});

test('original Form submissions use the same custodian-bound runtime as publication',()=>{
  const f=fixture();
  f.ctx.installProductionFormIntake();
  const pin={project:'project',owner:'custodian@example.invalid',backendId:'back',verifiedFrom:0};
  f.properties.set('production.dispatch',JSON.stringify(pin));
  const original={getId:()=>'test-response',getTimestamp:()=>new Date('2026-01-02T03:04:05Z')};
  f.ctx.FormApp.openById=()=>({getResponse:()=>original});
  f.ctx.productionRestResponseId_=()=>'rest-response';
  let calls=0;
  f.ctx.productionFormsRuntime_=settings=>{
    assert.deepEqual({...settings},pin);
    return {submit:(role,event)=>{
      assert.equal(role,'excusals');
      assert.equal(event.response.getId(),'rest-response');
      assert.equal(event.source.getId(),f.forms.excusals);
      calls++;
      return {status:'awaiting-release'};
    }};
  };
  f.ctx.receiveProductionForm({source:{getId:()=>f.forms.excusals},triggerUid:'uid-'+f.forms.excusals,
    response:{getId:()=>'test-response',getTimestamp:()=>new Date('2026-01-02T03:04:05Z')}});
  assert.equal(calls,1);
});

test('REST response resolution verifies exact time and mailbox, including all pages and ambiguity',()=>{
  const {ctx}=fixture(),time='2026-12-02T00:00:00.123Z',submitted={getTimestamp:()=>new Date(time),getRespondentEmail:()=>'Cadet@example.invalid'};
  const record={responseId:'rest-id',lastSubmittedTime:'2026-12-02T00:00:00.123550Z',respondentEmail:'cadet@example.invalid'};
  ctx.ScriptApp.getOAuthToken=()=>'fixture';
  let other={...record,respondentEmail:'different@example.invalid',responseId:'other'};
  ctx.productionGoogleHttp_=()=>({fetch:url=>({getResponseCode:()=>200,getContentText:()=>JSON.stringify(
    url.includes('pageToken=next')?{responses:[record]}:{responses:[other],nextPageToken:'next'})})});
  assert.equal(ctx.productionRestResponseId_('form-e',submitted,'project'),'rest-id');
  other={...record,responseId:'distinct'};
  assert.throws(()=>ctx.productionRestResponseId_('form-e',submitted,'project'),/unique/);
  assert.throws(()=>ctx.productionRestResponseId_('form-e',{...submitted,getTimestamp:()=>new Date(0)},'project'),/unique/);
});

test('a checkbox roster submits at the following break, including before an unrelated branch', () => {
  const {ctx} = fixture();
  const types = {PAGE_BREAK:'page', CHECKBOX:'checkbox', MULTIPLE_CHOICE:'radio'};
  ctx.FormApp.ItemType = types;
  const item = (id, type) => ({getId:()=>id, getType:()=>type, asPageBreakItem(){return this;}});
  const items = [item(1,'radio'),item(2,'page'),item(3,'checkbox'),item(4,'page'),item(5,'radio'),
    item(6,'page'),item(7,'checkbox')];
  const exits = Array.from(ctx.productionRosterExits_(items), e => [e.section,e.boundary.getId()]);
  assert.deepEqual(exits, [[2,4]]);
});

test('binding disabled original workbook controls is repeatable and never installs a second writer',()=>{
  const f=fixture();
  const owner='custodian@example.invalid', bridge={project:'project',generation:2,keyId:'production.fixture'};
  const pin={...bridge,owner,backendId:'back',main:{id:'main'},excusals:{id:'manage'},configFileId:'front',
    inputConfigId:'input',permissionConfigId:'access',confirmationId:'confirm'};
  const docs={control:pin,front:{main:{spreadsheetId:'main'},supplemental:{excusals:{spreadsheetId:'manage'}},stateFileId:'state'},
    input:{confirmation:{formId:'confirm'},journalFileId:'journal'},access:{resourceReview:'ORIGINAL_WORKBOOK_PERMISSIONS_REVIEWED',stateFileId:'policy'}};
  const user={getEmail:()=>owner};
  const file=id=>({getId:()=>id,isTrashed:()=>false,getMimeType:()=>'application/json',getSize:()=>1024,
    getOwner:()=>user,getSharingAccess:()=>'private',getViewers:()=>[],getEditors:()=>[],
    getBlob:()=>({getDataAsString:()=>JSON.stringify(id==='control'?pin:{environment:'production',generation:2,enabled:false,...docs[id]})})});
  const lookup=f.ctx.DriveApp.getFilesByName;
  f.ctx.DriveApp.getFilesByName=name=>{
    if(!name.includes('workbook controls'))return lookup(name);
    let available=true;return {hasNext:()=>available,next:()=>{available=false;return file('control');}};
  };
  f.ctx.DriveApp.getFileById=file;
  f.properties.set('production.bridgeReceipt',JSON.stringify(bridge));
  f.ctx.prepareProductionWorkbookControls();f.ctx.prepareProductionWorkbookControls();
  assert.deepEqual(JSON.parse(f.properties.get('production.workbooks')),pin);
  assert.equal(f.triggers.length,0);
  assert.equal(f.properties.size,2);
  docs.front.enabled=true;assert.throws(()=>f.ctx.prepareProductionWorkbookControls(),/disabled/);
  delete docs.front.enabled;docs.access.stateFileId='journal';
  assert.throws(()=>f.ctx.prepareProductionWorkbookControls(),/independent journals/);
});

test('the legacy standby serves the web menu and leaves all writer and scheduler callbacks inert',async()=>{
 const source=await readFile(new URL('../../apps/google-adapter/production/LegacyStandby.gs',import.meta.url),'utf8');
 const calls=[];
 const menu={addItem(label,handler){calls.push([label,handler]);return menu;},addToUi(){}};
 const ctx=vm.createContext({SpreadsheetApp:{getUi:()=>({createMenu:()=>menu})}});
 vm.runInContext(source,ctx);
 for(const handler of ['onAttendanceFormSubmit','onExcusalsFormSubmit','onDirectoryFormSubmit','onFrontendEdit',
   'onBackendEdit','onExcusalsManagementEdit','sendDailyEventAttendanceNotices','sendSundayAttendanceCloseout',
   'reconcilePendingDirectoryEdits','cleanupExpiredTransitionArchivesV2']) {
   assert.equal(ctx[handler]({}),undefined);
 }
 assert.deepEqual(calls,[]);
 ctx.onBackendOpen();assert.deepEqual(calls,[['Open SHAMROCK','openShamrockPanel']]);
});

test('custodian exports minimal pending references only to a private report from the bound production journal',()=>{
  const f=fixture();
  f.ctx.installProductionFormIntake();
  f.properties.set('production.dispatch',JSON.stringify({project:'project',owner:'custodian@example.invalid',backendId:'back'}));
  f.ctx.UrlFetchApp={};
  const entry={formKey:'attendance',id:'held',source:{responseId:'response',lastSubmittedTime:'2026-12-01T12:00:00Z',
    respondentEmail:'alternate@example.invalid',answers:{private:'sensitive answer'}},sourceHash:'source',
    entryHash:'entry',principalHash:'principal',bindingHash:'binding',issue:'confirmation_required'};
  let content,shared=false;
  const report={getOwner:f.ctx.Session.getEffectiveUser,getSharingAccess:()=>'private',getEditors:()=>[],
    getViewers:()=>shared?[{}]:[],setContent:s=>{content=JSON.parse(s);}};
  const lookup=f.ctx.DriveApp.getFilesByName;
  f.ctx.DriveApp.getFilesByName=name=>{
    if(!name.startsWith('SHAMROCK held original Form responses '))return lookup(name);
    let available=true;
    return {hasNext:()=>available,next:()=>{available=false;return report;}};
  };
  f.ctx.SHAMROCKProduction={productionFormsIntake:(services,pin)=>{
    assert.equal(pin.triggers.attendance,'uid-form-a');
    return {pendingReplayQueue:()=>[entry]};
  }};
  f.ctx.exportHeldProductionResponses();
  assert.equal(content[0].intakeId,entry.id);
  assert.equal(content[0].verifiedEmail,entry.source.respondentEmail);
  assert(!JSON.stringify(content).includes('sensitive answer'));
  shared=true;
  assert.throws(()=>f.ctx.exportHeldProductionResponses(),/private/);
  f.ctx.Session.getActiveUser=()=>({getEmail:()=>''});
  assert.throws(()=>f.ctx.exportHeldProductionResponses(),/custodian/);
});

test('production clocks resume partial installation, accept only their own trigger, and pause before any projection', () => {
  const f=fixture(), pin={project:'project',owner:'custodian@example.invalid',generation:2,keyId:'production.test'};
  for(const k of ['production.dispatch','production.workbooks','production.bridgeReceipt']) f.properties.set(k,JSON.stringify(pin));
  f.ctx.ScriptApp.TriggerSource.CLOCK='CLOCK';
  f.ctx.ScriptApp.EventType.CLOCK='CLOCK';
  const intervals=[];
  f.ctx.ScriptApp.newTrigger=handler=>({timeBased:()=>({everyMinutes:minutes=>({create:()=>{
    const t={getHandlerFunction:()=>handler,getTriggerSource:()=>'CLOCK',getEventType:()=>'CLOCK',getUniqueId:()=>handler+'-uid'};
    intervals.push(minutes); f.triggers.push(t); return t;
  }})})});
  f.ctx.installProductionSchedules(); f.ctx.installProductionSchedules();
  assert.deepEqual(intervals,[5,15]);
  assert.throws(()=>f.ctx.runProductionPublication({triggerUid:'wrong'}),/installed production clock/);
  f.ctx.UrlFetchApp={};
  f.ctx.SHAMROCKProduction={createEffectAvailabilityProbe:(_services,_clock,config)=>{
    assert.equal(config.environment,'production');
    return principal=>{assert.equal(principal,'service:google-projection');return {acceptingCommands:false};};
  }};
  assert.equal(f.ctx.runProductionPublication({triggerUid:'runProductionPublication-uid'}).status,'paused');
  assert.equal(f.ctx.runScheduledProductionNotices({triggerUid:'runScheduledProductionNotices-uid'}).state,'paused');
  f.triggers.pop(); assert.throws(()=>f.ctx.installProductionSchedules(),/differs from its receipt/);
});

test('an idle production publication tick passes one bounded probe to both original-file publishers',()=>{
  const f=fixture(), pin={generation:2,keyId:'production.test',publicationEnabled:true},calls=[];
  f.properties.set('production.dispatch',JSON.stringify(pin));
  f.properties.set('production.clock.runProductionPublication','clock');
  f.ctx.UrlFetchApp={};f.ctx.SHAMROCKProduction={createEffectAvailabilityProbe:()=>()=>({acceptingCommands:true})};
  let hints;
  f.ctx.retryProductionIntake=()=>calls.push('intake');
  f.ctx.retryProductionSheetConfirmations_=()=>calls.push('confirmations');
  f.ctx.productionWorkbooks_=scheduled=>{hints=scheduled;return {
    permissionControl:()=>calls.push('permission-control'),refreshPermissions:()=>calls.push('permissions'),publish:()=>{calls.push('sheets');return {status:'idle'};},
    flush:({force})=>{assert.equal(force,false);calls.push('edits');}
  };};
  f.ctx.productionFormsRuntime_=(_pin,scheduled)=>{assert.equal(scheduled,hints);return {
    refresh:()=>calls.push('forms'),flush:()=>calls.push('form-retry')
  };};
  f.properties.set('production.workbooks',JSON.stringify({main:{id:'main'}}));
  let installations=0;
  f.ctx.embedProductionDashboardMark_=id=>{
    assert.equal(id,'main');
    installations++;
    f.properties.set('production.embeddedDashboardMark',id);
  };
  const tick=()=>f.ctx.runProductionPublication({triggerUid:'clock'});
  tick();assert.equal(hints.reconcile,true);
  assert.deepEqual(calls,['intake','form-retry','permission-control','permissions','sheets','edits','confirmations','forms']);
  tick();assert.equal(hints.reconcile,false);assert.equal(installations,1);
  calls.length=0;
  f.ctx.retryProductionIntake=()=>{calls.push('intake');throw Error('retained');};
  assert.throws(tick,/original Form intake/);
  assert.deepEqual(calls,['intake','form-retry','permission-control','permissions','sheets','edits','confirmations','forms']);
  f.ctx.retryProductionIntake=()=>calls.push('intake');
  f.properties.set('SHAMROCK_V3_PERMISSION_FENCED','pending');calls.length=0;
  assert.equal(tick().status,'deferred');assert.deepEqual(calls,['intake','form-retry','permission-control','permissions','forms']);
});

test('normal intake release verifies its private generation and preserves other script properties',()=>{
  const f=fixture(),props=f.properties;
  const sample={generation:2,owner:'owner',project:'project',backendId:'backend',keyId:'production.key'};
  const cfg={backendId:'backend',operationalRelease:{generation:2,verifiedRequest:'excusal',directoryCommand:'directory',pilotEmail:'test@example.invalid',mailStateFileId:'state'}};
  f.ctx.productionOwner_=()=>({account:'owner',project:'project',config:cfg});
  f.ctx.PropertiesService.getScriptProperties=()=>({getProperty:k=>props.get(k)??null,setProperty:(k,v)=>props.set(k,v),deleteProperty:k=>props.delete(k)});
  let owner='owner';
  f.ctx.DriveApp.getFileById=()=>({isTrashed:()=>false,getOwner:()=>({getEmail:()=>owner}),getSharingAccess:()=>'private',
    getViewers:()=>[],getEditors:()=>[],getSize:()=>100,getBlob:()=>({getDataAsString:()=>JSON.stringify({project:'project',generation:2,environment:'production',delivery:{}})})});
  props.set('production.dispatch',JSON.stringify(sample));props.set('production.pilotRespondent','test@example.invalid');
  owner='other';assert.throws(()=>f.ctx.finishProductionPilot(),/private/);assert(props.has('production.pilotRespondent'));
  owner='owner';f.ctx.finishProductionPilot();f.ctx.finishProductionPilot();assert(!props.has('production.pilotRespondent'));
  assert.equal(JSON.parse(props.get('production.mail')).stateFileId,'state');
  assert.equal(props.get('production.dispatch'),JSON.stringify(sample));
});

test('closed original Attendance navigation rolls back an interrupted write and detects changed routes',()=>{
  const f=fixture(), modes=new Map([[4,'SUBMIT'],[6,'SUBMIT']]);
  f.ctx.FormApp.ItemType={PAGE_BREAK:'page',CHECKBOX:'check'};
  f.ctx.FormApp.PageNavigationType={CONTINUE:'CONTINUE',SUBMIT:'SUBMIT'};
  const item=(id,type)=>({getId:()=>id,getType:()=>type,asPageBreakItem(){return this;},
    getPageNavigationType:()=>modes.get(id),setGoToPage:mode=>modes.set(id,mode)});
  const items=[item(1,'other'),item(2,'page'),item(3,'check'),item(4,'page'),item(5,'check'),item(6,'page')];
  f.ctx.FormApp.openById=()=>({getId:()=>f.forms.attendance,getDestinationId:()=>'back',isAcceptingResponses:()=>false,getItems:()=>items});
  f.properties.set('production.attendanceNavigationBefore',JSON.stringify({project:'project',formId:f.forms.attendance,
    itemIds:items.map(i=>i.getId()),exits:[[4,'CONTINUE'],[6,'SUBMIT']]}));
  f.ctx.restoreProductionAttendanceNavigation();f.ctx.restoreProductionAttendanceNavigation();
  assert.deepEqual([...modes],[[4,'CONTINUE'],[6,'SUBMIT']]);
  modes.set(6,'GO_TO_PAGE');modes.set(4,'SUBMIT');
  assert.throws(()=>f.ctx.restoreProductionAttendanceNavigation(),/changed/);
  assert.equal(modes.get(4),'SUBMIT');
  f.properties.set('production.dispatch','active');assert.throws(()=>f.ctx.restoreProductionAttendanceNavigation(),/Disarm/);
});

test('Google API project attribution is restricted to exact Google REST origins',()=>{
  const {ctx}=fixture(),sent=[];ctx.UrlFetchApp={fetch:(url,opts)=>sent.push([url,opts])};
  const api=ctx.productionGoogleHttp_('detachment-apis');
  for (const url of ['https://forms.googleapis.com/v1/forms/test','https://sheets.googleapis.com/v4/test','https://www.googleapis.com/drive/v3/test',
      'https://example.invalid/v1/commands','https://forms.googleapis.com.example.invalid/v1/test'])api.fetch(url,{headers:{Authorization:'fixture'}});
  assert.deepEqual(sent.map(([,opts])=>opts.headers['X-Goog-User-Project']),['detachment-apis','detachment-apis','detachment-apis',undefined,undefined]);
  assert(sent.every(([,opts])=>opts.headers.Authorization==='fixture'));
});

test('the original Sheet confirmation is retained through a busy publisher and dispatched with the original trigger and response',()=>{
  const f=fixture(), confirmationId='original-confirmation';
  const response={getId:()=>'native-confirmation',getTimestamp:()=>new Date('2026-12-06T21:00:00Z')};
  f.ctx.FormApp.openById=id=>({getId:()=>id,getResponse:id=>{assert.equal(id,'native-confirmation');return response;}});
  f.ctx.productionRestResponseId_=()=> 'verified-provider-response';
  const props={getProperty:k=>f.properties.get(k)??null,getProperties:()=>Object.fromEntries(f.properties),
    setProperty:(k,v)=>f.properties.set(k,v),deleteProperty:k=>f.properties.delete(k)};
  f.ctx.PropertiesService.getScriptProperties=()=>props;
  f.properties.set('production.workbooks',JSON.stringify({confirmationId}));
  let busy=true, calls=0;
  const books={confirm:event=>{
    assert.equal(event.source.getId(),confirmationId);
    assert.equal(event.triggerUid,'original-trigger');
    assert.equal(event.response.getId(),'verified-provider-response');
    if(busy)throw Error('publisher busy');
    calls++;
    return {status:'committed'};
  }};
  f.ctx.productionWorkbooks_=()=>books;
  const event={source:{getId:()=>confirmationId},response,triggerUid:'original-trigger'};
  assert.throws(()=>f.ctx.shamrockV3NativeFrontendConfirm(event),/publisher busy/);
  const pending=()=>[...f.properties.keys()].filter(k=>k.startsWith('production.sheetConfirmation.'));
  assert.equal(pending().length,1);
  busy=false;
  f.ctx.retryProductionSheetConfirmations_(props,books);
  assert.equal(pending().length,0);
  f.ctx.retryProductionSheetConfirmations_(props,books);
  assert.equal(calls,1);
});

test('production clock isolates a failed workbook and preserves Form deliveries',()=>{
  const {ctx,properties}=fixture(), calls=[];
  properties.set('production.workbooks',JSON.stringify({main:{id:'main'}}));
  properties.set('production.embeddedDashboardMark','main');
  const props={getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)};
  ctx.retryProductionIntake=()=>calls.push('intake');
  ctx.retryProductionSheetConfirmations_=()=>calls.push('confirm');
  const books={permissionControl:()=>calls.push('permission-control'),refreshPermissions:()=>calls.push('permissions'),publish(){throw Object.assign(Error('private'),{code:'frontend_lease_expired'});},flush:()=>calls.push('edits')};
  const forms={flush:()=>calls.push('delivery'),refresh:()=>calls.push('choices')};
  assert.throws(()=>ctx.runProductionPublicationStages_(props,books,forms,{publicationEnabled:true},{reconcile:true},'1'),/workbook publication \(frontend_lease_expired\)/);
  assert.deepEqual(calls,['intake','delivery','permission-control','permissions','edits','confirm','choices']);
  assert.equal(properties.has('production.publicationHour'),false);
});

test('production clock defers heavy stages at its soft limit and advances Form choices on the next tick',()=>{
  const {ctx,properties}=fixture(), calls=[];
  let now=0;
  ctx.Date={now:()=>now};
  properties.set('production.workbooks',JSON.stringify({main:{id:'main'}}));
  properties.set('production.embeddedDashboardMark','main');
  const props={getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)};
  ctx.retryProductionIntake=()=>{};
  ctx.retryProductionSheetConfirmations_=()=>calls.push('confirm');
  const books={permissionControl(){},refreshPermissions(){},publish(){calls.push('workbook');now+=125000;},flush:()=>calls.push('edits')};
  const forms={flush(){},refresh:()=>calls.push('choices')};
  const run=()=>ctx.runProductionPublicationStages_(props,books,forms,{publicationEnabled:true},{reconcile:true},'1');
  assert.equal(run().status,'deferred');
  assert.deepEqual(calls,['workbook']);
  assert.equal(properties.get('production.formsRefreshDeferred'),'true');
  assert.equal(run().status,'deferred');
  assert.deepEqual(calls,['workbook','choices','workbook']);
  assert.equal(properties.has('production.formsRefreshDeferred'),false);
});

test('production clock advances the current permission policy after finishing a superseded job',()=>{
  const {ctx,properties}=fixture(), calls=[];
  properties.set('production.workbooks',JSON.stringify({main:{id:'main'}}));
  properties.set('production.embeddedDashboardMark','main');
  const props={getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v),deleteProperty:k=>properties.delete(k)};
  ctx.retryProductionIntake=()=>{};
  ctx.retryProductionSheetConfirmations_=()=>{};
  const books={permissionControl(){},refreshPermissions(){
    calls.push('permissions');
    return {status:calls.length===1?'superseded':'complete'};
  },publish(){calls.push('publish');},flush(){}};
  const forms={flush(){},refresh(){}};
  assert.equal(ctx.runProductionPublicationStages_(props,books,forms,{publicationEnabled:true},{reconcile:true},'1').status,'complete');
  assert.deepEqual(calls,['permissions','permissions','publish']);
});
