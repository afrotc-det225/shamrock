import { normalizeGuideProgress } from "../guide-progress.mjs";
import { browserOrigin } from "./public-hostname.mjs";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { verifyMicrosoftIdentity } from "./microsoft-identity.mjs";
import {resolveSchoolBinding,assertEmailAliasAvailable} from "./account-identity.mjs";
import { emailAccessReady, verifyEmailIdentity } from "./email-identity.mjs";
import {schoolWingAccess} from "./wing-access.mjs";
import {wingPanelReadSql} from "../../../.build/v3/apps/worker/src/panel-read.js";
import {isUnifiedSite} from "./site.mjs";
import { HostedBackend } from "./backend.mjs";
import { schoolForEmail, sealSchoolEmail, readSchoolIdentity } from "./school-account.mjs";
import { PanelError } from "../errors.mjs";
import { boundedJson, originCheck, json } from "./http.mjs";
import { previewFromSession, previewResponse } from "./view-as.mjs";
const encoder = new TextEncoder();
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
  { timeoutDuration: 10000 },
);
export const sha = async (text) =>
  Array.from(
    new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(text))),
    (b) => b.toString(16).padStart(2, "0"),
  ).join("");
const b64 = (bytes) =>
  btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
export const random = () => b64(crypto.getRandomValues(new Uint8Array(32)));
const cookie = (request, name) => {
  const matches = (request.headers.get("cookie") || "")
    .split(";")
    .map((v) => v.trim())
    .filter((v) => v.startsWith(name + "="));
  return matches.length === 1 ? matches[0].slice(name.length + 1) : "";
};
export const hasSessionCookie = request => Boolean(cookie(request, "__Host-shamrock-v2"));
const setCookie = (name, value, seconds) =>
  `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=${seconds}`;
const redirect = (location, cookies = []) => {
  const headers = new Headers({ location });
  for (const value of cookies) headers.append("Set-Cookie", value);
  return new Response(null, { status: 303, headers });
};
export async function verifyGoogleIdentity(token, clientId, nonce, jwks = keys) {
  const { payload } = await jwtVerify(token, jwks, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: clientId,
    algorithms: ["RS256"],
    clockTolerance: 30,
    maxTokenAge: "10m",
  });
  if (
    typeof payload.sub !== "string" ||
    payload.sub.length > 255 ||
    !payload.sub ||
    /^(microsoft|email)\./.test(payload.sub) ||
    payload.nonce !== nonce ||
    payload.email_verified !== true ||
    typeof payload.exp !== "number" ||
    (payload.azp !== undefined && payload.azp !== clientId)
  )
    throw new PanelError(
      "INVALID_IDENTITY",
      "Google sign-in could not be verified.",
      401,
    );
  const email = typeof payload.email === "string" ? payload.email : "";
  // Only the signed, verified claim may match a privately reviewed invitation.
  // Missing email does not invalidate an already-bound Google subject.
  const emailHash = email.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? await sha(email.toLowerCase()) : null;
  const domain = email.toLowerCase().split("@")[1];
  const schoolEmail = emailHash && typeof payload.hd === "string" && payload.hd.toLowerCase() === domain && schoolForEmail(email)
    ? email.toLowerCase() : null;
  const ownedEmail = emailHash && (domain === "gmail.com" || (typeof payload.hd === "string" && payload.hd.toLowerCase() === domain)) ? email.toLowerCase() : null;
  return { subject: payload.sub, emailHash, schoolEmail, ownedEmail, claimedSchoolEmail: emailHash && schoolForEmail(email) ? email.toLowerCase() : null };
}
export async function verifyGoogleToken(token, clientId, nonce, jwks = keys) {
  return (await verifyGoogleIdentity(token, clientId, nonce, jwks)).subject;
}
async function resolveLoginBinding(env, identity, now) {
  const existing = await env.PANEL_DB.prepare(
    "SELECT principal_id FROM identity_bindings WHERE google_sub=? AND active=1",
  ).bind(identity.subject).first();
  if (existing || !identity.emailHash) return existing;
  // The legacy google_sub column stores opaque provider-scoped identities.
  // The two writes and readback share one control-store transaction. An invitation never
  // replaces a subject binding, reactivates one, or adds a login to a bound principal.
  const results = await env.PANEL_DB.batch([
    env.PANEL_DB.prepare(`INSERT INTO identity_bindings(google_sub,principal_id,active)
      SELECT ?,i.principal_id,1 FROM login_invitations i
      WHERE i.email_sha256=? AND i.created<=? AND i.expires>? AND i.consumed_subject IS NULL
      AND NOT EXISTS(SELECT 1 FROM identity_bindings b WHERE b.google_sub=? OR b.principal_id=i.principal_id)
      AND (SELECT COUNT(*) FROM identity_bindings)<2000
      ON CONFLICT(google_sub) DO NOTHING`)
      .bind(identity.subject,identity.emailHash,now,now,identity.subject),
    env.PANEL_DB.prepare(`UPDATE login_invitations SET consumed_subject=?,consumed_at=?
      WHERE email_sha256=? AND created<=? AND expires>? AND consumed_subject IS NULL
      AND EXISTS(SELECT 1 FROM identity_bindings b WHERE b.google_sub=? AND b.principal_id=login_invitations.principal_id AND b.active=1)`)
      .bind(identity.subject,now,identity.emailHash,now,now,identity.subject),
    env.PANEL_DB.prepare(`SELECT b.principal_id FROM identity_bindings b JOIN login_invitations i
      ON i.principal_id=b.principal_id AND i.consumed_subject=b.google_sub
      WHERE b.google_sub=? AND b.active=1 AND i.email_sha256=?`)
      .bind(identity.subject,identity.emailHash),
  ]);
  return results[2].results[0] || null;
}
const idleSeconds = 30 * 24 * 3600;
const fixedSeconds = 8 * 3600;
const sessionToken = /^(?:r\.)?[A-Za-z0-9_-]{43}$/;

