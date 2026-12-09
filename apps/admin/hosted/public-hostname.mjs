import { timingSafeEqual } from "node:crypto";
import {
  onOrigin, proxyClientIpHeader, proxySecretHeader, publicOrigin, upstreamOrigin,
} from "../../hostname-proxy/protocol.mjs";

export function browserOrigin(env) {
  return env.PUBLIC_REQUEST_ORIGIN ?? env.APP_ORIGIN;
}

// Only the authenticated proxy may select the second browser origin.
export function publicHostnameRequest(request, env) {
  const key = request.headers.get(proxySecretHeader);
  const secret = env.HOSTNAME_PROXY_SECRET ?? "";
  const url = new URL(request.url);
  if (url.origin !== upstreamOrigin || url.pathname.startsWith("/v1/") ||
      !/^[a-f0-9]{64}$/.test(secret) || !/^[a-f0-9]{64}$/.test(key ?? "") ||
      !timingSafeEqual(Buffer.from(key), Buffer.from(secret))) return null;

  const incoming = new Request(onOrigin(url, publicOrigin), request);
  incoming.headers.set("cf-connecting-ip", request.headers.get(proxyClientIpHeader) ?? "");
  incoming.headers.delete(proxyClientIpHeader);
  incoming.headers.delete(proxySecretHeader);
  return {
    request: incoming,
    env: {
      ...env,
      PUBLIC_REQUEST_ORIGIN: publicOrigin,
      EMAIL_ACCESS_ISSUER: env.PUBLIC_EMAIL_ACCESS_ISSUER,
      EMAIL_ACCESS_AUD: env.PUBLIC_EMAIL_ACCESS_AUD,
    },
  };
}
