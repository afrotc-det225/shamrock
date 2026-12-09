import React,{useState} from "react";
import {Drawer,Field,Select,Table} from "./components";
import {importFields,previewSemesterRows,readSemesterFile} from "./semester-import.mjs";

const labels={personId:"Cadet ID",cadet:"Full name",firstName:"First name",lastName:"Last name",
  flight:"Flight",squadron:"Squadron",role:"Appointment"};

export default function SemesterImport({snapshot,onApply,onClose}) {
  const [file,setFile]=useState(null),[error,setError]=useState(""),[mapping,setMapping]=useState({});
  const [review,setReview]=useState(false),[reading,setReading]=useState(false);
  async function load(event) {
    const upload=event.target.files?.[0];
    if (!upload) return;
    setReading(true);
    setFile(null);
    setError("");
    setReview(false);
    try {
      if (!/\.(csv|tsv)$/i.test(upload.name) || upload.size>512*1024) throw Error("Choose a CSV or TSV file under 512 KB.");
      const data=readSemesterFile(await upload.text(),/\.tsv$/i.test(upload.name));
      setFile(data);
      setMapping(data.mapping);
    } catch(e) {
      setError(e.message.startsWith("CSV_") ? "The file contains an invalid quoted cell or exceeds the row limit." : e.message);
    } finally {setReading(false);}
  }
  const rows=file && review ? previewSemesterRows(file,mapping,snapshot) : [];
  const issues=rows.filter(row=>row.error);
  return <Drawer title="Import semester assignments" onClose={onClose}>
    <div className="fields">
      <p>Choose a CSV or TSV exported from the planning spreadsheet. Include a cadet ID or name, plus a Flight, Squadron or appointment. Blank cells keep current values.</p>
      <Field label="Assignment file" type="file" accept=".csv,.tsv,text/csv,text/tab-separated-values" disabled={reading} onChange={load}/>
      {error && <p className="error" role="alert">{error}</p>}
      {file && <div className="form-grid">{Object.keys(importFields).map(field=><Select key={field} label={labels[field]}
        value={String(mapping[field])} options={[{value:"-1",label:"Skip column"},...file.headers.map((label,index)=>({value:String(index),label:label || "Column "+(index+1)}))]}
        onChange={value=>{setMapping({...mapping,[field]:Number(value)});setReview(false);}}/>)}</div>}
      {file && !review && <button type="button" onClick={()=>setReview(true)}>Preview {file.data.length} {file.data.length===1 ? "row" : "rows"}</button>}
    </div>
    {review && <>
      {issues.length>0 && <p role="status">{issues.length} rows need correction in the source file.</p>}
      <Table headers={["Row","Cadet","Squadron","Flight","Appointment","Review"]}>
        {rows.map(row=><tr key={row.number}><td>{row.number}</td><td>{row.cadet || "—"}</td><td>{row.squadron || "—"}</td>
          <td>{row.flight || "—"}</td><td>{row.role || "—"}</td><td>{row.error || "Ready"}</td></tr>)}
      </Table>
      <footer className="actions">
        <button type="button" onClick={onClose}>Cancel</button>
        <button className="primary" type="button" disabled={!!issues.length || !rows.length}
          onClick={()=>onApply(Object.fromEntries(rows.map(row=>[row.personId,row.changes])))}>Add assignments to plan</button>
      </footer>
    </>}
  </Drawer>;
}