// The whole value, including the renewal marker, is covered by the stored hash.
async function issueSession(env, identity, now, destination="/") {
  const token = (identity.remember === true ? "r." : "") + random(),
    csrf = random(),
    subject = identity.subject;
  const seconds = identity.remember === true ? idleSeconds : fixedSeconds;
  const expires = now + seconds * 1000;
  const savedSession = await env.PANEL_DB.prepare(
    "INSERT INTO sessions SELECT ?,?,?,? WHERE (SELECT COUNT(*) FROM sessions)<2000 AND (SELECT COUNT(*) FROM sessions WHERE google_sub=?)<20",
  )
    .bind(await sha(token), subject, csrf, expires, subject)
    .run();
  if (!savedSession.meta.changes)
    throw new PanelError(
      "SIGN_IN_LIMIT",
      "Too many sessions are open. Sign out on another device or try again later.",
      429,
    );
  return redirect(destination, [
    setCookie("__Host-shamrock-v2", token, seconds),
    setCookie("__Host-shamrock-school", identity.schoolEmail ? await sealSchoolEmail(identity.schoolEmail,env,await sha(token),identity,expires) : "", identity.schoolEmail ? seconds : 0),
    setCookie("__Host-shamrock-auth-v2", "", 0),
  ]);
}

const adminCookie="__Host-shamrock-administrator";
const viewBinding=(current,id)=>sha("administrator:"+current.token_hash+":"+id);

// A Wing workspace is optional for a cadet. Scoped Flight/Squadron accounts
// still use their own limited panel routes without switching workspaces.
export async function hasWingWorkspace(env,current) {
  if (!current.schoolEmail || !isUnifiedSite(env)) return false;
  if (current.wingAccess) return true;
  if (current.principal_id.startsWith("school.")) return false;
  return !!(await env.DB.prepare("SELECT "+wingPanelReadSql("?")+" AS allowed")
    .bind(current.principal_id).first())?.allowed;
}

