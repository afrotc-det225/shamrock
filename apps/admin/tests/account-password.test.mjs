import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFile} from "node:fs/promises";
import {createHash,timingSafeEqual} from "node:crypto";
import {SchoolAccounts,derivePassword,passwordIssue,passwordParameters} from "../hosted/accounts.mjs";
import {authRoute,session,sha,random} from "../hosted/auth.mjs";

// Workers provides this constant-time extension; Node uses the equivalent native primitive.
crypto.subtle.timingSafeEqual ||= timingSafeEqual;
const origin="https://panel-staging.example.invalid",email="fictional-cadet@my.trine.edu",pepper="fictional-password-pepper-with-at-least-thirty-two-characters";
const password="Fictional cadets choose long passphrases";
class MemoryStorage {
  rows=new Map();
  async get(key){return structuredClone(this.rows.get(key));}
  async put(key,value){if(typeof key==="string")this.rows.set(key,structuredClone(value));else for(const [k,v] of Object.entries(key))await this.put(k,v);}
  async delete(keys){for(const key of Array.isArray(keys)?keys:[keys])this.rows.delete(key);}
  async list({prefix="",limit=1000}={}){return new Map([...this.rows].filter(([k])=>k.startsWith(prefix)).sort(([a],[b])=>a.localeCompare(b)).slice(0,limit));}
}
async function fixture(t,{derive}={}) {
  const sqlite=new DatabaseSync(":memory:"),storage=new MemoryStorage();t.after(()=>sqlite.close());
  for(const file of ["schema.sql","migrations/0002_view_as.sql","migrations/0003_preview_intents.sql","migrations/0004_login_invitations.sql"])
    sqlite.exec(await readFile(new URL("../hosted/"+file,import.meta.url),"utf8"));
  sqlite.exec("CREATE TABLE directory_profiles(person_id TEXT,email TEXT);CREATE TABLE principals(principal_id TEXT,active INTEGER,person_id TEXT);CREATE TABLE principal_accounts(principal_id TEXT,email TEXT,evidence TEXT)");
  const statement=(sql,values=[])=>({bind:(...v)=>statement(sql,v),first:async()=>sqlite.prepare(sql).get(...values)??null,
    run:async()=>({results:sqlite.prepare(sql).all(...values),meta:{changes:sqlite.prepare("SELECT changes() n").get().n}}),
    all:async()=>({results:sqlite.prepare(sql).all(...values)})});
  const accounts=new SchoolAccounts(storage,pepper,{...(derive?{derive}:{})});
  const db={prepare:statement,batch:async statements=>{sqlite.exec("BEGIN");try{const out=[];for(const s of statements)out.push(await s.run());sqlite.exec("COMMIT");return out;}catch(e){sqlite.exec("ROLLBACK");throw e;}},
    account:async input=>{const r=await accounts.run(input);if(!r.ok)throw Object.assign(new Error(r.message),r);return r.value;}};
  const env={PANEL_DB:db,DB:{prepare:statement},APP_ORIGIN:origin,GOOGLE_CLIENT_ID:"google-client",GOOGLE_CLIENT_SECRET:"fictional-cookie-secret",
    PASSWORD_PEPPER:pepper,EMAIL_ACCESS_ISSUER:"https://fictional-school.cloudflareaccess.com",EMAIL_ACCESS_AUD:"a".repeat(64)};
  return {env,accounts,storage,run:(sql,...values)=>statement(sql,values).run()};
}
function cookieHeader(response){return response.headers.getSetCookie().filter(c=>!c.includes("Max-Age=0")).map(c=>c.split(";")[0]).join("; ");}
function finalUrl(value){let url=new URL(value,origin);while(url.pathname.endsWith("/logout"))url=new URL(url.searchParams.get("returnTo"));return url;}
let attempt=0;
async function mailbox(env,address=email,intent="") {
  const start=await authRoute(new Request(origin+"/auth/email/login"+intent,{headers:{"cf-connecting-ip":"192.0.2."+(++attempt)}}),env);
  const url=finalUrl(start.headers.get("location"));
  const complete=await authRoute(new Request(url,{headers:{cookie:cookieHeader(start),"cf-access-jwt-assertion":"fixture"}}),env,{verifyEmail:async()=>({schoolEmail:address})});
  return {response:complete,cookie:cookieHeader(complete)};
}
const request=(path,body,cookie="",csrf="",requestOrigin=origin)=>new Request(origin+path,{method:body===undefined?"GET":"POST",
  headers:{origin:requestOrigin,cookie,"content-type":"application/json","x-shamrock-csrf":csrf,"cf-connecting-ip":"192.0.2.200"},...(body===undefined?{}:{body:JSON.stringify(body)})});
