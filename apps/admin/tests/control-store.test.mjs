import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { build } from "esbuild";
import { Miniflare, Log, LogLevel } from "miniflare";
import { ProposalStore } from "../hosted/store.mjs";
import { changePreview, getPreview } from "../hosted/view-as.mjs";
import { panelControlStore } from "../hosted/control-store.mjs";
import { proxySecretHeader, publicOrigin, upstreamOrigin } from "../../hostname-proxy/protocol.mjs";

const root = resolve(import.meta.dirname, "../../..");
const origin = "https://panel-staging.example.invalid";
const hash = value => createHash("sha256").update(value).digest("hex");
const random = () => randomBytes(32).toString("base64url");
await build({
  absWorkingDir: root,
  entryPoints: ["apps/admin/tests/control-store-fixture.mjs"],
  outfile: resolve(root, ".build/admin/control-store-test.mjs"),
  bundle: true, platform: "node", format: "esm", target: "es2022",
  external: ["node:*", "cloudflare:*"], loader: {".sql":"text",".md":"text"},
  plugins: [{name:"source-domain", setup(b) {
    b.onResolve({filter:/\.build\/(admin|v3)\//}, a => ({
      path: a.path.endsWith("/admin/domain.mjs") ? resolve(root,"apps/admin/domain-entry.ts") :
        resolve(a.resolveDir,a.path).replace("/.build/v3/","/").replace(/\.js$/,".ts"),
    }));
  }}],
});

test("feedback key derivation is stable and scoped in the private control store",async t=>{
  const f=await fixture(t);
  const scopes=[hash("one"),hash("two")];
  const keys=await (await f.request({draftScopes:scopes})).json();
  assert.equal(Buffer.from(keys[0],"base64").length,32);
  assert.notEqual(keys[0],keys[1]);
  assert.deepEqual(await (await f.request({draftScopes:scopes.reverse()})).json(),keys.reverse());
  assert.notEqual((await f.request({draftScopes:["invalid"]})).status,200);
});

test("newer idle reports preserve confirmed publication and failure times",async t=>{
  const f=await fixture(t);
  const report=async (at,state,reason=null)=>{
    const response=await f.request({publisherReport:{at,state,reason}});
    assert.equal(response.status,200);
    return response.json();
  };
  await report(50,"failed","permissions");
  await report(80,"published");
  await report(90,"idle");
  const status=await report(30,"failed","provider");
  assert.deepEqual(status,{latest:{at:90,state:"idle",reason:null},publishedAt:80,lastFailure:{at:50,state:"failed",reason:"permissions"}});
});

function seed(change = () => {}) {
  const payload = {
    contractVersion:1, environment:"staging", origin, generation:1,
    sourceCommit:"a".repeat(40), capturedAt:new Date().toISOString(),
    tables:{identity_bindings:[{google_sub:"owner-sub",principal_id:"owner",active:1}],login_invitations:[],proposals:[]},
  };
  change(payload);
  return JSON.stringify({sha256:hash(JSON.stringify(payload)),payload});
}

async function fixture(t, {bootstrap = seed(), persist, bindings = {}, namespace = true, backendScript, drive} = {}) {
  const mf = new Miniflare({
    ...(persist ? {durableObjectsPersist:persist} : {}),
    workers: [{
      name:"panel", modules:true, modulesRoot:root,
      ...(drive ? {d1Databases:{DB:"records"},outboundService:async request=>{
        const response=await drive.send(request.url,{method:request.method,body:await request.text()});
        return new Response(await response.text(),{status:response.status});
      }} : {}),
      scriptPath:resolve(root,".build/admin/control-store-test.mjs"),
      compatibilityDate:"2026-07-01", compatibilityFlags:["nodejs_compat"],
      durableObjects:namespace ? {AUTH_STORE:{className:"StagingPanelStore",useSQLite:true}} : {},
      kvNamespaces:["HISTORY_FILES"],
      serviceBindings:{BACKEND:"backend",ASSETS:"assets"},
      bindings:{
        TEST_SECRET:"fictional-local-secret", APP_ORIGIN:origin, ENVIRONMENT:"staging",
        AUTH_STORE_VERSION:"1", ...(bootstrap === null ? {} : {AUTH_STORE_BOOTSTRAP:bootstrap}),
        GOOGLE_CLIENT_ID:"test-client", GOOGLE_CLIENT_SECRET:"test-secret",
        BACKEND_ORIGIN:"https://backend-staging.example.invalid",
        BRIDGE_SECRET:"fictional-bridge-secret-with-more-than-thirty-two-chars",
        BRIDGE_KEY_ID:"test-key", SOURCE_KIND:"test", SOURCE_RESOURCE:"panel-source",
        GENERATION:"1", VIEW_AS_ENABLED:"1", ...bindings,
      },
    }, {
      name:"backend",modules:true,compatibilityDate:"2026-07-01",
      script:backendScript ?? 'export default {fetch(){return Response.json({error:{code:"SERVICE_LIMIT_REACHED",message:"Database quota exhausted"}},{status:503,headers:{"Retry-After":"3600"}})}}',
    }, {
      name:"assets",modules:true,compatibilityDate:"2026-07-01",
      script:'export default {fetch(){return new Response("SHAMROCK")}}',
    }],
    log:new Log(LogLevel.NONE),
  });
  let disposed = false;
  const dispose = async () => { if (!disposed) { disposed = true; await mf.dispose(); } };
  t.after(dispose);
  const request = input => mf.dispatchFetch((bindings.APP_ORIGIN || origin) + "/__fixture", {
    method:"POST",redirect:"manual",headers:{"x-fixture-secret":"fictional-local-secret"},body:JSON.stringify(input),
  });
  const execute = async statements => {
    const response = await request({statements});
    if (!response.ok) {
      const error = await response.json();
      throw Object.assign(new Error(error.error.code),{code:error.error.code,status:response.status});
    }
    return response.json();
  };
  const prepare = (sql, values = []) => ({
    sql,values, bind:(...next) => prepare(sql,next),
    run:async () => (await execute([{sql,values}]))[0],
    all:async () => (await execute([{sql,values}]))[0],
    first:async () => (await execute([{sql,values}]))[0].results[0] || null,
  });
  const db = {prepare,batch:statements=>execute(statements.map(({sql,values})=>({sql,values})))};
  return {mf, dispose, request, db, run:(sql,...values)=>prepare(sql,values).run()};
}