export async function session(request, env) {
  const token = cookie(request, "__Host-shamrock-v2");
  if (!sessionToken.test(token))
    throw new PanelError("SIGN_IN_REQUIRED", "Sign in to SHAMROCK.", 401);
  const row = await env.PANEL_DB.prepare(
    "SELECT s.token_hash,s.google_sub,s.csrf,s.expires,b.principal_id,COALESCE(p.person_id,i.person_id) AS preview_person_id,COALESCE(p.entry_audit_id,i.entry_audit_id) AS preview_entry_audit_id,CASE WHEN p.person_id IS NOT NULL THEN p.status WHEN i.person_id IS NOT NULL THEN 'starting' ELSE NULL END AS preview_status FROM sessions s JOIN identity_bindings b ON b.google_sub=s.google_sub LEFT JOIN session_previews p ON p.token_hash=s.token_hash LEFT JOIN session_preview_intents i ON i.token_hash=s.token_hash AND i.exit_audit_id IS NULL WHERE s.token_hash=? AND s.expires>? AND b.active=1",
  )
    .bind(await sha(token), Date.now())
    .first();
  if (!row)
    throw new PanelError(
      "SIGN_IN_REQUIRED",
      "Your session ended. Sign in again.",
      401,
    );
  row.bindingPrincipal=row.principal_id;
  row.schoolIdentity = await readSchoolIdentity(cookie(request,"__Host-shamrock-school"),env,row.token_hash);
  row.schoolEmail = row.schoolIdentity?.email || null;
  if(row.schoolIdentity?.method === "password") {
    const version=env.PANEL_DB.account ? await env.PANEL_DB.account({op:"version",email:row.schoolEmail}) : null;
    if(!version || version.version!==row.schoolIdentity.passwordVersion)
      throw new PanelError("SIGN_IN_REQUIRED","Your session ended. Sign in again.",401);
  }
  if (row.principal_id.startsWith("school.") && (!row.schoolEmail || row.principal_id !== "school." + await sha(row.schoolEmail)))
    throw new PanelError("SIGN_IN_REQUIRED","Sign in again with your school account.",401);
  if(row.schoolEmail && isUnifiedSite(env) && /^(school|google)\./.test(row.principal_id)){
    const path=new URL(request.url).pathname;
    // A delegated cadet request must use the same verified administrator as its entry audit.
    if(path!=="/auth/logout" && path!=="/api/session/activity" && (path!=="/api/cadet" || row.preview_entry_audit_id)){
      const suffix=await sha(row.schoolEmail);
      const school="school."+suffix;
      const google=row.principal_id==="google."+suffix ? row.principal_id : null;
      if(row.principal_id===school || google){
        row.wingAccess=await schoolWingAccess(env.DB,school,row.schoolEmail,google).catch(()=>false);
        if(row.wingAccess) row.principal_id=school;
      }
    }
  }
  if (row.schoolEmail && isUnifiedSite(env)) {
    // A session-bound cookie records the switch. Only the tab that switched
    // sends the matching id. Image requests cannot set custom headers.
    const url=new URL(request.url);
    const portrait=url.pathname==="/api/directory/photo" && url.searchParams.has("person") &&
      !url.searchParams.has("scope");
    const [id,stamp]=(cookie(request,adminCookie) || "").split(".");
    row.administratorView=!!id && (portrait || request.headers.get("x-shamrock-view")===id)
      && stamp===await viewBinding(row,id);
  }
  // Existing 30-day sessions predate the marker. Only accept evidence from
  // the stored deadline and the original, sealed school verification time.
  const verifiedAt = row.schoolIdentity?.verifiedAt;
  row.idleSession = token.startsWith("r.") ||
    row.expires - (Number.isSafeInteger(verifiedAt) ? verifiedAt : Date.now()) > fixedSeconds * 1000;
  return row;
}

async function recordActivity(request, env) {
  const current = await session(request, env);
  await csrfCheck(request, env, current);
  if (!current.idleSession) return json({ renewed: false });

  const now = Date.now();
  const expires = now + idleSeconds * 1000;
  const identity = current.schoolIdentity;
  const school = identity && await sealSchoolEmail(identity.email, env, current.token_hash,
    { ...identity, authMethod: identity.method }, expires);
  // Never resurrect a signed-out session or move another tab's deadline back.
  const updated = await env.PANEL_DB.prepare(
    "UPDATE sessions SET expires=? WHERE token_hash=? AND expires>? AND expires<? AND EXISTS (SELECT 1 FROM identity_bindings b WHERE b.google_sub=sessions.google_sub AND b.active=1)",
  ).bind(expires, current.token_hash, now, expires).run();
  if (!updated.meta.changes) return json({ renewed: false });
  const response = json({ renewed: true });
  response.headers.append("Set-Cookie", setCookie("__Host-shamrock-v2", cookie(request,"__Host-shamrock-v2"), idleSeconds));
  if (school) response.headers.append("Set-Cookie", setCookie("__Host-shamrock-school", school, idleSeconds));
  return response;
}
const guideAccountFor = current => sha("shamrock-onboarding:" + current.bindingPrincipal);

export async function csrfCheck(request, env, bodySession) {
  originCheck(request, browserOrigin(env));
  const value = request.headers.get("x-shamrock-csrf") || "";
  // Compare fixed-size digests in Workers' constant-time primitive.
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(value) ||
    !crypto.subtle.timingSafeEqual(
      encoder.encode(value),
      encoder.encode(bodySession.csrf),
    )
  )
    throw new PanelError(
      "INVALID_SESSION",
      "Reload SHAMROCK before saving.",
      403,
    );
}
function emailLoginDestination(env,callback) {
  // Clear both Access cookies so recovery and alternate-email verification
  // always let the cadet choose the intended mailbox, without a logout screen.
  const team=env.EMAIL_ACCESS_ISSUER+"/cdn-cgi/access/logout?returnTo="+encodeURIComponent(callback);
  return browserOrigin(env)+"/cdn-cgi/access/logout?returnTo="+encodeURIComponent(team);
}
function signInIntent(value) {
  try {const parsed=JSON.parse(value);return parsed && ["create","reset","settings","add-email","find-account"].includes(parsed.purpose) ? parsed : null;}
  catch{return null;}
}
const recentMailbox = current => current.schoolIdentity?.method && current.schoolIdentity.method!=="password" &&
  Number.isSafeInteger(current.schoolIdentity.verifiedAt) && Date.now()-current.schoolIdentity.verifiedAt>=0 && Date.now()-current.schoolIdentity.verifiedAt<600000;