const fastDerive=async(p,s,k)=>createHash("sha512").update(k+s+p).digest("base64url");

test("Password hashes use the bounded native scrypt profile, random salt and separate pepper",async()=>{
  assert.deepEqual(passwordParameters,{N:32768,r:8,p:3,maxmem:67108864});
  const salt=Buffer.alloc(32,7).toString("base64url");
  const derived=await derivePassword(password,salt,pepper);
  assert.equal(Buffer.from(derived,"base64url").length,64);
  assert.equal(await derivePassword(password,salt,pepper),derived);
  assert.notEqual(await derivePassword(password,salt,pepper+"different"),derived);
  assert.ok(passwordIssue("short"));assert.ok(passwordIssue("a".repeat(20)));assert.equal(passwordIssue(password),null);
});

test("Verified school email, Google and password resume the same legacy account without linking",async t=>{
  const {env,run,storage}=await fixture(t),suffix=await sha(email),principal="google."+suffix;
  await run("INSERT INTO identity_bindings VALUES(?,?,1)","existing-google-subject",principal);
  await run("INSERT INTO principals(principal_id,active) VALUES(?,1)",principal);await run("INSERT INTO principal_accounts VALUES(?,?,?)",principal,email,"authenticated-confirmation");
  const verified=await mailbox(env);
  assert.equal((await session(request("/api/cadet",undefined,verified.cookie),env)).principal_id,principal);
  const state=await(await authRoute(request("/api/account",undefined,verified.cookie),env)).json();
  assert.equal(state.canSetPassword,true);assert.equal(state.hasPassword,false);
  const saved=await authRoute(request("/api/account/password",{password},verified.cookie,state.csrf),env);
  assert.deepEqual(await saved.json(),{ready:true});
  await assert.rejects(()=>session(request("/api/cadet",undefined,verified.cookie),env),{code:"SIGN_IN_REQUIRED"});
  const login=await authRoute(request("/api/account/login",{email:email.toUpperCase(),password,remember:true}),env);
  assert.match(login.headers.get("set-cookie"),/Max-Age=2592000/);
  const current=await session(request("/api/cadet",undefined,cookieHeader(login)),env);
  assert.equal(current.google_sub,"existing-google-subject");assert.equal(current.schoolEmail,email);
  assert.equal(current.schoolIdentity.method,"password");
  assert.equal((await run("SELECT * FROM identity_bindings")).results.length,1);
  assert.ok(!JSON.stringify([...storage.rows]).includes(password));
  const googleStart=await authRoute(new Request(origin+"/auth/login"),env),url=new URL(googleStart.headers.get("location"));
  const google=await authRoute(new Request(origin+"/auth/callback?state="+url.searchParams.get("state")+"&code=fixture",{headers:{cookie:cookieHeader(googleStart)}}),env,
    {fetcher:async()=>Response.json({id_token:"fixture"}),verify:async()=>({subject:"existing-google-subject",schoolEmail:email,emailHash:suffix})});
  assert.match(google.headers.get("set-cookie"),/Max-Age=2592000/);
  assert.equal((await session(request("/api/cadet",undefined,cookieHeader(google)),env)).google_sub,current.google_sub);
});

