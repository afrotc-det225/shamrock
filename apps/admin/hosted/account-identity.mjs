import {PanelError} from "../errors.mjs";
const unavailable=()=>new PanelError("ACCESS_NOT_GRANTED","This account is unavailable. Contact your SHAMROCK administrator.",403);

// All methods attest mailbox ownership before reaching this resolver. Provider
// subjects remain revocable, while an exact verified email identifies the account.
export async function resolveSchoolBinding(env,identity,method,{sha,resolveLoginBinding}) {
  const signedEmail=identity.signInEmail||identity.schoolEmail;
  const mapped=env.PANEL_DB.account ? await env.PANEL_DB.account({op:"resolve",email:identity.schoolEmail}) : null;
  const email=mapped?.canonicalEmail||identity.schoolEmail;
  if(signedEmail!==email) {
    const signedHash=await sha(signedEmail);
    const disabled=await env.PANEL_DB.prepare("SELECT 1 FROM identity_bindings WHERE principal_id IN (?,?) AND active=0")
      .bind("school."+signedHash,"google."+signedHash).first();
    if(disabled)throw unavailable();
  }
  const suffix=await sha(email),school="school."+suffix,google="google."+suffix;
  const original=identity.subject ? await env.PANEL_DB.prepare("SELECT principal_id,active FROM identity_bindings WHERE google_sub=?").bind(identity.subject).first() : null;
  if(original?.active===0)throw unavailable();
  const principals=[school,google];
  let bindings=await env.PANEL_DB.prepare("SELECT google_sub,principal_id,active FROM identity_bindings WHERE principal_id IN (SELECT value FROM json_each(?))")
    .bind(JSON.stringify(principals)).run();
  // Established school/Google accounts stay available when operational D1 is
  // temporarily unavailable. Only an unseen legacy staff mapping needs its
  // independently attested D1 email before it can be resumed by another method.
  if(env.DB && !bindings.results.length && !(original && !/^(school|google)\./.test(original.principal_id) && !["email","password"].includes(method))) {
    const rows=await env.DB.prepare(`SELECT p.principal_id,p.active FROM principal_accounts a JOIN principals p USING(principal_id)
      WHERE a.email=? AND a.evidence IN ('authenticated-confirmation','google-form')`).bind(email).all();
    if(rows.results.some(p=>p.active!==1))throw unavailable();
    principals.push(...rows.results.map(p=>p.principal_id));
    if(rows.results.length)bindings=await env.PANEL_DB.prepare("SELECT google_sub,principal_id,active FROM identity_bindings WHERE principal_id IN (SELECT value FROM json_each(?))")
      .bind(JSON.stringify([...new Set(principals)])).run();
  }
  if(bindings.results.some(b=>b.active!==1))throw unavailable();
  let binding;
  if(original && principals.includes(original.principal_id))binding={...original,google_sub:identity.subject};
  else if(original && !/^(school|google)\./.test(original.principal_id) && !["email","password"].includes(method) && email===identity.schoolEmail)
    binding={...original,google_sub:identity.subject};
  else if(original && email===signedEmail)throw unavailable();
  else if(bindings.results.length) {
    // School and legacy Google principals for the same verified address are
    // existing account aliases. Prefer the established personal principal.
    const exact=bindings.results.filter(b=>b.principal_id===google);
    const candidates=exact.length ? exact : bindings.results;
    if(new Set(candidates.map(b=>b.principal_id)).size!==1)throw unavailable();
    binding=candidates[0];
  }
  identity.signInEmail=signedEmail;identity.schoolEmail=email;identity.emailHash=suffix;
  if(!binding && !["email","password"].includes(method) && identity.subject) {
    const invited=await resolveLoginBinding(env,identity,Date.now());
    if(invited)binding={...invited,google_sub:identity.subject};
  }
  if(!binding) {
    const subject=identity.subject||"email."+suffix;
    const inserted=await env.PANEL_DB.prepare(`INSERT INTO identity_bindings(google_sub,principal_id,active)
      SELECT ?,?,1 WHERE NOT EXISTS(SELECT 1 FROM identity_bindings WHERE google_sub=? OR principal_id IN (?,?))
      AND NOT EXISTS(SELECT 1 FROM login_invitations WHERE email_sha256=?)
      AND (SELECT COUNT(*) FROM identity_bindings)<2000 ON CONFLICT DO NOTHING RETURNING principal_id`)
      .bind(subject,school,subject,school,google,suffix).first();
    if(!inserted)throw unavailable();
    binding={...inserted,google_sub:subject};
  }
  if(binding.principal_id.startsWith("school.") && binding.principal_id!==school)throw unavailable();
  identity.subject=binding.google_sub;
  return binding;
}

export async function assertEmailAliasAvailable(env,alias,target,sha) {
  const resolved=env.PANEL_DB.account ? await env.PANEL_DB.account({op:"resolve",email:target}) : {canonicalEmail:target};
  target=resolved.canonicalEmail;
  if(alias===target)return target;
  if(!env.DB)throw unavailable();
  const rows=await env.DB.prepare("SELECT person_id,lower(email) AS email FROM directory_profiles WHERE lower(email) IN (?,?) LIMIT 3")
    .bind(alias,target).all();
  const own=rows.results.filter(p=>p.email===target),other=rows.results.filter(p=>p.email===alias);
  if(own.length>1 || other.length>1 || other.some(p=>!own.length||p.person_id!==own[0].person_id))
    throw new PanelError("EMAIL_IN_USE","That email is already on another SHAMROCK profile. Sign in with that address or contact your administrator.",409);
  const accounts=await env.DB.prepare(`SELECT p.person_id,p.principal_id,p.active,a.email FROM principal_accounts a
    JOIN principals p USING(principal_id) WHERE a.email IN (?,?)`).bind(alias,target).all();
  const targetPeople=new Set([...own.map(p=>p.person_id),...accounts.results.filter(p=>p.email===target&&p.active===1&&p.person_id).map(p=>p.person_id)]);
  if(accounts.results.some(p=>p.email===alias && (p.active!==1 || !p.person_id || !targetPeople.has(p.person_id))))
    throw new PanelError("EMAIL_IN_USE","That email already belongs to another SHAMROCK account. Contact your administrator.",409);
  const suffix=await sha(alias);
  const revoked=await env.PANEL_DB.prepare("SELECT 1 FROM identity_bindings WHERE principal_id IN (?,?) AND active=0")
    .bind("school."+suffix,"google."+suffix).first();
  if(revoked)throw unavailable();
  return target;
}
