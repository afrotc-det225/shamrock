import React, {useEffect, useRef, useState} from "react";
import {createPortal, flushSync} from "react-dom";
import {Camera, Check, ImagePlus, Maximize2, Plus, Trash2} from "lucide-react";
import {maxEntries,maxPhotos,maxPhotoBytes,observationProblem} from "../training-objectives.mjs";
import {Select} from "./components";
import {CadetSearch} from "./FeedbackPicker";
import {PhotoViewer} from "./FeedbackModal";
import {EntryEditor,labKey,labLabel,labOptions} from "./FeedbackFields";
import {AssignedCadets,ReviewFeedback,commentCount,started} from "./FeedbackDraft";
import {openDraft} from "./feedback-storage";
import {useFeedbackAutosave} from "./useFeedbackAutosave";
import {Worksheet} from "./FeedbackWorksheet";
import {preparePhoto,matchCadet} from "./feedback-photo";

const blankRow=()=>({key:crypto.randomUUID(),comment:"",personId:"",objectives:[]});
const valid=row=>row.personId && row.comment.trim() && row.objectives.length && !observationProblem(row.comment);
const accept="image/jpeg,image/png,image/webp,image/heic,image/heif,.heic,.heif";

export default function FeedbackSubmission(props) {
  const {board,labs,saved,demo}=props;
  const [event,setEvent]=useState(()=>{
    const latest=labs.filter(l=>saved.has(l.eventId)).sort((a,b)=>saved.get(b.eventId)-saved.get(a.eventId))[0];
    const current=demo && labs.find(l=>l.eventId===demo.event);
    return current?.eventId || latest?.eventId || (demo || labs.length===1 ? labs[0]?.eventId : "");
  });
  const [loaded,setLoaded]=useState(null);
  const [attempt,reopen]=useState(0);
  const lab=labs.find(l=>l.eventId===event);
  const draftBoard=demo ? null : board;
  useEffect(()=>{
    let active=true;
    (demo ? demo.openDraft(lab) : openDraft(lab,draftBoard)).catch(()=>({unavailable:true})).then(initial=>{
      if (active) setLoaded({event,initial,demo});
    });
    return ()=>{active=false;};
  },[event,draftBoard,attempt,demo]);
  if (loaded?.event!==event || loaded.demo!==demo) return <p role="status">Opening feedback…</p>;
  function reloadDraft() {
    if (!window.confirm("Replace your edits with the saved draft?")) return;
    setLoaded(null);reopen(n=>n+1);
  }
  return <SubmissionEditor key={event} {...props} event={event} setEvent={id=>{
    if(demo) demo.event=id;
    setEvent(id);
  }} lab={lab}
    initial={loaded.initial} reloadDraft={reloadDraft}/>;
}

