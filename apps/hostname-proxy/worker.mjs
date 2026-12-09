import {
  onOrigin, proxyClientIpHeader, proxySecretHeader, publicOrigin, upstreamOrigin,
} from "./protocol.mjs";

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.protocol === "http:" && url.host === new URL(publicOrigin).host)
      return Response.redirect(onOrigin(url, publicOrigin), 308);
    if (url.origin !== publicOrigin || url.pathname.startsWith("/v1/"))
      return new Response("Not found", { status: 404 });
    if (!/^[a-f0-9]{64}$/.test(env.HOSTNAME_PROXY_SECRET ?? ""))
      return new Response("SHAMROCK is temporarily unavailable.", { status: 503 });

    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set(proxySecretHeader, env.HOSTNAME_PROXY_SECRET);
    headers.set(proxyClientIpHeader, headers.get("cf-connecting-ip") ?? "");
    if (url.pathname !== "/auth/email/callback") headers.delete("cf-access-jwt-assertion");

    try {
      const upstream = new Request(onOrigin(url, upstreamOrigin), request);
      return await fetch(new Request(upstream, { headers, redirect: "manual", cache: "no-store" }));
    } catch {
      return new Response("SHAMROCK is temporarily unavailable.", { status: 502 });
    }
  },
};
