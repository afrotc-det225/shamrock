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
    PropertiesService:{getScriptProperties:()=>({getProperty:k=>properties.get(k)??null,setProperty:(k,v)=>properties.set(k,v)})}});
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
