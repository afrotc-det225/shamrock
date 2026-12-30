import {PanelError} from "../errors.mjs";

export const resourceKey="resources:v1";
const uuid = value => typeof value==="string" && /^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const fields = (value,keys) => value && typeof value==="object" && !Array.isArray(value) &&
  Object.keys(value).length===keys.length && keys.every(key=>Object.hasOwn(value,key));
const invalid = message => { throw new PanelError("INVALID_RESOURCE",message); };

function resourceCommand(body,actor) {
  if (!fields(body,["id","item","revision","target"]) || !uuid(body.id) ||
      !(body.revision===null || uuid(body.revision)) || !(body.target===null || uuid(body.target)))
    invalid("Reopen Resources and try again.");
  const {id,target,revision,item} = body;
  if (item===null && target) return {id,actor,revision,target,item:null};
  return {id,actor,revision,target,item:resourceItem(item)};
}

function resourceItem(item) {
  if (!fields(item,["note","title","url"]) || !Object.values(item).every(value=>typeof value==="string"))
    invalid("Enter a title and a link or note.");
  const title=item.title.trim(), note=item.note.trim();
  let url=item.url.trim();
  if (!title || title.length>100 || note.length>2000 || (!url && !note) || /[\r\n]/.test(title))
    invalid("Enter a title up to 100 characters and a link or note up to 2,000 characters.");
  if (url) {
    const address=URL.canParse(url) ? new URL(url) : null;
    if (!address || address.protocol!=="https:" || address.username || address.password ||
        address.href.length>2048 || !/^https:\/\/[^/]/i.test(url) || /[\s\\]/.test(url))
      invalid("Use a full https:// link without a username or password.");
    url=address.href;
  }
  return {title,url,note};
}

function full(catalog) {
  return catalog.items.length>100 || new TextEncoder().encode(JSON.stringify(catalog)).length>96000;
}

// The optional, installation-specific starting list contains private Drive URLs.
// Once an administrator saves, even an empty saved list wins over this file.
export function initialResources(value) {
  if (value==null) return {revision:null,items:[]};
  if (!fields(value,["revision","items"]) || !uuid(value.revision) || !Array.isArray(value.items) || full(value))
    invalid("Invalid starting resource list.");
  const ids=new Set();
  const items=value.items.map(({id,...entry})=>{
    const item=resourceItem(entry);
    if (!uuid(id) || ids.has(id) || !/^https:\/\/(drive|docs)\.google\.com\//.test(item.url))
      invalid("Invalid starting resource.");
    ids.add(id);
    return {id,...item};
  });
  return {revision:value.revision,items};
}

// The catalog and private audit receipt commit together in the installation's
// synchronous storage transaction. A retry returns the latest list, never an old one.
export function resourceStore(kv,command,initial) {
  const current=kv.get(resourceKey) ?? initialResources(initial);
  if (!command) return current;
  const {id,revision,target,item}=command;
  const receiptKey=resourceKey+":"+id;
  const receipt=kv.get(receiptKey);
  if (receipt) return JSON.stringify(receipt.command)===JSON.stringify(command)
    ? {...current,receipt:id} : {conflict:true};
  const before=current.items.find(row=>row.id===target);
  if (current.revision!==revision || (target && !before)) return {conflict:true};
  const items=!target ? [{id,...item},...current.items] : item
    ? current.items.map(row=>row.id===target ? {id:target,...item} : row)
    : current.items.filter(row=>row.id!==target);
  const next={revision:id,items};
  if (full(next)) return {full:true};
  kv.put(resourceKey,next);
  kv.put(receiptKey,{at:Date.now(),command,before:before ?? null});
  return {...next,receipt:id};
}

export async function manageResources(backend,store,method,body) {
  const {access}=await backend.panelAuthority();
  if (!access.capabilities.fullSnapshot || access.capabilities.canViewAs!==true || backend.preview)
    throw new PanelError("FORBIDDEN","Full Wing administrator access is required.",403);
  if (method==="GET") return store();
  const command=resourceCommand(body,backend.identity().principalId);
  const result=await store(command);
  if (result.conflict) throw new PanelError("RESOURCES_CHANGED","The list changed. Close the editor and reopen the resource to review the latest version.",409);
  if (result.full) invalid("The list is full. Shorten a note or remove an old resource.");
  if (result.receipt!==command.id) throw new PanelError("RESOURCE_UNCONFIRMED","Save could not be confirmed. Retry the same change.",503);
  return result;
}
