export const environments = ['local', 'staging', 'production'] as const;
export type Environment = typeof environments[number];
export function isEnvironment(value: unknown): value is Environment {
  return environments.some(environment => value === environment);
}
export function panelSource(environment: string) {
  return environment === 'production'
    ? {kind:'web', resourceKey:'shamrock-web'} as const
    : {kind:'test', resourceKey:'admin-staging-web'} as const;
}
export function sourceMatchesEnvironment(environment: unknown, kind: unknown, resource: unknown, evidence: unknown) {
  if (kind === 'web') return environment === 'production' && resource === 'shamrock-web' && evidence === 'authenticated-confirmation';
  return environment !== 'production' || kind === 'form' || kind === 'sheet';
}
