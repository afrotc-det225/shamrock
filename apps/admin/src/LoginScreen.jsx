import React,{useEffect,useState} from "react";
import Brand from "./Brand";
import {rememberSignInPage} from "./page-url";

export default function LoginScreen({message}) {
  const [providers,setProviders]=useState({}),[mode,setMode]=useState(()=>new URL(location.href).searchParams.has("join")?"join":"login");
  const [error,setError]=useState(""),[busy,setBusy]=useState(false),[initialMessage,setInitialMessage]=useState(message);
  useEffect(()=>{let active=true;fetch("/auth/providers",{cache:"no-store"}).then(r=>r.json()).then(p=>{if(active)setProviders(p);}).catch(()=>{});return()=>{active=false;};},[]);
  const login=async event=>{
    event.preventDefault();if(busy)return;setError("");setBusy(true);
    const form=new FormData(event.currentTarget);
    try {
      const response=await fetch("/api/account/login",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({email:form.get("email"),password:form.get("password")})});
      const result=await response.json();
      if(!response.ok)throw new Error(result.error?.message||"Unable to sign in. Try again.");
      rememberSignInPage();location.replace("/");
    }catch(e){setError(e.message);setBusy(false);}
  };
  const change=value=>{setMode(value);setError("");setInitialMessage("");};
  const creating=mode==="create"||mode==="join";
  return <div className="login"><section className="login-brand"><Brand/></section><main className="login-form">
    {mode==="email"&&<button className="account-text-button login-back" type="button" disabled={busy} onClick={()=>change("login")}><span aria-hidden="true">←</span> Back to sign in</button>}
    <h1>{creating?"Create account":mode==="reset"?"Reset password":mode==="email"?"Sign in with Email":"Sign in"}</h1>
    {(error||initialMessage)&&<div className="error" role="alert">{error||initialMessage}</div>}
    {(mode==="login"||creating)&&<a className="google-sign-in" onClick={rememberSignInPage} href="/auth/login">{creating?"Continue with Google":"Sign in with Google"}</a>}
    {mode==="login"&&(providers.password||providers.email)&&
      <button className="google-sign-in email-sign-in" type="button" onClick={()=>change("email")}>Sign in with Email</button>}
    {mode==="email"&&<small className="email-sign-in-hint">Sign in with the school email listed in SHAMROCK.</small>}
    {mode==="email"&&providers.password&&
      <form className="password-login" onSubmit={login}>
        <label>School email<input name="email" type="email" autoComplete="username" required maxLength={254} autoCapitalize="none" spellCheck={false}/></label>
        <label>Password<input name="password" type="password" autoComplete="current-password" required maxLength={128}/></label>
        <button className="google-sign-in" disabled={busy}>{busy?"Signing in…":"Sign in"}</button>
      </form>}
    {mode==="email"&&providers.email&&<a className={providers.password?"email-code-link":"google-sign-in email-sign-in"} onClick={rememberSignInPage} href="/auth/email/login">{providers.password?"Use an email code instead":"Email me a sign-in code"}</a>}
    {mode==="email"&&providers.password&&<div className="login-account-links">
      <button type="button" disabled={busy} onClick={()=>change("create")}>Create account</button>
      <button type="button" disabled={busy} onClick={()=>change("reset")}>Forgot password?</button>
    </div>}
    {(creating||mode==="reset")&&<>
      <p className="account-instruction">{creating?"For email and password, verify your school inbox once, then choose a password.":"Verify your school inbox to choose a new password."}</p>
      {providers.email&&<a className="google-sign-in email-sign-in" href={"/auth/email/login?intent="+(creating?"create":"reset")}>Verify school email</a>}
      {mode!=="join"&&<button className="account-text-button" type="button" onClick={()=>change("email")}>Back to email sign in</button>}
    </>}
    {mode==="join"&&<button className="account-text-button" type="button" onClick={()=>change("login")}>Back to sign in</button>}
    {mode!=="email"&&<small>Sign in with the school email listed in SHAMROCK.</small>}
  </main></div>;
}