test("Password creation requires verified mailbox proof; reset invalidates old sessions and the old password",async t=>{
  const {env}=await fixture(t,{derive:fastDerive});
  await assert.rejects(()=>authRoute(request("/api/account/password",{password}),env),{code:"SIGN_IN_REQUIRED"});
  const first=await mailbox(env,email,"?intent=create");assert.equal(first.response.headers.get("location"),"/?password=setup");
  const state=await(await authRoute(request("/api/account",undefined,first.cookie),env)).json();
  await assert.rejects(()=>authRoute(request("/api/account/password",{password},first.cookie,state.csrf,"https://attacker.invalid"),env),{code:"INVALID_ORIGIN"});
  const made=await authRoute(request("/api/account/password",{password},first.cookie,state.csrf),env),oldCookie=cookieHeader(made);
  const passwordSession=await(await authRoute(request("/api/account",undefined,oldCookie),env)).json();
  assert.equal(passwordSession.canSetPassword,false);
  const returning=await mailbox(env,email,"?intent=create");
  assert.equal(returning.response.headers.get("location"),"/");
  const resumed=await session(request("/api/cadet",undefined,returning.cookie),env);
  assert.equal(resumed.google_sub,(await session(request("/api/cadet",undefined,oldCookie),env)).google_sub);
  assert.equal((await authRoute(request("/api/account/login",{email,password}),env)).status,200);
  await assert.rejects(()=>authRoute(request("/api/account/password",{password:password+" new"},oldCookie,passwordSession.csrf),env),{code:"REVERIFY_EMAIL"});
  const recovered=await mailbox(env,email,"?intent=reset"),fresh=await(await authRoute(request("/api/account",undefined,recovered.cookie),env)).json();
  assert.equal(recovered.response.headers.get("location"),"/?password=setup");
  await authRoute(request("/api/account/password",{password:password+" new"},recovered.cookie,fresh.csrf),env);
  await assert.rejects(()=>session(request("/api/cadet",undefined,oldCookie),env),{code:"SIGN_IN_REQUIRED"});
  await assert.rejects(()=>authRoute(request("/api/account/login",{email,password}),env),{code:"INVALID_CREDENTIALS"});
  assert.equal((await authRoute(request("/api/account/login",{email,password:password+" new"}),env)).status,200);
});

test("Wrong passwords, unknown accounts, cross-origin login and revoked identities fail closed",async t=>{
  const {env,run}=await fixture(t,{derive:fastDerive});
  await assert.rejects(()=>authRoute(request("/api/account/login",{email,password},"","","https://attacker.invalid"),env),{code:"INVALID_ORIGIN"});
  for(const address of [email,"unknown@my.trine.edu"])await assert.rejects(()=>authRoute(request("/api/account/login",{email:address,password}),env),{code:"INVALID_CREDENTIALS"});
  const proof=await mailbox(env),state=await(await authRoute(request("/api/account",undefined,proof.cookie),env)).json();
  await authRoute(request("/api/account/password",{password},proof.cookie,state.csrf),env);
  await assert.rejects(()=>authRoute(request("/api/account/login",{email,password:"incorrect"}),env),{code:"INVALID_CREDENTIALS"});
  await run("UPDATE identity_bindings SET active=0");
  await assert.rejects(()=>authRoute(request("/api/account/login",{email,password}),env),{code:"ACCESS_NOT_GRANTED"});
});

test("Password rate limits bound work and never store plaintext credentials",async t=>{
  let work=0;const {env,storage}=await fixture(t,{derive:async(...args)=>{work++;return fastDerive(...args);}});
  for(let i=0;i<10;i++)await assert.rejects(()=>authRoute(request("/api/account/login",{email,password}),env),{code:"INVALID_CREDENTIALS"});
  await assert.rejects(()=>authRoute(request("/api/account/login",{email,password}),env),{code:"SIGN_IN_LIMIT"});
  assert.equal(work,10);assert.ok(!JSON.stringify([...storage.rows]).includes(password));
});

