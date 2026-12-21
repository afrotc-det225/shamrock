import {SkeletonStatus, SkeletonTable} from "./LoadingSkeleton";
import React,{useEffect,useRef,useState} from "react";
import {downloadJson} from "./download-json";
import {api} from "./api";
import {Drawer,Field,Select} from "./components";
import "./leadership-chart.css";

export default function OrganizationCatalog({onClose,onSaved}) {
  const [catalog,setCatalog]=useState(null),[error,setError]=useState("");
  const [edit,setEdit]=useState(null),[review,setReview]=useState(false);
  const [busy,setBusy]=useState(false),[providerReview,setProviderReview]=useState(null);
  const [reload,reloadCatalog]=useState(0);
  const changed=useRef(false);
  useEffect(()=>{
    const controller=new AbortController();
    setError("");
    api("/organization-catalog",undefined,{signal:controller.signal}).then(setCatalog).catch(e=>{
      if (!controller.signal.aborted) setError(e.message);
    });
    return ()=>controller.abort();
  },[reload]);
  function start(kind,row={},squadronId="") {
    setEdit({kind,key:row[kind+"Id"] ?? crypto.randomUUID(),requestId:crypto.randomUUID(),
      label:row.label ?? "",version:row.version ?? 0,
      squadronId:row.squadronId ?? squadronId,active:row.active ?? true,reason:""});
    setReview(false);
    setProviderReview(null);
    setError("");
  }
  function update(patch) {
    setEdit({...edit,...patch,requestId:crypto.randomUUID()});
    setProviderReview(null);
  }
  function close() {
    if (busy) return;
    onClose();
    if (changed.current) onSaved();
  }
  async function apply() {
    setBusy(true);
    setError("");
    const {kind,key,label,version,reason,squadronId,active,requestId}=edit;
    const payload={[kind+"Id"]:key,label:label.trim(),reason:reason.trim(),expectedVersion:version,
      ...(kind==="flight" ? {squadronId,active} : {})};
    try {
      const result=await api("/organization-catalog",{operation:kind+".upsert",payload,requestId});
      if (result.providerReview) {
        setProviderReview(result.providerReview);
      } else {
        changed.current=true;
        setEdit(null);
        setReview(false);
        reloadCatalog(value=>value+1);
      }
    } catch(e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  const flight=edit?.kind==="flight";
  const old=edit && (flight ? catalog.flights.find(f=>f.flightId===edit.key) : catalog.squadrons.find(s=>s.squadronId===edit.key));
  const squadLabel=id=>catalog?.squadrons.find(s=>s.squadronId===id)?.label;
  const lockedName=!flight && ["blue","gold"].includes(old?.label.toLowerCase());
  return <Drawer modal title="Permanent Flight and Squadron catalog" onClose={close}>
    <p className="catalog-warning">Changes here affect the current semester. For temporary names and exclusions, use Plan Flights and Squadrons.</p>
    <fieldset className="organization-editor permanent-catalog" disabled={busy || !catalog}>
      <div className="organization-map" aria-label="Squadrons and their Flights">
        {catalog?.squadrons.map(s=><React.Fragment key={s.squadronId}>
          <button type="button" aria-pressed={edit?.key===s.squadronId} onClick={()=>start("squadron",s)}>{s.label} Squadron</button>
          {catalog.flights.filter(f=>f.squadronId===s.squadronId).map(f=><button style={{"--job-depth":1}}
            key={f.flightId} type="button" aria-pressed={edit?.key===f.flightId} onClick={()=>start("flight",f)}>
            {f.label} Flight{f.active ? "" : " (Retired)"}
          </button>)}
          <button style={{"--job-depth":1}} type="button" onClick={()=>start("flight",{},s.squadronId)}>Add Flight</button>
        </React.Fragment>)}
        {!!catalog && <button type="button" onClick={()=>start("squadron")}>Add Squadron</button>}
      </div>
      <div className="organization-fields">
        {edit && !review && <form className="fields" onSubmit={e=>{e.preventDefault();setReview(true);}}>
          <h3>{edit.version ? "Edit" : "Add"} {flight ? "Flight" : "Squadron"}</h3>
          <Field label="Name" value={edit.label} required maxLength={120} disabled={lockedName}
            onChange={e=>update({label:e.target.value})}/>
          {lockedName && <p>Blue and Gold identify the excusal queues. Use a semester name in the planner to change how this Squadron appears in Leadership.</p>}
          {flight && <Select label="Squadron" value={edit.squadronId} required
            options={catalog.squadrons.map(s=>({value:s.squadronId,label:s.label}))} onChange={squadronId=>update({squadronId})}/>}
          {flight && !!edit.version && <label><input type="checkbox" checked={edit.active} onChange={e=>update({active:e.target.checked})}/> Active Flight</label>}
          <Field label="Reason for change" value={edit.reason} required maxLength={2000} onChange={e=>update({reason:e.target.value})}/>
          <button type="submit" disabled={!edit.label.trim() || !edit.reason.trim() || (flight && !edit.squadronId)}>Review change</button>
        </form>}
        {edit && review && <div className="fields">
          <h3>Review {flight ? "Flight" : "Squadron"} change</h3>
          <dl className="org-contact">
            <div><dt>Name</dt><dd>{old?.label && old.label!==edit.label ? old.label+" → " : ""}{edit.label.trim()}</dd></div>
            {flight && <><div><dt>Squadron</dt><dd>{old?.squadronId && old.squadronId!==edit.squadronId ? squadLabel(old.squadronId)+" → " : ""}{squadLabel(edit.squadronId)}</dd></div>
              <div><dt>Status</dt><dd>{edit.active ? "Active" : "Retired"}</dd></div></>}
            <div><dt>Reason</dt><dd>{edit.reason.trim()}</dd></div>
          </dl>
          <button type="button" onClick={()=>setReview(false)}>Back to edit</button>
          {providerReview ? <>
            <p>Google edit protections must be updated before this change can be applied. Give the downloaded command to the SHAMROCK permission manager for the native permission workflow.</p>
            <button type="button" onClick={()=>downloadJson("shamrock-catalog-command.json",providerReview)}>Download reviewed command</button>
          </> : <button type="button" className="primary" onClick={apply}>{busy ? "Applying…" : "Apply catalog change"}</button>}
        </div>}
        {!catalog && !error && <SkeletonStatus label="Loading Flights and Squadrons"><SkeletonTable columns={3} rows={4}/></SkeletonStatus>}
        {catalog && !edit && <p>Select a Flight or Squadron to edit its details and reporting line.</p>}
      </div>
    </fieldset>
    {error && <p className="error" role="alert">{error} <button type="button" onClick={()=>{
      setEdit(null);setReview(false);reloadCatalog(value=>value+1);
    }}>Reload catalog</button></p>}
    <footer className="actions"><button type="button" onClick={close} disabled={busy}>Done</button></footer>
  </Drawer>;
}
