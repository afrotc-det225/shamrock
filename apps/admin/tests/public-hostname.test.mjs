import test from "node:test";
import {readFile,readdir} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {Miniflare,Log,LogLevel} from "miniflare";
import assert from "node:assert/strict";
import proxy from "../../hostname-proxy/worker.mjs";
import {
  proxyClientIpHeader, proxySecretHeader, publicOrigin, upstreamOrigin,
} from "../../hostname-proxy/protocol.mjs";
import { authRoute } from "../hosted/auth.mjs";
import { publicHostnameRequest } from "../hosted/public-hostname.mjs";

const secret = "a".repeat(64);
const env = {
  HOSTNAME_PROXY_SECRET: secret,
  APP_ORIGIN: upstreamOrigin,
  GOOGLE_CLIENT_ID: "fictional-google",
  MICROSOFT_CLIENT_ID: "fictional-microsoft",
  MICROSOFT_CLIENT_SECRET: "fictional",
  EMAIL_ACCESS_ISSUER: "https://old-fixture.cloudflareaccess.com",
  EMAIL_ACCESS_AUD: "b".repeat(64),
  PUBLIC_EMAIL_ACCESS_ISSUER: "https://new-fixture.cloudflareaccess.com",
  PUBLIC_EMAIL_ACCESS_AUD: "c".repeat(64),
  PANEL_DB: {
    prepare: () => ({ bind: () => ({
      first: async () => ({ attempts: 1 }),
      run: async () => ({ meta: { changes: 1 } }),
    }) }),
  },
};

test("both SHAMROCK addresses keep their own provider callbacks", async () => {
  for (const [login, callback] of [
    ["/auth/login", "/auth/callback"],
    ["/auth/microsoft/login", "/auth/microsoft/callback"],
  ]) {
    const direct = new Request(upstreamOrigin + login);
    const old = await authRoute(direct, env);
    const forwarded = publicHostnameRequest(new Request(upstreamOrigin + login, {
      headers: { [proxySecretHeader]: secret },
    }), env);
    const current = await authRoute(forwarded.request, forwarded.env);
    assert.equal(new URL(old.headers.get("location")).searchParams.get("redirect_uri"), upstreamOrigin + callback);
    assert.equal(new URL(current.headers.get("location")).searchParams.get("redirect_uri"), publicOrigin + callback);
    assert.equal(forwarded.env.APP_ORIGIN, upstreamOrigin);
  }

  const directEmail = new Request(upstreamOrigin + "/auth/email/login");
  const publicEmail = publicHostnameRequest(new Request(directEmail, {
    headers: { [proxySecretHeader]: secret },
  }), env);
  for (const [response, host, issuer] of [
    [await authRoute(directEmail, env), upstreamOrigin, env.EMAIL_ACCESS_ISSUER],
    [await authRoute(publicEmail.request, publicEmail.env), publicOrigin, env.PUBLIC_EMAIL_ACCESS_ISSUER],
  ]) {
    const location = new URL(response.headers.get("location"));
    const signOut = new URL(location.searchParams.get("returnTo"));
    const callback = new URL(signOut.searchParams.get("returnTo"));
    assert.equal(location.origin, host);
    assert.equal(signOut.origin, issuer);
    assert.equal(callback.origin + callback.pathname, host + "/auth/email/callback");
  }
});

test("the second host requires the shared secret and applies only to browser traffic", () => {
  const request = (path, headers) => new Request(upstreamOrigin + path, { headers });
  assert.equal(publicHostnameRequest(request("/", { [proxyClientIpHeader]: "192.0.2.5" }), env), null);
  assert.equal(publicHostnameRequest(request("/", { [proxySecretHeader]: "b".repeat(64) }), env), null);
  assert.equal(publicHostnameRequest(request("/v1/commands", { [proxySecretHeader]: secret }), env), null);
});