test("A different verified school email can return to an existing profile; unrelated profiles never merge",async t=>{
  const {env,run}=await fixture(t,{derive:fastDerive}),other="fictional-cadet@hcc-nd.edu";
  await run("INSERT INTO directory_profiles VALUES(?,?)","existing-person",email);
  await run("INSERT INTO identity_bindings VALUES(?,?,1)","established-subject","google."+await sha(email));
  const fresh=await mailbox(env,other),state=await(await authRoute(request("/api/account",undefined,fresh.cookie),env)).json();
  const begin=await authRoute(request("/api/account/email",{kind:"find-account"},fresh.cookie,state.csrf),env),location=(await begin.json()).url;
  assert.match(location,/cdn-cgi\/access\/logout/);
  const result=await authRoute(new Request(finalUrl(location),{headers:{cookie:fresh.cookie+"; "+cookieHeader(begin),"cf-access-jwt-assertion":"fixture"}}),env,{verifyEmail:async()=>({schoolEmail:email})});
  const returned=await session(request("/api/cadet",undefined,cookieHeader(result)),env);
  assert.equal(returned.google_sub,"established-subject");assert.equal(returned.schoolEmail,email);
  assert.equal((await env.PANEL_DB.account({op:"resolve",email:other})).canonicalEmail,email);
  const conflict="another@valpo.edu";await run("INSERT INTO directory_profiles VALUES(?,?)","unrelated-person",conflict);
  const account=await(await authRoute(request("/api/account",undefined,cookieHeader(result)),env)).json();
  const add=await authRoute(request("/api/account/email",{kind:"add-email"},cookieHeader(result),account.csrf),env);
  const addLocation=(await add.json()).url;
  await assert.rejects(()=>authRoute(new Request(finalUrl(addLocation),{headers:{cookie:cookieHeader(add),"cf-access-jwt-assertion":"fixture"}}),env,{verifyEmail:async()=>({schoolEmail:conflict})}),{code:"EMAIL_IN_USE"});
  assert.equal((await env.PANEL_DB.account({op:"resolve",email:conflict})).canonicalEmail,conflict);
});


test("An established verified-email account signs in during an operational database outage",async t=>{
 const {env,run}=await fixture(t,{derive:fastDerive});
 await run("INSERT INTO identity_bindings VALUES(?,?,1)","known-subject","google."+await sha(email));
 const offline={...env,DB:{prepare(){throw Error("Operational D1 unavailable");}}};
 const login=await mailbox(offline);
 assert.equal((await session(request("/api/cadet",undefined,login.cookie),offline)).google_sub,"known-subject");
});


test("Ordinary account and session reads do not wait behind password hashing",async()=>{
 const storage=new MemoryStorage();let entered,release;const started=new Promise(resolve=>{entered=resolve;});
 const accounts=new SchoolAccounts(storage,pepper,{derive:(...args)=>new Promise(resolve=>{release=()=>resolve(fastDerive(...args));entered();})});
 const hashing=accounts.run({op:"passwordLogin",email,password,ip:"fictional"});await started;
 const reads=await Promise.all(Array.from({length:25},(_,i)=>accounts.run({op:i%2?"status":"version",email})));
 assert.ok(reads.every(r=>r.ok));release();assert.equal((await hashing).code,"INVALID_CREDENTIALS");
});

test("Remembered sign-in expires with its school identity and remains revocable",async t=>{
  const {env}=await fixture(t);
  const now=Date.UTC(2026,0,1);
  t.mock.timers.enable({apis:["Date"],now});
  const regular=await mailbox(env);
  const remembered=await mailbox(env,email,"?remember=1");
  const read=login=>session(request("/api/cadet",undefined,login.cookie),env);
  for(const [login,seconds] of [[regular,28800],[remembered,2592000]]){
    const cookies=login.response.headers.getSetCookie().filter(c=>!c.includes("Max-Age=0"));
    assert.equal(cookies.length,2);
    for(const cookie of cookies)assert.ok(cookie.endsWith("Max-Age="+seconds));
    const current=await read(login);
    assert.equal(current.expires,now+seconds*1000);
    assert.equal(current.schoolIdentity.exp,now/1000+seconds);
  }
  t.mock.timers.tick(28800000);
  await assert.rejects(()=>read(regular),{code:"SIGN_IN_REQUIRED"});
  assert.equal((await read(remembered)).schoolEmail,email);
  const account=await authRoute(request("/api/account",undefined,remembered.cookie),env);
  assert.equal((await account.json()).canSetPassword,false);
  const another=await mailbox(env,email,"?remember=1");
  const out=await authRoute(request("/auth/logout",{},another.cookie,(await read(another)).csrf),env);
  assert.equal(out.headers.getSetCookie().filter(c=>c.endsWith("Max-Age=0")).length,3);
  await assert.rejects(()=>read(another),{code:"SIGN_IN_REQUIRED"});
  t.mock.timers.setTime(now+2592000000-1);
  assert.equal((await read(remembered)).schoolEmail,email);
  t.mock.timers.tick(1);
  await assert.rejects(()=>read(remembered),{code:"SIGN_IN_REQUIRED"});
});

