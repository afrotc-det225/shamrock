import { AdapterError } from './index.js';

export interface OriginalWorkbookPin {
  id: string;
  title: string;
  driveId: string | null;
  ownerId: string | null;
  sharingSha256: string;
}

function invalid(): never {
  throw new AdapterError('original_workbook', 'The original workbook identity or reviewed sharing changed.');
}

interface Grant {
  id: string; type: string; role: string; deleted?: boolean; view?: string;
  permissionDetails?: { permissionType: string; role: string; inherited: boolean; inheritedFrom?: string }[];
}

/** Permission IDs survive address changes. Preserve inheritance and direct grants independently. */
export function originalWorkbookSharing(grants: Grant[]): string {
  if (!Array.isArray(grants) || !grants.length || new Set(grants.map(p => p.id)).size !== grants.length) invalid();
  return JSON.stringify(grants.map(p => {
    if (!p.id || p.type !== 'user' || p.deleted || p.view || !['reader','commenter','writer','fileOrganizer','organizer','owner'].includes(p.role)
      || !Array.isArray(p.permissionDetails) || !p.permissionDetails.length) invalid();
    const details = p.permissionDetails.map(d => {
      if (!d.permissionType || !d.role || typeof d.inherited !== 'boolean') invalid();
      return JSON.stringify([d.permissionType, d.role, d.inherited, d.inheritedFrom ?? null]);
    }).sort();
    return JSON.stringify([p.id, p.role, details]);
  }).sort());
}

export function inspectOriginalWorkbook(pin: OriginalWorkbookPin, read: (url: string) => Record<string, any>, sha256: (text: string) => string) {
  if (!pin.id || !pin.title || (!!pin.driveId === !!pin.ownerId) || !/^[a-f0-9]{64}$/.test(pin.sharingSha256)) invalid();
  const url = 'https://www.googleapis.com/drive/v3/files/' + encodeURIComponent(pin.id);
  const file = read(url + '?supportsAllDrives=true&fields=id,name,mimeType,trashed,driveId,owners(permissionId),capabilities(canModifyContent)');
  if (file.id !== pin.id || file.name !== pin.title || file.trashed !== false || file.mimeType !== 'application/vnd.google-apps.spreadsheet'
    || file.capabilities?.canModifyContent !== true || (file.driveId ?? null) !== pin.driveId) invalid();
  const owners = file.owners ?? [];
  if (pin.driveId ? owners.length !== 0 : owners.length !== 1 || owners[0].permissionId !== pin.ownerId) invalid();
  const grants: Grant[] = [];
  const tokens = new Set<string>();
  let token = '';
  do {
    const page = read(url + '/permissions?supportsAllDrives=true&includePermissionsForView=published&pageSize=100'
      + '&fields=nextPageToken,permissions(id,type,role,view,deleted,permissionDetails)'
      + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    if (!Array.isArray(page.permissions) || page.permissions.length > 100 || tokens.size >= 50) invalid();
    grants.push(...page.permissions);
    token = page.nextPageToken ?? '';
    if (typeof token !== 'string' || tokens.has(token)) invalid();
    tokens.add(token);
  } while (token);
  if (sha256(originalWorkbookSharing(grants)) !== pin.sharingSha256) invalid();
  return file;
}
