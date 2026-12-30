import React, { useLayoutEffect, useRef, useState } from "react";

import { createPortal } from "react-dom";
import { ExternalLink, Image as PhotoIcon, X } from "lucide-react";
import { drivePhoto } from "../drive-photo.mjs";

function directoryPhotoSource(value, size, personId, portrait, member) {
  if (!value) return null;
  let url;
  try { url = new URL(value); } catch { return null; }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  const link = { href: url.href };
  if (url.hostname.endsWith(".googleusercontent.com")) return { ...link, src: url.href };
  const drive = drivePhoto(value);
  if (!drive) return link;
  const parameters = new URLSearchParams({ id: drive.file, sz: "w" + size });
  const preview = new URL("/file/d/" + drive.file + "/preview", url.origin);
  if (drive.resourceKey) {
    parameters.set("resourcekey", drive.resourceKey);
    preview.searchParams.set("resourcekey", drive.resourceKey);
  }
  const direct = "https://drive.google.com/thumbnail?" + parameters;
  const query = new URLSearchParams({file:drive.file});
  if (member) query.set("scope","member");
  if (personId) query.set("person", personId);
  return { ...link, preview:preview.href, src:portrait || (portrait===null || personId === undefined ? direct : "/api/directory/photo?" + query), direct };
}

export function useDirectoryPhoto(value, size, personId, portrait, member) {
  const source = directoryPhotoSource(value, size, personId, portrait, member);
  const [directOnly, setDirectOnly] = useState("");
  const [failed, setFailed] = useState("");
  const src = source?.src === directOnly ? source?.direct : source?.src;
  const onError = () => {
    if (source.direct && src !== source.direct) setDirectOnly(source.src);
    else setFailed(src);
  };
  return { source, src:src === failed ? null : src, onError };
}

function PhotoPreview({source, src, onError, name, opener, onClose}) {
  const ref=useRef(null);
  const backdropPress=useRef(false);
  const outside = event => {
    if (event.target !== event.currentTarget) return false;
    const box=event.currentTarget.getBoundingClientRect();
    return event.clientX < box.left || event.clientX >= box.right || event.clientY < box.top || event.clientY >= box.bottom;
  };
  const previewSrc = src && src === source.direct ? new URL(src) : null;
  previewSrc?.searchParams.set("sz","w960");
  useLayoutEffect(()=>{
    const dialog=ref.current;
    const trigger=opener.current;
    dialog.showModal();
    return ()=>{dialog.close(); if (trigger?.isConnected) trigger.focus({preventScroll:true});};
  },[opener]);
  return createPortal(<dialog ref={ref} className="portrait-preview" aria-label={"Photo of "+name}
    onPointerDown={e=>{backdropPress.current=outside(e);}}
    onClick={e=>{if(backdropPress.current && outside(e)) onClose(); backdropPress.current=false;}}
    onCancel={e=>{e.preventDefault();onClose();}}>
    <header><strong>{name}</strong><a className="photo-original" href={source.href} target="_blank" rel="noreferrer" aria-label="Open original photo" title="Open original photo"><ExternalLink size={16}/></a><button type="button" aria-label="Close preview" onClick={onClose}><X size={18}/></button></header>
    {src ? <img src={previewSrc?.href || src} alt={name} referrerPolicy="no-referrer" onError={onError}
      onLoad={({currentTarget:image})=>image.parentElement.style.setProperty("--portrait-ratio",String(image.naturalWidth/image.naturalHeight))}/> :
      source.preview ? <iframe title="Directory photo preview" src={source.preview} referrerPolicy="no-referrer"/> :
      <p>Preview unavailable.</p>}
  </dialog>,document.body);
}

export function DirectoryPhoto({ value, person, avatar = false, member = false, portrait = false, personId = person?.personId }) {
  const {source,src,onError}=useDirectoryPhoto(value, avatar ? 96 : 320, personId, portrait ? person?.portrait : undefined, member);
  const opener=useRef(null);
  const [opened,setOpened]=useState(null);
  const name=[person?.firstName, person?.lastName].filter(Boolean).join(" ") || "Directory portrait";
  const initials=[person?.firstName,person?.lastName].map(n=>n?.trim()[0]).join("") || "–";
  const content=src ? <img src={src} loading="lazy" decoding="async" referrerPolicy="no-referrer" alt="" onError={onError}/> : <span aria-label="Profile initials">{initials}</span>;
  const appearance=portrait ? "profile-portrait" : avatar ? "initials directory-avatar" : "directory-photo";
  if(!source)return avatar || portrait ? <span className={appearance}>{content}</span> : null;
  return <>
    <button ref={opener} type="button" className={appearance+" photo-trigger"} aria-label={"Preview photo of "+name} aria-haspopup="dialog" onClick={()=>setOpened(source.href)}>{avatar || portrait ? content : <><PhotoIcon size={16}/>View photo</>}</button>
    {opened===source.href && <PhotoPreview opener={opener} source={source} src={src} name={name} onError={onError} onClose={()=>setOpened(null)}/>}
  </>;
}
