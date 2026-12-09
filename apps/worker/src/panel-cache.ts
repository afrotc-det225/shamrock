// Only signed, read-only panel routes enter this cache. A fresh primary bookmark
// detects even changes made outside the application (including access revocation).
import {attendanceDelta,type PanelContext} from './panel-delta.js';
import type {PanelRevision} from '../../../packages/domain/src/panel-read.js';
import {HttpError} from './http-error.js';

// Exact-version entries remain unreachable after the primary advances. Keeping them
// through a training afternoon avoids rebuilding unchanged data every ten minutes.
const immutableCacheHeaders = {'Cache-Control':'max-age=14400'};
type ReadEnv = { DB: D1Database; ENVIRONMENT: string; GENERATION: string; BRIDGE_KEY_ID: string; WING_MATRICES?: KVNamespace };
async function primaryVersion(db: D1Database) {
  const session = db.withSession('first-primary');
  const {meta} = await session.prepare('SELECT 1').run();
  return {bookmark:session.getBookmark(),rowsRead:meta.rows_read};
}

async function cacheAddress(origin:string, path:string, parts:unknown[]) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(parts)));
  const hex=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
  return new URL(path+hex,origin).href;
}

export async function cachedPanelRead(env: ReadEnv, url: URL, body: string, load: (bookmark?: string) => Promise<Response>): Promise<Response> {
  if (!['staging','production'].includes(env.ENVIRONMENT) || typeof caches === 'undefined' || !env.DB.withSession) return load();
  const {bookmark:version,rowsRead} = await primaryVersion(env.DB);
  if (!version) return load();
  const input=env.WING_MATRICES || url.pathname==='/v1/admin/panel/browse' ? JSON.parse(body) : {};
  const parts=[env.ENVIRONMENT,env.GENERATION,env.BRIDGE_KEY_ID,url.pathname,body,version];
  if (url.pathname==='/v1/admin/panel/access') parts.push('wing-administrator-tools-v1');
  if (url.pathname==='/v1/admin/panel/browse' && input.profile==='overview') parts.push('roster-counts-v1');
  if (url.pathname==='/v1/admin/panel/browse' && input.profile==='leadership') parts.push('directory-contact-v2');
  if (url.pathname==='/v1/admin/panel/browse' && input.profile==='cadets') parts.push('directory-photos-v1');
  if (url.pathname==='/v1/admin/panel/browse' && input.profile==='excusals') parts.push('excusal-decision-access-v1');
  const address = await cacheAddress(url.origin,'/_private/read/',parts);
  let edge: Cache;
  try {
    edge = await caches.open('shamrock-signed-panel-v2');
    const hit = await edge.match(address);
    if (hit) return new Response(hit.body,{headers:{'X-Shamrock-D1-Rows-Read':String(rowsRead),'Content-Type':'application/json; charset=utf-8',
      'Cache-Control':'no-store','Server-Timing':'panel;desc="edge"'}});
  } catch { return load(); }
  // Keep exact signed request results through edge eviction. A newer primary
  // bookmark makes older bytes unreachable even after an out-of-band revocation.
  // Attendance and Semester already have a shared projection and correction path.
  const persist=env.WING_MATRICES && !input.entryAuditId && (
    url.pathname==='/v1/admin/panel/access' || url.pathname==='/v1/admin/history/list' || (url.pathname==='/v1/admin/snapshot/page' && input.section!=='legacyBaselines') ||
    url.pathname==='/v1/admin/panel/browse' && !['attendance','semester','cadet-details','directory-editor','event-editor','leadership','view-as-people'].includes(input.profile));
  const key=persist ? 'signed-read-v2/'+(await cacheAddress(url.origin,'/',parts)).split('/').pop() : null;
  let saved:string|null=null;
  if (key) {
    try { saved=await env.WING_MATRICES!.get(key); } catch { /* Rebuild from D1. */ }
  }
  const response = saved===null ? await load(version) : new Response(saved,{headers:{
    'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Server-Timing':'panel;desc="stored"'
  }});
  if (!response.ok) return response;
  if ((await primaryVersion(env.DB)).bookmark !== version) {
    throw new HttpError(409,'SNAPSHOT_CHANGED','Reload the current records.');
  }
  if (key && saved===null) {
    try { await env.WING_MATRICES!.put(key,await response.clone().text(),{expirationTtl:86400}); }
    catch { /* A storage limit or outage leaves the database response usable. */ }
  }
  // Keep private records inside the named Worker cache; never cache the HTTP response publicly.
  try {
    await edge.put(address,new Response(response.clone().body,{headers:immutableCacheHeaders}));
  } catch { /* Eviction and cache outages leave the fenced database response usable. */ }
  if (!response.headers.has('Server-Timing')) response.headers.set('Server-Timing','panel;desc="database"');
  return response;
}

