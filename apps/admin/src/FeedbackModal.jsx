import React, {useEffect, useRef, useState} from "react";
import {createPortal} from "react-dom";
import {Maximize, Minus, Plus, X} from "lucide-react";
import "./FeedbackModal.css";

export function FeedbackModal({title,kind,close,children,tools}) {
  const ref=useRef(null);
  useEffect(()=>{
    const dialog=ref.current,previous=document.activeElement;
    dialog.showModal();
    dialog.querySelector('input[type="search"]')?.focus();
    return ()=>{
      dialog.close();
      if (previous?.isConnected) previous.focus({preventScroll:true});
    };
  },[]);
  return createPortal(<dialog className={"fb-modal "+kind} ref={ref} aria-label={title}
    onCancel={e=>{e.preventDefault();close();}} onClick={e=>{
      if (e.target!==ref.current) return;
      const rect=e.target.getBoundingClientRect();
      if (e.clientX<rect.left || e.clientX>rect.right || e.clientY<rect.top || e.clientY>rect.bottom) close();
    }}>
    <header><h2>{title}</h2>{tools}<button type="button" aria-label="Close" onClick={close}><X size={21}/></button></header>
    {children}
  </dialog>,document.body);
}

export function PhotoViewer({src,title,close}) {
  const area=useRef(),drag=useRef();
  const [level,setLevel]=useState(1);
  const [size,setSize]=useState(null);
  useEffect(()=>{
    const el=area.current,photo=el.querySelector("img");
    function measure() {
      if (!photo.naturalWidth) return;
      const scale=Math.min(el.clientWidth/photo.naturalWidth,el.clientHeight/photo.naturalHeight);
      setSize({width:photo.naturalWidth*scale,height:photo.naturalHeight*scale});
    }
    const observer=new ResizeObserver(measure);
    observer.observe(el);
    photo.addEventListener("load",measure);
    measure();
    return ()=>{observer.disconnect();photo.removeEventListener("load",measure);};
  },[]);
  function zoom(value,x,y) {
    const el=area.current,img=el.querySelector("img");
    const anchorX=x ?? el.clientWidth/2,anchorY=y ?? el.clientHeight/2;
    const u=(el.scrollLeft+anchorX-img.offsetLeft)/img.clientWidth;
    const v=(el.scrollTop+anchorY-img.offsetTop)/img.clientHeight;
    setLevel(value);
    requestAnimationFrame(()=>{
      el.scrollLeft=u*img.clientWidth+img.offsetLeft-anchorX;
      el.scrollTop=v*img.clientHeight+img.offsetTop-anchorY;
    });
  }
  const controls=<div className="fb-scale">
    <button aria-label="Zoom out" disabled={level===1} onClick={()=>zoom(level-.5)}><Minus size={18}/></button>
    <output>{level*100}%</output>
    <button aria-label="Zoom in" disabled={level===4} onClick={()=>zoom(level+.5)}><Plus size={18}/></button>
    <button aria-label="Fit photo" title="Fit photo" onClick={()=>zoom(1)}><Maximize size={17}/></button>
  </div>;
  return <FeedbackModal title={title} kind="fb-viewer" close={close} tools={controls}>
    <div className="fb-photo-area" ref={area} data-zoomed={level>1} tabIndex={0}
      onPointerDown={e=>{
        if (e.pointerType!=="mouse" || e.button!==0) return;
        const el=e.currentTarget;
        el.setPointerCapture(e.pointerId);
        drag.current={x:e.clientX,y:e.clientY,left:el.scrollLeft,top:el.scrollTop};
      }}
      onPointerMove={e=>{
        const start=drag.current;
        if (!start || level===1) return;
        e.currentTarget.scrollTo(start.left+start.x-e.clientX,start.top+start.y-e.clientY);
      }}
      onPointerCancel={()=>{drag.current=null;}}
      onPointerUp={e=>{
        const start=drag.current;
        drag.current=null;
        if (!start || Math.hypot(start.x-e.clientX,start.y-e.clientY)>4) return;
        const rect=e.currentTarget.getBoundingClientRect();
        zoom(level===1 ? 2 : 1,e.clientX-rect.left,e.clientY-rect.top);
      }}>
      <img src={src} draggable={false} alt="Original evaluation sheet"
        width={size && Math.floor(size.width*level)} height={size && Math.floor(size.height*level)}/>
    </div>
  </FeedbackModal>;
}