function SubmissionEditor({demo,board,labs,lab,event,setEvent,post,save,saved,remember,initial,reloadDraft}) {
  const [sheets,setSheets]=useState(initial.sheets || []),[busy,setBusy]=useState(""),[error,setError]=useState("");
  const [reviewing,setReviewing]=useState(false),[zoom,setZoom]=useState(null);
  const [drafts,setDrafts]=useState(()=>initial.drafts || new Map());
  const [adding,setAdding]=useState(false);
  const lastSheet=useRef(null),editor=useRef(null);
  const camera=useRef(),files=useRef(),request=useRef(),alive=useRef(true);
  const scanRequest=useRef();
  const assigned=new Set(lab?.myGroup?.cadets);
  const people=board.people.filter(p=>assigned.has(p.personId));
  // Only started rows participate in validation, navigation protection and publication.
  const direct=people.map(p=>drafts.get(p.personId)).filter(row=>row && started(row));
  const detached=[...drafts.values()].filter(row=>!assigned.has(row.personId) && started(row));
  const dirty=!!direct.length || !!sheets.length || !!detached.length;
  const {storage}=initial;
  const {status,pending,unsafe,retry}=useFeedbackAutosave({storage,event,drafts,sheets,dirty,remember});
  const all=[...direct,...sheets.flatMap(s=>s.rows)];
  const missing=all.filter(row=>!valid(row));
  function nextIncomplete() {
    const row=editor.current.querySelector("[data-incomplete=true], .fb-sheet[data-empty=true]");
    if (!row) return;
    row.scrollIntoView({block:"center"});
    const field=row.querySelector('.fb-cadet button[data-assigned=false]') ||
      (!row.querySelector("textarea")?.value.trim() || observationProblem(row.querySelector("textarea")?.value || "") ?
        row.querySelector("textarea") : row.querySelector('input[type="checkbox"]'));
    (field || row.querySelector(".fb-add-comment"))?.focus({preventScroll:true});
  }
  const parsing=sheets.some(s=>s.loading);
  const locked=!!busy || !board.writable;
  const empty=sheets.filter(s=>!s.rows.length && !s.loading).length;
  const ready=!detached.length && !!all.length && all.length<=maxEntries && !missing.length && !empty && !parsing;
  useEffect(()=>{
    alive.current=true;
    return ()=>{alive.current=false;scanRequest.current?.abort();};
  },[]);
  useEffect(()=>{
    if (!unsafe && !busy) return;
    const warn=e=>{e.preventDefault();e.returnValue="";};
    const preventLoss=e=>{
      if(editor.current?.closest("[inert]")) return;
      if (!e.target.closest(".workspace-page-link, .feedback nav button[aria-pressed=false], .fb-demo-start") || e.metaKey || e.ctrlKey || e.shiftKey) return;
      if (busy || !window.confirm("Leave before these changes are saved?")) {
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
  },[unsafe,busy]);

  function discard() {
    if (!window.confirm("Discard this LLAB draft, including any attached photos?")) return;
    setDrafts(new Map());setSheets([]);setError("");request.current=null;
  }
  function editAssigned(row) {
    setError("");
    setDrafts(previous=>new Map(previous).set(row.personId,row));
  }
  function change(fn) {
    setReviewing(false);
    setError("");
    setSheets(fn);
  }
  function addCadet(personId) {
    // Keep focus in this selection gesture so phone keyboards can open on the new note.
    flushSync(()=>{
      setAdding(false);
      change(list=>[...list,{key:crypto.randomUUID(),rows:[{...blankRow(),personId}]}]);
    });
    const input=lastSheet.current.querySelector("textarea");
    input.focus({preventScroll:true});
    input.scrollIntoView({block:"center"});
  }
  function patch(key,fields) {
    change(list=>list.map(s=>s.key===key ? {...s,...fields} : s));
  }
  function parsedRows(rows,sample) {
    return rows.map(row=>({...blankRow(),...row,personId:row.uncertain ? "" :
      (sample && matchCadet(demo.samplePeople,row.name,row.flight)) || matchCadet(demo?.roster || board.people,row.name,row.flight)}));
  }
  async function addSample() {
    setBusy("Preparing sheet…");
    try {
      const file=await demo.sample(lab.codes);
      if (alive.current) addPhotos([file],true);
    } catch(e) {setError(e.message);}
    finally {setBusy("");}
  }
  async function read(sheet) {
    const {key,file}=sheet;
    let preview=sheet.preview;
    try {
      const photo=await preparePhoto(file);
      preview=photo.preview;
      if (!alive.current) return;
      patch(key,{preview});
      let rows=[];
      if (board.scan) {
        if (demo) scanRequest.current=new AbortController();
        const result=demo ? await demo.scan(lab.codes,photo.jpeg,scanRequest.current.signal)
          : await post({kind:"scan",...labKey(lab)},photo.jpeg);
        if (!alive.current) return;
        rows=result.rows;
      }
      const parsed=parsedRows(rows,sheet.sample);
      patch(key,{loading:false,rows:parsed.length ? parsed : [blankRow()],
        warning:!rows.length && board.scan ? "SHAMROCK couldn’t read any comments. Check the photo and type in anything that’s missing." : ""});
    } catch(e) {
      if (!alive.current) return;
      patch(key,{loading:false,preview,warning:preview ? e.message : "Couldn’t open the photo. Try a JPEG or take another picture.",
        rows:[blankRow()]});
    }
  }
  function selectPhotos(input) {
    const batch=Array.from(input.files);
    input.value="";
    return addPhotos(batch);
  }
  async function addPhotos(batch,sample=false) {
    if (!batch.length) return;
    if (batch.length+sheets.filter(s=>s.file).length>maxPhotos || batch.some(file=>!file.size || file.size>maxPhotoBytes))
      return setError("You can attach up to ten photos to each LLAB. Each photo must be 12 MB or smaller.");
    const sources=[...sheets.filter(s=>s.file).map(s=>s.file),...batch];
    if (new Set(sources.map(f=>JSON.stringify([f.name,f.size,f.lastModified]))).size!==sources.length)
      return setError("You chose the same photo twice. Add each photo once.");
    setError("");
    const additions=batch.map(file=>({file,...(sample ? {sample:true} : {}),key:crypto.randomUUID(),loading:true,rows:[]}));
    change(list=>[...list,...additions]);
    // Keep one full-size decode in memory at a time. Each result can be edited
    // while the next sheet is being transcribed.
    for (const sheet of additions) {
      if (!alive.current) break;
      await read(sheet);
    }
  }
  async function publish() {
    if (!reviewing || !ready || locked || pending || status==="conflict") return;
    setError("");
    try {
      setBusy("Publishing feedback…");
      if (storage) await storage.check();
      const rows=direct.map(row=>({...row,fromGroup:true})),archived=new Set();
      for (const [index,sheet] of sheets.entries()) {
        let photoId=null;
        if (sheet.file && !demo && board.archive) {
          setBusy("Saving sheet "+(index+1)+" of "+sheets.length+"…");
          ({photoId}=await post({kind:"archive",...labKey(lab)},sheet.file));
          if (archived.has(photoId)) throw Error("Two photos are identical. Remove the duplicate sheet.");
          archived.add(photoId);
        }
        for (const {personId,objectives,comment} of sheet.rows) rows.push({photoId,personId,objectives,comment});
      }
      const signature=JSON.stringify([event,rows]);
      if (request.current?.signature!==signature) request.current={signature,
        id:(!unsafe && storage?.revision) || crypto.randomUUID()};
      setBusy("Publishing feedback…");
      const transcribedOnly=!board.archive && sheets.some(sheet=>sheet.file);
      await save({kind:"publish",id:request.current.id,...labKey(lab),reviewed:true,rows,transcribedOnly});
      setSheets([]);setDrafts(new Map());setReviewing(false);request.current=null;
      window.scrollTo(0,0);
    } catch(e) {setError(e.message);}
    finally {setBusy("");}
  }
  return <section className="fb-submit" ref={editor}>
    {demo?.tools.current && lab && !lab.codes.length && createPortal(
      <button onClick={()=>demo.addObjectives(event)}>Use practice TOs</button>,demo.tools.current)}
    {demo?.tools.current && board.scan && !!lab?.codes.length && createPortal(
      <button disabled={locked || parsing || sheets.some(s=>s.sample)} onClick={addSample}><ImagePlus size={16}/>Scan sample</button>,demo.tools.current)}
    <div className="fb-toolbar">
      {labs.length===1 ? <h3>{labLabel(labs[0])}</h3> : <Select label="LLAB" value={event} disabled={locked || unsafe || parsing} onChange={setEvent}
        options={[{value:"",label:"Choose an assigned LLAB"},...labOptions(labs).map(option=>
          saved.has(option.value) && option.value!==event ? {...option,label:option.label+" (Draft)"} : option)]}/>}
      {!!lab?.codes.length && <div className="toolbar-actions fb-tools">
        {(board.archive || board.scan) && <>
          <input hidden type="file" aria-label="Camera" accept={accept} capture="environment" ref={camera} onChange={e=>selectPhotos(e.target)}/>
          <input hidden type="file" aria-label="Evaluation sheets" accept={accept} multiple ref={files} onChange={e=>selectPhotos(e.target)}/>
          <button disabled={locked || parsing} onClick={()=>camera.current.click()}><Camera size={17}/>Take photo</button>
          <button aria-label="Upload photos" disabled={locked || parsing} onClick={()=>files.current.click()}>
            <ImagePlus size={17}/><span>Upload<span className="fb-full"> photos</span></span>
          </button>
        </>}
        <button aria-label={people.length ? "Add cadet" : "Type feedback"} disabled={locked || parsing} onClick={()=>setAdding(true)}>
          <Plus size={16}/>{people.length ? "Add cadet" : <span>Type<span className="fb-full"> feedback</span></span>}
        </button>
        <Worksheet key={lab.eventId} lab={lab} people={board.people}/>
      </div>}
    </div>
    {lab && !demo && (initial.unavailable || !lab.draft) && <p role="alert" className="fb-check">Autosave unavailable. Copy your comments before you leave this page, then reopen My feedback and try again.</p>}
    {initial.changed && dirty && <p className="fb-check">The LLAB assignments changed. Check each cadet’s name and training objectives before you publish.</p>}
    {detached.map(row=><div className="fb-check" key={row.personId}>
      <b>Cadet no longer in your group</b><p>{row.comment}</p>
      <button disabled={locked} onClick={()=>{
        if (!window.confirm("Remove this unassigned comment?")) return;
        const next=new Map(drafts);next.delete(row.personId);setDrafts(next);
      }}>Remove comment</button>
    </div>)}
    {lab && !lab.codes.length && <p>Ask OGV to add training objectives for this LLAB before you submit feedback.</p>}
    {lab && (!!lab.codes.length || dirty) && <>
      {adding && <CadetSearch people={board.people} close={()=>setAdding(false)} select={addCadet}/>}
      {!reviewing && error && <p className="error" role="alert">{error}</p>}
      {sheets.map((sheet,i)=>{
        const changeRows=rows=>patch(sheet.key,{rows});
        return <fieldset className="fb-sheet" ref={i===sheets.length-1 ? lastSheet : null} data-empty={!sheet.rows.length && !sheet.loading} key={sheet.key} disabled={locked}>
          <div className="fb-actions">
            <h3>{sheet.file ? "Sheet" : "Typed feedback"}{sheets.length>1 && " "+(i+1)}</h3>
            <button disabled={sheet.loading} onClick={()=>change(list=>list.filter(s=>s!==sheet))}><Trash2 size={15}/>Remove</button>
          </div>
          <div className={sheet.preview ? "fb-review" : ""}>
            {sheet.preview && <button className="fb-preview" aria-label={"Enlarge sheet "+(i+1)}
              onClick={()=>setZoom({src:sheet.preview,title:"Sheet "+(i+1)})}>
              <img src={sheet.preview} alt={"Evaluator sheet "+(i+1)}/><span><Maximize2 size={17}/>Enlarge</span>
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
              <button className="fb-add-comment" onClick={()=>changeRows([...sheet.rows,blankRow()])}><Plus size={16}/>Add comment</button>
            </>}</div>
          </div>
        </fieldset>;
      })}
      {!!people.length && <AssignedCadets lab={lab} people={people} drafts={drafts} update={editAssigned} locked={locked}/>}
    </>}
    {(dirty || unsafe) && <div className="fb-actions fb-progress">
        <div className="fb-draft-state" data-error={status==="conflict" || status==="failed"}>
          <span role="status">{status==="conflict" ? "Another tab has a newer draft" :
            status==="failed" ? "Changes not saved" : pending ? "Saving…" :
            <><Check size={16}/>{demo ? "Saved in demo" : status==="restored" ? "Draft restored" : "Saved on this device"}</>}</span>
          {status==="failed" && storage && <button onClick={retry}>Retry</button>}
          {status==="conflict" ? <button onClick={reloadDraft}>Reload draft</button> :
            dirty && <button disabled={locked || pending || parsing} onClick={discard} aria-label="Discard draft" title="Discard draft"><Trash2 size={15}/></button>}
        </div>
        {!!lab?.codes.length && !detached.length && dirty && (parsing ? <span role="status">Reading photos…</span> :
          all.length>maxEntries ? <span role="alert">Limit of {maxEntries} comments</span> :
          !ready ? <>
            <strong role="status">{missing.length ? missing.length+" incomplete" : empty+" empty "+(empty===1 ? "sheet" : "sheets")}</strong>
            <button onClick={nextIncomplete} aria-label={missing.length ? "Next incomplete comment" : "Check sheet"}>
              {missing.length ? <>Next incomplete<span className="fb-long"> comment</span></> : "Check sheet"}
            </button>
          </> : <button className="primary" disabled={locked || pending || status==="conflict"} onClick={()=>setReviewing(true)}>Review {commentCount(all.length)}</button>)}
    </div>}
    {reviewing && <ReviewFeedback demo={!!demo} lab={lab} people={board.people} rows={all} busy={busy} error={error} publish={publish}
        close={()=>{if (!busy) {setReviewing(false);setError("");}}}/>}
    {zoom && <PhotoViewer {...zoom} close={()=>setZoom(null)}/>}
  </section>;
}