type Tables = Record<string,string|number|null>;
type WingContext = {profile:'attendance'|'semester'|'leadership'|'view-as-people'; termId:string; principalId:string; revision:PanelRevision; authority:PanelContext};
export type WingTableCache = (context:WingContext, load: () => Promise<Tables>) => Promise<Tables>;

// Only the Wing query invokes this, after resolving the real principal. Preview
// and Flight queries use actor-specific entries. The shared value contains only
// tables; scope, access and revision always come from the caller's own fence.
export function wingAttendanceCache(env: ReadEnv, url: URL, bookmark: string, onHit: (source:string) => void): WingTableCache {
  return async (context,load) => {
    if (context.profile==='leadership' || context.profile==='view-as-people') {
      // Catalogs are identical for verified full-Wing callers. Share only the
      // table payload. The enclosing signed read checks the bookmark again.
      const key=await cacheAddress(url.origin,'/_private/wing-catalog-v1/',[
        env.ENVIRONMENT,env.GENERATION,env.BRIDGE_KEY_ID,bookmark,context.termId,context.profile==='leadership' ? 'leadership-directory-contact-v2' : context.profile]);
      let edge:Cache|undefined;
      try {
        edge=await caches.open('shamrock-wing-catalog-v1');
        const hit=await edge.match(key);
        if(hit){const tables=await hit.json<Tables>();onHit('wing-edge');return tables;}
      } catch { /* KV also covers edge eviction. */ }
      const storageKey='wing-catalog-v1/'+new URL(key).pathname.split('/').pop();
      let tables:Tables|null=null;
      try {tables=await env.WING_MATRICES?.get<Tables>(storageKey,'json') ?? null;} catch { /* Rebuild on outage. */ }
      if(tables) onHit('wing-stored');
      else {
        tables=await load();
        if((await primaryVersion(env.DB)).bookmark!==bookmark) throw new HttpError(409,'SNAPSHOT_CHANGED','Reload the current records.');
        try {await env.WING_MATRICES?.put(storageKey,JSON.stringify(tables),{expirationTtl:86400});} catch { /* Edge remains usable. */ }
      }
      try {await edge?.put(key,new Response(JSON.stringify(tables),{headers:immutableCacheHeaders}));} catch { /* Cache unavailable. */ }
      return tables;
    }
    const attendance=context.profile==='attendance';
    const cacheProfile = attendance ? context.profile : 'semester-v2';
    const address = await cacheAddress(url.origin,'/_private/wing-'+cacheProfile+'/',
      [env.ENVIRONMENT,env.GENERATION,env.BRIDGE_KEY_ID,bookmark]);
    let edge: Cache, hit: Response | undefined;
    try {
      edge = await caches.open('shamrock-wing-attendance-v1');
      hit = await edge.match(address);
    } catch { return load(); }
    if (hit) {
      const tables = await hit.json<Tables>();
      if ((await primaryVersion(env.DB)).bookmark !== bookmark)
        throw new HttpError(409,'SNAPSHOT_CHANGED','Reload the current attendance matrix.');
      onHit('wing-edge');
      return tables;
    }
    // Keep the last full base for ten minutes. Reuse it across a small sequence
    // of committed corrections; other audit operations require a fresh matrix.
    const slot = new URL('/_private/wing-base/'+encodeURIComponent(env.BRIDGE_KEY_ID)+'/'+env.GENERATION+'/'+cacheProfile,url.origin).href;
    type Base = {termId:string; operations:number; administration:number; tables:Tables};
    type Stored = Base & {bookmark:string; createdAt:number};
    const storageKey = [attendance?'wing-matrix-v1':'wing-semester-v2',env.ENVIRONMENT,env.GENERATION,env.BRIDGE_KEY_ID,context.termId].map(encodeURIComponent).join('/');
    let base:Base|undefined;
    try { base=await (await edge.match(slot))?.json<Base>(); } catch { /* Rebuild if unavailable. */ }
    let tables:Tables|undefined;
    let stored:Stored|null=null;
    if (env.WING_MATRICES) {
      try { stored=await env.WING_MATRICES.get<Stored>(storageKey,'json'); } catch { /* D1 remains authoritative. */ }
      const expectedTables=attendance ? ['flights','terms','people','events','squadrons','eligible','baselines','observations','corrections','requests'] : ['flights','terms','people','events','squadrons'];
      if (stored?.termId===context.termId && stored.administration===context.revision.administration &&
          stored.tables && expectedTables
            .every(name=>typeof stored?.tables[name]==='string')) {
        if (stored.bookmark===bookmark && stored.operations===context.revision.operations) {
          tables=stored.tables;
          onHit('wing-stored');
        } else if (attendance && !base && Date.now()-stored.createdAt>=0 && Date.now()-stored.createdAt<600000) {
          base=stored;
        }
      }
    }
    if (attendance && !tables && base && base.termId===context.termId && base.administration===context.revision.administration &&
        base.operations<context.revision.operations && context.revision.operations-base.operations<=64) {
      const delta=await attendanceDelta(env,{environment:env.ENVIRONMENT,generation:Number(env.GENERATION),
        principalId:context.principalId,termId:context.termId,access:context.revision.access,
        from:base.operations,administration:base.administration},context.authority);
      if (delta.available && delta.revision?.operations===context.revision.operations && delta.rows) {
        const corrections=JSON.parse(String(base.tables.corrections)).concat(delta.rows);
        const patched={...base.tables,corrections:JSON.stringify(corrections)};
        if (corrections.length<=10000 && Object.values(patched).reduce<number>((n,t)=>n+String(t).length,0)<=900000) {
          tables=patched;
          onHit('wing-delta');
        }
      }
    }
    const rebuilt=!tables;
    tables ??= await load();
    if ((await primaryVersion(env.DB)).bookmark !== bookmark)
      throw new HttpError(409,'SNAPSHOT_CHANGED','Reload the current attendance matrix.');
    if (env.WING_MATRICES && tables!==stored?.tables) {
      const snapshot:Stored={termId:context.termId,operations:context.revision.operations,
        administration:context.revision.administration,bookmark,createdAt:Date.now(),tables};
      try { await env.WING_MATRICES.put(storageKey,JSON.stringify(snapshot),{expirationTtl:7*86400}); }
      catch { /* A delayed or rejected write only affects the next cold load. */ }
    }
    try {
      if (attendance && (rebuilt || tables===stored?.tables)) await edge.put(slot,new Response(JSON.stringify({termId:context.termId,
          operations:context.revision.operations,administration:context.revision.administration,tables}),
          {headers:{'Cache-Control':'max-age=600'}}));
      await edge.put(address,new Response(JSON.stringify(tables),{headers:immutableCacheHeaders}));
    } catch { /* A full or unavailable cache still permits this authorized read. */ }
    return tables;
  };
}
