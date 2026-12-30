import {databaseUsage} from "./database-usage.mjs";
import {accountUsage} from "./account-usage.mjs";
import {pageMetric} from "./site-analytics.mjs";
import {workspaceViewIdentity} from "../../../.build/v3/apps/worker/src/panel-view-as.js";
import { browserOrigin } from "./public-hostname.mjs";
import { publicOrigin } from "../../hostname-proxy/protocol.mjs";
import { directoryPortrait,profileWithPortrait } from "./directory-photo.mjs";
import {workspaceDocument} from "../src/page-url.js";
import {isUnifiedSite, isProductionSite} from "./site.mjs";
import {changeStatus,isMaintainer,publisherRequest,publisherEnabled,autoRequest} from "./website-changes.mjs";
import {runnerOperation,wakeRunner} from "./repository-jobs.mjs";
import { checkChatId, readChats, saveTurn } from "./chat-history.mjs";
import {maxChartBytes} from "../chart-image.mjs";
import {readChart} from "./oplan.mjs";
import { available, answer, model } from "./openai-assistant.mjs";
import { authRoute, session, csrfCheck, sha, hasSessionCookie, hasWingWorkspace } from "./auth.mjs";
import { HostedBackend } from "./backend.mjs";
import { ProposalStore } from "./store.mjs";
import { AdminService } from "../service-core.mjs";
import { PanelError } from "../errors.mjs";
import { feedback, scanDemo, feedbackGuideAccess } from "./feedback.mjs";
import { maxPhotoBytes } from "../training-objectives.mjs";
import { json, boundedJson, boundedBytes, secure } from "./http.mjs";
import { TRANSITION_POLICY } from "../../../packages/domain/src/transitions.ts";
import { previewFromSession, previewResponse, changePreview } from "./view-as.mjs";
import { browseState, browseProfiles } from "./browse.mjs";
import {rosterDataset} from "./roster-query.mjs";
import {toolSession,requestTool,decideTool} from "./assistant-tools.mjs";
import {prepareWingGrant,applyWingGrant} from "./wing-access.mjs";
import {currentAdministrators} from "./admin-directory.mjs";
import {reportTotals} from "./operational-reports.mjs";
import {decodeBrowse} from "../src/browse.js";
import {eventEditorData} from "../event-editor.mjs";
import { eventsState } from "./events-list.mjs";
import { dailyLimitResponse } from "./provider-errors.mjs";
import { memberCharts, wingCharts } from "./wing-charts.mjs";
import {manageResources} from "./resources.mjs";
import {semesterDraft} from "./semester-draft.mjs";
import {semesterPanel} from "./semester-handoff.mjs";
import {draftLimit} from "../semester-draft.mjs";
import { semesterHistory } from "./semester-history.mjs";
export default {
  async fetch(request, env, controlStoreFactory, metric={}) {
    const url = new URL(request.url);
    // The permanent host is a second entrance to this same real-data staging
    // installation. Keep the control store, pending proposals and cleanup job shared.
    const canonical = url.origin === "https://shamrock.det225.workers.dev" &&
      env.APP_ORIGIN === "https://shamrock-admin-staging.det225.workers.dev" &&
      env.STAGING_DATASET === "real" &&
      env.BACKEND_SERVICE_NAME === "shamrock-real-parity" &&
      env.BACKEND_ORIGIN === "https://shamrock-real-parity.det225.workers.dev";
    try {
      if (
        (env.ENVIRONMENT !== "staging" && !isProductionSite(env)) ||
        (!canonical && url.origin !== browserOrigin(env)) ||
        url.protocol !== "https:" ||
        (!isUnifiedSite(env) && !env.APP_ORIGIN.includes("staging"))
      )
        throw new PanelError(
          "INVALID_HOST",
          "This SHAMROCK address is not available.",
          403,
        );
      if (controlStoreFactory && (url.pathname === "/health" ||
          url.pathname.startsWith("/auth/") || url.pathname.startsWith("/api/")))
        env = { ...env, PANEL_DB: controlStoreFactory(env) };
      if (canonical) env = { ...env, APP_ORIGIN: url.origin };
      if (url.pathname === "/health")
        return secure(json({ status: "ok", ...(isUnifiedSite(env) ? {service:"SHAMROCK"} : {environment:"staging"}),
          ...(env.PANEL_DB?.status ? { controlStore: await env.PANEL_DB.status() } : {}) }));
      const runner = /^\/api\/assistant-runner\/(assistant-sandbox-[a-zA-Z0-9_-]+\.js)$/.exec(url.pathname);
      if (runner && request.method === "GET") {
        const asset = await env.ASSETS.fetch(new URL("/assets/"+runner[1], url));
        if (!asset.ok || !asset.headers.get("content-type")?.includes("javascript"))
          return secure(new Response("Unknown runner", {status:404}));
        const response = secure(asset);
        response.headers.set("Content-Security-Policy", "default-src 'none'; script-src 'wasm-unsafe-eval'; connect-src 'none'");
        return response;
      }
      const publisher=/^\/api\/website-publisher\/(claim|preflight|finish|pending|googleClaim|googlePreflight|googleFinish)$/.exec(url.pathname);
      if(publisher && request.method==="POST")return secure(json(await publisherRequest(request,env,publisher[1])));
      const runnerRoute=/^\/api\/repository-runner\/(claim|progress|finish)$/.exec(url.pathname);
      if(isUnifiedSite(env) && runnerRoute && request.method==="POST"){
        const input=await runnerOperation(request,runnerRoute[1]);
        return secure(json(await env.PANEL_DB.repositoryJob({...input,currentCommit:env.maintenanceSource?.commit})));
      }
      const auth = await authRoute(request, env);
      if (auth) return secure(auth);
      if (url.pathname.startsWith("/auth/"))
        throw new PanelError(
          "NOT_FOUND",
          "This sign-in action is unavailable.",
          404,
        );
      if (!url.pathname.startsWith("/api/")) {
        const workspacePage = workspaceDocument(url, hasSessionCookie(request));
        let asset = await env.ASSETS.fetch(workspacePage ? new Request(new URL(workspacePage.path,url),request) : request);
        // Asset uploads may retain a stale binary MIME type for the HTML entry.
        // Keep nosniff and fix only the known successful document routes.
        if (
          asset.status === 200 &&
          (workspacePage || ["/", "/index.html"].includes(url.pathname))
        ) {
          const headers = new Headers(asset.headers);
          headers.set("content-type", "text/html; charset=utf-8");
          asset = new Response(asset.body, { status: asset.status, headers });
        }
        return secure(asset, { publicHostname: env.PUBLIC_REQUEST_ORIGIN === publicOrigin });
      }
      const user = await session(request, env),
        preview = previewFromSession(user),
        backend = new HostedBackend(env, user.principal_id, preview),
        service = new AdminService(
          backend,
          new ProposalStore(env.PANEL_DB, backend.binding, user.principal_id, preview ? null : user.token_hash),
        );
      if(url.pathname==="/api/analytics/view" && request.method==="POST") {
        await csrfCheck(request,env,user);
        const view=pageMetric(await boundedJson(request,512));
        if(view && !preview) {
          metric.record=env.PANEL_DB.recordMetric;
          metric.view=view;
        }
        return secure(json({ok:true}));
      }
      if(!preview && url.pathname!=="/api/feedback/demo/scan") metric.record=env.PANEL_DB.recordMetric;
      // Only the personal handlers below may use a dual account outside
      // administrator view. Keep scoped attendance and excusal access intact.
      const demoScan=url.pathname==="/api/feedback/demo/scan";
      const personalRoute=demoScan || ["/api/cadet","/api/navigation","/api/feedback","/api/semester/current"].includes(url.pathname) ||
        (url.pathname==="/api/directory/photo" && (!url.searchParams.has("person") || url.searchParams.get("scope")==="member"));
      if (!preview && !personalRoute && !user.administratorView && await hasWingWorkspace(env,user))
        throw new PanelError("ADMINISTRATOR_VIEW_REQUIRED","Select View as administrator to open this page.",403);
      const feedbackSite = env.FEEDBACK_ENABLED==="1" && isUnifiedSite(env);
      const feedbackEnabled = feedbackSite && (preview ? env.VIEW_AS_ENABLED==="1" && preview.status==="ready" : !!user.schoolEmail);
      const feedbackAdmin = url.pathname === "/api/feedback/admin";
      if ((demoScan || feedbackAdmin || url.pathname === "/api/feedback") && ["GET","POST"].includes(request.method)) {
        if (!(feedbackAdmin ? feedbackSite && !preview : feedbackEnabled) ||
            (request.headers.get("x-shamrock-workspace") || null)!==(preview?.entry_audit_id || null))
          throw new PanelError("FEEDBACK_ACCESS","Reopen feedback in the current workspace.",403);
        const saving=request.method==="POST";
        if (demoScan && (!saving || preview || user.administratorView))
          throw new PanelError("FEEDBACK_ACCESS","Open Demo in My feedback.",403);
        if (saving) await csrfCheck(request,env,user);
        const view=preview && await workspaceViewIdentity(env,user.principal_id,preview.person_id,preview.entry_audit_id);
        const principalId=view ? view.user.principal_id : !feedbackAdmin && user.principal_id.startsWith("school.") ? "google."+await sha(user.schoolEmail) : user.principal_id;
        const workspace=feedbackAdmin ? {administrator:true} : view
          ? await backend.send("/v1/cadet/preview",{...backend.identity(),targetPersonId:preview.person_id,entryAuditId:preview.entry_audit_id,section:"profile"})
          : await backend.post("/v1/cadet/workspace",{...backend.identity(),principalId,email:user.schoolEmail,section:"profile"});
        if (!saving && !preview && url.searchParams.get("guides")==="1")
          return secure(json(await feedbackGuideAccess(env,principalId,workspace)));
        let input, bytes;
        if (saving) {
          const type=request.headers.get("content-type")?.split(";")[0];
          if (type==="application/octet-stream") {
            try {input=JSON.parse(decodeURIComponent(request.headers.get("x-shamrock-sheet")));} catch {}
            if (demoScan ? input?.kind!=="demo-scan" : !["scan","archive"].includes(input?.kind)) throw new PanelError("INVALID_REQUEST","Check the evaluation sheet.");
            bytes=await boundedBytes(request,input.kind==="archive" ? maxPhotoBytes : 3000000);
          } else if (!demoScan && type==="application/json") input=await boundedJson(request,640000);
          else throw new PanelError("INVALID_REQUEST","Use the feedback form.");
        }
        const result=secure(json(demoScan ? await scanDemo(env,principalId,workspace,input,bytes)
          : await feedback(env,principalId,workspace,input,bytes,undefined,view)));
        result.headers.set("X-Shamrock-D1-Rows-Read","unknown");
        return result;
      }
      let body;
      if (request.method === "POST") {
        await csrfCheck(request, env, user);
        if (
          !request.headers.get("content-type")?.startsWith("application/json")
        )
          throw new PanelError(
            "INVALID_REQUEST",
            "Use the SHAMROCK panel to make this change.",
          );
        body = await boundedJson(request, url.pathname==="/api/semester/chart" ? maxChartBytes+1024 : url.pathname==="/api/semester/draft" ? draftLimit : undefined);
      }
      if (url.pathname==="/api/semester/current" && ["GET","POST"].includes(request.method)) {
        const entry=request.headers.get("x-shamrock-workspace");
        if (!isProductionSite(env) || !env.PANEL_DB.semesterWork ||
            (entry || null)!==(preview?.entry_audit_id || null) ||
            (preview && (preview.status!=="ready" || env.VIEW_AS_ENABLED!=="1"))) {
          if(request.method==="GET") return secure(json({allowed:false}));
          throw new PanelError("FORBIDDEN","Use your own production account.",403);
        }
        if(request.method==="POST" && !body?.action) throw new PanelError("INVALID_REQUEST","Review this change first.");
        const accessOnly=request.method==="GET" && url.searchParams.get("access")==="1";
        return secure(json(await semesterPanel(env,user,env.PANEL_DB.semesterWork,url.searchParams.get("open")==="1",body,{preview,accessOnly})));
      }
      const cadetWorkspace = async section => {
        if (preview) {
          if (env.VIEW_AS_ENABLED !== "1" || preview.status !== "ready")
            throw new PanelError("VIEW_AS_UNAVAILABLE","This View as session has ended.",403);
          if (request.method === "POST" && body?.entryAuditId !== preview.entry_audit_id)
            throw new PanelError("VIEW_AS_READ_ONLY","The selected workspace changed. Reopen it before saving.",403);
          return backend.send("/v1/cadet/preview",{...backend.identity(),targetPersonId:preview.person_id,entryAuditId:preview.entry_audit_id,...(section?{section}:{}),...(request.method==="POST"?{action:body.action}:{})});
        }
        if (request.method==="POST" && body && "entryAuditId" in body) throw new PanelError("VIEW_AS_CHANGED","Reopen the selected workspace.",409);
        if (!user.schoolEmail) throw new PanelError("FORBIDDEN","Sign in with your school account.",403);
        const input={...backend.identity(),principalId:user.principal_id.startsWith("school.") ? "google."+await sha(user.schoolEmail) : user.principal_id,email:user.schoolEmail};
        if (request.method==="POST" && (!body || !body.kind)) throw new PanelError("INVALID_REQUEST","Choose a workspace action.");
        const load=()=>backend.post("/v1/cadet/workspace",{...input,...(section?{section}:{}),...(request.method==="POST"?{action:body}:{})});
        let state=await load();
        if(request.method==="GET" && state.profile && !state.linked && state.writable && input.principalId==="google."+await sha(user.schoolEmail)) {
          try {
            await backend.post("/v1/cadet/workspace",{...input,action:{kind:"link",id:crypto.randomUUID(),fields:{}}});
          } catch(error) {
            // Another tab may finish the same audited first-login enrollment.
            state=await load();if(!state.linked)throw error;
          }
          state=await load();
        }
        return state;
      };
      if (url.pathname === "/api/navigation" && request.method === "GET") {
        const include = url.searchParams.get("include");
        if (preview && (preview.status !== "ready" || env.VIEW_AS_ENABLED !== "1")) return secure(json({}));
        try {
          if (include === "personal") {
            if (!user.schoolEmail && !preview) return secure(json({}));
            const {registration, awaitingFlight, flightCommander, squadron} = await cadetWorkspace("profile");
            return secure(json({personal:{registration, awaitingFlight, feedback:feedbackEnabled, flightCommander:!!flightCommander, squadron:!!squadron}}));
          }
          if (include === "leadership") {
            if (user.principal_id.startsWith("school.") && !user.wingAccess) return secure(json({}));
            if (!preview && !user.administratorView && await hasWingWorkspace(env,user))
              return secure(json({leadership:{full:true}}));
            const {access} = await backend.panelAuthority();
            return secure(json({leadership:{full:access.capabilities.fullSnapshot,
              assistantAvailable:access.capabilities.fullSnapshot && available(env,user,preview,access.capabilities),
              canViewAs:!preview && env.VIEW_AS_ENABLED==="1" && access.capabilities.canViewAs===true}}));
          }
        } catch (error) {
          if (error.status === 403) return secure(json({}));
          throw error;
        }
        throw new PanelError("INVALID_REQUEST","Unknown navigation request.");
      }
      if (url.pathname === "/api/directory/photo" && request.method === "GET") {
        return secure(await directoryPortrait(env, backend, user, preview, url.searchParams, () => cadetWorkspace("profile")));
      }
      if (url.pathname === "/api/cadet" && ["GET","POST"].includes(request.method)) {
        const expected=request.headers.get("x-shamrock-workspace");
        if(request.method==="GET" && expected!==null && expected!==(preview?.entry_audit_id ?? "self"))
          return secure(json({error:{code:"WORKSPACE_SWITCHED",message:"Your workspace changed in another tab.",
            workspace:preview || (user.principal_id.startsWith("school.") && !user.wingAccess) ? "personal" : "administrator"}},409));
        const section=url.searchParams.get("section");
        const resources=section==="resources" && request.method==="GET";
        if(!resources && section!==null && !/^(?:report(?:-all)?|flight):[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(section) && !["overview","profile","signature","report","attendance","flight","excusals","directory","leadership"].includes(section))throw new PanelError("INVALID_REQUEST","Unknown workspace section.");
        if (section==="signature" && request.method==="POST") {
          if (preview || !user.schoolEmail)
            throw new PanelError("FORBIDDEN","Use your own school account to save your signature details.",403);
          return secure(json(await env.PANEL_DB.account({
            op:"signatureMiddleName",email:user.schoolEmail,middleName:body?.middleName ?? null,
          })));
        }
        const workspace=await cadetWorkspace(resources ? "profile" : section);
        if(!preview && !workspace.registration && request.method==="GET") metric.cadet=workspace.profile?.personId;
        if (feedbackEnabled && workspace.linked) workspace.feedback=true;
        if (resources && workspace.profile && !workspace.registration)
          workspace.resources=(await env.PANEL_DB.resources()).items.map(({title,url,note})=>({title,url,note}));
        if (section==="signature" && workspace.profile && request.method==="GET" && !preview && env.PANEL_DB.account) {
          const {middleName}=await env.PANEL_DB.account({op:"signatureMiddleName",email:user.schoolEmail});
          workspace.signatureMiddleName=middleName;
        }
        if (section==="overview" && workspace.overview && request.method==="GET") {
          workspace.compiled=await memberCharts(backend,workspace.stamp,()=>cadetWorkspace("overview-charts"));
        }
        return secure(json(section==="profile" && request.method==="GET" ? await profileWithPortrait(env,workspace) : workspace));
      }
      if (request.method === "POST" && url.pathname === "/api/view-as" &&
          (body?.personId === null || !user.principal_id.startsWith("school.") || user.wingAccess))
        return secure(json(await changePreview(env, user,
          new HostedBackend(env, user.principal_id), body)));
      if (user.principal_id.startsWith("school.") && !user.wingAccess) throw new PanelError("CADET_WORKSPACE","Open your cadet workspace.",403);
      const proposalPath=/^\/api\/proposals(?:\/[a-f0-9-]{36}\/(?:apply|cancel))?$/.test(url.pathname);
      if(request.method==="POST" && proposalPath && (body?.viewEntry ?? null)!==(preview?.entry_audit_id ?? null))
        throw new PanelError("VIEW_AS_READ_ONLY","Reload the workspace before saving.",403);
      backend.delegating=env.VIEW_AS_ENABLED==="1" && preview?.status==="ready";
      if (preview && !(backend.delegating && (proposalPath || ["/api/cadets/editor","/api/events/editor"].includes(url.pathname))) && ![
        "GET /api/state", "GET /api/wing-charts", "POST /api/page", "GET /api/history/list", "POST /api/history/page", "POST /api/history/report",
      ].includes(`${request.method} ${url.pathname}`))
        throw new PanelError("VIEW_AS_READ_ONLY", "Exit View as before making changes.", 403);
      if (url.pathname==="/api/resources" && ["GET","POST"].includes(request.method))
        return secure(json(await manageResources(backend,env.PANEL_DB.resources,request.method,body)));
      if (url.pathname==="/api/semester/draft" && ["GET","POST"].includes(request.method))
        return secure(json(await semesterDraft({backend,store:env.PANEL_DB.semesterDraft,
          method:request.method,open:url.searchParams.get("open")==="1",body})));
      if (request.method==="POST" && url.pathname==="/api/semester/chart") {
        const {access}=await backend.panelAuthority();
        if (!access.capabilities.fullSnapshot || !available(env,user,preview,access.capabilities) ||
            !(await backend.post("/v1/admin/wing-organization",backend.identity())).canEdit)
          throw new PanelError("FORBIDDEN","Wing administrator access is required to read a chart.",403);
        return secure(json(await readChart(env,body)));
      }
      if (url.pathname === "/api/wing-organization" && ["GET","POST"].includes(request.method)) {
        if (preview) throw new PanelError("VIEW_AS_READ_ONLY","Exit View as to use the organization editor.",403);
        const saving=request.method==="POST";
        if (saving && body?.assignments !== undefined) {
          const {termId,expectedVersion,positions,assignments,versions,requestId}=body;
          if (!/^[a-f0-9-]{36}$/.test(requestId ?? "")) throw new PanelError("INVALID_REQUEST","Review the organization again.");
          const command=backend.envelope("wing.assignments",{termId,expectedVersion,positions,assignments,versions},"wing-"+requestId);
          try { return secure(json(await backend.submit(command))); }
          catch(error) {
            if (error.code!=="PERMISSION_FENCE_REQUIRED") throw error;
            return secure(json({providerReview:command}));
          }
        }
        return secure(json(await backend.post("/v1/admin/wing-organization"+(saving ? "/save" : ""),
          saving ? {...body,...backend.identity()} : backend.identity())));
      }
      if (url.pathname === "/api/organization-catalog" && request.method === "GET")
        return secure(json(await backend.post("/v1/admin/catalog",backend.identity())));
      if (url.pathname === "/api/organization-catalog" && request.method === "POST") {
        const {operation,payload,requestId}=body || {};
        if (!["flight.upsert","squadron.upsert"].includes(operation) || !/^[a-f0-9-]{36}$/.test(requestId ?? ""))
          throw new PanelError("INVALID_REQUEST","Review a Flight or Squadron change before saving.");
        await backend.post("/v1/admin/catalog",backend.identity());
        const command=backend.envelope(operation,payload,"panel-catalog-"+requestId);
        try {
          return secure(json({receipt:await backend.submit(command)}));
        } catch(error) {
          if (error.code!=="PERMISSION_FENCE_REQUIRED") throw error;
          return secure(json({providerReview:command}));
        }
      }
      const editorProfile = {"/api/view-as/people":"view-as-people", "/api/events/editor":"event-editor","/api/cadets/editor":"directory-editor"}[url.pathname];
      if(editorProfile==="view-as-people" && request.method==="GET"){
        if(preview || env.VIEW_AS_ENABLED!=="1")throw new PanelError("FORBIDDEN","View as is unavailable.",403);
        return secure(json(await backend.send("/v1/admin/panel/view-as/people",backend.identity())));
      }
      if (editorProfile && request.method === "GET") {
        const authority = await backend.panelAuthority();
        if (!authority.access.capabilities.fullSnapshot || (preview && !backend.delegating) ||
            (editorProfile === "view-as-people" && env.VIEW_AS_ENABLED !== "1"))
          throw new PanelError("FORBIDDEN","This page is outside your access.",403);
        return secure(json(await browseState(backend,authority,editorProfile,url.searchParams.get("id") || undefined)));
      }
      if (url.pathname === "/api/wing-charts" && request.method === "GET") {
        if (preview && preview.status !== "ready") throw new PanelError("VIEW_AS_CHANGED", "Reload Overview.", 403);
        return secure(json(await wingCharts(backend)));
      }
      if (url.pathname === "/api/state" && request.method === "GET") {
        const profile = url.searchParams.get("profile");
        if (profile !== null && !["events", "access", "full", ...browseProfiles].includes(profile))
          throw new PanelError("INVALID_REQUEST", "Reload SHAMROCK.");
        if (preview && env.VIEW_AS_ENABLED !== "1") throw new PanelError("VIEW_AS_UNAVAILABLE","This View as session has ended.",403);
        if (profile==="semester" && preview) throw new PanelError("VIEW_AS_READ_ONLY","Exit View as to use this page.",403);
        if (preview && preview.status !== "ready")
          return secure(json({ viewAs: previewResponse(preview), snapshot: null,
            meta: { hosted: true, viewAsEnabled: true } }));
        if (await backend.captureUnchanged(request.headers.get("x-shamrock-capture")))
          return secure(json({captureUnchanged:true,captureKey:backend.binding,
            viewAs:previewResponse(preview),viewAsRevision:backend.viewRevision,
            reportingTime:Date.now()}));
        const events = profile === "events" && !preview ? await eventsState(backend) : null;
        const browsing = browseProfiles.includes(profile);
        const authority = events?.authority ?? (browsing || profile === "events" || profile === "access" || (profile && !preview) ? (backend.checkedCapture?.current ?? await backend.panelAuthority()) : null);
        if (profile==="attendance" && request.headers.get("x-shamrock-delta")==="corrections-v1" &&
            !preview && authority?.access.capabilities.fullSnapshot && backend.checkedCapture) {
          const previous=backend.checkedCapture.expected.revision;
          if (previous?.access===authority.revision.access && previous.administration===authority.revision.administration &&
              Number.isSafeInteger(previous.operations) && previous.operations<authority.revision.operations &&
              authority.revision.operations-previous.operations<=64) {
            const delta=await backend.post("/v1/admin/panel/attendance-delta",{...backend.identity(),
              termId:authority.scope.termId,access:previous.access,administration:previous.administration,from:previous.operations});
            if (delta.available) return secure(json({attendanceDelta:delta,captureKey:backend.binding,reportingTime:Date.now()}));
          }
        }
        if (profile==="semester" && !authority?.access.capabilities.fullSnapshot) throw new PanelError("FORBIDDEN","This page is outside your access.",403);
        const scopedStart = ["events", "access", "overview"].includes(profile) && authority && !authority.access.capabilities.fullSnapshot;
        let browse;
        if (browsing || scopedStart || (preview && profile === "events"))
          browse = await browseState(backend,authority,scopedStart ? "attendance" : profile === "events" ? "event-list" : profile);
        const manifest = browse || authority?.access.capabilities.fullSnapshot
          ? {...authority, section:"manifest", sections:[], partial:true}
          : await backend.panelManifest();

        const state = json({
            manifest,
            ...(browse ? {browse} : {}),
            ...(events ? {eventsList:events.eventsList} : {}),
            ...(backend.snapshotManifest ? {snapshotManifest:backend.snapshotManifest} : {}),
            transport: "paged-v1",
            captureKey: backend.binding,
            viewAs: previewResponse(preview),
            viewAsRevision: backend.viewRevision,
            reportingTime: Date.now(),
            receiptsDeferred: !preview && manifest.access.capabilities.fullSnapshot,
            meta: {
              environment: env.ENVIRONMENT,
              fictional: backend.dataset === "fictional",
              hosted: true,
              delegatedEdits: !!backend.delegating,
              viewAsEnabled: env.VIEW_AS_ENABLED === "1" && manifest?.access?.capabilities?.canViewAs === true,
              feedbackAvailable: !preview && feedbackSite && manifest.access.capabilities.canViewAs === true,
              assistantAvailable: available(env, user, preview, manifest.access.capabilities) && manifest.access.capabilities.fullSnapshot,
              model,
              transitionPolicy: TRANSITION_POLICY,
            },
          });
        if (browse) state.headers.set("Server-Timing", `browse;desc="${backend.browseSource}"`);
        return secure(state);
      }
      if (request.method === "GET" && url.pathname === "/api/system/status" && !url.search) {
        const status = await backend.send("/v1/admin/system/status",backend.identity());
        const publisher = env.ENVIRONMENT === "production" && env.PANEL_DB.publisherStatus
          ? await env.PANEL_DB.publisherStatus().catch(() => null) : null;
        const handoff = isProductionSite(env) && env.PANEL_DB.semesterWork
          ? await env.PANEL_DB.semesterWork({op:"status"}).catch(()=>({state:"unknown"})) : undefined;
        return secure(json({...status,publisher,handoff}));
      }
      if (request.method === "GET" && url.pathname === "/api/system/usage" && !url.search) {
        const before = await backend.panelAuthority();
        if (!before.access.capabilities.canViewAs) throw new PanelError("FORBIDDEN","System monitoring requires Wing administrator access.",403);
        const [usage,aiBudget,analytics,cloudflare] = await Promise.all([
          databaseUsage(env),
          env.PANEL_DB.aiBudget?.().catch(() => null),
          env.PANEL_DB.analytics?.().catch(()=>null),
          accountUsage(env),
        ]);
        const after = await backend.panelAuthority();
        if (!after.access.capabilities.canViewAs || JSON.stringify(before.revision) !== JSON.stringify(after.revision))
          throw new PanelError("FORBIDDEN","Reload with current account access.",403);
        return secure(json({...usage,aiBudget,analytics,cloudflare}));
      }
      if (request.method === "GET" && url.pathname === "/api/system/diagnostics") {
        const view=await backend.send("/v1/admin/panel/browse",{...backend.identity(),profile:"diagnostics"});
        return secure(json({diagnostics:Object.entries(view.tables).filter(([,count])=>count>0).map(([code,count])=>({code,count}))}));
      }
      if (request.method === "POST" && url.pathname === "/api/mail/search" && !url.search)
        return secure(json(await backend.send("/v1/admin/notifications/recent", { ...backend.identity(), query: body })));
      if (request.method === "GET" && url.pathname === "/api/mail" && !url.search)
        return secure(json(await backend.send("/v1/admin/notifications/recent", backend.identity())));
      if (request.method === "GET" && url.pathname === "/api/receipts") {
        const before = await backend.panelAuthority();
        if (!before.access.capabilities.fullSnapshot)
          throw new PanelError("FORBIDDEN", "This page is outside your access.", 403);
        const receipts = await service.history();
        const after = await backend.panelAuthority();
        if (!after.access.capabilities.fullSnapshot ||
            JSON.stringify(before.revision) !== JSON.stringify(after.revision))
          throw new PanelError("SNAPSHOT_CHANGED", "Records or access changed. Reload SHAMROCK.", 409);
        return secure(json({ contractVersion: "admin-receipts-v1", receipts }));
      }
      if (request.method === "POST" && url.pathname === "/api/page")
        return secure(json(await backend.page(body)));
      if (env.HISTORY_FILES && url.pathname === "/api/history/list" && request.method === "GET")
        return secure(await semesterHistory(backend, env.HISTORY_FILES, null, url.searchParams.get("include") === "latest"));
      if (env.HISTORY_FILES && url.pathname === "/api/history/report" && request.method === "POST") {
        if (!body || typeof body.version !== "string" || !/^[a-f0-9]{64}$/.test(body.version))
          throw new PanelError("INVALID_REQUEST", "Select a semester from History.");
        return secure(await semesterHistory(backend, env.HISTORY_FILES, body));
      }
      if (request.method === "GET" && url.pathname === "/api/history/list")
        return secure(json(await backend.historyPage(null)));
      if (request.method === "POST" && url.pathname === "/api/history/page")
        return secure(json(await backend.historyPage(body)));
      if (request.method === "POST" && url.pathname === "/api/proposals")
        return secure(
          json(await service.propose(body.operation, body.payload)),
        );
      const action = url.pathname.match(
        /^\/api\/proposals\/([a-f0-9-]{36})\/(apply|cancel)$/,
      );
      if (request.method === "POST" && action)
        return secure(
          json(
            action[2] === "apply"
              ? await service.apply(action[1], body.approved)
              : await service.cancel(action[1]),
          ),
        );
      if (request.method === "GET" && url.pathname === "/api/transition") {
        if (!(await backend.panelAuthority()).access.capabilities.fullSnapshot)
          throw new PanelError(
            "FORBIDDEN",
            "This page is outside your access.",
            403,
          );
        return secure(
          json(await service.transition(url.searchParams.get("id"))),
        );
      }
      const chatHistory=request.method==="GET" && url.pathname==="/api/chat/history";
      const testJob=["GET","POST"].includes(request.method) && url.pathname==="/api/chat/repository-test";
      const approveWing=request.method==="POST" && url.pathname==="/api/chat/wing-access";
      const toolDecision=request.method==="POST" && url.pathname==="/api/chat/tool";
      if (approveWing || toolDecision || testJob || chatHistory || (request.method==="POST" && url.pathname==="/api/chat")) {
        const checkAccess=async()=>{
          const authority=await backend.panelAuthority();
          const {capabilities}=authority.access;
          if(!capabilities.fullSnapshot || !available(env,user,preview,capabilities))
            throw new PanelError("FORBIDDEN","Assistant access is restricted.",403);
          return authority;
        };
        await checkAccess();
        const releaseOwner=isMaintainer(env,user);
        if(testJob && !releaseOwner)throw new PanelError("FORBIDDEN","Website tests and releases require the SHAMROCK owner.",403);
        if(approveWing){
          if(body?.approved!==true)throw new PanelError("INVALID_REQUEST","Review and approve the named account.");
          return secure(json(await applyWingGrant(env,user.principal_id,checkChatId(body.id))));
        }
        const readRoster=async(withExcusals=false)=>{
          const authority=await checkAccess();
          const directory=await browseState(backend,authority,"cadets");
          const excusals=withExcusals ? await browseState(backend,authority,"excusals") : null;
          return rosterDataset(directory.tables,excusals?.tables);
        };
        const readAccessDirectory=async()=>{
          if(!isUnifiedSite(env))throw new PanelError("UNAVAILABLE","Administrator records are unavailable here.",503);
          const panel=await currentAdministrators(env.DB);
          const workbook=await env.HISTORY_FILES?.get("assistant/admin-directory/v1","json").catch(()=>null);
          return {...panel,workbook};
        };
        if(toolDecision){
          const session=toolSession(env.PANEL_DB,user,checkChatId(body?.chatId));
          const view=async(profile,id)=>browseState(backend,await checkAccess(),profile,id);
          const tables=async profile=>(await view(profile)).tables;
          return secure(json(await decideTool(session,body,{
            env,backend,service,checkAccess,tables,readRoster,readAccessDirectory,
            prepareGrant:personId=>prepareWingGrant(env,user.principal_id,personId,sha),
            readCharts:()=>wingCharts(backend),
            readOperational:async profile=>reportTotals(profile,await tables(profile==="careers"?"cadets":profile)),
            load:async profile=>{
              const manifest=await checkAccess();
              const browse=await browseState(backend,manifest,profile);
              return decodeBrowse({manifest,browse,reportingTime:Date.now()});
            },
            loadEvent:async id=>eventEditorData(await view("event-editor",id)),
            propose:(operation,payload)=>service.propose(operation,payload)
          })));
        }
        const owner=await sha(user.google_sub);
        if(testJob){
          const jobId=request.method==="POST"?body?.id:url.searchParams.get("id");
          return secure(json(await changeStatus(env,user,jobId,body,owner)));
        }
        const prefix="assistant/chat/v1/"+env.GENERATION+"/"+owner+"/";
        if(chatHistory){
          if(!env.HISTORY_FILES)throw new PanelError("UNAVAILABLE","Saved chats are unavailable.",503);
          const history=await readChats(env.HISTORY_FILES,prefix,url.searchParams.get("id"));
          await checkAccess();
          return secure(json(releaseOwner && publisherEnabled(env) ? {...history,automaticDelivery:true} : history));
        }
        const id=checkChatId(body?.chatId ?? crypto.randomUUID());
        const result=await answer(env,body,env.operatorGuide,fetch,
          ()=>releaseOwner && body.previousJobId ? env.PANEL_DB.repositoryJob({operation:"previous",
            owner,chat:id,id:checkChatId(body.previousJobId),currentCommit:env.maintenanceSource?.commit}) : null);
        const reply=result.toolPlan ? await requestTool(toolSession(env.PANEL_DB,user,id),result.toolPlan) : result;
        if(releaseOwner && reply.proposal){
          await checkAccess();
          const {area,path,commit,before,after,edits}=reply.proposal;
          const production=isProductionSite(env);
          const automatic=publisherEnabled(env) && autoRequest(body);
          reply.proposal.jobId=await env.PANEL_DB.repositoryJob({operation:"create",id:crypto.randomUUID(),owner,chat:id,
            production,primary:production,pullRequest:production,automatic,patch:{area,path,commit,before,after,edits}});
          if(reply.proposal.jobId && !production)reply.proposal.dispatch=await wakeRunner(env);
        }
        let saved=false;
        try {
          const title=typeof body.chatTitle==="string" && body.chatTitle.trim() ? body.chatTitle : body.messages[0].content;
          await saveTurn(env.HISTORY_FILES,prefix,id,title,body.messages.at(-1).content,
            reply.tool?{content:reply.content,toolRequested:true}:reply);
          saved=true;
        }catch{ /* Return the paid reply even if history storage is unavailable. */ }
        return secure(json({...reply,saved,chatId:id}));
      }
      throw new PanelError("NOT_FOUND", "This action is unavailable.", 404);
    } catch (error) {
      const limited = dailyLimitResponse(error, url);
      if (limited) return secure(limited);
      const status = error instanceof PanelError ? error.status : 400,
        code = error.code || "REQUEST_FAILED";
      if (url.pathname.startsWith("/auth/") && url.pathname !== "/auth/logout")
        return secure(
          new Response(null, {
            status: 303,
            headers: {
              location:
                "/?signin=" +
                encodeURIComponent(
                  ["SCHOOL_EMAIL_REQUIRED", "EMAIL_VERIFICATION_REQUIRED", "EMAIL_NOT_CONFIGURED", "MICROSOFT_NOT_CONFIGURED", "ACCESS_NOT_GRANTED", "SIGN_IN_LIMIT", "AUTH_STORE_UNAVAILABLE"].includes(code)
                    ? code
                    : "SIGN_IN_FAILED",
                ),
            },
          }),
        );
      const response = json({ error: {
        code,
        message: error instanceof PanelError || error.name === "DomainError"
          ? error.message
          : "The request could not be completed. Reload before trying again.",
      } }, status);
      if (error instanceof PanelError && status >= 500 &&
          Number.isSafeInteger(error.retryAfterSeconds) &&
          error.retryAfterSeconds >= 1 && error.retryAfterSeconds <= 86400)
        response.headers.set("Retry-After", String(error.retryAfterSeconds));
      return secure(response);
    }
  },
  async scheduled(_event, env, controlStoreFactory) {
    if (controlStoreFactory) env = { ...env, PANEL_DB: controlStoreFactory(env) };
    if(env.PASSWORD_PEPPER && env.PANEL_DB.account)await env.PANEL_DB.account({op:"cleanup"});
    // Bounded cleanup only for expired authentication material; operation receipts remain intact.
    for (const [table, key] of [
      ["oauth_states", "state_hash"],
      ["sessions", "token_hash"],
      ["auth_limits", "bucket"],
    ])
      await env.PANEL_DB.prepare(
        `DELETE FROM ${table} WHERE ${key} IN (SELECT ${key} FROM ${table} WHERE expires<? LIMIT 500)`,
      )
        .bind(Date.now())
        .run();
    await env.PANEL_DB.prepare(
      "DELETE FROM proposals WHERE id IN (SELECT id FROM proposals WHERE lease_until<? AND ((state IN ('proposed','cancelled','conflict','rejected') AND created<?) OR (state='complete' AND created<?)) LIMIT 100)",
    )
      .bind(Date.now(), Date.now() - 30 * 86400000, Date.now() - 90 * 86400000)
      .run();
  },
};
