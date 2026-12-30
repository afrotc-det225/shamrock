import React from "react";
import {signInSteps} from "./guides/personal";

export function SignInHelp() {
  return <details className="sign-in-help">
    <summary>Help with your account</summary>
    {signInSteps.map(([title,body])=><section key={title}><h2>{title}</h2><p>{body}</p></section>)}
  </details>;
}
