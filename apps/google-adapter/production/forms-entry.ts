export {productionFormsIntake} from '../src/forms-native.js';

import {observePublication, reportWorkbookRun} from '../src/publication-monitor.js';
import {createNativePermissionRuntime} from '../src/permissions-host.js';
import {createNativeFrontendRuntime} from '../src/frontend-runtime.js';
import {createNativeFrontendInput, INPUT_HANDLERS, INPUT_PROPERTIES, type NativeInputServices, type OriginalInputPin} from '../src/frontend-input-native.js';

/** Called under the publisher's ScriptLock and closed human-edit fence. */
export function retireExcusalEditEvents(services: NativeInputServices, bookId: string) {
  const props = services.PropertiesService.getScriptProperties(), api = services.ScriptApp;
  const raw = props.getProperty(INPUT_PROPERTIES.setup);
  const setup = raw ? JSON.parse(raw) : null;
  const old = api.getProjectTriggers().filter((trigger: any) =>
    trigger.getHandlerFunction() === INPUT_HANDLERS.edit && trigger.getTriggerSourceId() === bookId);
  const existing = old.find((trigger: any) => String(trigger.getUniqueId()) === setup?.ids?.[bookId]);
  if (!existing || existing.getEventType() !== api.EventType.ON_EDIT || existing.getTriggerSource() !== api.TriggerSource.SPREADSHEETS)
    throw new Error('Verify the original Excusals Management edit trigger before sorting.');
  // A retry may find an inactive trigger from an interrupted replacement.
  for (const trigger of old) if (trigger !== existing) api.deleteTrigger(trigger);
  const replacement = api.newTrigger(INPUT_HANDLERS.edit).forSpreadsheet(bookId).onEdit().create();
  const replacementId = String(replacement.getUniqueId());
  if (!replacementId || replacementId === setup.ids[bookId]) throw new Error('The replacement excusal edit trigger did not get a new identity.');
  setup.ids[bookId] = replacementId;
  const next = JSON.stringify(setup);
  props.setProperty(INPUT_PROPERTIES.setup, next);
  if (props.getProperty(INPUT_PROPERTIES.setup) !== next) throw new Error('The new excusal edit trigger receipt did not persist.');
  api.deleteTrigger(existing);
}

/** Called only by the original-file script. Configuration comes from custodian-private files. */
export function productionWorkbookAdapter(services:NativeInputServices, pin:OriginalInputPin) {
  const frontend=createNativeFrontendRuntime(services, undefined, pin, () => retireExcusalEditEvents(services, pin.excusals.id));
  const inputs=createNativeFrontendInput(services, frontend, pin);
  const permissions=createNativePermissionRuntime(services,frontend,pin);
  return {refreshPermissions:permissions.refresh, permissionControl:permissions.applyControl, publish:() => observePublication(frontend.refresh, (state,reason) => reportWorkbookRun(services,pin,state,reason)), edit:inputs.onEdit, confirm:inputs.confirm, setup:inputs.setup.bind(inputs),
    resume:inputs.resume.bind(inputs), flush:inputs.flush.bind(inputs), replayConfirmation:inputs.replayConfirmation.bind(inputs)};
}

export {createGoogleSigner,createGoogleTransport} from '../src/apps-script.js';
export {createMailAppProvider,flushNotificationDelivery,planNotificationWork,advanceSundayCloseout} from '../src/notification-runtime.js';
export {createPrivateCheckpoint} from '../src/private-checkpoint.js';
export {createPagedFrontendTransport} from '../src/frontend-page-client.js';
export {buildCoherentFrontendReporting} from '../src/frontend-history-summary.js';

export {createEffectAvailabilityProbe} from '../src/scheduled-runtime.js';

declare const __DASHBOARD_MARK_PNG__: string;
export function dashboardMarkPng(): string { return __DASHBOARD_MARK_PNG__; }
