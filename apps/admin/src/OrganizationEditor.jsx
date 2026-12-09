import React, {useEffect,useMemo,useRef,useState} from "react";
import {api} from "./api";
import {Drawer,Field,Select} from "./components";
import {prepareJobImport} from "./organization-import.mjs";
import {buildWingOrganization,wingJobs,normalizePositionTitle} from "./wing-organization";

export default function OrganizationEditor({roster,settings,onClose,onSave}) {
  const [positions,setPositions]=useState(settings.positions);
  const [selected,select]=useState("wing");
  const [error,setError]=useState("");
  const [importStatus,setImportStatus]=useState("");
  const [reading,setReading]=useState(false);
  const [saving,setSaving]=useState(false);
  const request=useRef(null);
  const selectedButton=useRef(null);
  useEffect(()=>{
    selectedButton.current?.scrollIntoView({block:"nearest"});
  },[selected]);
  const jobs=useMemo(()=>wingJobs(buildWingOrganization(roster,positions).root),[roster,positions]);
  const job=jobs.find(j=>j.id===selected);
  const custom=selected.startsWith("job:");
  const saved=positions.find(position=>position.id===selected);
  const descendants=new Set([selected]);
  for (const item of jobs) if (descendants.has(item.parentId)) descendants.add(item.id);
  const parents=jobs.filter(j=>j.editable && !j.id.endsWith(":deputy") && !descendants.has(j.id));
  function change(patch) {
    const next={id:selected,title:"",code:job.code,parentId:"",...saved,...patch};
    setPositions(previous=>[...previous.filter(p=>p.id!==selected),next]);
  }
  function add() {
    const parentId=job?.id.endsWith(":deputy") ? job.parentId : job?.editable ? job.id : "wing";
    const id="job:"+crypto.randomUUID();
    setPositions(previous=>[...previous,{id,title:"New position",code:"",parentId}]);
    select(id);
  }
  async function importJobs(event) {
    const upload=event.target.files?.[0];
    if (!upload) return;
    event.target.value="";
    setReading(true);
    setError("");
    setImportStatus("");
    try {
      if (!/\.(csv|tsv)$/i.test(upload.name) || upload.size>128*1024)
        throw Error("Choose a CSV or TSV file under 128 KB.");
      const rootId=job?.id.endsWith(":deputy") ? job.parentId : job?.editable ? job.id : "wing";
      const result=prepareJobImport(await upload.text(),/\.tsv$/i.test(upload.name),jobs,positions,rootId,
        ()=>"job:"+crypto.randomUUID());
      setPositions(result.positions);
      setImportStatus(`${result.count} positions added to this draft. Review the chart before saving.`);
    } catch(e) {
      setError(e.message.startsWith("CSV_") ? "The file contains an invalid quoted cell." : e.message);
    } finally {
      setReading(false);
    }
  }
  async function save(event) {
    event.preventDefault();
    const draft=positions.map(p=>({...p,title:p.title.trim(),code:p.code.trim()}));
    for (const row of jobs) {
      const title=normalizePositionTitle(row.title);
      if (row.id.startsWith("job:") && (!title || title.includes(";") ||
          jobs.some(other=>other.id!==row.id && normalizePositionTitle(other.title)===title))) {
        setError("Each added position needs a distinct appointment title without semicolons.");
        return;
      }
    }
    const serial=JSON.stringify(draft);
    if (request.current?.serial!==serial) request.current={serial,id:crypto.randomUUID()};
    setSaving(true);
    setError("");
    try {
      onSave(await api("/wing-organization",{positions:draft,termId:settings.termId,
        expectedVersion:settings.version,requestId:request.current.id}));
    } catch(e) {
      setError(e.message);
    } finally {
      setSaving(false);
    }
  }
  return <Drawer title="Edit Wing organization" onClose={()=>{if (!saving) onClose();}}>
    <form onSubmit={save}>
      <fieldset className="organization-editor" disabled={saving || reading}>
        <div className="organization-map" aria-label="Reporting lines">
          {jobs.filter(j=>j.editable).map(j=><button type="button" key={j.id} aria-pressed={selected===j.id} ref={selected===j.id ? selectedButton : undefined}
            style={{"--job-depth":Math.min(j.depth,7)}} onClick={()=>select(j.id)}>
            <strong>{j.title}</strong>{j.code && <small>{j.code}</small>}
          </button>)}
        </div>
        <div className="organization-fields">
          <button type="button" onClick={add}>Add position</button>
          {job && <>
            {custom ? <Field label="Position title" required maxLength={120} value={saved.title}
                onChange={e=>change({title:e.target.value})}/> : <h3>{job.title}</h3>}
            <Field label="Office symbol" maxLength={64} value={saved?.code ?? job.code}
              onChange={e=>change({code:e.target.value})}/>
            {custom && <>
              <Select label="Reports to" value={saved.parentId} options={parents.map(j=>({value:j.id,label:j.title}))}
                onChange={parentId=>change({parentId})}/>
              {descendants.size===1 && <button type="button" onClick={()=>{
                setPositions(previous=>previous.filter(p=>p.id!==selected));
                select(saved.parentId);
              }}>Remove position</button>}
            </>}
          </>}
          <Field label="Import positions from CSV or TSV" type="file" accept=".csv,.tsv" onChange={importJobs}/>
          <p>Use Position and Office symbol columns. Include Reports to to place jobs in different branches.</p>
          {importStatus && <p role="status">{importStatus}</p>}
          <p>Use the exact appointment title in the cadet’s Directory role or semester plan to fill a position.</p>
        </div>
      </fieldset>
      {error && <p className="error" role="alert">{error}</p>}
      <footer className="actions">
        <button type="button" onClick={onClose} disabled={saving}>Cancel</button>
        <button className="primary" disabled={saving || reading || JSON.stringify(positions)===JSON.stringify(settings.positions)}>
          {saving ? "Saving…" : "Save organization"}
        </button>
      </footer>
    </form>
  </Drawer>;
}
