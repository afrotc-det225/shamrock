import guide from "../README.md";
const operatorGuide = guide.split("## Operator guide\n")[1].split("## Hosted Assistant")[0].trim();
import records from "../../worker/src/index.ts";
import { isUnifiedSite, recordsEnvironment, siteOrigin } from "./site.mjs";
import { publicHostnameRequest } from "./public-hostname.mjs";
import handler from "./panel-handler.mjs";
import { panelControlStore } from "./control-store.mjs";
export { StagingPanelStore } from "./control-store-object.mjs";

// The deployed entry point always uses the independent, private control store.
// The legacy D1 binding is retained only for the bounded migration and rollback.
export default {
  async fetch(request,env,ctx) {
    const url = new URL(request.url);
    if (isUnifiedSite(env)) {
      if (url.origin !== siteOrigin) {
        if ((request.method === "GET" || request.method === "HEAD") && url.pathname === "/")
          return Response.redirect(siteOrigin + "/", 302);
        return new Response("Unknown SHAMROCK address.", {status:403});
      }
      const local = {fetch: upstream => {
        const bindings = recordsEnvironment(upstream, env);
        if (bindings.ENVIRONMENT === "production" && bindings.BRIDGE_KEY_ID === env.BRIDGE_KEY_ID &&
            new URL(upstream.url).pathname === "/v1/admin/permissions/semester")
          bindings.semesterWork = input => panelControlStore(env).semesterTick(input);
        if (bindings.ENVIRONMENT === "production" && bindings.BRIDGE_KEY_ID === env.BRIDGE_KEY_ID &&
            new URL(upstream.url).pathname === "/v1/admin/system/publisher")
          bindings.recordPublisherReport = report => panelControlStore(env).recordPublisherReport(report);
        return records.fetch(upstream, bindings);
      }};
      if (url.pathname.startsWith("/v1/")) return local.fetch(request);
      const publicRequest = publicHostnameRequest(request, env);
      if (publicRequest) {
        request = publicRequest.request;
        env = publicRequest.env;
      }
      env = {...env, BACKEND:local};
    }
    if (!url.pathname.startsWith("/api/")) return handler.fetch(request,env,panelControlStore);
    const started=Date.now(), metric={};
    let rows=0, measured=true;
    const backend={fetch:async upstream=>{
      const result=await env.BACKEND.fetch(upstream);
      const count=result.headers.get("X-Shamrock-D1-Rows-Read");
      if (/^\d+$/.test(count ?? "")) rows+=Number(count); else measured=false;
      return result;
    }};
    const response=await handler.fetch(request,{...env,operatorGuide,maintenanceSource:typeof __MAINTENANCE_SOURCE__ === "undefined" ? null : __MAINTENANCE_SOURCE__,BACKEND:backend},panelControlStore,metric);
    if(metric.record && ctx?.waitUntil) {
      const event=metric.view || {type:"api",cadet:metric.cadet,ms:Date.now()-started,status:response.status};
      ctx.waitUntil(metric.record(event).catch(()=>{}));
    }
    if(response.ok) {
      const direct = response.headers.get("X-Shamrock-D1-Rows-Read");
      if (direct !== null && !/^\d+$/.test(direct)) measured=false;
      response.headers.set("X-Shamrock-D1-Rows-Read",measured ? String(rows+Number(direct)) : "unknown");
    }
    return response;
  },
  scheduled: (event, env) => handler.scheduled(event, env, panelControlStore),
};
