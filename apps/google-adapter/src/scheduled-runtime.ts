import { createNativeOwnerMailRuntime, type NativeOwnerMailServices } from './owner-mail-native.js';
import { createNativeHistoryRuntime } from './history-native.js';
import { createNativePermissionRuntime } from './permissions-host.js';
import { PERMISSION_FENCE_PROPERTY } from './permissions-refresh.js';
/** One cheap five-minute poll; full reconciliation and slower maintenance have explicit cadences. */
import {AdapterError, validateAdapterConfig, type AdapterConfig} from './index.js';
import {createGoogleSigner} from './apps-script.js';
import {HOST_PROPERTIES,parseStagingHostConfig} from './staging-host.js';
import {createNativeStagingHost} from './native-runtime.js';
import {createNativeFrontendRuntime} from './frontend-runtime.js';
import {createNativeFormsRuntime} from './forms-native.js';
import type {ClosedPublicationWindow} from './closed-publication-window.js';
import {createNativeFrontendInput} from './frontend-input-native.js';
import {createNativeMaintenanceRuntime} from './native-maintenance.js';
import {invocationServices} from './invocation-cache.js';
export interface EffectAvailability {acceptingCommands:boolean;frontendPending:boolean;frontendLeased:boolean;formsPending:boolean;formsLeased:boolean}
export interface ScheduledHints {availability(principalId:string):EffectAvailability;reconcile:boolean}
export const SCHEDULE_PROPERTIES={reconciled:'SHAMROCK_V3_IDLE_RECONCILED_WINDOW',maintenance:'SHAMROCK_V3_MAINTENANCE_WINDOW'} as const;
function fail(message:string):never{throw new AdapterError('scheduled_probe',message);}
type ProbeServices=Pick<Parameters<typeof createNativeFrontendRuntime>[0],'PropertiesService'|'Utilities'|'UrlFetchApp'>;
export function createEffectAvailabilityProbe(services:ProbeServices,nowSeconds:()=>number,production?:AdapterConfig){
  if(production) {
    validateAdapterConfig(production);
    if(production.environment!=='production')fail('Expected production publication bindings.');
  }
  const cached=new Map<string,EffectAvailability>();
  return(principalId:string):EffectAvailability=>{
    const props=services.PropertiesService.getScriptProperties();
    const config=production??(() => {
      const raw=props.getProperty(HOST_PROPERTIES.config);
      if(!raw)fail('The automation host is not configured.');
      const host=parseStagingHostConfig(JSON.parse(raw));
      return {environment:'staging',generation:host.generation,baseUrl:host.workerOrigin,keyId:host.keyId};
    })();
    const body=JSON.stringify({environment:config.environment,generation:config.generation,principalId});
    if(cached.has(body))return cached.get(body)!;
    const signer=createGoogleSigner(services.Utilities,props.getProperty(HOST_PROPERTIES.secret)??''),timestamp=String(nowSeconds()),path='/v1/admin/effects/availability';
    const response=services.UrlFetchApp.fetch(config.baseUrl+path,{method:'post',contentType:'application/json',payload:body,headers:{'x-shamrock-key-id':config.keyId,'x-shamrock-timestamp':timestamp,'x-shamrock-signature':signer.hmacSha256(`POST\n${path}\n${timestamp}\n${signer.sha256(body)}`)},muteHttpExceptions:true,followRedirects:false,validateHttpsCertificates:true});
    if(response.getResponseCode()!==200)fail('The current-authority work check failed; no idle result was assumed.');
    const text=response.getContentText();if(text.length>4096)fail('The work check exceeded its bounded response.');let value:EffectAvailability;
    try{value=JSON.parse(text);}catch{return fail('The work check returned an ambiguous response.');}
    if(!value||Object.keys(value).sort().join(',')!=='acceptingCommands,formsLeased,formsPending,frontendLeased,frontendPending'||Object.values(value).some(v=>typeof v!=='boolean'))fail('The work check did not match its contract.');
    cached.set(body,value);return value;
  };
}
type Services=Parameters<typeof createNativeFrontendInput>[0]&Parameters<typeof createNativeStagingHost>[0]&Parameters<typeof createNativeMaintenanceRuntime>[0]&Parameters<typeof createNativeFormsRuntime>[0]&Partial<Pick<NativeOwnerMailServices,'MailApp'>>;
/** Advance at most one provider publication per trigger invocation. */
export function runClosedPublicationTick(
  window: ClosedPublicationWindow, frontend: Pick<ReturnType<typeof createNativeFrontendRuntime>, 'publishClosedMaintenance' | 'assertClosedMaintenance'>,
  forms: Pick<ReturnType<typeof createNativeFormsRuntime>, 'publishClosedMaintenance'>,
) {
  const result = frontend.publishClosedMaintenance(window) as {status:string};
  if (result.status !== 'idle') return {closedPublication:true, frontend:result, forms:{status:'waiting-frontend'}};
  const guard = () => frontend.assertClosedMaintenance(window);
  return {closedPublication:true, frontend:result, forms:forms.publishClosedMaintenance(window, guard)};
}
export function runScheduledStaging(input:Services,nowSeconds=()=>Math.floor(Date.now()/1000)){
  const services=invocationServices(input),props=services.PropertiesService.getScriptProperties(),now=nowSeconds();
  const rawHost = props.getProperty(HOST_PROPERTIES.config);
  const nativeOnly = rawHost !== null && parseStagingHostConfig(JSON.parse(rawHost)).mode === 'native-only';
  if (nativeOnly) {
    const window = createNativeFrontendRuntime(services).closedPublicationWindow();
    if (window) {
      if (props.getProperty(PERMISSION_FENCE_PROPERTY) !== 'pending') fail('Closed publication lost its existing permission fence.');
      const uncached = {...input, nowSeconds};
      return runClosedPublicationTick(window, createNativeFrontendRuntime(uncached), createNativeFormsRuntime(uncached));
    }
  }
  const hour=String(Math.floor(now/3600)),quarter=String(Math.floor(now/900));
  const reconcile=props.getProperty(SCHEDULE_PROPERTIES.reconciled)!==hour;
  const scheduled:ScheduledHints={availability:createEffectAvailabilityProbe(services,nowSeconds),reconcile};
  const shared={...services,scheduled};
  // Controls are still discovered every tick, including when all intake gates are paused.
  const forms=createNativeFormsRuntime(shared),nativeInput=createNativeFrontendInput(shared);
  const permissions=createNativePermissionRuntime(shared);permissions.applyControl();
  const permissionResult=permissions.refresh();
  const accessFenced=props.getProperty(PERMISSION_FENCE_PROPERTY)!==null;
  forms.applyControl();if(!accessFenced)nativeInput.applyControl();
  const intake=nativeOnly?{status:'native-only'}:createNativeStagingHost(shared).flush();
  const formIntake=forms.flush();
  const eventRosters=createNativeMaintenanceRuntime(shared,nowSeconds).refreshEventRosters();
  if(['waiting-event-rosters','busy'].includes(eventRosters.status))return Object.assign({},intake,{eventRosters,formIntake,frontend:{status:'waiting-event-rosters'},forms:{status:'waiting-event-rosters'},nativeInput:{status:'waiting-event-rosters'},permissions:permissionResult,reconciled:false});
  const frontend=accessFenced?{status:'permissions-fenced'}:createNativeFrontendRuntime(shared).refresh();
  const published=forms.refresh();
  const native=accessFenced?{status:'permissions-fenced'}:nativeInput.flush({force:(frontend as {status?:string}).status==='published-with-drafts'});
  let maintenance:unknown={status:'not-due'};
  if(props.getProperty(SCHEDULE_PROPERTIES.maintenance)!==quarter){
    maintenance=createNativeMaintenanceRuntime(shared,nowSeconds).planNotifications();
    if((maintenance as {status?:string})?.status!=='busy')props.setProperty(SCHEDULE_PROPERTIES.maintenance,quarter);
  }
  let ownerMail:unknown={status:'unbound'};
  if (services.MailApp) { const mail=createNativeOwnerMailRuntime({...services,MailApp:services.MailApp,nowSeconds}); mail.applyControl(); ownerMail=mail.flush(); }
  const history=createNativeHistoryRuntime(services,nowSeconds).run();
  // Never mark a failed/incomplete pass reconciled; the next tick retries it.
  if(reconcile)props.setProperty(SCHEDULE_PROPERTIES.reconciled,hour);
  return Object.assign({},intake,{frontend,maintenance,formIntake,eventRosters,forms:published,nativeInput:native,permissions:permissionResult,ownerMail,history,reconciled:reconcile});
}
