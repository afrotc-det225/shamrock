import React,{useEffect,useState} from "react";
import Brand from "./Brand";
import {rememberSignInPage} from "./page-url";

const googleHint="If your school gave you a Google account, use it here.";
const emailHint="Otherwise, choose Sign in with Email.";

export function SignInSkeleton() {
  return <div className="login sign-in-startup">
    <section className="login-brand" aria-hidden="true"><div className="brand"><img className="brand-mark" src="/shamrock.svg" alt="" /><div>SHAMROCK<small>Detachment 225</small></div></div></section>
    <main className="login-form">
      <span className="sign-in-loading-status" role="status">Checking access to SHAMROCK</span>
      <h1 className="sign-in-title-placeholder" aria-hidden="true"><span>Sign in</span></h1>
      <p className="account-instruction" aria-hidden="true"><span className="sign-in-placeholder">{googleHint} {emailHint}</span></p>
      <div className="google-sign-in sign-in-placeholder" aria-hidden="true">Sign in with Google</div>
      <div className="google-sign-in email-sign-in sign-in-placeholder" aria-hidden="true">Sign in with Email</div>
    </main>
  </div>;
}

export default function LoginScreen({message}) {
  const [providerOptions,setProviders]=useState(null),[mode,setMode]=useState(()=>new URL(location.href).searchParams.has("join")?"join":"login");
  const [remember,setRemember]=useState(false);
  const [invalidAttempts,setInvalidAttempts]=useState(0);
  const providers=providerOptions??{};
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[initialMessage,setInitialMessage]=useState(message);
  const rememberControl=<label className="remember-login">
    <input type="checkbox" name="remember" checked={remember} disabled={busy} onChange={event=>setRemember(event.target.checked)}/>
    Remember me
  </label>;
  const emailLogin=remember ? "/auth/email/login?remember=1" : "/auth/email/login";
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/auth/providers",{cache:"no-store",signal:controller.signal})
      .then(response=>response.ok?response.json():{})
      .then(options=>{if(!controller.signal.aborted)setProviders(options??{});})
      .catch(()=>{if(!controller.signal.aborted)setProviders({});});
    return ()=>controller.abort();
  },[]);
  const login=async event=>{
    event.preventDefault();if(busy)return;setError("");setBusy(true);
    const form=new FormData(event.currentTarget);
    try {
      const response=await fetch("/api/account/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:form.get("email"),password:form.get("password"),remember})});
      const result=await response.json();
      if(!response.ok){
        setInvalidAttempts(count=>result.error?.code==="INVALID_CREDENTIALS" ? count+1 : 0);
        setError(result.error?.message||"Unable to sign in. Try again.");
        setBusy(false);
        return;
      }
      rememberSignInPage();location.replace("/");
    }catch{
      setInvalidAttempts(0);
      setError("We couldn’t sign you in. Check your connection and try again.");
      setBusy(false);
    }
  };
  const clearAttempts=()=>{setInvalidAttempts(0);setError("");};
  const change=value=>{setMode(value);clearAttempts();setInitialMessage("");};
  const suggestReset=invalidAttempts>=2 && !!error;
  const resetButton=providers.email && <button className="account-text-button" type="button" disabled={busy} onClick={()=>change("reset")}>Forgot password?</button>;
  const creating=mode==="create"||mode==="join";
  return <div className="login"><section className="login-brand"><Brand/></section><main className="login-form">
    {mode==="email"&&<button className="login-back" type="button" aria-label="Back to sign in" disabled={busy} onClick={()=>change("login")}><span aria-hidden="true">←</span> Back</button>}
    <h1>{creating?"Create account":mode==="reset"?"Reset password":mode==="email"?"Sign in with Email":"Sign in"}</h1>
    {(error||initialMessage)&&<div className="error" role="alert">
      {error||initialMessage}
      {suggestReset && resetButton}
    </div>}
    {mode==="email" && !providers.password && providers.email && rememberControl}
    {(mode==="login"||creating)&&<p className="account-instruction" id="google-hint">
      {googleHint}
      {mode==="login"&&(providers.password||providers.email)&&" "+emailHint}
      {mode==="login"&&providerOptions===null&&<span className="sign-in-placeholder" aria-hidden="true"> {emailHint}</span>}
    </p>}
    {(mode==="login"||creating)&&<a className="google-sign-in" aria-describedby="google-hint" onClick={rememberSignInPage} href="/auth/login">{creating?"Continue with Google":"Sign in with Google"}</a>}
    {mode==="login"&&providerOptions===null&&<>
      <span className="sign-in-loading-status" role="status">Checking email sign-in availability</span>
      <div className="google-sign-in email-sign-in sign-in-placeholder" aria-hidden="true">Sign in with Email</div>
    </>}
    {mode==="login"&&(providers.password||providers.email)&&
      <button className="google-sign-in email-sign-in" type="button" onClick={()=>change("email")}>Sign in with Email</button>}
    {mode==="email"&&providers.password&&
      <form className="password-login" onSubmit={login}>
        <label>School email<input name="email" type="email" autoComplete="username" required readOnly={busy} onChange={clearAttempts} maxLength={254} autoCapitalize="none" spellCheck={false}/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        {rememberControl}
        <button className="google-sign-in" disabled={busy}>{busy?"Signing in…":"Sign in"}</button>
      </form>}
    {mode==="email"&&!providers.password&&providers.email&&<a className="google-sign-in email-sign-in" onClick={rememberSignInPage} href={emailLogin}>Send email code</a>}
    {mode==="email"&&providers.password&&<div className="login-account-links">
      <button type="button" disabled={busy} onClick={()=>change("create")}>Create account</button>
      <div className="login-recovery-links">
        {!suggestReset && resetButton}
        {providers.email&&<a onClick={rememberSignInPage} href={emailLogin}>Send email code</a>}
      </div>
    </div>}
    {(creating||mode==="reset")&&<>
      {providers.email&&<p className="account-instruction" id="verify-hint">{creating?"If you don’t have one or aren’t sure, verify your school email and choose a SHAMROCK password.":"Verify your school email to choose a new password."}</p>}
      {providers.email&&<a className="google-sign-in email-sign-in" aria-describedby="verify-hint" href={"/auth/email/login?intent="+(creating?"create":"reset")}>Verify school email</a>}
      {mode!=="join"&&<button className="account-text-button" type="button" onClick={()=>change("email")}>Back to email sign in</button>}
    </>}
    {mode==="join"&&<button className="account-text-button" type="button" onClick={()=>change("login")}>Back to sign in</button>}
    {mode==="login"&&<div className="login-account-links"><button type="button" onClick={()=>change("join")}>Create account</button></div>}
  </main></div>;
}