async function login(f, identity = {subject:"owner-sub",emailHash:null}) {
  const response = await f.mf.dispatchFetch(origin+"/auth/login",{redirect:"manual"});
  assert.equal(response.status,303);
  const location = new URL(response.headers.get("location"));
  assert.equal(location.origin,"https://accounts.google.com");
  assert.equal(location.searchParams.get("code_challenge_method"),"S256");
  const cookie = response.headers.getSetCookie().find(v=>v.startsWith("__Host-shamrock-auth-v2=")).split(";")[0];
  const callback = {
    url:origin+"/auth/callback?code=fictional-code&state="+location.searchParams.get("state"),
    cookie,nonce:location.searchParams.get("nonce"),identity,
  };
  return {response,callback,complete:()=>f.request({callback})};
}

test("SQLite control storage authenticates, retains revocation and signs out without D1", async t => {
  const f = await fixture(t);
  const status = await (await f.request({status:true})).json();
  assert.equal(status.ready,true);
  assert.match(status.bootstrapSha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(status).sort(),["bootstrapSha256","ready","schemaSha256","version"]);
  const attempt = await login(f);
  const wrong = await f.request({callback:{...attempt.callback,cookie:"__Host-shamrock-auth-v2="+random()}});
  assert.equal(wrong.status,401,"a wrong browser cannot consume another browser's OAuth state");
  const completed = await attempt.complete();
  assert.equal(completed.status,303);
  const cookie = completed.headers.getSetCookie().find(v=>v.startsWith("__Host-shamrock-v2=")).split(";")[0];
  assert.equal((await attempt.complete()).status,401,"OAuth state is single use");
  const session = await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}});
  assert.equal(session.status,200);
  const body = await session.json();
  assert.equal(body.authenticated,true);
  assert.equal(body.idleSession,true);
  const activity=await f.mf.dispatchFetch(origin+"/api/session/activity",{
    method:"POST",headers:{origin,cookie,"x-shamrock-csrf":body.csrf}
  });
  assert.equal(activity.status,200);
  assert.equal((await activity.json()).renewed,true);
  assert.equal(activity.headers.getSetCookie()[0].split(";")[0],cookie);
  assert.equal(body.hosted,true);
  assert.equal(body.viewAs,null);
  assert.match(body.csrf,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie:cookie.replace("-v2=","=")}})).status,401);
  const state = await f.mf.dispatchFetch(origin+"/api/state",{headers:{cookie}});
  assert.equal(state.status,503,"records remain unavailable while the operational backend quota is exhausted");
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}})).status,200);
  const logout = headers => f.mf.dispatchFetch(origin+"/auth/logout",{method:"POST",redirect:"manual",headers:{cookie,origin,...headers}});
  assert.equal((await logout({})).status,403,"logout requires CSRF and returns an actual error, not a login redirect");
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}})).status,200);
  assert.equal((await logout({"x-shamrock-csrf":body.csrf})).status,200);
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}})).status,401);
  const second = await (await login(f)).complete();
  const secondCookie = second.headers.getSetCookie().find(v=>v.startsWith("__Host-shamrock-v2=")).split(";")[0];
  await f.run("UPDATE identity_bindings SET active=0 WHERE google_sub=?","owner-sub");
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie:secondCookie}})).status,401);
});

test("DO batches are atomic, changes exclude index writes, and competing OAuth claims admit once", async t => {
  const f = await fixture(t);
  const inserted = await f.run("INSERT INTO identity_bindings VALUES(?,?,1)","new-sub","new-principal");
  assert.equal(inserted.meta.changes,1);
  assert.equal((await f.run("UPDATE identity_bindings SET active=0 WHERE google_sub=?","missing")).meta.changes,0);
  await assert.rejects(f.db.batch([
    f.db.prepare("INSERT INTO identity_bindings VALUES(?,?,1)").bind("rollback-sub","rollback-principal"),
    f.db.prepare("INSERT INTO identity_bindings VALUES(?,?,1)").bind("owner-sub","duplicate-principal"),
  ]),{code:"AUTH_STORE_UNAVAILABLE"});
  assert.equal(await f.db.prepare("SELECT * FROM identity_bindings WHERE google_sub=?").bind("rollback-sub").first(),null);
  const attempt = await login(f);
  const results = await Promise.all([attempt.complete(),attempt.complete()]);
  assert.deepEqual(results.map(r=>r.status).sort(),[303,401]);
  assert.equal((await f.run("SELECT COUNT(*) AS n FROM sessions")).results[0].n,1);
});

test("invitation claim is atomic in DO and does not reactivate a disabled subject", async t => {
  const now = Date.now(), emailHash = hash("invited@example.invalid");
  const f = await fixture(t,{bootstrap:seed(p=>{
    p.tables.identity_bindings.push({google_sub:"disabled-sub",principal_id:"disabled",active:0});
    p.tables.login_invitations.push({email_sha256:emailHash,principal_id:"invited",created:now,expires:now+60000,consumed_subject:null,consumed_at:null});
  })});
  const [a,b] = await Promise.all([login(f,{subject:"invite-a",emailHash}),login(f,{subject:"invite-b",emailHash})]);
  const responses = await Promise.all([a.complete(),b.complete()]);
  assert.deepEqual(responses.map(r=>r.status).sort(),[303,403]);
  assert.equal((await f.run("SELECT COUNT(*) AS n FROM identity_bindings WHERE principal_id=?","invited")).results[0].n,1);
  assert.equal((await (await login(f,{subject:"disabled-sub",emailHash})).complete()).status,403);
  assert.equal((await f.run("SELECT active FROM identity_bindings WHERE google_sub=?","disabled-sub")).results[0].active,0);
});