function sessionJson(response,body={ready:true}) {
  const result=json(body);
  for(const c of response.headers.getSetCookie())result.headers.append("Set-Cookie",c);
  return result;
}
async function finishSchoolSignIn(request,env,identity,method,now,nonce=null) {
  const intent=signInIntent(nonce);
  identity.signInEmail ||= identity.schoolEmail;
  if(intent && ["add-email","find-account"].includes(intent.purpose)) {
    if(!env.PANEL_DB.account || !intent.sourceEmail || !/^[a-f0-9]{64}$/.test(intent.sessionHash||"") || now-intent.verifiedAt>=600000)
      throw new PanelError("SIGN_IN_EXPIRED","Start email verification again.",401);
    const source=await env.PANEL_DB.prepare(`SELECT b.principal_id FROM sessions s JOIN identity_bindings b USING(google_sub)
      WHERE s.token_hash=? AND s.expires>? AND b.active=1`).bind(intent.sessionHash,now).first();
    if(!source || source.principal_id!==intent.principal)throw new PanelError("SIGN_IN_EXPIRED","Start email verification again.",401);
    const target=intent.purpose==="add-email" ? intent.sourceEmail : identity.schoolEmail;
    const alias=intent.purpose==="add-email" ? identity.schoolEmail : intent.sourceEmail;
    const canonical=await assertEmailAliasAvailable(env,alias,target,sha);
    await env.PANEL_DB.account({op:"alias",email:canonical,alias,mergeVerified:true});
    identity.schoolEmail=canonical;
  }
  await resolveSchoolBinding(env,identity,method,{sha,resolveLoginBinding});
  identity.authMethod=method;identity.verifiedAt=now;
  let destination=intent?.purpose==="settings" ? "/?account=1" : "/";
  if(intent?.purpose==="reset")destination="/?password=setup";
  if(intent?.purpose==="create" && env.PASSWORD_PEPPER && env.PANEL_DB.account) {
    // Only check the canonical account after the mailbox has been verified.
    const {hasPassword}=await env.PANEL_DB.account({op:"status",email:identity.schoolEmail});
    if(!hasPassword)destination="/?password=setup";
  }
  return issueSession(env,identity,now,destination);
}
async function accountRoutes(request,env,now) {
  const url=new URL(request.url),path=url.pathname;
  if(!["/api/account","/api/account/login","/api/account/password","/api/account/email"].includes(path))return null;
  if(!env.PANEL_DB.account || !env.PASSWORD_PEPPER)
    throw new PanelError("PASSWORD_NOT_CONFIGURED","Account settings are temporarily unavailable.",503);
  if(path==="/api/account/login" && request.method==="POST") {
    originCheck(request,browserOrigin(env));
    if(!request.headers.get("content-type")?.startsWith("application/json"))throw new PanelError("INVALID_REQUEST","Use the sign-in form.");
    const body=await boundedJson(request,2048);
    const email=typeof body.email==="string" ? body.email.trim().toLowerCase() : "";
    if(!schoolForEmail(email))throw new PanelError("INVALID_CREDENTIALS","Email or password is incorrect.",401);
    const verified=await env.PANEL_DB.account({op:"passwordLogin",email,password:body.password,ip:await sha(request.headers.get("cf-connecting-ip")||"unknown")});
    const identity={schoolEmail:verified.canonicalEmail,signInEmail:email,remember:body.remember===true,passwordVersion:verified.version};
    const response=await finishSchoolSignIn(request,env,identity,"password",now);
    return sessionJson(response);
  }
  const current=await session(request,env);
  if(current.preview_person_id || !current.schoolEmail || !schoolForEmail(current.schoolEmail))
    throw new PanelError("FORBIDDEN","Use your own school account for account settings.",403);
  if(path==="/api/account" && request.method==="GET") {
    const state=await env.PANEL_DB.account({op:"status",email:current.schoolEmail});
    return json({...state,email:current.schoolEmail,signInEmail:current.schoolIdentity?.signInEmail||current.schoolEmail,
      canSetPassword:recentMailbox(current),csrf:current.csrf});
  }
  if(request.method!=="POST")throw new PanelError("INVALID_REQUEST","Unknown account action.");
  await csrfCheck(request,env,current);
  if(!request.headers.get("content-type")?.startsWith("application/json"))throw new PanelError("INVALID_REQUEST","Use account settings.");
  const body=await boundedJson(request,4096);
  if(path==="/api/account/password") {
    if(!recentMailbox(current)) {
      if(typeof body.currentPassword!=="string")throw new PanelError("REVERIFY_EMAIL","Verify your email or enter your current password first.",403);
      await env.PANEL_DB.account({op:"passwordLogin",email:current.schoolEmail,password:body.currentPassword,ip:await sha(request.headers.get("cf-connecting-ip")||"unknown")});
    }
    const saved=await env.PANEL_DB.account({op:"passwordSet",email:current.schoolEmail,password:body.password,proofId:current.token_hash});
    // Resetting a password closes every session sharing this account identity.
    const suffix=await sha(current.schoolEmail);
    await env.PANEL_DB.prepare("DELETE FROM sessions WHERE google_sub IN (SELECT google_sub FROM identity_bindings WHERE principal_id IN (?,?,?))")
      .bind("google."+suffix,"school."+suffix,current.bindingPrincipal||current.principal_id).run();
    const response=await issueSession(env,{subject:current.google_sub,schoolEmail:current.schoolEmail,
      signInEmail:current.schoolIdentity?.signInEmail||current.schoolEmail,authMethod:"password",verifiedAt:now,passwordVersion:saved.version},now);
    return sessionJson(response);
  }
  if(path==="/api/account/email") {
    const purpose=body.kind==="find-account" ? "find-account" : body.kind==="add-email" ? "add-email" : null;
    if(!purpose)throw new PanelError("INVALID_REQUEST","Choose an email action.");
    const fresh=current.schoolIdentity?.verifiedAt;
    if(!Number.isSafeInteger(fresh) || now-fresh<0 || now-fresh>=600000)
      throw new PanelError("REVERIFY_EMAIL","Sign in again before adding a school email.",403);
    if(purpose==="find-account" && env.DB) {
      const existing=await env.DB.prepare("SELECT 1 FROM directory_profiles WHERE lower(email)=?").bind(current.schoolEmail).first();
      if(existing)throw new PanelError("PROFILE_EXISTS","You already have a profile. Use account settings to add another email.",409);
    }
    const state=random(),browser=random();
    const inserted=await env.PANEL_DB.prepare("INSERT INTO oauth_states SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM oauth_states)<2000")
      .bind(await sha(state),await sha(browser),"email:"+random(),JSON.stringify({purpose,sourceEmail:current.schoolEmail,
        principal:current.bindingPrincipal||current.principal_id,sessionHash:current.token_hash,verifiedAt:fresh}),Math.min(now+600000,fresh+600000)).run();
    if(!inserted.meta.changes)throw new PanelError("SIGN_IN_LIMIT","Sign-in is busy. Try again shortly.",429);
    const response=json({url:emailLoginDestination(env,browserOrigin(env)+"/auth/email/callback?state="+state)});
    response.headers.append("Set-Cookie",setCookie("__Host-shamrock-auth-v2",browser,600));
    return response;
  }
  throw new PanelError("INVALID_REQUEST","Unknown account action.");
}

