import {useEffect,useEffectEvent,useRef,useState} from "react";

const dragType="application/x-shamrock-cadet";
const holdMs=400;
const tolerance=9;

// Mouse and touch share the same scroll area, including its fixed controls.
function edgeScroll(planner) {
  const scroller=planner.closest(".semester-import");
  const bar=scroller.querySelector(".review-bar");
  const jumps=planner.querySelector(".flight-jumps,.flight-shortcuts");
  let frame=0,last=0,speed=0;
  function stop() {
    cancelAnimationFrame(frame);
    frame=0;
  }
  function scroll(now) {
    frame=0;
    const limit=scroller.scrollHeight-scroller.clientHeight;
    if(speed<0 ? scroller.scrollTop<1 : scroller.scrollTop>limit-1)return;
    scroller.scrollTop+=speed*Math.max(0,Math.min(now-last,32));
    last=now;
    frame=requestAnimationFrame(scroll);
  }
  function track({clientY}) {
    const bounds=scroller.getBoundingClientRect();
    const shortcuts=jumps?.getBoundingClientRect();
    const top=Math.max(bounds.top,bar?.getBoundingClientRect().bottom ?? 0,
      shortcuts && shortcuts.top<=bounds.top+1 ? shortcuts.bottom : 0);
    if(shortcuts && clientY>=shortcuts.top && clientY<=shortcuts.bottom && jumps.classList.contains("flight-shortcuts"))return stop();
    const edge=Math.min(96,(bounds.bottom-top)/5);
    const distance=Math.min(clientY-top,bounds.bottom-clientY);
    if(edge<=0 || distance>=edge)return stop();
    const depth=1-Math.max(0,distance)/edge;
    speed=(clientY<top+edge?-1:1)*(.12+.88*depth*depth);
    if(!frame) {
      last=performance.now();
      frame=requestAnimationFrame(scroll);
    }
  }
  return {stop,track,scroller};
}