test("preview intents and applying leases remain mutually exclusive in the same DO", async t => {
  const f = await fixture(t), token = random(), tokenHash = hash(token);
  await f.run("INSERT INTO sessions VALUES(?,?,?,?)",tokenHash,"owner-sub",random(),Date.now()+60000);
  await f.run("INSERT INTO proposals(id,binding,principal,command,summary,created,state) VALUES(?,?,?,?,?,?,'proposed')","proposal","binding","owner","{}","{}",Date.now());
  const env = {PANEL_DB:f.db,VIEW_AS_ENABLED:"1"}, user = {token_hash:tokenHash,principal_id:"owner"};
  const backend = {identity:()=>({principalId:"owner"}),post:async(_path,input)=>({
    contractVersion:"panel-view-as-v1",readOnly:true,action:input.action,entryAuditId:input.entryAuditId || input.auditId,
    targetPersonId:"cadet",status:input.action==="enter"?"ready":"exited",
  })};
  const store = new ProposalStore(f.db,"binding","owner",tokenHash);
  assert.equal(await store.acquire("proposal"),true);
  await assert.rejects(changePreview(env,user,backend,{personId:"cadet"}),{code:"CHANGE_IN_PROGRESS"});
  await store.release("proposal");
  assert.equal((await changePreview(env,user,backend,{personId:"cadet"})).viewAs.readOnly,true);
  assert.equal(await store.acquire("proposal"),false);
  const headers = {cookie:"__Host-shamrock-v2="+token,origin,"content-type":"application/json",
    "x-shamrock-csrf":(await f.db.prepare("SELECT csrf FROM sessions WHERE token_hash=?").bind(tokenHash).first()).csrf};
  const mutation = await f.mf.dispatchFetch(origin+"/api/proposals",{method:"POST",headers,body:"{}"});
  assert.equal(mutation.status,403);
  assert.equal((await mutation.json()).error.code,"VIEW_AS_READ_ONLY");
  await changePreview(env,user,backend,{personId:null});
  assert.equal(await getPreview(env,user),null);
  assert.equal(await store.acquire("proposal"),true);
  await f.run("DELETE FROM sessions WHERE token_hash=?",tokenHash);
  assert.equal((await f.run("SELECT count(*) AS n FROM session_preview_intents")).results[0].n,0);
});

test("simultaneous preview entry and proposal lease cannot both win", async t => {
  const f = await fixture(t), tokenHash = hash(random());
  await f.run("INSERT INTO sessions VALUES(?,?,?,?)",tokenHash,"owner-sub",random(),Date.now()+60000);
  await f.run("INSERT INTO proposals(id,binding,principal,command,summary,created,state) VALUES(?,?,?,?,?,?,'proposed')","race-proposal","binding","owner","{}","{}",Date.now());
  const env = {PANEL_DB:f.db,VIEW_AS_ENABLED:"1"}, user = {token_hash:tokenHash,principal_id:"owner"};
  const backend = {identity:()=>({principalId:"owner"}),post:async(_path,input)=>({
    contractVersion:"panel-view-as-v1",readOnly:true,action:input.action,entryAuditId:input.entryAuditId || input.auditId,
    targetPersonId:"cadet",status:input.action==="enter"?"ready":"exited",
  })};
  const store = new ProposalStore(f.db,"binding","owner",tokenHash);
  for (let i = 0; i < 3; i++) {
    const [apply,preview] = await Promise.allSettled([
      store.acquire("race-proposal"),changePreview(env,user,backend,{personId:"cadet"}),
    ]);
    assert.equal(apply.status,"fulfilled");
    assert.equal(Number(apply.value) + Number(preview.status === "fulfilled"),1);
    if (preview.status === "rejected") assert.equal(preview.reason.code,"CHANGE_IN_PROGRESS");
    await store.release("race-proposal");
    await changePreview(env,user,backend,{personId:null});
  }
});

test("missing auth binding or seed never falls back to D1; static assets remain available", async t => {
  let touched = false;
  assert.throws(()=>panelControlStore({ENVIRONMENT:"staging",APP_ORIGIN:origin,GENERATION:"1",AUTH_STORE_VERSION:"1",
    PANEL_DB:{prepare(){touched=true;throw Error("D1 must not be read");}}}),{code:"AUTH_STORE_UNAVAILABLE"});
  assert.equal(touched,false);
  for (const options of [{namespace:false},{bootstrap:null}]) {
    const f = await fixture(t,options);
    assert.equal((await f.mf.dispatchFetch(origin+"/")).status,200);
    const response = await f.request({status:true});
    assert.equal(response.status,503);
    assert.equal((await response.json()).error.code,"AUTH_STORE_UNAVAILABLE");
  }
});

