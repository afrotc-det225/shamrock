export const upstreamOrigin = "https://shamrock.det225.workers.dev";
export const publicOrigin = "https://shamrock.afrotc.org";
export const proxySecretHeader = "x-shamrock-proxy-secret";
export const proxyClientIpHeader = "x-shamrock-proxy-client-ip";

export function onOrigin(url, origin) {
  const target = new URL(origin);
  target.pathname = url.pathname;
  target.search = url.search;
  return target;
}
