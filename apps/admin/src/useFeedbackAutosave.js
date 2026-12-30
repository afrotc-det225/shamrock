import {useLayoutEffect,useRef,useState} from "react";

// Submit only after the evaluator reviews the draft. Every input change starts
// a local save immediately, without relying on pagehide or a debounce timer.
export function useFeedbackAutosave({storage,event,drafts,sheets,dirty,remember}) {
  const [status,setStatus]=useState(storage?.revision ? "restored" : "idle");
  const [retry,setRetry]=useState(0);
  const last=useRef({drafts,sheets,retry});
  useLayoutEffect(()=>{
    if (last.current.drafts===drafts && last.current.sheets===sheets && last.current.retry===retry) return;
    last.current={drafts,sheets,retry};
    if (!storage) {setStatus(dirty ? "failed" : "idle");return;}
    let active=true;
    setStatus("saving");
    storage.write(dirty ? {drafts,sheets} : null).then(()=>{
      if (!active) return;
      remember(event,dirty);
      setStatus(dirty ? "saved" : "idle");
    }).catch(error=>{
      if (active) setStatus(error.conflict ? "conflict" : "failed");
    });
    return ()=>{active=false;};
  },[drafts,sheets,dirty,storage,retry,event,remember]);
  const pending=status==="saving";
  const unsafe=pending || status==="conflict" || status==="failed";
  return {status,pending,unsafe,retry:()=>setRetry(r=>r+1)};
}
