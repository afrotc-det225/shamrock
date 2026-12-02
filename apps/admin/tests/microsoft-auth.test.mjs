import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { DatabaseSync } from "node:sqlite";
import { generateKeyPair, exportJWK, createLocalJWKSet, SignJWT } from "jose";
import { verifyMicrosoftIdentity, microsoftKeyIssuer, microsoftSigningKeys } from "../hosted/microsoft-identity.mjs";
import { authRoute, session, sha, random } from "../hosted/auth.mjs";
const origin = "https://panel-staging.example.invalid";
async function fixture(t) {
  const sqlite = new DatabaseSync(":memory:");
  t.after(() => sqlite.close());
  for (const path of ["schema.sql", "migrations/0002_view_as.sql", "migrations/0003_preview_intents.sql", "migrations/0004_login_invitations.sql"])
    sqlite.exec(await readFile(new URL("../hosted/" + path, import.meta.url), "utf8"));
  const statement = (sql, values = []) => ({
    bind: (...next) => statement(sql, next),
    first: async () => sqlite.prepare(sql).get(...values) ?? null,
    run: async () => {
      const rows=sqlite.prepare(sql).all(...values);
      return {results:rows,meta:{changes:sqlite.prepare("SELECT changes() AS n").get().n}};
    },
  });
  const db = {prepare:statement, batch:async statements => {
    sqlite.exec("BEGIN");
    try {const result=[];for(const s of statements) result.push(await s.run());sqlite.exec("COMMIT");return result;}
    catch(error){sqlite.exec("ROLLBACK");throw error;}
  }};
  return {db, run:(sql,...values)=>statement(sql,values).run()};
}


test('Microsoft school JWT verifies immutable tenant identity and domain ownership', async () => {
  const {privateKey, publicKey} = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({keys:[{...await exportJWK(publicKey),kid:'microsoft-test'}]});
  const tenant='11111111-2222-4333-8444-555555555555', oid='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const claims={tid:tenant,oid,sub:'school-sub',ver:'2.0',nonce:'nonce',email:'Fictional-Cadet@my.trine.edu',xms_edov:true};
  const sign=(extra={}, audience='microsoft-client',issuer=`https://login.microsoftonline.com/${tenant}/v2.0`) =>
    new SignJWT({iat:Math.floor(Date.now()/1000),exp:Math.floor(Date.now()/1000)+300,...claims,...extra}).setProtectedHeader({alg:'RS256',kid:'microsoft-test'})
      .setIssuer(issuer).setAudience(audience).sign(privateKey);
  const verify=async(extra={},audience,issuer)=>verifyMicrosoftIdentity(await sign(extra,audience,issuer),'microsoft-client','nonce',jwks);
  const identity=await verify();
  assert.equal(identity.subject,`microsoft.${tenant}.${oid}`);
  assert.equal(identity.schoolEmail,'fictional-cadet@my.trine.edu');
  const exportedKey=await exportJWK(publicKey);
  const tenantKeys=issuer=>createLocalJWKSet({keys:[{...exportedKey,kid:'microsoft-test',issuer}]});

  for(const issuer of [`https://login.microsoftonline.com/${tenant}/v2.0`,'https://login.microsoftonline.com/{tenantid}/v2.0']) {
    assert.equal((await verifyMicrosoftIdentity(await sign(),'microsoft-client','nonce',microsoftSigningKeys(tenant,tenantKeys(issuer)))).subject,identity.subject);
  }
  const signedForKeyTest=await sign();
  for(const issuer of [undefined,'https://login.microsoftonline.com/other/v2.0','https://attacker.invalid/{tenantid}/v2.0']) {
    await assert.rejects(()=>verifyMicrosoftIdentity(signedForKeyTest,'microsoft-client','nonce',microsoftSigningKeys(tenant,tenantKeys(issuer))));
  }

  assert.equal((await verify({email:'fictional-cadet@hcc-nd.edu'})).schoolEmail,'fictional-cadet@hcc-nd.edu');
  for (const extra of [{xms_edov:false},{xms_edov:undefined},{xms_edov:'true'},{email:undefined,preferred_username:claims.email},
    {email:'cadet@example.invalid'},{email:'cadet@my.trine.edu.attacker.invalid'},{email:'bad@@my.trine.edu'},
    {nonce:'wrong'},{tid:'../common'},{oid:undefined},{sub:''},{ver:'1.0'},
    {tid:'9188040d-6c67-4c5b-b112-36a304b66dad'},{exp:1},{iat:1}]) await assert.rejects(()=>verify(extra));
  await assert.rejects(()=>verify({},'wrong-client'));
  await assert.rejects(()=>verify({},undefined,'https://attacker.invalid'));
  await assert.rejects(()=>verify({tid:'22222222-2222-4333-8444-555555555555'}));
  const forged=(await sign()).split('.');forged[2]='x'.repeat(342);
  await assert.rejects(()=>verifyMicrosoftIdentity(forged.join('.'),'microsoft-client','nonce',jwks));
  assert.equal(microsoftKeyIssuer('https://login.microsoftonline.com/{tenantid}/v2.0',tenant),true);
  assert.equal(microsoftKeyIssuer(`https://login.microsoftonline.com/${tenant}/v2.0`,tenant),true);
  assert.equal(microsoftKeyIssuer('https://login.microsoftonline.com/other/v2.0',tenant),false);
  assert.equal(microsoftKeyIssuer(undefined,tenant),false);
});