test("Foreground activity extends only remembered sessions, preserving the original verification",async t=>{
  const {env}=await fixture(t);
  const now=Date.UTC(2026,0,1),day=86400000;
  t.mock.timers.enable({apis:["Date"],now});
  const regular=await mailbox(env),long=await mailbox(env,email,"?remember=1");
  const read=cookie=>session(request("/api/cadet",undefined,cookie),env);
  const renew=(cookie,csrf)=>authRoute(request("/api/session/activity",{},cookie,csrf),env);
  const initial=await read(long.cookie);
  assert.equal(initial.idleSession,true);
  t.mock.timers.tick(3600000);
  const fixed=await read(regular.cookie);
  assert.equal(fixed.idleSession,false);
  assert.equal((await renew(regular.cookie,fixed.csrf)).headers.getSetCookie().length,0);
  assert.equal((await read(regular.cookie)).expires,now+8*3600000);
  t.mock.timers.setTime(now+29*day);
  await authRoute(request("/api/session",{},long.cookie),env);
  await assert.rejects(()=>renew(long.cookie,random()),{code:"INVALID_SESSION"});
  assert.equal((await read(long.cookie)).expires,now+30*day);
  const first=await renew(long.cookie,initial.csrf);
  assert.equal(first.headers.getSetCookie().length,2);
  const cookie=cookieHeader(first);
  t.mock.timers.setTime(now+31*day);
  const resumed=await read(cookie);
  assert.equal(resumed.expires,now+59*day);
  assert.equal(resumed.schoolIdentity.exp,resumed.expires/1000);
  assert.equal(resumed.schoolIdentity.method,"email");
  assert.equal(resumed.schoolIdentity.verifiedAt,now);
  assert.equal((await (await authRoute(request("/api/account",undefined,cookie),env)).json()).canSetPassword,false);
  const second=cookieHeader(await renew(cookie,initial.csrf));
  t.mock.timers.setTime(now+61*day-1);
  assert.equal((await read(second)).schoolEmail,email);
  t.mock.timers.tick(1);
  await assert.rejects(()=>renew(second,initial.csrf),{code:"SIGN_IN_REQUIRED"});
});

test("A renewed password session still checks the password version and logout",async t=>{
  const {env}=await fixture(t,{derive:fastDerive});
  const now=Date.UTC(2026,0,1);
  t.mock.timers.enable({apis:["Date"],now});
  const verified=await mailbox(env);
  const read=cookie=>session(request("/api/cadet",undefined,cookie),env);
  await authRoute(request("/api/account/password",{password},verified.cookie,(await read(verified.cookie)).csrf),env);
  const login=await authRoute(request("/api/account/login",{email,password,remember:true}),env);
  const original=await read(cookieHeader(login));
  t.mock.timers.tick(86400000);
  const renew=cookie=>authRoute(request("/api/session/activity",{},cookie,original.csrf),env);
  const cookie=cookieHeader(await renew(cookieHeader(login)));
  const current=await read(cookie);
  assert.equal(current.schoolIdentity.method,"password");
  assert.equal(current.schoolIdentity.passwordVersion,original.schoolIdentity.passwordVersion);
  await authRoute(request("/auth/logout",{},cookie,current.csrf),env);
  await assert.rejects(()=>renew(cookie),{code:"SIGN_IN_REQUIRED"});
});

test("Existing 30-day school sign-ins can renew even in their last hour",async t=>{
  const {env,run}=await fixture(t);
  const {sealSchoolEmail}=await import("../hosted/school-account.mjs");
  const now=Date.UTC(2026,0,1),expires=now+30*86400000;
  t.mock.timers.enable({apis:["Date"],now});
  const token=random(),hash=await sha(token),csrf=random();
  await run("INSERT INTO identity_bindings VALUES(?,?,1)","previous-login","school."+await sha(email));
  await run("INSERT INTO sessions VALUES(?,?,?,?)",hash,"previous-login",csrf,expires);
  const sealed=await sealSchoolEmail(email,env,hash,{authMethod:"google",verifiedAt:now},expires);
  const cookie="__Host-shamrock-v2="+token+"; __Host-shamrock-school="+sealed;
  t.mock.timers.setTime(expires-3600000);
  const renewed=await authRoute(request("/api/session/activity",{},cookie,csrf),env);
  t.mock.timers.tick(7200000);
  assert.equal((await session(request("/api/cadet",undefined,cookieHeader(renewed)),env)).schoolEmail,email);
});