test("bootstrap rollback, immutable fingerprints, cold restart and generation isolation", async t => {
  const persist = await mkdtemp(join(tmpdir(),"shamrock-control-test-"));
  t.after(()=>rm(persist,{recursive:true,force:true}));
  const preservedProposal = {id:"saved-command",binding:"b".repeat(64),principal:"owner",command:'{"id":"original-command"}',
    summary:"{}",created:0,state:"retryable",result:null,lease_token:null,lease_until:0};
  const valid = seed(p=>{
    p.tables.identity_bindings.push({google_sub:"retained-inactive",principal_id:"retained",active:0});
    p.tables.proposals.push(preservedProposal);
  });
  const duplicate = seed(p=>p.tables.identity_bindings.push({...p.tables.identity_bindings[0]}));
  let f = await fixture(t,{persist,bootstrap:duplicate});
  assert.equal((await f.request({status:true})).status,503,"second insert failure rolls back all schema and rows");
  await f.dispose();
  f = await fixture(t,{persist,bootstrap:valid});
  assert.equal((await f.request({status:true})).status,200,"retry can initialize the same object after failed bootstrap");
  const sessionToken = random();
  await f.run("INSERT INTO sessions VALUES(?,?,?,?)",hash(sessionToken),"owner-sub",random(),Date.now()+60000);
  await f.dispose();
  f = await fixture(t,{persist,bootstrap:null});
  assert.equal((await f.request({status:true})).status,200,"cold existing object does not need the bootstrap secret");
  assert.equal((await f.run("SELECT active FROM identity_bindings WHERE google_sub=?","retained-inactive")).results[0].active,0);
  assert.deepEqual((await f.run("SELECT * FROM proposals WHERE id=?","saved-command")).results[0],preservedProposal);
  assert.equal((await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie:"__Host-shamrock-v2="+sessionToken}})).status,200);
  await f.dispose();
  f = await fixture(t,{persist,bootstrap:seed()});
  assert.equal((await f.request({status:true})).status,503,"different reviewed seed cannot rebind initialized storage");
  await f.dispose();
  f = await fixture(t,{persist,bootstrap:null,bindings:{GENERATION:"2"}});
  assert.equal((await f.request({status:true})).status,503,"new generation does not inherit the old object or sessions");
});

test("bootstrap rejects unreviewed destinations, sessions and active or ambiguous applies", async t => {
  const badSeeds = [
    seed(p=>{p.origin="https://other-staging.example.invalid";}),
    seed(p=>{p.tables.sessions=[];}),
    seed(p=>{p.capturedAt="2020-01-01T00:00:00Z";}),
    seed(p=>{p.tables.proposals.push({id:"proposal",binding:"b".repeat(64),principal:"owner",command:"{}",summary:"{}",created:0,state:"applying",result:null,lease_token:null,lease_until:0});}),
    seed(p=>{p.tables.proposals.push({id:"proposal",binding:"b".repeat(64),principal:"owner",command:"{}",summary:"{}",created:0,state:"proposed",result:null,lease_token:"active-lease",lease_until:Date.now()+60000});}),
  ];
  const tampered = JSON.parse(seed()); tampered.sha256="0".repeat(64);badSeeds.push(JSON.stringify(tampered));
  for (const bootstrap of badSeeds) {
    const f = await fixture(t,{bootstrap});
    assert.equal((await f.request({status:true})).status,503);
    await f.dispose();
  }
});

test("sessions share the daily allowance and allow immediate follow-ups", async t => {
  const f = await fixture(t);
  const results = await Promise.all([f.request({reserve:true}), f.request({reserve:true})]);
  assert.deepEqual(await Promise.all(results.map(r => r.json())), [true,true]);
  for(let i=2;i<96;i++)assert.equal(await (await f.request({reserve:true})).json(),true);
  assert.equal(await (await f.request({reserve:true})).json(),"daily");
  const usage=await (await f.request({aiBudget:true})).json();
  assert.equal(usage.daily,96);
  assert.equal(usage.remaining,10_000_000_000-96*1234);
  assert.deepEqual(usage.features,[{feature:"Assistant chat",calls:96,spent:96*1234,held:0}]);
  assert.equal((await (await f.request({status:true})).json()).ready,true);
});


test("Passwords and verified email aliases persist in private DO storage without changing its SQL schema",async t=>{
  const persist=await mkdtemp(join(tmpdir(),"shamrock-password-test-"));t.after(()=>rm(persist,{recursive:true,force:true}));
  const bindings={PASSWORD_PEPPER:"fictional-independent-password-pepper-for-local-tests"};
  const bootstrap=seed();
  const f=await fixture(t,{persist,bindings,bootstrap});
  const account=async(input,store=f)=>{const response=await store.request({account:input});const body=await response.json();assert.equal(response.ok,true,JSON.stringify(body));return body;};
  const email="fictional-password@my.trine.edu",password="Fictional cadets use a long unique passphrase";
  const before=await(await f.request({status:true})).json();
  const saved=await account({op:"passwordSet",email,password,proofId:"a".repeat(64)});assert.equal(saved.version,1);
  assert.equal((await account({op:"passwordLogin",email,password,ip:"fixture"})).version,1);
  await account({op:"alias",email,alias:"fictional-password@hcc-nd.edu"});
  assert.deepEqual(await(await f.request({status:true})).json(),before);
  await f.dispose();
  const cold=await fixture(t,{persist,bindings,bootstrap});
  const resumed=await account({op:"passwordLogin",email:"fictional-password@hcc-nd.edu",password,ip:"fixture"},cold);
  assert.equal(resumed.canonicalEmail,email);assert.equal(resumed.version,1);
  assert.deepEqual(await(await cold.request({status:true})).json(),before);
});

