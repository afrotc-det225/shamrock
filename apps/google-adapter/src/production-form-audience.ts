import { AdapterError } from './index.js';

/** The original Forms have one published link-reader grant. Editors and owner are pinned separately. */
export function assertProductionFormAudience(formId: string, owner: string, editors: string[], read: (url:string)=>any): void {
  const invalid = (): never => { throw new AdapterError('forms_audience','The original Form sharing changed.'); };
  const expected = new Map([[owner,'owner'],...editors.map(email=>[email,'writer'] as [string,string])]);
  if (expected.size!==editors.length+1) invalid();
  const ids=new Set<string>(), tokens=new Set<string>();
  let pageToken='', linkReaders=0;
  do {
    const fields='nextPageToken,permissions(id,type,role,emailAddress,view,deleted,allowFileDiscovery)';
    const base='https://www.googleapis.com/drive/v3/files/'+encodeURIComponent(formId)+'/permissions';
    const page=read(base+'?includePermissionsForView=published&pageSize=100&fields='+encodeURIComponent(fields)+
      (pageToken?'&pageToken='+encodeURIComponent(pageToken):''));
    if (!Array.isArray(page?.permissions) || tokens.size>20) invalid();
    for (const p of page.permissions) {
      if (!p?.id || p.deleted || ids.has(p.id)) invalid();
      ids.add(p.id);
      if (p.view==='published' && p.type==='anyone' && p.role==='reader' && !p.allowFileDiscovery) linkReaders++;
      else if (!p.view && p.type==='user' && expected.get(p.emailAddress)===p.role && expected.has(p.emailAddress))
        expected.delete(p.emailAddress);
      else invalid();
    }
    pageToken=page.nextPageToken ?? '';
    if (typeof pageToken!=='string' || tokens.has(pageToken)) invalid();
    tokens.add(pageToken);
  } while (pageToken);
  if (expected.size || linkReaders!==1) invalid();
}