test('Microsoft callback preserves browser, provider, replay and binding boundaries',async t=>{
  const f=await fixture(t), env={PANEL_DB:f.db,APP_ORIGIN:origin,GOOGLE_CLIENT_ID:'google-client',GOOGLE_CLIENT_SECRET:'test-secret',
    MICROSOFT_CLIENT_ID:'microsoft-client',MICROSOFT_CLIENT_SECRET:'microsoft-secret'};
  const {privateKey, publicKey}=await generateKeyPair('RS256');
  const jwks=createLocalJWKSet({keys:[{...await exportJWK(publicKey),kid:'test'}]});
  const tenant='11111111-2222-4333-8444-555555555555', oid='aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const email='fictional-cadet@my.trine.edu', subject=`microsoft.${tenant}.${oid}`;
  const start=async()=>{
    const response=await authRoute(new Request(origin+'/auth/microsoft/login'),env);
    const auth=new URL(response.headers.get('location'));
    assert.equal(auth.origin,'https://login.microsoftonline.com');
    assert.equal(auth.pathname,'/organizations/oauth2/v2.0/authorize');
    assert.equal(auth.searchParams.get('redirect_uri'),origin+'/auth/microsoft/callback');
    assert.equal(auth.searchParams.get('scope'),'openid email profile');
    assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
    const saved=(await f.run('SELECT * FROM oauth_states WHERE state_hash=?',await sha(auth.searchParams.get('state')))).results[0];
    assert.match(saved.verifier,/^microsoft:/);
    const raw=saved.verifier.slice('microsoft:'.length);
    assert.equal(auth.searchParams.get('code_challenge'),Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))).toString('base64url'));
    return {auth,raw,cookie:response.headers.getSetCookie()[0].split(';')[0]};
  };
  let exchanges=0;
  const complete=async(start,{path='/auth/microsoft/callback',cookie=start.cookie,objectId=oid,addr=email}={})=>{
    const signed=await new SignJWT({tid:tenant,oid:objectId,sub:'subject',ver:'2.0',nonce:start.auth.searchParams.get('nonce'),email:addr,xms_edov:true})
      .setProtectedHeader({alg:'RS256',kid:'test'}).setAudience('microsoft-client').setIssuer(`https://login.microsoftonline.com/${tenant}/v2.0`)
      .setIssuedAt().setExpirationTime('5m').sign(privateKey);
    return authRoute(new Request(origin+path+'?code=fictional-code&state='+start.auth.searchParams.get('state'),{headers:{cookie}}),env,{
      fetcher:async(url,options)=>{
        exchanges++;assert.equal(url,'https://login.microsoftonline.com/organizations/oauth2/v2.0/token');
        assert.equal(options.body.get('client_id'),'microsoft-client');
        assert.equal(options.body.get('client_secret'),'microsoft-secret');
        assert.equal(options.body.get('code_verifier'),start.raw);
        assert.equal(options.body.get('redirect_uri'),origin+'/auth/microsoft/callback');
        return Response.json({id_token:signed});
      },verifyMicrosoft:(token,client,nonce)=>verifyMicrosoftIdentity(token,client,nonce,jwks),
    });
  };
  assert.deepEqual(await (await authRoute(new Request(origin+'/auth/providers'),env)).json(),{google:true,microsoft:true,email:false});
  const absent={...env,MICROSOFT_CLIENT_SECRET:''};
  assert.equal((await (await authRoute(new Request(origin+'/auth/providers'),absent)).json()).microsoft,false);
  await assert.rejects(()=>authRoute(new Request(origin+'/auth/microsoft/login'),absent),{code:'MICROSOFT_NOT_CONFIGURED'});
  const wrongProvider=await start();await assert.rejects(()=>complete(wrongProvider,{path:'/auth/callback'}),{code:'SIGN_IN_EXPIRED'});
  assert.equal(exchanges,0);
  const wrongBrowser=await start();await assert.rejects(()=>complete(wrongBrowser,{cookie:'__Host-shamrock-auth-v2='+random()}),{code:'SIGN_IN_EXPIRED'});
  assert.equal(exchanges,0);
  const first=await complete(wrongBrowser);assert.equal(first.status,303);
  const cookies=first.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  const current=await session(new Request(origin+'/api/cadet',{headers:{cookie:cookies}}),env);
  assert.equal(current.schoolEmail,email);assert.equal(current.principal_id,'school.'+await sha(email));
  await assert.rejects(()=>complete(wrongBrowser),{code:'SIGN_IN_EXPIRED'});
  const changed=await start();await assert.rejects(()=>complete(changed,{addr:'different@my.trine.edu'}),{code:'ACCESS_NOT_GRANTED'});
  const collision=await start();await assert.rejects(()=>complete(collision,{objectId:'bbbbbbbb-bbbb-4ccc-8ddd-eeeeeeeeeeee'}),{code:'ACCESS_NOT_GRANTED'});
  await f.run('UPDATE identity_bindings SET active=0 WHERE google_sub=?',subject);
  await assert.rejects(()=>session(new Request(origin+'/api/cadet',{headers:{cookie:cookies}}),env));
  const revoked=await start();await assert.rejects(()=>complete(revoked),{code:'ACCESS_NOT_GRANTED'});
});


