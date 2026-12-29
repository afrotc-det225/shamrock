import React, { useState, useEffect } from "react";
import { Eye } from "lucide-react";
import { Drawer, SearchBox, Empty, LoadingRows } from "./components";
import { retryWorkspaceRequest } from "./workspace-retry";
import { name,api } from "./api";
import { compareCadetsForDisplay } from "../../../packages/domain/src/cadet-display-order";
export function ViewAsSelector({ people, onSelect, busy }) {
  const [open, setOpen] = useState(false), [query, setQuery] = useState("");
  const [loaded,setLoaded]=useState(null),[error,setError]=useState(""),[retry,setRetry]=useState(0);
  useEffect(()=>{
    if (!open || people) return;
    const controller=new AbortController();
    setLoaded(null);setError("");
    retryWorkspaceRequest(() => api("/view-as/people",undefined,{signal:controller.signal}), controller.signal).then(view=>{
      if(!controller.signal.aborted) setLoaded(JSON.parse(view.tables.people).map(([personId,lastName,firstName,asYear,role])=>({personId,lastName,firstName,asYear,role})));
    }).catch(()=>{if(!controller.signal.aborted)setError("The cadet list could not be loaded.");});
    return ()=>controller.abort();
  },[open,people,retry]);
  const rows = (people || loaded || []).filter(person => name(person).toLowerCase().includes(query.toLowerCase())).sort(compareCadetsForDisplay);
  return <>
    <button type="button" className="workspace-page-link" data-guide-target="view-as" disabled={busy} onClick={() => { setQuery(""); setLoaded(null);setError("");setOpen(true); }}><Eye size={18} aria-hidden="true" /> View as</button>
    {open && <Drawer title="View as" onClose={() => setOpen(false)}>
      <div className="fields">
        <SearchBox placeholder="Find a person to view" value={query} onChange={setQuery} />
        <p className="history-caption">Open the selected person’s workspace.</p>
        <div className="view-as-people">{rows.map(person => <button key={person.personId} disabled={busy}
          onClick={() => { setOpen(false); onSelect(person); }}>{name(person)}<small>{person.role || person.asYear}</small></button>)}</div>
        {error && <p role="alert">{error} <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>}
        {!people && !loaded && !error && <LoadingRows label="Loading cadets" />}
        {(people || loaded) && !rows.length && <Empty>No matching cadets.</Empty>}
      </div>
    </Drawer>}
  </>;
}
export const viewAsStatus = {
  "starting": "SHAMROCK couldn’t finish opening this workspace. Exit view and select the cadet again.",
  "no-active-principal": "This person does not have an active SHAMROCK account.",
  "ambiguous-principal": "More than one account is linked to this person. Their access cannot be previewed until the link is corrected.",
  "no-verified-login": "This person does not have a verified sign-in linked to SHAMROCK.",
  "no-panel-access": "This person does not currently have access to the panel.",
};
export const previewEnded = error => ["VIEW_AS_UNAVAILABLE", "VIEW_AS_AUDIT_CONFLICT"].includes(error.code);
export const previewUnavailable = "SHAMROCK couldn’t load this workspace. You can try again or select Exit view to return to your account.";
export const changeView = (personId, entryAuditId) => retryWorkspaceRequest(() =>
  api("/view-as", {personId, ...(entryAuditId ? {entryAuditId} : {})}));