export async function authRoute(
  request,
  env,
  { fetcher = fetch, verify = verifyGoogleIdentity, verifyMicrosoft = verifyMicrosoftIdentity, verifyEmail = verifyEmailIdentity } = {},
) {
  const url = new URL(request.url),
    now = Date.now();
  const email = url.pathname.startsWith("/auth/email/");
  const emailReady = emailAccessReady(env);
  const microsoft = url.pathname.startsWith("/auth/microsoft/");
  const microsoftReady = !!(env.MICROSOFT_CLIENT_ID && env.MICROSOFT_CLIENT_SECRET);
  if (url.pathname === "/auth/providers" && request.method === "GET")
    return json({google:true, microsoft:microsoftReady, email:emailReady, password:!!(env.PASSWORD_PEPPER && env.PANEL_DB.account)});
  if (email && !emailReady)
    throw new PanelError("EMAIL_NOT_CONFIGURED", "School email sign-in is unavailable. Contact your administrator.", 503);
  if (microsoft && !microsoftReady)
    throw new PanelError("MICROSOFT_NOT_CONFIGURED", "Microsoft sign-in is not configured. Contact your administrator.", 503);
  const clientId = microsoft ? env.MICROSOFT_CLIENT_ID : env.GOOGLE_CLIENT_ID;
  const callback = browserOrigin(env) + (microsoft ? "/auth/microsoft/callback" : "/auth/callback");
  const providerLabel = microsoft ? "Microsoft" : "Google";
  if (["/auth/login", "/auth/microsoft/login", "/auth/email/login"].includes(url.pathname) && request.method === "GET") {
    const previous = cookie(request, "__Host-shamrock-v2");
    if (sessionToken.test(previous)) {
      try {
        await session(request, env);
        if(!url.searchParams.has("intent") && url.searchParams.get("reauth")!=="1") return redirect(browserOrigin(env) + "/");
      } catch (error) {
        if (error.code !== "SIGN_IN_REQUIRED") throw error;
      }
      await env.PANEL_DB.prepare("DELETE FROM sessions WHERE token_hash=?")
        .bind(await sha(previous))
        .run();
    }
    const bucket = await sha(
      `${env.APP_ORIGIN}|${request.headers.get("cf-connecting-ip") || "unknown"}|${Math.floor(now / 600000)}`,
    );
    const limit = await env.PANEL_DB.prepare(
      "INSERT INTO auth_limits SELECT ?,1,? WHERE (SELECT COUNT(*) FROM auth_limits)<2000 OR EXISTS(SELECT 1 FROM auth_limits WHERE bucket=?) ON CONFLICT(bucket) DO UPDATE SET attempts=attempts+1 RETURNING attempts",
    )
      .bind(bucket, now + 600000, bucket)
      .first();
    if (!limit || limit.attempts > 10)
      throw new PanelError(
        "SIGN_IN_LIMIT",
        "Please wait a few minutes before signing in again.",
        429,
      );
    const state = random(),
      browser = random(),
      verifier = random(),
      nonce = ["create","reset","settings"].includes(url.searchParams.get("intent"))
        ? JSON.stringify({purpose:url.searchParams.get("intent")}) : random();
    // Bind the choice to this one-time sign-in, never to callback query parameters.
    const remember = !url.searchParams.has("intent") && !url.searchParams.has("reauth") &&
      (url.pathname==="/auth/login" || (email && url.searchParams.get("remember")==="1"));
    const providerVerifier = email ? "email:" + verifier : microsoft ? "microsoft:" + verifier : verifier;
    const inserted = await env.PANEL_DB.prepare(
      "INSERT INTO oauth_states SELECT ?,?,?,?,? WHERE (SELECT COUNT(*) FROM oauth_states)<2000",
    )
      .bind(await sha(state), await sha(browser), remember ? "remember:" + providerVerifier : providerVerifier, nonce, now + 600000)
      .run();
    if (!inserted.meta.changes)
      throw new PanelError(
        "SIGN_IN_LIMIT",
        "Sign-in is busy. Please try again later.",
        429,
      );
    if (email) return redirect(emailLoginDestination(env,browserOrigin(env) + "/auth/email/callback?state=" + state), [
      setCookie("__Host-shamrock-auth-v2", browser, 600),
      setCookie("__Host-shamrock-v2", "", 0),
    ]);
    const auth = new URL(microsoft ? "https://login.microsoftonline.com/organizations/oauth2/v2.0/authorize" : "https://accounts.google.com/o/oauth2/v2/auth");
    const challenge = b64(
      new Uint8Array(
        await crypto.subtle.digest("SHA-256", encoder.encode(verifier)),
      ),
    );
    auth.search = new URLSearchParams({
      client_id: clientId,
      redirect_uri: callback,
      response_type: "code",
      scope: microsoft ? "openid email profile" : "openid email",
      state,
      nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    }).toString();
    return redirect(auth.toString(), [
      setCookie("__Host-shamrock-auth-v2", browser, 600),
      setCookie("__Host-shamrock-v2", "", 0),
    ]);
  }
  if (["/auth/callback", "/auth/microsoft/callback", "/auth/email/callback"].includes(url.pathname) && request.method === "GET") {
    const state = url.searchParams.get("state"),
      browser = cookie(request, "__Host-shamrock-auth-v2");
    if (
      !/^[A-Za-z0-9_-]{43}$/.test(state || "") ||
      !/^[A-Za-z0-9_-]{43}$/.test(browser)
    )
      throw new PanelError(
        "SIGN_IN_EXPIRED",
        "Please start sign-in again.",
        401,
      );
    const saved = await env.PANEL_DB.prepare(
      "DELETE FROM oauth_states WHERE state_hash=? AND browser_hash=? AND expires>? RETURNING verifier,nonce",
    )
      .bind(await sha(state), await sha(browser), now)
      .first();
    const remember = saved?.verifier.startsWith("remember:") === true;
    if (remember) saved.verifier = saved.verifier.slice("remember:".length);
    if (!saved || saved.verifier.startsWith("microsoft:") !== microsoft ||
        saved.verifier.startsWith("email:") !== email || url.searchParams.getAll("state").length !== 1)
      throw new PanelError(
        "SIGN_IN_EXPIRED",
        "Please start sign-in again.",
        401,
      );
    if (email) {
      let identity;
      try {
        identity = await verifyEmail(request.headers.get("cf-access-jwt-assertion"), env);
        identity.emailHash = await sha(identity.schoolEmail);
      } catch {
        throw new PanelError("INVALID_IDENTITY", "Your school email could not be verified. Start sign-in again.", 401);
      }
      return finishSchoolSignIn(request,env,{...identity,remember},"email",now,saved.nonce);
    }

    const code = url.searchParams.get("code");
    if (
      !code ||
      code.length > 4096 ||
      url.searchParams.getAll("code").length !== 1 ||
      url.searchParams.getAll("state").length !== 1
    )
      throw new PanelError(
        "SIGN_IN_CANCELLED",
        "Sign-in was not completed.",
        401,
      );
    const response = await fetcher(microsoft ? "https://login.microsoftonline.com/organizations/oauth2/v2.0/token" : "https://oauth2.googleapis.com/token", {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(15000),
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: microsoft ? env.MICROSOFT_CLIENT_SECRET : env.GOOGLE_CLIENT_SECRET,
        redirect_uri: callback,
        grant_type: "authorization_code",
        code_verifier: microsoft ? saved.verifier.slice("microsoft:".length) : saved.verifier,
      }),
    });
    if (!response.ok)
      throw new PanelError(
        "SIGN_IN_FAILED",
        `${providerLabel} sign-in did not complete. Please try again.`,
        401,
      );
    const tokens = await boundedJson(response, 32768);
    let identity;
    try {
      identity = await (microsoft ? verifyMicrosoft : verify)(
        tokens.id_token,
        clientId,
        saved.nonce,
      );
      if (microsoft) identity.emailHash = await sha(identity.schoolEmail);
    } catch {
      throw new PanelError(
        "INVALID_IDENTITY",
        `${providerLabel} sign-in could not be verified.`,
        401,
      );
    }
    identity = {...identity, remember};
    if(identity.schoolEmail && schoolForEmail(identity.schoolEmail))
      return finishSchoolSignIn(request,env,identity,microsoft?"microsoft":"google",now,saved.nonce);
    let binding = await resolveLoginBinding(env, identity, Date.now());
    // A custodian can bind an independently confirmed Google subject for a partner school.
    // Only that existing principal may open the matching Directory record.
    if (!microsoft && !identity.schoolEmail && identity.claimedSchoolEmail && binding && !binding.principal_id.startsWith("school.")) {
      const reviewed = await env.PANEL_DB.prepare("SELECT principal_id FROM identity_bindings WHERE google_sub=? AND active=1 AND NOT EXISTS(SELECT 1 FROM login_invitations WHERE consumed_subject=?)")
        .bind(identity.subject, identity.subject).first();
      if (reviewed?.principal_id === binding.principal_id) identity.schoolEmail = identity.claimedSchoolEmail;
    }
    if (!identity.schoolEmail && identity.ownedEmail && (!binding || binding.principal_id.startsWith("school."))) {
      const principalId="google."+identity.emailHash;
      const backend=new HostedBackend(env,principalId);
      const known=await backend.post("/v1/cadet/known",{...backend.identity(),email:identity.ownedEmail});
      if(known.known===true) identity.schoolEmail=identity.ownedEmail;
    }
    if (!binding && identity.schoolEmail) {
      // An account first opened by mailbox proof remains usable with school SSO.
      // This only resumes the exact active mailbox binding, never a staff invitation.
      const mailbox = await env.PANEL_DB.prepare(`SELECT google_sub,principal_id FROM identity_bindings
        WHERE google_sub=? AND principal_id=? AND active=1
        AND NOT EXISTS(SELECT 1 FROM identity_bindings WHERE principal_id=? AND google_sub<>?)
        AND NOT EXISTS(SELECT 1 FROM identity_bindings WHERE google_sub=?)`)
        .bind("email."+identity.emailHash,"school."+identity.emailHash,"school."+identity.emailHash,"email."+identity.emailHash,identity.subject).first();
      if (mailbox) { binding = mailbox; identity.subject = mailbox.google_sub; }
    }
    if (!binding && identity.schoolEmail) {
      const schoolId = "school." + identity.emailHash;
      binding = await env.PANEL_DB.prepare(`INSERT INTO identity_bindings(google_sub,principal_id,active)
        SELECT ?,?,1 WHERE NOT EXISTS(SELECT 1 FROM identity_bindings WHERE google_sub=? OR principal_id IN (?,?))
        AND NOT EXISTS(SELECT 1 FROM login_invitations WHERE email_sha256=?)
        AND (SELECT COUNT(*) FROM identity_bindings)<2000 ON CONFLICT DO NOTHING RETURNING principal_id`)
        .bind(identity.subject,schoolId,identity.subject,schoolId,"google."+identity.emailHash,identity.emailHash).first();
    }
    if(!binding && identity.ownedEmail && !identity.schoolEmail)
      throw new PanelError("SCHOOL_EMAIL_REQUIRED","Use your school email to sign in or create an account.",403);
    if(!binding && identity.claimedSchoolEmail && !identity.schoolEmail)
      throw new PanelError("EMAIL_VERIFICATION_REQUIRED","Use an email code to verify your school address.",403);
    if (!binding || (binding.principal_id.startsWith("school.") && (!identity.schoolEmail || binding.principal_id !== "school."+identity.emailHash)))
      throw new PanelError(
        "ACCESS_NOT_GRANTED",
        identity.claimedSchoolEmail && !identity.schoolEmail ? "Ask your SHAMROCK administrator to confirm this Google account for your school address." : `This ${providerLabel} account does not have SHAMROCK access. Contact your administrator.`,
        403,
      );
    return issueSession(env, identity, now);
  }
  const account=await accountRoutes(request,env,now);
  if(account)return account;
  if (url.pathname==="/api/administrator-view" && request.method==="POST") {
    const current=await session(request,env);
    await csrfCheck(request,env,current);
    const {active}=await boundedJson(request,256) ?? {};
    if (typeof active!=="boolean" || previewFromSession(current) || !current.schoolEmail ||
        !isUnifiedSite(env) || (active && !await hasWingWorkspace(env,current)))
      throw new PanelError("FORBIDDEN","Administrator view is unavailable.",403);
    const id=active ? random() : "";
    return new Response(JSON.stringify({id}),{headers:{
      "content-type":"application/json",
      "Set-Cookie":setCookie(adminCookie,active ? id+"."+await viewBinding(current,id) : "",active ? 8*3600 : 0),
    }});
  }
  if (url.pathname === "/api/session/activity" && request.method === "POST")
    return recordActivity(request, env);
  if (url.pathname === "/api/session" && request.method === "POST") {
    originCheck(request, browserOrigin(env));
    const current = await session(request, env);
    const preview = previewFromSession(current);
    const administratorView=!preview && await hasWingWorkspace(env,current) ? current.administratorView===true : undefined;
    const guideAccount = await guideAccountFor(current);
    const guideProgress = !preview && env.PANEL_DB.guideProgress
      ? await env.PANEL_DB.guideProgress(guideAccount).catch(() => null) : null;
    const legacyGuideAccount = current.principal_id === current.bindingPrincipal ? guideAccount
      : await sha("shamrock-onboarding:" + current.principal_id);
    return json({ authenticated: true, hosted: true, analytics: !preview && !!env.PANEL_DB.recordMetric, idleSession: current.idleSession, administratorView, cadetWorkspace:!!current.schoolEmail, schoolWingAccess:current.wingAccess===true, schoolLogin:current.principal_id.startsWith("school.") && !current.wingAccess, csrf: current.csrf, guideAccount, legacyGuideAccount, guideProgress, viewAs: previewResponse(preview) });
  }
  if (url.pathname === "/api/guide-progress" && request.method === "POST") {
    const current = await session(request, env);
    await csrfCheck(request, env, current);
    if (previewFromSession(current))
      throw new PanelError("FORBIDDEN", "Return to your own workspace to save guide progress.", 403);
    const input = await boundedJson(request, 8192);
    const account = await guideAccountFor(current);
    if (input?.account !== account)
      throw new PanelError("GUIDE_ACCOUNT_CHANGED", "Sign in again to save guide progress.", 409);
    const changes = normalizeGuideProgress(input.changes);
    if (!Object.keys(changes).length)
      throw new PanelError("INVALID_REQUEST", "Choose a guide action.");
    if (!env.PANEL_DB.guideProgress)
      throw new PanelError("AUTH_STORE_UNAVAILABLE", "Guide progress is temporarily unavailable.", 503);
    return json({guideProgress:await env.PANEL_DB.guideProgress(account, changes)});
  }
  if (url.pathname === "/auth/logout" && request.method === "POST") {
    const current = await session(request, env);
    await csrfCheck(request, env, current);
    await env.PANEL_DB.prepare("DELETE FROM sessions WHERE token_hash=?")
      .bind(current.token_hash)
      .run();
    const response = json({ signedOut: true });
    for (const name of ["__Host-shamrock-v2", "__Host-shamrock-school", adminCookie])
      response.headers.append("Set-Cookie", setCookie(name, "", 0));
    return response;
  }
  return null;
}
