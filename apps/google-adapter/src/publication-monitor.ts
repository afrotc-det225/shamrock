import { createGoogleSigner, createGoogleTransport } from './apps-script.js';
import { buildPublisherReport } from './index.js';
import { HOST_PROPERTIES } from './staging-host.js';
import type { NativeFrontendServices, OriginalFrontendPin } from './frontend-runtime.js';

type Result = 'idle' | 'published' | 'drafts-retained' | 'paused' | 'failed';
type Reason = 'readback' | 'permissions' | 'lease' | 'provider';
export function observePublication<T>(
  publish: () => T,
  report: (state: Result, reason: Reason | null) => void,
): T {
  function send(state: Result, reason: Reason | null = null) {
    try {
      report(state, reason);
    } catch {
      console.warn('The workbook publisher could not deliver its status report.');
    }
  }
  let result: T;
  try {
    result = publish();
  } catch (error) {
    const code = String((error as { code?: string })?.code ?? '');
    const reason =
      code.includes('lease') || code.includes('claim')
        ? 'lease'
        : /readback|validation|baseline/.test(code)
          ? 'readback'
          : /permission|sharing|protection/.test(code)
            ? 'permissions'
            : 'provider';
    send('failed', reason);
    throw error;
  }
  const state = (result as { status?: string } | null)?.status;
  send(
    state === 'published' || state === 'idle'
      ? state
      : state === 'published-with-drafts'
        ? 'drafts-retained'
        : 'paused',
  );
  return result;
}

export function reportWorkbookRun(
  services: NativeFrontendServices,
  pin: OriginalFrontendPin,
  state: Result,
  reason: Reason | null,
) {
  const config = {
    environment: 'production' as const,
    generation: pin.generation,
    keyId: pin.keyId,
    baseUrl: 'https://shamrock.det225.workers.dev',
  };
  const at = Date.now();
  const signer = createGoogleSigner(
    services.Utilities,
    services.PropertiesService.getScriptProperties().getProperty(HOST_PROPERTIES.secret) || '',
  );
  const request = buildPublisherReport(config, signer, at, state, reason);
  if (createGoogleTransport(services.UrlFetchApp).send(request).status !== 200)
    throw Error('Report unavailable.');
}