export function useFlightDrag() {
  const planner=useRef(null),preview=useRef(null);
  const [drag,setDrag]=useState(null),[over,setOver]=useState("");
  const [hint,setHint]=useState("");
  const targets=new Map();
  const finish=()=>{setDrag(null);setOver("");};
  // Resolve the latest eligible destination, including any changes while scrolling.
  const release=useEffectEvent(key=>{targets.get(key)?.();finish();});

  useEffect(()=>{
    if(!drag || drag.touch)return;
    const dialog=planner.current.closest("dialog,.flight-page");
    const {track,stop}=edgeScroll(planner.current);
    function leave(e) {
      if(!dialog.contains(e.relatedTarget))stop();
    }
    dialog.addEventListener("dragenter",track,true);
    dialog.addEventListener("dragover",track,true);
    dialog.addEventListener("dragleave",leave,true);
    window.addEventListener("blur",stop);
    return ()=>{
      stop();
      dialog.removeEventListener("dragenter",track,true);
      dialog.removeEventListener("dragover",track,true);
      dialog.removeEventListener("dragleave",leave,true);
      window.removeEventListener("blur",stop);
    };
  },[drag]);

  useEffect(()=>{
    const board=planner.current;
    let press=null;
    function hit({clientX,clientY}) {
      const target=document.elementFromPoint(clientX,clientY)?.closest("[data-flight-drop]");
      return target?.dataset.flightDrop && board.contains(target) ? target : null;
    }
    function highlight() {
      if(!press?.moving)return;
      const target=hit(press.point);
      setOver(target?.dataset.flightDrop || "");
      setHint(target?.getAttribute("aria-label") || "");
    }
    function position({clientX,clientY}) {
      const card=preview.current;
      const half=card.offsetWidth/2+8;
      const x=Math.max(half,Math.min(innerWidth-half,clientX));
      const above=clientY>=110;
      const y=clientY+(above ? -28 : 42);
      card.style.transform="translate3d("+x+"px,"+y+"px,0) translate(-50%,"+(above?"-100%":"0")+")";
    }
    function reset(key) {
      if(!press)return;
      clearTimeout(press.timer);
      press.row.draggable=true;
      if(press.scroll) {
        press.scroll.stop();
        press.scroll.scroller.removeEventListener("scroll",highlight);
        setHint("");
        release(key);
      }
      press=null;
    }
    const cancel=()=>reset();
    function start(e) {
      if(press)cancel();
      if(e.touches.length!==1)return;
      const row=e.target.closest("[data-cadet-drag]");
      if(!row || !board.contains(row))return;
      const point=e.touches[0];
      const scroller=board.closest(".semester-import"),initialTop=scroller.scrollTop;
      // Suppress the browser's own long-press drag without consuming the swipe.
      row.draggable=false;
      press={row,point,timer:setTimeout(()=>{
        if(!row.isConnected || Math.abs(scroller.scrollTop-initialTop)>tolerance)return cancel();
        press.scroll=edgeScroll(board);
        press.scroll.scroller.addEventListener("scroll",highlight);
        position(point);
        setDrag({id:row.dataset.cadetDrag,touch:true});
      },holdMs)};
    }
    function move(e) {
      if(!press)return;
      if(e.touches.length!==1 || !e.cancelable)return cancel();
      const point=e.touches[0];
      const moved=Math.hypot(point.clientX-press.point.clientX,point.clientY-press.point.clientY)>tolerance;
      if(!press.scroll) {
        if(moved)cancel();
        return;
      }
      e.preventDefault();
      if(!press.moving && !moved)return;
      press.moving=true;
      press.point=point;
      position(point);
      press.scroll.track(point);
      highlight();
    }
    function end(e) {
      if(!press?.scroll)return cancel();
      if(e.cancelable)e.preventDefault();
      reset(press.moving ? hit(e.changedTouches[0])?.dataset.flightDrop : "");
    }
    function menu(e) {
      if(press)e.preventDefault();
    }
    const controller=new AbortController();
    const {signal}=controller;
    // React's delegated touchmove listener is passive. Only claim movement
    // for a completed hold, leaving scrolling and taps native until then.
    document.addEventListener("touchstart",start,{signal,capture:true,passive:true});
    board.addEventListener("touchmove",move,{signal,passive:false});
    board.addEventListener("touchend",end,{signal,passive:false});
    board.addEventListener("touchcancel",cancel,{signal});
    board.addEventListener("contextmenu",menu,{signal});
    window.addEventListener("blur",cancel,{signal});
    document.addEventListener("visibilitychange",cancel,{signal});
    return ()=>{controller.abort();cancel();};
  },[]);

  function source(id) {
    return {
      draggable:true,"data-cadet-drag":id,"data-lifted":drag?.touch && drag.id===id || undefined,
      onDragStart:e=>{
        e.dataTransfer.setData(dragType,id);
        e.dataTransfer.effectAllowed="move";
        setDrag({id});
      },
      onDragEnd:finish,
    };
  }
  function destination(key,apply) {
    // Empty targets shield occupied and restricted seats from their parent Flight.
    if(apply)targets.set(key,apply);
    const hover=e=>{
      e.stopPropagation();
      if(apply){e.preventDefault();e.dataTransfer.dropEffect="move";setOver(key);}
      else setOver("");
    };
    return {
      "data-flight-drop":apply ? key : "",
      "data-target":!!apply && over===key || undefined,
      onDragEnter:hover,onDragOver:hover,
      onDragLeave:e=>{if(!e.currentTarget.contains(e.relatedTarget))setOver(t=>t===key?"":t);},
      onDrop:e=>{
        e.preventDefault();e.stopPropagation();finish();
        if(apply && e.dataTransfer.getData(dragType)===drag?.id)apply();
      },
    };
  }
  return {planner,preview,source,destination,id:drag?.id,touch:drag?.touch,hint};
}
