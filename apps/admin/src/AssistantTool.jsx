import React,{useState,useRef,useLayoutEffect} from "react";
import {ShieldCheck} from "lucide-react";
import {api} from "./api";
import {EventApproval} from "./EventApproval";

function ChangeReview({review}){
  const [status,setStatus]=useState(""),[error,setError]=useState("");
  async function finish(action){
    setStatus("working");
    try{
      const receipt=await api("/proposals/"+review.id+"/"+action,action==="apply"?{approved:true}:{});
      if(action==="apply" && receipt.state!=="complete")throw Error("Check Your change history before trying again.");
      setStatus(action==="apply"?"Change saved.":"Change cancelled.");
    }catch(e){setStatus("");setError(e.message);}
  }
  if(status && status!=="working")return <p role="status">{status}</p>;
  return <div>
    <strong>Review the change for {review.target}</strong>
    <p>Change {review.field} from {review.before || "blank"} to <b>{review.after || "blank"}</b>.</p>
    {review.reason && <p>{review.reason}</p>}
    <div className="tool-actions">
      <button disabled={!!status} className="primary" onClick={()=>finish("apply")}>Apply change</button>
      <button disabled={!!status} onClick={()=>finish("cancel")}>Cancel</button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function WingGrantApproval({action}){
  const [status,setStatus]=useState("ready"),[error,setError]=useState("");
  async function approve(){
    setStatus("saving");setError("");
    try{
      await api("/chat/wing-access",{id:action.id,approved:true});
      setStatus("complete");
    }catch(e){setError(e.message);setStatus("ready");}
  }
  return status==="complete" ? <p role="status">Wing access granted.</p> : <div>
    <button disabled={status==="saving"} onClick={approve}>{status==="saving" ? "Granting access…" : "Approve Wing access"}</button>
    {error && <p role="alert">{error}</p>}
  </div>;
}

function Analysis({chatId,ticket,tables}){
  const [state,setState]=useState("ready"),[question,setQuestion]=useState(""),[answer,setAnswer]=useState("");
  async function send(){
    setState("sending");
    try{
      const response=await api("/chat/tool",{chatId,ticket,approved:true,question,tables});
      setAnswer(response.content);setState("done");
    }catch(e){setAnswer(e.message);setState("error");}
  }
  if(state==="ready")return <button onClick={()=>setState("review")}>Ask about these results</button>;
  if(state==="done" || state==="error")return <p className="plain-reply" role={state==="error"?"alert":"status"}>{answer}</p>;
  return <div className="tool-analysis">
    <label>Question for OpenAI<input maxLength={1000} value={question} onChange={e=>setQuestion(e.target.value)} disabled={state==="sending"}/></label>
    <p>Send your question and all {tables.reduce((n,t)=>n+t.rows.length,0)} displayed rows to OpenAI once? This may include personal information. The analysis stays out of saved chat history.</p>
    <div className="tool-actions">
      <button className="primary" disabled={!question.trim() || state==="sending"} onClick={send}>{state==="sending"?"Analyzing…":"Send to OpenAI once"}</button>
      <button disabled={state==="sending"} onClick={()=>setState("ready")}>Cancel</button>
    </div>
  </div>;
}

function ResultTable({table}){
  const {title,rows,columns,total=rows.length}=table;
  if(rows.length===1 && columns.length>3)return <div className="tool-table">
    <strong>{title}</strong>
    <dl className="tool-record">{columns.map((label,i)=><div key={label}>
      <dt>{label}</dt><dd>{rows[0][i] || "—"}</dd>
    </div>)}</dl>
  </div>;
  return <div className="tool-table">
    <strong>{title} ({total} {total===1 ? "result" : "results"})</strong>
    {!rows.length?<p>No matching records.</p>:<div className="answer-table" tabIndex={0}>
      <table aria-label={title}>
        <thead><tr>{columns.map(label=><th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row,i)=><tr key={i}>{row.map((cell,j)=><td key={j}>{cell || "—"}</td>)}</tr>)}</tbody>
      </table>
    </div>}
    {total>rows.length && <small>Showing the first {rows.length}. Narrow the search to see more.</small>}
  </div>;
}

export function AssistantTool({tool,chatId,onCohort,onRepeat,Reply}){
  const [result,setResult]=useState(null),[busy,setBusy]=useState(false);
  const pending=useRef(false),results=useRef(null);
  useLayoutEffect(()=>{
    if(results.current)results.current.closest("article")?.scrollIntoView({block:"start"});
  },[result]);
  async function decide(approved){
    if(pending.current)return;
    pending.current=true;setBusy(true);
    try{
      const response=await api("/chat/tool",{chatId,ticket:tool.ticket,approved});
      setResult(response);
      if(response.cohort)onCohort(response.cohort.ids);
    }catch(e){setResult({error:e.message});}
    finally{setBusy(false);}
  }
  if(result?.denied)return <p role="status">Denied. No records were read.</p>;
  if(result?.error)return <div role="alert">{result.error} <button onClick={onRepeat}>Ask again</button></div>;
  if(result)return <div ref={results} className="tool-results">
    {result.content && (result.eventAction || result.wingGrant ? <p>{result.content}</p>:<Reply text={result.content}/>)}
    {result.tables?.map((table,i)=><ResultTable table={table} key={i}/>)}
    {result.note && <p>{result.note}</p>}
    {result.analysis && <Analysis chatId={chatId} ticket={result.analysis} tables={result.tables}/>}
    {result.tables?.some(t=>t.rows.length) && !result.analysis && <p className="hint">Narrow the results to share a smaller selection with OpenAI.</p>}
    {result.review && <ChangeReview review={result.review}/>}
    {result.wingGrant && <WingGrantApproval action={result.wingGrant}/>}
    {result.eventAction && <EventApproval action={result.eventAction}/>}
  </div>;
  return <section className="tool-request" aria-label="Tool approval">
    <strong><ShieldCheck size={18} aria-hidden="true"/>Allow SHAMROCK to use these records?</strong>
    <div>{new Intl.ListFormat("en").format(tool.scope)}</div>
    <div className="tool-fields">{new Intl.ListFormat("en").format(tool.fields)}</div>
    {tool.change && <p>Proposed change to {tool.change}</p>}
    {tool.reason && <p>{tool.reason}</p>}
    <p>{tool.provider || "SHAMROCK won’t send these results to OpenAI unless you choose to share them."} Changes require separate approval.</p>
    <div className="tool-actions">
      <button className="primary" disabled={busy} onClick={()=>decide(true)}>{busy?"Working…":"Allow once"}</button>
      <button disabled={busy} onClick={()=>decide(false)}>Deny</button>
      <small>Expires at {new Date(tool.ticket.expires).toLocaleTimeString([],{hour:"numeric",minute:"2-digit"})}</small>
    </div>
  </section>;
}