test("Signature middle names persist between sessions and stay private to the signed-in account", async t => {
  const backendScript = 'export default {fetch(){return Response.json({linked:true,profile:{personId:"fixture"}})}}';
  const f = await fixture(t,{backendScript});
  const path = origin + "/api/cadet?section=signature";
  async function signIn(subject,schoolEmail) {
    const attempt = await login(f,{subject,schoolEmail,emailHash:hash(schoolEmail)});
    const response = await attempt.complete();
    assert.equal(response.status,303);
    const cookie = response.headers.getSetCookie().filter(value=>!value.includes("Max-Age=0"))
      .map(value=>value.split(";")[0]).join("; ");
    const session = await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}});
    assert.equal(session.status,200);
    const {csrf} = await session.json();
    return {cookie,csrf};
  }
  const read = ({cookie})=>f.mf.dispatchFetch(path,{headers:{cookie}});
  const save = ({cookie,csrf},middleName)=>f.mf.dispatchFetch(path,{
    method:"POST",headers:{cookie,origin,"x-shamrock-csrf":csrf,"content-type":"application/json"},
    body:JSON.stringify({middleName}),
  });

  const first = await signIn("fixture-first","signature-first@my.trine.edu");
  const second = await signIn("fixture-second","signature-second@my.trine.edu");
  assert.equal((await (await read(first)).json()).signatureMiddleName,"");
  assert.equal((await save({...first,csrf:random()},"Rejected")).status,403);
  assert.equal((await save(first,"A".repeat(81))).status,400);
  const saved = await save(first," Taylor ");
  assert.equal(saved.status,200);
  assert.deepEqual(await saved.json(),{middleName:"Taylor"});
  assert.equal((await (await read(second)).json()).signatureMiddleName,"");

  const resumed = await signIn("fixture-first","signature-first@my.trine.edu");
  const restored = await read(resumed);
  assert.equal(restored.status,200);
  assert.equal(restored.headers.get("cache-control"),"no-store");
  assert.equal((await restored.json()).signatureMiddleName,"Taylor");

  const token = /__Host-shamrock-v2=([^;]+)/.exec(resumed.cookie)[1];
  await f.run("INSERT INTO session_previews VALUES(?,?,?,'ready')",hash(token),"fixture-other","fixture-entry");
  assert.equal((await save(resumed,"Rejected")).status,403);
  const preview = await read(resumed);
  assert.equal(preview.status,200);
  assert.equal(Object.hasOwn(await preview.json(),"signatureMiddleName"),false);

  assert.equal((await save(first,"")).status,200);
  assert.equal((await (await read(first)).json()).signatureMiddleName,"");
});

test("Guide progress persists across sessions and store restarts with account isolation", async t => {
  const persist = await mkdtemp(join(tmpdir(),"shamrock-guide-test-"));
  t.after(() => rm(persist,{recursive:true,force:true}));
  const bootstrap = seed(p => p.tables.identity_bindings.push({google_sub:"other-sub",principal_id:"other",active:1}));
  let store = await fixture(t,{persist,bootstrap});
  async function signIn(subject) {
    const response = await (await login(store,{subject,emailHash:null})).complete();
    assert.equal(response.status,303);
    const cookie = response.headers.getSetCookie().find(value=>value.startsWith("__Host-shamrock-v2=")).split(";")[0];
    const session = await store.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}});
    assert.equal(session.status,200);
    return {cookie,...await session.json()};
  }
  const save = ({cookie,csrf,guideAccount},changes,account=guideAccount) => store.mf.dispatchFetch(origin+"/api/guide-progress",{
    method:"POST",headers:{cookie,origin,"x-shamrock-csrf":csrf,"content-type":"application/json"},
    body:JSON.stringify({account,changes}),
  });

  const owner = await signIn("owner-sub");
  const other = await signIn("other-sub");
  assert.deepEqual(owner.guideProgress,{});
  assert.notEqual(owner.guideAccount,other.guideAccount);
  assert.equal((await save(other,{deferred:true},owner.guideAccount)).status,409);
  assert.equal((await save({...owner,csrf:random()},{deferred:true})).status,403);
  assert.equal((await save(owner,{unknown:{step:0,complete:false}})).status,400);

  const concurrent = await Promise.all([
    save(owner,{offered:true,deferred:true}),
    save(owner,{cadet:{step:2,complete:false}}),
    save(owner,{flight:{step:0,complete:true}}),
  ]);
  assert.deepEqual(concurrent.map(response=>response.status),[200,200,200]);
  assert.equal((await save(owner,{cadet:{step:1,complete:false},flight:{step:1,complete:false}})).status,200);

  const logout = await store.mf.dispatchFetch(origin+"/auth/logout",{method:"POST",
    headers:{cookie:owner.cookie,origin,"x-shamrock-csrf":owner.csrf}});
  assert.equal(logout.status,200);
  assert.equal((await save(owner,{deferred:true})).status,401);
  await store.dispose();
  store = await fixture(t,{persist,bootstrap});
  const returning = await signIn("owner-sub");
  assert.deepEqual(returning.guideProgress,{offered:true,deferred:true,cadet:{step:2,complete:false},flight:{step:0,complete:true}});
  assert.deepEqual((await signIn("other-sub")).guideProgress,{});

  await store.run("INSERT INTO session_previews VALUES(?,?,?,'ready')",
    hash(returning.cookie.split("=")[1]),"fixture-preview","fixture-guide-entry");
  assert.equal((await save(returning,{administrator:{step:0,complete:false}})).status,403);
});

test("automatic folder alarm runs independently after a recovered semester receipt",async t=>{
  const {seedFeedback,seedOgvSwitch}=await import("./feedback-fixture.mjs");
  const {privateDrive}=await import("./ogv-drive-fixture.mjs");
  const bindings={ENVIRONMENT:"production",GENERATION:"1",APP_ORIGIN:upstreamOrigin,FEEDBACK_ENABLED:"1",
    BACKEND_ORIGIN:upstreamOrigin,BACKEND_SERVICE_NAME:"shamrock",OGV_DRIVE_ACCOUNT:"archive@example.invalid",
    OGV_DRIVE_CLIENT_ID:"fixture",OGV_DRIVE_CLIENT_SECRET:"fixture",OGV_DRIVE_REFRESH_TOKEN:"fixture"};
  const bootstrap=seed(p=>Object.assign(p,{environment:"production",origin:upstreamOrigin}));
  const drive=privateDrive(bindings);
  const f=await fixture(t,{bindings,bootstrap,drive});
  const db=await f.mf.getD1Database("DB","panel");
  const {execute}=await seedFeedback(db,"production");
  await execute("INSERT INTO permission_publishers VALUES('other',1)");
  const command=await seedOgvSwitch(db,execute);
  const call=async input=>{
    const response=await f.request(input);
    assert.equal(response.status,200);
    return response.json();
  };
  await call({semester:{op:"queue",command,termId:"fall",revision:null}});
  const tick={environment:"production",generation:1,principalId:"other"};
  assert.deepEqual(await call({tick}),{state:"publishing"});
  const job=()=>call({semester:{op:"folderJob"}});
  for(let i=0;i<100 && await job();i++) await new Promise(resolve=>setTimeout(resolve,40));
  assert.equal(await job(),null);
  assert.equal(drive.readers.length,2);
  assert.equal((await db.prepare("SELECT verified FROM feedback_archive_settings WHERE term_id='spring'").first()).verified,1);
});

