import React, {useEffect, useRef, useState} from "react";
import {Camera, ImagePlus, Plus, Trash2, ZoomIn} from "lucide-react";
import {maxEntries,maxPhotos,maxPhotoBytes,observationProblem} from "../training-objectives.mjs";
import {Select,Drawer} from "./components";
import {EntryEditor,labKey,labOptions} from "./FeedbackFields";
import {Worksheet} from "./FeedbackWorksheet";
import {preparePhoto,matchCadet} from "./feedback-photo";

const blankRow=()=>({key:crypto.randomUUID(),comment:"",personId:"",objectives:[]});
const valid=row=>row.personId && row.comment.trim() && row.objectives.length && !observationProblem(row.comment);
const accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export default function FeedbackSubmission({board,labs,post,save}) {
  const [event,setEvent]=useState(labs.length===1 ? labs[0].eventId : "");
  const [sheets,setSheets]=useState([]),[busy,setBusy]=useState(""),[error,setError]=useState("");
  const [checked,setChecked]=useState(false),[zoom,setZoom]=useState(null);
  const [expanded,setExpanded]=useState(false);
  const camera=useRef(),files=useRef(),request=useRef(),alive=useRef(true);
  const lab=labs.find(l=>l.eventId===event);
  const all=sheets.flatMap(s=>s.rows);
  const missing=all.filter(row=>!valid(row));
  function nextIncomplete() {
    const row=document.querySelector(".fb-row[data-incomplete=true], .fb-sheet[data-empty=true]");
    if (!row) return;
    row.scrollIntoView({block:"center"});
    const field=row.querySelector('select:has(option[value=""]:checked)') ||
      (!row.querySelector("textarea")?.value.trim() || observationProblem(row.querySelector("textarea")?.value || "") ?
        row.querySelector("textarea") : row.querySelector(".fb-codes input"));
    (field || row.querySelector("button"))?.focus({preventScroll:true});
  }
  const parsing=sheets.some(s=>s.loading);
  const locked=!!busy || !board.writable;
  const ready=!!all.length && all.length<=maxEntries && sheets.every(s=>s.rows.length && s.rows.every(valid));
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;};
  },[]);
  useEffect(()=>{
    if (!sheets.length) return;
    const warn=e=>{e.preventDefault();e.returnValue="";};
    const preventLoss=e=>{
      if (!e.target.closest(".workspace-page-link, .feedback nav button[aria-pressed=false]") || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (busy || !window.confirm("Discard the feedback draft and leave this page?")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("beforeunload",warn);
    document.addEventListener("click",preventLoss,true);
    return ()=>{
      window.removeEventListener("beforeunload",warn);
      document.removeEventListener("click",preventLoss,true);
    };
  },[sheets.length,busy]);

  function change(fn) {
    setChecked(false);
    setError("");
    setSheets(fn);
  }
  function patch(key,fields) {
    change(list=>list.map(s=>s.key===key ? {...s,...fields} : s));
  }
  async function read(sheet) {
    const {key,file}=sheet;
    let preview=sheet.preview;
    try {
      const photo=await preparePhoto(file);
      preview=photo.preview;
      if (!alive.current) return;
      patch(key,{preview});
      const {rows}=board.scan ? await post({kind:"scan",...labKey(lab)},photo.jpeg) : {rows:[]};
      const parsed=rows.map(row=>({...blankRow(),...row,personId:row.uncertain ? "" : matchCadet(board.people,row.name,row.flight)}));
      patch(key,{loading:false,rows:parsed.length ? parsed : [blankRow()],
        warning:!rows.length && board.scan ? "No written comments found. Check the photo and type the feedback." : ""});
    } catch(e) {
      patch(key,{loading:false,preview,warning:preview ? e.message : "Couldn’t open the photo. Try a JPEG or take another picture.",
        rows:[blankRow()]});
    }
  }
  async function addPhotos(input) {
    const batch=Array.from(input.files);
    input.value="";
    if (!batch.length) return;
    if (batch.length+sheets.filter(s=>s.file).length>maxPhotos || batch.some(file=>!file.size || file.size>maxPhotoBytes))
      return setError("Choose up to ten photos, each 12 MB or smaller.");
    const sources=[...sheets.filter(s=>s.file).map(s=>s.file),...batch];
    if (new Set(sources.map(f=>JSON.stringify([f.name,f.size,f.lastModified]))).size!==sources.length)
      return setError("The same sheet was selected twice. Choose it only once.");
    const additions=batch.map(file=>({file,key:crypto.randomUUID(),loading:true,rows:[]}));
    change(list=>[...list,...additions]);
    // Keep one full-size decode in memory at a time. Each result can be edited
    // while the next sheet is being transcribed.
    for (const sheet of additions) {
      if (!alive.current) break;
      await read(sheet);
    }
  }
  async function publish() {
    if (!checked || !ready || busy || parsing) return;
    setError("");
    try {
      const rows=[],archived=new Set();
      for (const [index,sheet] of sheets.entries()) {
        let photoId=null;
        if (sheet.file) {
          setBusy("Archiving sheet "+(index+1)+" of "+sheets.length+"…");
          ({photoId}=await post({kind:"archive",...labKey(lab)},sheet.file));
          if (archived.has(photoId)) throw Error("Two photos are identical. Remove the duplicate sheet.");
          archived.add(photoId);
        }
        for (const {personId,objectives,comment} of sheet.rows) rows.push({photoId,personId,objectives,comment});
      }
      const signature=JSON.stringify([event,rows]);
      if (request.current?.signature!==signature) request.current={signature,id:crypto.randomUUID()};
      setBusy("Publishing feedback…");
      await save({kind:"publish",id:request.current.id,...labKey(lab),reviewed:true,rows});
      setSheets([]);setChecked(false);request.current=null;
      window.scrollTo(0,0);
    } catch(e) {setError(e.message);}
    finally {setBusy("");}
  }
  return <section className="fb-submit">
    <Select label="LLAB" value={event} disabled={locked || !!sheets.length} onChange={setEvent}
      options={[{value:"",label:"Choose an assigned LLAB"},...labOptions(labs)]}/>
    {lab && (!lab.codes.length ? <p>Add the objectives in LLAB plans before taking feedback.</p> : <>
      <div className="fb-actions">
        {board.archive && <>
          <input hidden type="file" aria-label="Camera" accept={accept} capture="environment" ref={camera} onChange={e=>addPhotos(e.target)}/>
          <input hidden type="file" aria-label="Evaluation sheets" accept={accept} multiple ref={files} onChange={e=>addPhotos(e.target)}/>
          <button disabled={locked || parsing} className="primary" onClick={()=>camera.current.click()}><Camera size={17}/>Take photo</button>
          <button disabled={locked || parsing} onClick={()=>files.current.click()}><ImagePlus size={17}/>Upload photos</button>
        </>}
        <button disabled={locked || parsing} onClick={()=>change(list=>[...list,{key:crypto.randomUUID(),rows:[blankRow()]}])}><Plus size={16}/>Type feedback</button>
        <Worksheet key={lab.eventId} lab={lab} people={board.people}/>
      </div>
      <p className="fb-subtle">{!board.archive ? "Photo uploads are unavailable until OGV connects a restricted Drive folder."
        : (board.scan ? "OpenAI reads each photo as soon as you select it. " : "Type the comments from each photo. ")+
          "Check names, comments and TOs against the sheet. Originals go to OGV when you publish."}</p>
      {!!sheets.length && <div className="fb-actions fb-progress">
        <strong role="status">{all.length-missing.length} of {all.length} comments complete</strong>
        {!!missing.length && <button onClick={nextIncomplete}>Next incomplete comment</button>}
      </div>}
      {sheets.map((sheet,i)=>{
        const changeRows=rows=>patch(sheet.key,{rows});
        return <fieldset className="fb-sheet" data-empty={!sheet.rows.length && !sheet.loading} key={sheet.key} disabled={locked}>
          <div className="fb-actions">
            <h3>{sheet.file ? "Sheet" : "Typed feedback"} {i+1}</h3>
            <button disabled={sheet.loading} onClick={()=>change(list=>list.filter(s=>s!==sheet))}><Trash2 size={15}/>Remove</button>
          </div>
          <div className={sheet.preview ? "fb-review" : ""}>
            {sheet.preview && <button className="fb-preview" onClick={()=>setZoom(sheet.preview)}>
              <img src={sheet.preview} alt={"Evaluator sheet "+(i+1)}/><span><ZoomIn size={16}/>Enlarge photo</span>
            </button>}
            <div>{sheet.loading ? <p role="status">Reading sheet {i+1}…</p> : <>
              {sheet.warning && <p className="fb-check">{sheet.warning}</p>}
              {sheet.warning && board.scan && sheet.rows.every(r=>!r.comment && !r.personId) &&
                <button disabled={parsing} onClick={()=>{patch(sheet.key,{loading:true});read(sheet);}}>Retry scan</button>}
              {sheet.rows.map((row,index)=><section className="fb-row" data-incomplete={!valid(row)} key={row.key}>
                <div className="fb-actions"><strong>Comment {index+1}</strong>
                  <button aria-label={"Remove comment "+(index+1)} onClick={()=>changeRows(sheet.rows.filter(r=>r!==row))}><Trash2 size={15}/></button>
                </div>
                <EntryEditor row={row} people={board.people} codes={lab.codes}
                  update={fields=>changeRows(sheet.rows.map(r=>r===row ? {...r,...fields} : r))}/>
              </section>)}
              <button onClick={()=>changeRows([...sheet.rows,blankRow()])}><Plus size={16}/>Add comment</button>
            </>}</div>
          </div>
        </fieldset>;
      })}
      {sheets.length>0 && <div className="fb-publish">
        {!parsing && !ready && <p className="fb-check">{all.length>maxEntries ? "Publish up to 120 comments at once." :
          "Check every cadet, select at least one TO and finish each comment. Resolve flagged notes or remove empty rows and sheets."}</p>}
        {!!missing.length && <button onClick={nextIncomplete}>Review incomplete comments</button>}
        <label><input type="checkbox" disabled={!ready || locked || parsing} checked={checked}
          onChange={e=>setChecked(e.target.checked)}/>I checked each recipient, TO and comment, and removed unrelated names. Cadets and their Flight Commanders can read this immediately.</label>
        <button disabled={!checked || parsing || locked || !ready} className="primary" onClick={publish}>
          {busy || ("Publish "+all.length+(all.length===1 ? " comment" : " comments"))}
        </button>
      </div>}
    </>)}
    {error && <p className="error" role="alert">{error}</p>}
    {zoom && <Drawer title="Evaluator sheet" modal onClose={()=>{setZoom(null);setExpanded(false);}}>
      <button onClick={()=>setExpanded(!expanded)}>{expanded ? "Fit photo" : "Zoom in"}</button>
      <img className={expanded ? "fb-zoom expanded" : "fb-zoom"} onClick={()=>setExpanded(!expanded)} src={zoom} alt="Original evaluator sheet"/>
    </Drawer>}
  </section>;
}
