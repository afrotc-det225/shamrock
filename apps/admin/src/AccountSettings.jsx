import {SkeletonFields, SkeletonStatus} from "./LoadingSkeleton";
import React,{useEffect,useRef,useState} from "react";

async function accountRequest(path="",body,csrf) {
  let response, data;
  try {
    response=await fetch("/api/account"+path,{method:body===undefined?"GET":"POST",cache:"no-store",
    headers:body===undefined?{}:{"content-type":"application/json","x-shamrock-csrf":csrf||""},...(body===undefined?{}:{body:JSON.stringify(body)})});
    data=await response.json();
  } catch {
    throw new Error("We couldn’t reach your account. Check your connection and try again.");
  }
  if(!response.ok)throw Object.assign(new Error(data.error?.message||"Unable to update your account."),{code:data.error?.code});return data;
}
function clearAccountQuery() {
  const url=new URL(location.href);
  if (!url.searchParams.has("password") && !url.searchParams.has("account")) return;
  url.searchParams.delete("password");
  url.searchParams.delete("account");
  history.replaceState(null,"",url);
}

export default function AccountSettings() {
  const dialog=useRef(null),[state,setState]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [confirmForEmail,setConfirmForEmail]=useState(false);
  const [query]=useState(()=>new URL(location.href).searchParams);
  const [setup,setSetup]=useState(query.get("password")==="setup");
  const open=async()=>{
    setError("");setState(null);setConfirmForEmail(false);setBusy(true);
    dialog.current.showModal();
    try { setState(await accountRequest()); }
    catch(e) {
      if(e.code==="SIGN_IN_REQUIRED"){
        dialog.current?.close();
        setSetup(false);
        clearAccountQuery();
      } else setError(e.message);
    } finally { setBusy(false); }
  };
  const beginEmail=async kind=>{
    if(busy)return;setError("");setBusy(true);
    try {const current=state||await accountRequest();const result=await accountRequest("/email",{kind},current.csrf);location.assign(result.url);}
    catch(e){setError(e.message);setConfirmForEmail(e.code==="REVERIFY_EMAIL");setBusy(false);}
  };
  useEffect(()=>{
    const show=()=>{setSetup(false);open();};
    const find=()=>{setSetup(false);dialog.current.showModal();beginEmail("find-account");};
    window.addEventListener("shamrock-account",show);window.addEventListener("shamrock-find-account",find);
    if(query.has("password")||query.has("account"))open();
    return()=>{window.removeEventListener("shamrock-account",show);window.removeEventListener("shamrock-find-account",find);};
  },[]);
  const savePassword=async event=>{
    event.preventDefault();if(busy)return;setError("");
    const data=new FormData(event.currentTarget);
    if(data.get("password")!==data.get("confirm")){setError("The passwords do not match.");return;}
    setBusy(true);
    try {await accountRequest("/password",{password:data.get("password"),...(data.get("currentPassword")?{currentPassword:data.get("currentPassword")}:{})},state.csrf);location.replace("/");}
    catch(e){if(e.code==="REVERIFY_EMAIL")setState(current=>({...current,canSetPassword:false}));setError(e.message);setBusy(false);}
  };
  const close=()=>{dialog.current.close();clearAccountQuery();};
  const otherEmails=state?.emails.filter(email=>email!==state.email) || [];
  return <dialog className="account-dialog" ref={dialog} aria-labelledby="account-heading" onCancel={()=>{setSetup(false);clearAccountQuery();}}>
    <div className="account-dialog-header"><h2 id="account-heading">{setup?"Choose a password":"Account settings"}</h2><button type="button" aria-label="Close account settings" onClick={close}>×</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!state&&busy&&<SkeletonStatus label="Loading your account"><SkeletonFields/></SkeletonStatus>}
    {state&&<>
      {!setup&&<section><h3>School email</h3>
        <p className="account-email">{state.email}</p>
        {otherEmails.length>0 && <>
          <h4>Other sign-in emails</h4>
          <ul>{otherEmails.map(email=><li key={email}>{email}</li>)}</ul>
        </>}
        {confirmForEmail ? <a href="/auth/email/login?intent=settings">Confirm your current school email</a> :
          <button type="button" disabled={busy} onClick={()=>beginEmail("add-email")}>Add another school email</button>}
      </section>}
      <section><h3>{setup?state.email:state.hasPassword?"Change password":"Set a password"}</h3>
        {!state.canSetPassword&&!state.hasPassword?<><p>Verify your school email before you choose a password.</p><a className="google-sign-in" href="/auth/email/login?intent=reset">Continue to password setup</a></>:
        <form className="password-login" onSubmit={savePassword}>
          <input name="username" type="text" autoComplete="username" value={state.email} readOnly hidden/>
          {state.hasPassword&&!state.canSetPassword&&<label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128}/></label>}
          <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={15} maxLength={128} autoFocus={setup}/></label>
          <small>Use 15 to 128 characters. Try a few words you’ll remember.</small>
          <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required minLength={15} maxLength={128}/></label>
          <button className="primary" disabled={busy}>{busy?"Saving…":setup?"Save password and continue":"Save password"}</button>
        </form>}
        {state.hasPassword&&!state.canSetPassword&&<a className="account-verify-link" href="/auth/email/login?intent=reset">Forgot your password?</a>}
      </section>
    </>}
  </dialog>;
}
