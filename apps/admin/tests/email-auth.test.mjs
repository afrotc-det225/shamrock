import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from "jose";
import { emailAccessReady, verifyEmailIdentity } from "../hosted/email-identity.mjs";
import { authRoute, session, sha, random } from "../hosted/auth.mjs";

const origin = "https://panel-staging.example.invalid";
const settings = {APP_ORIGIN:origin,GOOGLE_CLIENT_ID:"google-client",GOOGLE_CLIENT_SECRET:"test-secret",
  EMAIL_ACCESS_ISSUER:"https://fictional-school.cloudflareaccess.com",EMAIL_ACCESS_AUD:"a".repeat(64)};
async function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const path of ["schema.sql","migrations/0002_view_as.sql","migrations/0003_preview_intents.sql","migrations/0004_login_invitations.sql"])
    sqlite.exec(await readFile(new URL("../hosted/" + path,import.meta.url),"utf8"));
  const statement = (sql,values=[]) => ({
    bind:(...next)=>statement(sql,next), first:async()=>sqlite.prepare(sql).get(...values)??null,
    run:async()=>({results:sqlite.prepare(sql).all(...values),meta:{changes:sqlite.prepare("SELECT changes() AS n").get().n}}),
  });
  const db = {prepare:statement,batch:async statements=>{
    sqlite.exec("BEGIN");
    try {const out=[];for(const s of statements)out.push(await s.run());sqlite.exec("COMMIT");return out;}
    catch(e){sqlite.exec("ROLLBACK");throw e;}
  }};
  return {env:{...settings,PANEL_DB:db},run:(sql,...values)=>statement(sql,values).run()};
}
const cookies = response => response.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
let ip = 0;
async function start(env,path="/auth/email/login") {
  const response=await authRoute(new Request(origin+path,{headers:{"cf-connecting-ip":"192.0.2."+(++ip)}}),env);
  let url=new URL(response.headers.get("location"));while(url.pathname.endsWith("/logout"))url=new URL(url.searchParams.get("returnTo"));
  return {response,url,cookie:response.headers.getSetCookie()[0].split(";")[0]};
}
async function complete(env,flow,{email="fictional-cadet@my.trine.edu",cookie=flow.cookie,path=flow.url.pathname,query="",verifyEmail}={}) {
  return authRoute(new Request(origin+path+"?state="+flow.url.searchParams.get("state")+query,
    {headers:{cookie,"cf-access-jwt-assertion":"fixture"}}),env,{verifyEmail:verifyEmail||(async()=>({schoolEmail:email}))});
}

test("Email identity requires the configured signed application and a school mailbox",async()=>{
  const {privateKey,publicKey}=await generateKeyPair("RS256");
  const jwks=createLocalJWKSet({keys:[{...await exportJWK(publicKey),kid:"email-test"}]});
  const sign=(extra={},aud=settings.EMAIL_ACCESS_AUD,iss=settings.EMAIL_ACCESS_ISSUER)=>new SignJWT({
    iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+900,type:"app",sub:"mailbox-sub",email:"Fictional-Cadet@my.trine.edu",...extra,
  }).setProtectedHeader({alg:"RS256",kid:"email-test"}).setIssuer(iss).setAudience(aud).sign(privateKey);
  const verify=async(extra,aud,iss)=>verifyEmailIdentity(await sign(extra,aud,iss),settings,jwks);
  assert.deepEqual(await verify(),{schoolEmail:"fictional-cadet@my.trine.edu"});
  for(const domain of ["nd.edu","saintmarys.edu","hcc-nd.edu","valpo.edu"]) assert.equal((await verify({email:"cadet@"+domain})).schoolEmail,"cadet@"+domain);
  for(const extra of [{email:"cadet@example.invalid"},{email:"bad@@my.trine.edu"},{email:"cadet@my.trine.edu.attacker.invalid"},
    {email:undefined},{type:"org"},{sub:""},{exp:1},{exp:undefined},{iat:undefined},{iat:1},{nbf:Math.floor(Date.now()/1000)+300}])
    await assert.rejects(()=>verify(extra));
  await assert.rejects(()=>verify({},"b".repeat(64)));
  await assert.rejects(()=>verify({},undefined,"https://attacker.invalid"));
  const forged=(await sign()).split(".");forged[2]="x".repeat(342);
  await assert.rejects(()=>verifyEmailIdentity(forged.join("."),settings,jwks));
  for(const issuer of ["https://attacker.invalid","https://fictional-school.cloudflareaccess.com/path","http://fictional-school.cloudflareaccess.com"])
    assert.equal(emailAccessReady({...settings,EMAIL_ACCESS_ISSUER:issuer}),false);
  await assert.rejects(()=>verifyEmailIdentity(null,settings,jwks));
});

