import {preparePhoto} from "./feedback-photo";

// Only opaque scopes, revisions, timestamps and random photo IDs are indexed.
// The account's LLAB key comes from an authorized feedback read and stays in memory.
const lifetime=30*24*60*60*1000;
const encode=value=>new TextEncoder().encode(value);
const stores=["drafts","photos"];
const scopeChanged=()=>Object.assign(Error("Another tab changed this draft."),{conflict:true});
let connection;

function open() {
  if (!connection) connection=new Promise((resolve,reject)=>{
    const request=indexedDB.open("shamrock-feedback",1);
    request.onupgradeneeded=()=>{
      const db=request.result;
      db.createObjectStore("drafts",{keyPath:"scope"}).createIndex("time","time");
      db.createObjectStore("photos");
    };
    request.onsuccess=()=>{
      const db=request.result;
      db.onclose=()=>{connection=null;};
      db.onversionchange=()=>{db.close();connection=null;};
      resolve(db);
    };
    request.onerror=()=>reject(request.error);
  }).catch(error=>{connection=null;throw error;});
  return connection;
}

function done(tx) {
  return new Promise((resolve,reject)=>{
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error || Error("Draft transaction interrupted."));
  });
}

export async function savedLabs(labs) {
  const db=await open();
  const tx=db.transaction(stores,"readwrite");
  const drafts=tx.objectStore("drafts"),photos=tx.objectStore("photos");
  const times=new Map(),cutoff=Date.now()-lifetime;
  const cursor=drafts.index("time").openCursor(IDBKeyRange.upperBound(cutoff));
  cursor.onsuccess=()=>{
    const row=cursor.result;
    if (!row) return;
    for (const id of row.value.files) photos.delete([row.value.scope,id]);
    row.delete();
    row.continue();
  };
  for (const lab of labs) {
    if (!lab.draft) continue;
    const read=drafts.get(lab.draft.scope);
    read.onsuccess=()=>{
      if (read.result?.time>cutoff) times.set(lab.eventId,read.result.time);
    };
  }
  await done(tx);
  return times;
}

async function cipher({scope,key}) {
  const secret=await crypto.subtle.importKey("raw",Uint8Array.from(atob(key),c=>c.charCodeAt(0)),
    "AES-GCM",false,["encrypt","decrypt"]);
  const params=(id,iv)=>({name:"AES-GCM",iv,additionalData:encode(scope+":"+id)});
  return {
    async seal(id,bytes) {
      const iv=crypto.getRandomValues(new Uint8Array(12));
      return {iv,data:await crypto.subtle.encrypt(params(id,iv),secret,bytes)};
    },
    unseal:(id,{iv,data})=>crypto.subtle.decrypt(params(id,iv),secret,data),
  };
}

function pack(drafts,sheets) {
  return encode(JSON.stringify({
    drafts:[...drafts.values()],
    sheets:sheets.map(({file,preview,...sheet})=>({...sheet,
      file:file && {name:file.name,type:file.type,lastModified:file.lastModified},
    })),
  }));
}

async function unpack(bytes,images,lab,board) {
  const saved=JSON.parse(new TextDecoder().decode(bytes));
  for (const sheet of saved.sheets) {
    if (sheet.file) {
      const {name,type,lastModified}=sheet.file;
      sheet.file=new File([await images(sheet.key)],name,{type,lastModified});
      try {sheet.preview=(await preparePhoto(sheet.file)).preview;}
      catch {sheet.warning="Preview unavailable. Check the original sheet.";}
    }
  }
  return restoreFeedback(saved.drafts,saved.sheets,lab,board.people);
}

// The live and demo editors must reconcile the same TO and roster changes.
export function restoreFeedback(rows,photos,lab,people) {
  const current=new Set(people.map(p=>p.personId));
  let changed=false;
  function restore(row,group=false) {
    const objectives=row.objectives.filter(code=>lab.codes.includes(code));
    const personId=group || current.has(row.personId) ? row.personId : "";
    if (row.personId!==personId || row.objectives.length!==objectives.length) changed=true;
    return {...row,objectives,personId};
  }
  const drafts=new Map(rows.map(row=>[row.personId,restore(row,true)]));
  const sheets=photos.map(sheet=>({...sheet,rows:sheet.rows.map(row=>restore(row)),
    ...(sheet.loading ? {loading:false,warning:"Scan interrupted."} : {})}));
  return {drafts,sheets,changed};
}

// Return a writer tied to exactly the revision this editor loaded. Metadata and
// new originals commit together. Typing never re-encodes or copies saved photos.
export async function openDraft(lab,board) {
  if (!lab?.draft) return {};
  const {scope}=lab.draft;
  const db=await open(), {seal,unseal}=await cipher(lab.draft);
  const read=db.transaction(stores);
  const meta=read.objectStore("drafts").get(scope),photos=new Map();
  meta.onsuccess=()=>{
    for (const id of meta.result?.files || []) photos.set(id,read.objectStore("photos").get([scope,id]));
  };
  await done(read);
  let current=meta.result;
  const initial=current ? await unpack(await unseal(current.revision,current.payload),
    id=>unseal("file:"+id,photos.get(id).result),lab,board) : {};

  async function commit(snapshot) {
    const added=new Map(),files=[];
    let next;
    if (snapshot) {
      const {drafts,sheets}=snapshot;
      for (const {key,file} of sheets) {
        if (!file) continue;
        files.push(key);
        if (!current?.files.includes(key)) added.set(key,await seal("file:"+key,await file.arrayBuffer()));
      }
      const revision=crypto.randomUUID();
      next={scope,revision,time:Date.now(),files,payload:await seal(revision,pack(drafts,sheets))};
    }
    const tx=(await open()).transaction(stores,"readwrite",{durability:"strict"});
    const drafts=tx.objectStore("drafts"),images=tx.objectStore("photos");
    const check=drafts.get(scope);
    let conflict=false;
    check.onsuccess=()=>{
      if (check.result?.revision!==current?.revision) {conflict=true;return;}
      for (const id of current?.files || []) if (!files.includes(id)) images.delete([scope,id]);
      for (const [id,data] of added) images.put(data,[scope,id]);
      if (next) drafts.put(next);
      else drafts.delete(scope);
    };
    await done(tx);
    if (conflict) throw scopeChanged();
    current=next;
  }

  let queue=Promise.resolve(),latest;
  const storage={
    get revision() {return current?.revision;},
    async check() {
      const tx=(await open()).transaction("drafts");
      const item=tx.objectStore("drafts").get(scope);
      await done(tx);
      if (item.result?.revision!==current?.revision) throw scopeChanged();
    },
    write(snapshot) {
      // Coalesce pending edits while a large photo is being saved.
      const task=latest={snapshot};
      const result=queue.then(()=>latest===task ? commit(task.snapshot) : undefined);
      queue=result.catch(()=>{});
      return result;
    },
  };
  return {...initial,storage};
}
