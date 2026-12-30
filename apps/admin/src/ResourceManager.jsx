import React, {useEffect, useRef, useState} from "react";
import {api} from "./api";
import {Drawer, Field} from "./components";
import Resources from "./Resources";

function ResourceEditor({entry,revision,onClose,onSaved}) {
  const [removing,setRemoving]=useState(false);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const pending=useRef(null);
  const refresh=useRef(false);
  const close=()=>{ if (!busy) onClose(refresh.current); };

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    const item=removing ? null : Object.fromEntries(new FormData(event.currentTarget));
    const signature=JSON.stringify(item);
    if (pending.current?.signature!==signature) pending.current={signature,id:crypto.randomUUID()};
    const {id}=pending.current;
    setBusy(true);
    setError("");
    try {
      const result=await api("/resources",{id,revision,target:entry.id ?? null,item});
      if (result.receipt!==id) throw Error("Save could not be confirmed. Retry the same change.");
      onSaved(result,removing ? "Resource removed." : "Resource published.");
    } catch (e) {
      if (e.status===409 || e.status===403 || e.status===401) refresh.current=true;
      setError(e.message);
      setBusy(false);
    }
  }

  return <Drawer title={removing ? "Remove resource" : entry.id ? "Edit resource" : "Add resource"} modal onClose={close}>
    <form onSubmit={submit}>
      <div className="fields resource-fields">
        {removing && <p>Remove <strong>{entry.title}</strong> for everyone in the Wing?</p>}
        <fieldset disabled={removing || busy} hidden={removing}>
          <Field label="Title" name="title" required maxLength={100} defaultValue={entry.title}/>
          <Field label="Link" type="url" name="url" placeholder="https://" maxLength={2048} defaultValue={entry.url}/>
          <Field label="Note"><textarea name="note" maxLength={2000} rows={6} defaultValue={entry.note}/></Field>
          <p>Include a link, a note or both. Everyone in the Wing can see what you publish.</p>
          {entry.id && <button type="button" onClick={()=>{setRemoving(true);setError("");}}>Remove resource</button>}
        </fieldset>
        {error && <p role="alert" className="error">{error}</p>}
      </div>
      <footer className="actions">
        <button type="button" disabled={busy} onClick={removing ? ()=>{setRemoving(false);setError("");} : close}>{removing ? "Back" : "Cancel"}</button>
        <button className="primary" disabled={busy}>{removing ? "Confirm removal" : "Publish"}</button>
      </footer>
    </form>
  </Drawer>;
}

export default function ResourceManager({notify}) {
  const [catalog,setCatalog]=useState(null);
  const [entry,setEntry]=useState(null);
  const [error,setError]=useState("");
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    api("/resources",undefined,{signal:controller.signal}).then(setCatalog,e=>{
      if (!controller.signal.aborted) setError(e.message);
    });
    return ()=>controller.abort();
  },[attempt]);
  return <>
    <Resources items={catalog?.items} onEdit={catalog && setEntry}>
      {!catalog && (error ? <p role="alert">{error} <button onClick={()=>setAttempt(n=>n+1)}>Retry</button></p>
        : <p role="status">Loading Wing resources…</p>)}
    </Resources>
    {entry && <ResourceEditor entry={entry} revision={catalog.revision}
      onClose={refresh=>{setEntry(null);if (refresh) {setCatalog(null);setAttempt(n=>n+1);}}}
      onSaved={(result,message)=>{setEntry(null);setCatalog(result);notify(message);}}/>}
  </>;
}