test("Email callback enforces browser, expiry, provider and single-use state",async t=>{
  const {env,run}=await fixture(t);
  assert.deepEqual(await(await authRoute(new Request(origin+"/auth/providers"),env)).json(),{google:true,microsoft:false,email:true,password:false});
  await assert.rejects(()=>start({...env,EMAIL_ACCESS_AUD:""}),{code:"EMAIL_NOT_CONFIGURED"});
  const flow=await start(env);
  assert.equal(flow.url.origin,origin);assert.equal(flow.url.pathname,"/auth/email/callback");
  assert.match(flow.response.headers.getSetCookie()[0],/Secure; HttpOnly; SameSite=Lax; Max-Age=600/);
  await assert.rejects(()=>complete(env,flow,{cookie:"__Host-shamrock-auth-v2="+random()}),{code:"SIGN_IN_EXPIRED"});
  const results=await Promise.allSettled([complete(env,flow),complete(env,flow)]);
  assert.equal(results.filter(r=>r.status==="fulfilled").length,1);
  assert.equal(results.find(r=>r.status==="rejected").reason.code,"SIGN_IN_EXPIRED");
  const response=results.find(r=>r.status==="fulfilled").value;
  const user=await session(new Request(origin+"/api/cadet",{headers:{cookie:cookies(response)}}),env);
  assert.equal(user.principal_id,"school."+await sha("fictional-cadet@my.trine.edu"));
  assert.equal(user.schoolEmail,"fictional-cadet@my.trine.edu");
  const other=await start(env);await assert.rejects(()=>complete(env,other,{path:"/auth/callback"}),{code:"SIGN_IN_EXPIRED"});
  const google=await start(env,"/auth/login");await assert.rejects(()=>complete(env,google,{path:"/auth/email/callback"}),{code:"SIGN_IN_EXPIRED"});
  const expired=await start(env);await run("UPDATE oauth_states SET expires=0 WHERE state_hash=?",await sha(expired.url.searchParams.get("state")));
  await assert.rejects(()=>complete(env,expired),{code:"SIGN_IN_EXPIRED"});
  const duplicate=await start(env);await assert.rejects(()=>complete(env,duplicate,{query:"&state="+duplicate.url.searchParams.get("state")}),{code:"SIGN_IN_EXPIRED"});
  const missing=await start(env);await assert.rejects(()=>complete(env,missing,{verifyEmail:async()=>{throw Error("unsigned");}}),{code:"INVALID_IDENTITY"});
  await assert.rejects(()=>complete(env,missing),{code:"SIGN_IN_EXPIRED"});
});

test("Email resumes the exact active school binding and cannot revive or claim staff access",async t=>{
  const {env,run}=await fixture(t),email="fictional-cadet@my.trine.edu",hash=await sha(email),principal="school."+hash;
  await run("INSERT INTO identity_bindings(google_sub,principal_id,active) VALUES(?,?,1)","original-school-subject",principal);
  const response=await complete(env,await start(env));
  const user=await session(new Request(origin+"/api/cadet",{headers:{cookie:cookies(response)}}),env);
  assert.equal(user.google_sub,"original-school-subject");assert.equal(user.principal_id,principal);
  assert.equal((await run("SELECT * FROM identity_bindings")).results.length,1);
  await run("UPDATE identity_bindings SET active=0 WHERE google_sub=?",user.google_sub);
  await assert.rejects(()=>session(new Request(origin+"/api/cadet",{headers:{cookie:cookies(response)}}),env),{code:"SIGN_IN_REQUIRED"});
  await assert.rejects(async()=>complete(env,await start(env)),{code:"ACCESS_NOT_GRANTED"});
  const invited="fictional-staff@hcc-nd.edu",now=Date.now();
  await run("INSERT INTO login_invitations(email_sha256,principal_id,created,expires) VALUES(?,?,?,?)",await sha(invited),"staff-principal",now,now+60000);
  await assert.rejects(async()=>complete(env,await start(env),{email:invited}),{code:"ACCESS_NOT_GRANTED"});
  await run("UPDATE identity_bindings SET active=1 WHERE google_sub=?",user.google_sub);
  await run("INSERT INTO identity_bindings(google_sub,principal_id,active) VALUES(?,?,0)","other-revoked-subject",principal);
  await assert.rejects(async()=>complete(env,await start(env)),{code:"ACCESS_NOT_GRANTED"});
});

test("A mailbox-first school account remains usable through verified Google SSO",async t=>{
  const {env,run}=await fixture(t),email="fictional-cadet@nd.edu",hash=await sha(email);
  await complete(env,await start(env),{email});
  const flow=await start(env,"/auth/login");
  const response=await authRoute(new Request(origin+"/auth/callback?state="+flow.url.searchParams.get("state")+"&code=fictional",{headers:{cookie:flow.cookie}}),env,{
    fetcher:async()=>Response.json({id_token:"fixture"}),verify:async()=>({subject:"new-google-subject",schoolEmail:email,emailHash:hash}),
  });
  assert.equal((await session(new Request(origin+"/api/cadet",{headers:{cookie:cookies(response)}}),env)).google_sub,"email."+hash);
  assert.equal((await run("SELECT * FROM identity_bindings")).results.length,1);
});
