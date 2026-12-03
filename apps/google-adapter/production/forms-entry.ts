export {productionFormsIntake} from '../src/forms-native.js';

import {createNativePermissionRuntime} from '../src/permissions-host.js';
import {createNativeFrontendRuntime} from '../src/frontend-runtime.js';
import {createNativeFrontendInput, type NativeInputServices, type OriginalInputPin} from '../src/frontend-input-native.js';

/** Called only by the original-file script. Configuration comes from custodian-private files. */
export function productionWorkbookAdapter(services:NativeInputServices, pin:OriginalInputPin) {
  const frontend=createNativeFrontendRuntime(services, undefined, pin);
  const inputs=createNativeFrontendInput(services, frontend, pin);
  const permissions=createNativePermissionRuntime(services,frontend,pin);
  return {refreshPermissions:permissions.refresh, permissionControl:permissions.applyControl, publish:frontend.refresh, edit:inputs.onEdit, confirm:inputs.confirm, setup:inputs.setup.bind(inputs),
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