test("canonical production sign-in uses a new store and rejects staging seeds and bindings", async t => {
  const site = "https://shamrock.det225.workers.dev";
  const bindings = {ENVIRONMENT:"production",GENERATION:"2",APP_ORIGIN:site,BACKEND_ORIGIN:site,BACKEND_SERVICE_NAME:"shamrock"};
  const bootstrap = seed(p => Object.assign(p,{environment:"production",origin:site,generation:2}));
  const f = await fixture(t,{bindings,bootstrap});
  const response = await f.mf.dispatchFetch(site+"/health");
  assert.equal(response.status,200);
  assert.equal((await response.json()).controlStore.ready,true);
  const login = await f.mf.dispatchFetch(site+"/auth/login",{redirect:"manual"});
  assert.equal(login.status,303);
  assert.equal(new URL(login.headers.get("location")).hostname,"accounts.google.com");
  for (const invalid of [
    {bindings,bootstrap:seed()},
    {bindings:{...bindings,AUTH_STORE_ORIGIN:origin},bootstrap},
    {bindings:{...bindings,REHEARSAL_KEY_ID:"fictional-key"},bootstrap},
  ]) {
    const other = await fixture(t,invalid);
    assert.ok((await other.mf.dispatchFetch(site+"/health")).status >= 400);
  }
});


test("the deployed panel entry shares its control store across browser addresses", async t => {
  const secret = "e".repeat(64);
  const f = await fixture(t, { bindings: {
    APP_ORIGIN: upstreamOrigin,
    BACKEND_ORIGIN: upstreamOrigin,
    BACKEND_SERVICE_NAME: "shamrock",
    STAGING_DATASET: "real",
    AUTH_STORE_ORIGIN: origin,
    HOSTNAME_PROXY_SECRET: secret,
  } });
  for (const [browserHost, headers] of [
    [upstreamOrigin, {}],
    [publicOrigin, { [proxySecretHeader]: secret }],
    [upstreamOrigin, { [proxySecretHeader]: "f".repeat(64) }],
  ]) {
    const response = await f.mf.dispatchFetch(upstreamOrigin + "/auth/login", {
      headers, redirect: "manual",
    });
    assert.equal(response.status, 303);
    assert.equal(new URL(response.headers.get("location")).searchParams.get("redirect_uri"),
      browserHost + "/auth/callback");
  }
});

test("shared semester drafts survive restart, require Wing edit access and reject concurrent replacement",async t=>{
  const persist=await mkdtemp(join(tmpdir(),"semester-draft-test-"));
  t.after(()=>rm(persist,{recursive:true,force:true}));
  const bootstrap=seed(p=>{
    for(const key of ["second","reader","limited"])
      p.tables.identity_bindings.push({google_sub:key+"-sub",principal_id:key,active:1});
  });
  // A save may only perform the two authority reads. No operational command exists here.
  const backendScript=`export default {async fetch(req) {
    const {principalId}=await req.json();
    const path=new URL(req.url).pathname;
    if(path==="/v1/admin/panel/access") return Response.json({access:{capabilities:{fullSnapshot:principalId!=="limited"}}});
    if(path==="/v1/admin/wing-organization") return Response.json({canEdit:principalId!=="reader",termId:"current",version:1,positions:[]});
    throw Error("Unexpected action");
  }}`;
  let host=await fixture(t,{persist,bootstrap,backendScript});
  async function signin(subject){
    const response=await (await login(host,{subject,emailHash:null})).complete();
    const cookie=response.headers.getSetCookie().find(v=>v.startsWith("__Host-shamrock-v2=")).split(";")[0];
    const auth=await host.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}});
    return {cookie,csrf:(await auth.json()).csrf};
  }
  const request=({cookie,csrf},input,open=false)=>host.mf.dispatchFetch(origin+"/api/semester/draft"+(open?"?open=1":""),{
    method:input?"POST":"GET",headers:{cookie,origin,"x-shamrock-csrf":csrf,"content-type":"application/json"},
    body:input?JSON.stringify(input):undefined,
  });
  const owner=await signin("owner-sub"),second=await signin("second-sub");
  const meeting={hour:6,minute:0,weekday:1,durationMinutes:60};
  const draft={title:"Spring",first:"",weeks:"",schedule:{mando:meeting,llab:meeting},changes:{},groupRules:{},review:null};
  const save={operation:"save",termId:"current",revision:null,draft};
  assert.equal((await request({...owner,csrf:random()},save)).status,403);
  for(const user of ["reader-sub","limited-sub"]){
    const session=await signin(user);
    assert.equal((await request(session)).status,403);
    assert.equal((await request(session,save)).status,403);
  }
  assert.equal((await request(owner,{...save,termId:"expired"})).status,409);
  assert.equal((await request(owner,{...save,draft:{...draft,changes:{bad:{role:[]}}}})).status,400);
  const initial=await request(owner,save);
  assert.equal(initial.status,200);
  const {revision}=(await initial.json()).head;
  assert.deepEqual((await (await request(second,undefined,true)).json()).draft,draft);
  const writes=await Promise.all([owner,second].map((admin,i)=>request(admin,{...save,revision,draft:{...draft,weeks:String(12+i)}})));
  assert.deepEqual(writes.map(r=>r.status).sort(),[200,409]);
  const winner=writes.findIndex(r=>r.status===200);
  const next=(await writes[winner].json()).head.revision;
  assert.equal((await request(second,{...save,revision,operation:"discard"})).status,409);
  await host.dispose();
  host=await fixture(t,{persist,bootstrap,backendScript});
  const again=await signin("second-sub");
  const status=await (await request(again)).json();
  assert.equal(status.draft,undefined);
  assert.equal(status.head.revision,next);
  assert.equal((await (await request(again,undefined,true)).json()).draft.weeks,String(12+winner));
  assert.equal((await request(again,{...save,revision:next,operation:"discard"})).status,200);
  assert.equal((await (await request(again)).json()).head,null);
  await host.run("INSERT INTO session_previews VALUES(?,?,?,'ready')",hash(again.cookie.split("=")[1]),"fixture-preview","fixture-entry");
  assert.equal((await request(again)).status,403);
  assert.equal((await request(again,save)).status,403);
});

