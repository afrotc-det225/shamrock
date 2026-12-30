import {DomainError} from './index.js';

export type Position = { id: string; title: string; code: string; parentId: string; semester?: true };
const invalid = (): never => { throw new DomainError('INVALID_COMMAND', 'Review the duty titles, office symbols and reporting lines.', 'positions'); };
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const clean = (v: unknown, limit: number): v is string =>
    typeof v === 'string' && v === v.trim() && v.length <= limit && !/[\x00-\x1f\x7f]/.test(v);

export function parseWingPositions(value: unknown): Position[] {
    if (!Array.isArray(value) || value.length > 160) return invalid();
    const jobs = new Map<string, Position>(), titles = new Set<string>();
    for (const position of value) {
        const { id: key, title, code, parentId } = position ?? {};
        if (!id(key) || jobs.has(key) || !clean(title, 120) || !clean(code, 64) ||
            !(parentId === '' || id(parentId)) || (key.startsWith('job:') ? !title || !parentId : title !== '' || parentId !== ''))
            return invalid();
        if (key.startsWith('job:')) {
            const normalized = title.toLowerCase().replaceAll('&', ' and ').replace(/[^a-z0-9]+/g, ' ').trim();
            if (!normalized || title.includes(';') || titles.has(normalized)) return invalid();
            titles.add(normalized);
        }
        if (position.semester !== undefined && (position.semester !== true || key !== 'wing')) return invalid();
        jobs.set(key, {id: key, title, code, parentId, ...(position.semester ? {semester:true as const} : {})});
    }
    for (const start of jobs.values()) {
        const seen = new Set<string>();
        let cursor = start;
        while (cursor.parentId.startsWith('job:')) {
            if (seen.has(cursor.id)) return invalid();
            seen.add(cursor.id);
            const parent = jobs.get(cursor.parentId);
            if (!parent) return invalid();
            cursor = parent;
        }
    }
    const positions = [...jobs.values()];
    if (new TextEncoder().encode(JSON.stringify(positions)).length > 44000) return invalid();
    return positions;
}
