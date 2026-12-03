import React,{useEffect,useRef,useState} from "react";
import {SkeletonFields, SkeletonStatus} from "./LoadingSkeleton";

async function accountRequest(path="",body,csrf) {
  const response=await fetch("/api/account"+path,{method:body===undefined?"GET":"POST",cache:"no-store",
    headers:body===undefined?{}:{"content-type":"application/json","x-shamrock-csrf":csrf||""},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const data=await response.json();if(!response.ok)throw Object.assign(new Error(data.error?.message||"Unable to update your account."),{code:data.error?.code});return data;
}
function clearAccountQuery() {
  const url=new URL(location.href);
  if(!url.searchParams.has("password")&&!url.searchParams.has("account"))return;
  url.searchParams.delete("password");
  url.searchParams.delete("account");
  history.replaceState(null,"",url);
}
export default function AccountSettings({intent, onIntentHandled}) {
  const dialog=useRef(null),[state,setState]=useState(null),[error,setError]=useState(""),[busy,setBusy]=useState(false);
  const [setup,setSetup]=useState(intent==="password");
  const open=async()=>{
    setError("");
    setBusy(true);
    dialog.current.showModal();
    try {
      setState(await accountRequest());
    } catch (e) {
      if(e.code==="SIGN_IN_REQUIRED" && dialog.current){
        dialog.current.close();
        setSetup(false);
        clearAccountQuery();
      } else setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const beginEmail=async kind=>{
    if(busy)return;setError("");setBusy(true);
    try {const current=state||await accountRequest();const result=await accountRequest("/email",{kind},current.csrf);location.assign(result.url);}
    catch(e){setError(e.message);setBusy(false);}
  };
  useEffect(()=>{
    const show=()=>{setSetup(false);open();};
    const find=()=>{setSetup(false);dialog.current.showModal();beginEmail("find-account");};
    window.addEventListener("shamrock-account",show);window.addEventListener("shamrock-find-account",find);
    return()=>{window.removeEventListener("shamrock-account",show);window.removeEventListener("shamrock-find-account",find);};
  },[]);
  useEffect(()=>{
    if(!intent)return;
    setSetup(intent==="password");
    open();
    onIntentHandled();
  },[intent]);
  const savePassword=async event=>{
    event.preventDefault();if(busy)return;setError("");
    const data=new FormData(event.currentTarget);
    if(data.get("password")!==data.get("confirm")){setError("The passwords do not match.");return;}
    setBusy(true);
    try {await accountRequest("/password",{password:data.get("password"),...(data.get("currentPassword")?{currentPassword:data.get("currentPassword")}:{})},state.csrf);location.replace("/");}
    catch(e){setError(e.message);setBusy(false);}
  };
  const close=()=>{dialog.current.close();clearAccountQuery();};
  return <dialog className="account-dialog" ref={dialog} aria-labelledby="account-heading" onCancel={()=>{setSetup(false);clearAccountQuery();}}>
    <div className="account-dialog-header"><h2 id="account-heading">{setup?"Choose a password":"Account settings"}</h2><button type="button" aria-label="Close account settings" onClick={close}>×</button></div>
    {error&&<p className="error" role="alert">{error}</p>}
    {!state&&busy&&<SkeletonStatus label="Loading your account"><SkeletonFields/></SkeletonStatus>}
    {state&&<>
      {!setup&&<section><h3>Sign-in emails</h3><ul>{state.emails.map(email=><li key={email}>{email}</li>)}</ul>
        <button type="button" disabled={busy} onClick={()=>beginEmail("add-email")}>Add a school email</button></section>}
      <section><h3>{setup?state.email:state.hasPassword?"Change password":"Set a password"}</h3>
        {!state.canSetPassword&&!state.hasPassword?<><p>Verify your school inbox once to set a password.</p><a className="google-sign-in" href="/auth/email/login?intent=reset">Verify school email</a></>:
        <form className="password-login" onSubmit={savePassword}>
          <input name="username" type="text" autoComplete="username" value={state.email} readOnly hidden/>
          {state.hasPassword&&!state.canSetPassword&&<label>Current password<input name="currentPassword" type="password" autoComplete="current-password" required maxLength={128}/></label>}
          <label>New password<input name="password" type="password" autoComplete="new-password" required minLength={15} maxLength={128} autoFocus={setup}/></label>
          <small>Use 15–128 characters. A passphrase works well.</small>
          <label>Confirm password<input name="confirm" type="password" autoComplete="new-password" required minLength={15} maxLength={128}/></label>
          <button className="primary" disabled={busy}>{busy?"Saving…":setup?"Save password and continue":"Save password"}</button>
        </form>}
      </section>
      {!setup&&<a className="account-verify-link" href="/auth/email/login?intent=settings">Verify email again</a>}
    </>}
  </dialog>;
}