test("hosted chat requires a session-bound one-use approval before opening cadet records",async t=>{
  const backendScript=`export default {async fetch(req){
    const path=new URL(req.url).pathname;
    const scope={termId:"current"},revision={access:"v1",operations:1,administration:1};
    if(path==="/v1/admin/panel/access")return Response.json({scope,revision,access:{capabilities:{fullSnapshot:true,canViewAs:true}}});
    if(path==="/v1/admin/panel/browse"){
      const {profile}=await req.json();
      if(profile!=="cadet-details")throw Error("Unexpected profile");
      const person=["hidden-record-id",3,"f","Example","Cadet","Sample Rank","AS200","Active","","","","","","","","","","","","","private-photo"];
      return Response.json({scope,revision,profile,tables:{people:JSON.stringify([person]),flights:'[["f","Alpha","s"]]',squadrons:'[["s","Blue"]]'}});
    }
    throw Error("Unexpected operation");
  }}`;
  const f=await fixture(t,{backendScript,bindings:{STAGING_DATASET:"real",
    BACKEND_SERVICE_NAME:"shamrock-real-parity",BACKEND_ORIGIN:"https://shamrock-real-parity.fixture.workers.dev",ASSISTANT_KEY:"fictional"}});
  const token=random(),csrf=random();
  await f.run("INSERT INTO sessions VALUES(?,?,?,?)",hash(token),"owner-sub",csrf,Date.now()+60000);
  const chatId=crypto.randomUUID();
  const post=(path,body,proof=csrf)=>f.mf.dispatchFetch(origin+"/api/chat"+path,{
    method:"POST",headers:{origin,cookie:"__Host-shamrock-v2="+token,"content-type":"application/json","x-shamrock-csrf":proof},
    body:JSON.stringify({chatId,...body})
  });
  const ask=async()=>{
    const response=await post("",{messages:[{role:"user",content:"Retrieve the cadet record for Cadet Example"}]});
    const reply=await response.json();
    assert.equal(response.status,200,JSON.stringify(reply));
    assert.doesNotMatch(JSON.stringify(reply),/Sample Rank|hidden-record-id|private-photo/);
    return reply.tool.ticket;
  };
  const ticket=await ask(),approval={ticket,approved:true};
  assert.equal((await post("/tool",approval,"wrong")).status,403);
  assert.equal((await post("/tool",{...approval,chatId:crypto.randomUUID()})).status,409);
  const results=await Promise.all([post("/tool",approval),post("/tool",approval)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const data=await results.find(r=>r.ok).json();
  assert.ok(data.tables[0].rows[0].includes("Sample Rank"));
  assert.doesNotMatch(JSON.stringify(data),/hidden-record-id|private-photo/);
  const denied=await ask();
  assert.deepEqual(await (await post("/tool",{ticket:denied,approved:false})).json(),{denied:true});
  assert.equal((await post("/tool",{ticket:denied,approved:true})).status,409);
  const beforePreview=await ask();
  await f.run("INSERT INTO session_previews VALUES(?,?,?,'ready')",hash(token),"fixture-person","entry");
  assert.equal((await post("/tool",{ticket:beforePreview,approved:true})).status,403);
});

test("System tools exposes aggregate usage and AI spending only to the current Wing administrator",async t=>{
  const backendScript=`let reads=0;
    export default {async fetch(request){
      if(new URL(request.url).pathname!=="/v1/admin/panel/access")return new Response(null,{status:404});
      return Response.json({contractVersion:"panel-access-v1",revision:{operations:1},
        access:{capabilities:{fullSnapshot:true,canViewAs:++reads<=3}}});
    }};`;
  const f=await fixture(t,{backendScript}), token=random(), csrf=random();
  await f.run("INSERT INTO sessions VALUES(?,?,?,?)",hash(token),"owner-sub",csrf,Date.now()+60000);
  const usage=()=>f.mf.dispatchFetch(origin+"/api/system/usage",{headers:{cookie:"__Host-shamrock-v2="+token}});
  assert.equal(await (await f.request({reserve:true})).json(),true);
  const view=key=>f.mf.dispatchFetch(origin+"/api/analytics/view",{method:"POST",
    headers:{origin,cookie:"__Host-shamrock-v2="+token,"content-type":"application/json","x-shamrock-csrf":key},
    body:JSON.stringify({workspace:"leadership",page:"System",paint:87})});
  assert.equal((await view(random())).status,403);
  assert.equal((await view(csrf)).status,200);
  const response=await usage();
  assert.equal(response.status,200);
  const body=await response.json();
  assert.equal(body.state,"unconfigured");
  assert.deepEqual(body.analytics.periods[1].features,[["leadership/System",1]]);
  assert.deepEqual(body.aiBudget.features,[{feature:"Assistant chat",calls:1,spent:1234,held:0}]);
  assert.equal((await usage()).status,403,"authority revoked during read");
  assert.equal((await usage()).status,403,"no current monitoring permission");
});

test("only full Wing administrators can publish resources and cadets receive just the current content",async t=>{
  const bootstrap=seed(p=>p.tables.identity_bindings.push({google_sub:"reader-sub",principal_id:"reader",active:1}));
  const backendScript=`export default {async fetch(req) {
    const {principalId,section}=await req.json();
    const path=new URL(req.url).pathname;
    if (path==="/v1/admin/panel/access") return Response.json({access:{capabilities:{fullSnapshot:true,canViewAs:principalId==="owner"}}});
    if (path==="/v1/cadet/workspace" && section==="profile") return Response.json({linked:true,profile:{personId:"fixture"},awaitingFlight:true});
    throw Error("Unexpected action");
  }}`;
  const f=await fixture(t,{bootstrap,backendScript});
  async function signIn(subject,schoolEmail) {
    const response=await (await login(f,{subject,schoolEmail,emailHash:schoolEmail ? hash(schoolEmail) : null})).complete();
    const cookie=response.headers.getSetCookie().filter(value=>!value.includes("Max-Age=0")).map(value=>value.split(";")[0]).join("; ");
    const session=await f.mf.dispatchFetch(origin+"/api/session",{method:"POST",headers:{origin,cookie}});
    return {cookie,csrf:(await session.json()).csrf};
  }
  const owner=await signIn("owner-sub"), reader=await signIn("reader-sub");
  const cadet=await signIn("resource-cadet","resource-cadet@my.trine.edu");
  const request=({cookie,csrf},input,path="/api/resources")=>f.mf.dispatchFetch(origin+path,{
    method:input ? "POST" : "GET",headers:{cookie,origin,"x-shamrock-csrf":csrf,"content-type":"application/json"},
    body:input ? JSON.stringify(input) : undefined,
  });
  const personal="/api/cadet?section=resources";
  const item={title:"Wing example",url:"https://example.invalid/guide",note:"Read before Monday."};
  const add={id:crypto.randomUUID(),target:null,revision:null,item};
  assert.equal((await request({cookie:"",csrf:""},add)).status,401);
  assert.equal((await request(reader,add)).status,403);
  assert.equal((await request(cadet,add)).status,403);
  assert.equal((await request(cadet,add,personal)).status,400);
  assert.equal((await request({...owner,csrf:random()},add)).status,403);
  for (const url of ["http://example.invalid","javascript:alert(1)","https://name@example.invalid","//example.invalid","https://"]) {
    assert.equal((await request(owner,{...add,item:{...item,url}})).status,400);
  }
  for (const bad of [{title:" ",url:"",note:"Test"},{...item,note:"a".repeat(2001)},{...item,note:"",url:""},{...item,html:"x"}])
    assert.equal((await request(owner,{...add,item:bad})).status,400);
  assert.deepEqual(await (await request(owner)).json(),{revision:null,items:[]});
  const storage=await f.mf.getKVNamespace("HISTORY_FILES","panel");
  const entry={id:crypto.randomUUID(),title:"Practice plan",url:"https://docs.google.com/document/d/fictional-plan/edit",note:"Draft"};
  const initial={revision:crypto.randomUUID(),items:[entry]};
  const key="resources/wing/v1";
  await storage.put(key,JSON.stringify({...initial,items:[{...entry,url:"https://drive.google.com.example.invalid/"}]}));
  assert.equal((await request(owner)).status,503);
  await storage.put(key,JSON.stringify(initial));
  assert.deepEqual(await (await request(owner)).json(),initial);
  assert.deepEqual((await (await request(cadet,undefined,personal)).json()).resources,
    [{title:entry.title,url:entry.url,note:entry.note}]);
  assert.equal((await request(owner,add)).status,409,"an old empty view cannot overwrite the starting list");
  const clear={id:crypto.randomUUID(),target:entry.id,revision:initial.revision,item:null};
  assert.equal((await request(owner,clear)).status,200);
  assert.deepEqual((await (await request(owner)).json()).items,[],"removed defaults stay removed");
  add.revision=clear.id;
  const first=await (await request(owner,add)).json();
  assert.deepEqual(first,{revision:add.id,items:[{id:add.id,...item}],receipt:add.id});
  assert.deepEqual(await (await request(owner,add)).json(),first);
  assert.equal((await request(owner,{...add,item:{...item,title:"Other"}})).status,409);
  assert.equal((await request(owner,{...add,id:crypto.randomUUID()})).status,409);
  const page=await request(cadet,undefined,personal);
  assert.equal(page.headers.get("cache-control"),"no-store");
  assert.deepEqual((await page.json()).resources,[item]);
  const edit={id:crypto.randomUUID(),target:add.id,revision:first.revision,item:{...item,url:"",note:"New note"}};
  const second=await (await request(owner,edit)).json();
  assert.deepEqual(second.items,[{id:add.id,...edit.item}]);
  const remove={id:crypto.randomUUID(),target:add.id,revision:second.revision,item:null};
  assert.equal((await request(owner,{...remove,revision:first.revision})).status,409);
  assert.equal((await request(owner,remove)).status,200);
  assert.deepEqual((await (await request(owner,add)).json()).items,[],"late retry never restores removed content");
  assert.deepEqual((await (await request(cadet,undefined,personal)).json()).resources,[]);
  const token=/__Host-shamrock-v2=([^;]+)/.exec(owner.cookie)[1];
  await f.run("INSERT INTO session_previews VALUES(?,?,?,'ready')",hash(token),"fixture-other","fixture-entry");
  assert.equal((await request(owner,add)).status,403);
});