test("the proxy preserves browser requests and cookies without following provider redirects", async t => {
  const forward = t.mock.method(globalThis, "fetch", async request => {
    assert.equal(request.url, upstreamOrigin + "/api/account?join=1");
    assert.equal(request.method, "POST");
    assert.equal(await request.text(), '{"fixture":true}');
    assert.equal(request.headers.get("origin"), publicOrigin);
    assert.equal(request.headers.get(proxySecretHeader), secret);
    assert.equal(request.headers.get(proxyClientIpHeader), "192.0.2.1");
    assert.equal(request.headers.get("cf-access-jwt-assertion"), null);
    assert.equal(request.redirect, "manual");
    const response = new Response(null, { status: 303, headers: { location: publicOrigin + "/me" } });
    response.headers.append("set-cookie", "__Host-fixture1=a; Path=/; Secure");
    response.headers.append("set-cookie", "__Host-fixture2=b; Path=/; Secure");
    return response;
  });

  const response = await proxy.fetch(new Request(publicOrigin + "/api/account?join=1", {
    method: "POST",
    body: '{"fixture":true}',
    headers: {
      origin: publicOrigin,
      "cf-connecting-ip": "192.0.2.1",
      "cf-access-jwt-assertion": "fixture",
      [proxyClientIpHeader]: "192.0.2.5",
      [proxySecretHeader]: "untrusted",
    },
  }), env);
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), publicOrigin + "/me");
  assert.equal(response.headers.getSetCookie().length, 2);
  assert.equal((await proxy.fetch(new Request(publicOrigin + "/v1/commands"), env)).status, 404);
  assert.equal(forward.mock.callCount(), 1);
});

test("public assets bypass the proxy while missing fingerprints and documents reach the app", async t => {
  const folder=new URL("../../hostname-proxy/",import.meta.url);
  const {assets,main}=JSON.parse(await readFile(new URL("wrangler.jsonc",folder),"utf8"));
  const directory=fileURLToPath(new URL(assets.directory+"/",folder));
  assert.deepEqual((await readdir(directory)).sort(),["_headers","assets","shamrock.png","shamrock.svg"]);
  assert.equal(assets.run_worker_first,undefined);
  const mf=new Miniflare({
    modules:true,modulesRoot:fileURLToPath(folder),scriptPath:fileURLToPath(new URL(main,folder)),compatibilityDate:"2026-07-01",
    assets:{directory,routerConfig:{has_user_worker:true},assetConfig:{html_handling:assets.html_handling,not_found_handling:assets.not_found_handling}},
    bindings:{HOSTNAME_PROXY_SECRET:secret},log:new Log(LogLevel.NONE),
    outboundService:request=>{
      const path=new URL(request.url).pathname;
      if(path==="/assets/expired-fingerprint.js")
        return new Response("<html></html>",{headers:{"Content-Type":"text/html; charset=utf-8"}});
      return new Response(path,{headers:{"x-fixture-upstream":"1"}});
    },
  });
  t.after(()=>mf.dispose());
  const js=(await readdir(directory+"/assets")).find(name=>name.endsWith(".js"));
  assert(js);
  for(const path of ["/assets/"+js,"/shamrock.svg"]){
    const response=await mf.dispatchFetch(publicOrigin+path);
    assert.equal(response.status,200);
    assert.equal(response.headers.get("x-fixture-upstream"),null);
    assert.deepEqual(Buffer.from(await response.arrayBuffer()),await readFile(directory+path));
  }
  for(const path of ["/","/me/attendance","/auth/login","/api/cadet","/assets/new-fingerprint.js"]){
    const response=await mf.dispatchFetch(publicOrigin+path);
    assert.equal(response.headers.get("x-fixture-upstream"),"1",path);
    assert.equal(await response.text(),path);
  }
  const expired=await mf.dispatchFetch(publicOrigin+"/assets/expired-fingerprint.js");
  assert.equal(expired.status,404);
  assert.equal(expired.headers.get("cache-control"),"no-store");
  assert.equal(await expired.text(),"");
  assert.equal((await mf.dispatchFetch(publicOrigin+"/v1/commands")).status,404);
});