test('Microsoft invitations never replace a bound principal; Google callback remains independent',async t=>{
  const f=await fixture(t),env={PANEL_DB:f.db,APP_ORIGIN:origin,GOOGLE_CLIENT_ID:'google-client',GOOGLE_CLIENT_SECRET:'test-secret',
    MICROSOFT_CLIENT_ID:'microsoft-client',MICROSOFT_CLIENT_SECRET:'microsoft-secret'};
  const email='fictional-invite@hcc-nd.edu',subject='microsoft.11111111-2222-4333-8444-555555555555.aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
  const hash=await sha(email),now=Date.now();
  await f.run('INSERT INTO login_invitations(email_sha256,principal_id,created,expires) VALUES(?,?,?,?)',hash,'reviewed-principal',now,now+60000);
  const login=async(provider,identity)=>{
    const path=provider==='microsoft'?'/auth/microsoft':'/auth';
    const start=await authRoute(new Request(origin+path+'/login'),env);
    const url=new URL(start.headers.get('location'));
    return authRoute(new Request(origin+path+'/callback?code=fictional-code&state='+url.searchParams.get('state'),{
      headers:{cookie:start.headers.getSetCookie()[0].split(';')[0]},
    }),env,{
      fetcher:async(endpoint,options)=>{
        assert.equal(endpoint,provider==='microsoft'?'https://login.microsoftonline.com/organizations/oauth2/v2.0/token':'https://oauth2.googleapis.com/token');
        assert.equal(options.body.get('client_id'),provider+'-client');
        return Response.json({id_token:'fixture'});
      },
      verify:async()=>identity,verifyMicrosoft:async()=>identity,
    });
  };
  const result=await login('microsoft',{subject,schoolEmail:email});
  assert.equal(result.status,303);
  assert.equal((await f.run('SELECT consumed_subject FROM login_invitations WHERE email_sha256=?',hash)).results[0].consumed_subject,subject);
  const cookies=result.headers.getSetCookie().map(c=>c.split(';')[0]).join('; ');
  assert.equal((await session(new Request(origin+'/api/cadet',{headers:{cookie:cookies}}),env)).principal_id,'reviewed-principal');
  await assert.rejects(()=>login('microsoft',{subject:subject+'other',schoolEmail:email}),{code:'ACCESS_NOT_GRANTED'});
  const googleEmail='fictional-cadet@nd.edu',googleHash=await sha(googleEmail);
  const google=await login('google',{subject:'google-subject',schoolEmail:googleEmail,emailHash:googleHash});
  assert.equal(google.status,303);
  assert.equal((await f.run('SELECT principal_id FROM identity_bindings WHERE google_sub=?','google-subject')).results[0].principal_id,'school.'+googleHash);
  await assert.rejects(()=>login('microsoft',{subject:'microsoft.other-identity',schoolEmail:googleEmail}),{code:'ACCESS_NOT_GRANTED'});
});
