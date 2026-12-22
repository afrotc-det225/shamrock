import { HttpError } from './http-error.js';
import { wingPanelReadSql } from './panel-read.js';
import { effectiveAdminGrants } from './permission-grants.js';

import {parseWingPositions, type Position} from '../../../packages/domain/src/wing-positions.js';
interface Env { DB: D1Database; ENVIRONMENT: string; GENERATION: string }
type Revision = { version: number; termId: string; positions: Position[]; canEdit: boolean; flightPlan?: import('../../../packages/domain/src/transitions.js').TransitionPlan['flightPlan'] };
const id = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,127}$/.test(v);
const invalid = (): never => { throw new HttpError(400, 'INVALID_ORGANIZATION', 'Review the job titles, office symbols and reporting lines.'); };
const conflict = (): never => { throw new HttpError(409, 'ORGANIZATION_CHANGED', 'The organization or semester changed. Reload it before saving.'); };
const actorSql = '(SELECT actor FROM binding)';
const manage = `EXISTS(SELECT 1 FROM ${effectiveAdminGrants} g WHERE g.principal_id=${actorSql}
    AND g.capability='directory.manage' AND g.scope_kind='wing' AND g.scope_key='*')`;
const validBinding = 'EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment=? AND generation=?)';
const currentTerm = '(SELECT term_id FROM terms WHERE is_current=1)';
export const currentFlightPlanSql = `(SELECT json_extract(plan_json,'$.flightPlan') FROM term_transitions
    WHERE target_term_id=${currentTerm} AND state IN ('publishing','complete') LIMIT 1)`;
const maxVersion = 'COALESCE((SELECT MAX(version) FROM wing_organization_revisions WHERE generation=?),0)';

// A semester revision must pass the same edit and version checks as a direct chart edit.
export function organizationGuard(principal: string, generation: number, version: number) {
    return {sql: `EXISTS(WITH binding(actor) AS (VALUES(?)) SELECT 1 WHERE ${wingPanelReadSql(actorSql)}
        AND ${manage} AND ${maxVersion}=?)`, values: [principal, generation, version]};
}

export async function wingOrganization(env: Env, input: unknown, write: boolean): Promise<Revision> {
    const req = input as Record<string, unknown> | null;
    if (!req || !id(req.principalId) || req.environment !== env.ENVIRONMENT ||
        req.generation !== Number(env.GENERATION)) return invalid();
    const generation = req.generation as number;
    if (!write) {
        const row = await env.DB.prepare(`WITH binding(actor) AS (VALUES(?))
            SELECT ${currentTerm} AS termId, ${manage} AS canEdit, r.version, r.positions_json AS positions,
            ${currentFlightPlanSql} AS flightPlan
            FROM (SELECT 1) LEFT JOIN wing_organization_revisions r ON r.generation=? AND r.version=${maxVersion}
            WHERE ${validBinding} AND ${wingPanelReadSql(actorSql)}`)
            .bind(req.principalId, generation, generation, env.ENVIRONMENT, generation)
            .first<{termId:string;canEdit:number;version:number|null;positions:string|null;flightPlan:string|null}>();
        if (!row) throw new HttpError(403, 'NOT_AUTHORIZED', 'Current Wing access is required.');
        if (!row.termId) return conflict();
        return {termId:row.termId, canEdit:!!row.canEdit, version:row.version ?? 0, positions:JSON.parse(row.positions ?? '[]'),
            ...(row.flightPlan ? {flightPlan:JSON.parse(row.flightPlan)} : {})};
    }
    if ('assignments' in req || 'versions' in req) return invalid();
    const authority = await env.DB.prepare(`WITH binding(actor) AS (VALUES(?))
        SELECT (${validBinding} AND ${wingPanelReadSql(actorSql)}) AS allowed, ${manage} AS canEdit`)
        .bind(req.principalId, env.ENVIRONMENT, generation).first<{allowed:number;canEdit:number}>();
    if (!authority?.allowed || !authority.canEdit)
        throw new HttpError(403, 'NOT_AUTHORIZED', 'Current Wing access is required.');
    if (!id(req.termId) || !id(req.requestId) || !Number.isSafeInteger(req.expectedVersion) || Number(req.expectedVersion)<0)
        return invalid();
    let positions: Position[];
    try { positions = parseWingPositions(req.positions); } catch { return invalid(); }
    const packed = JSON.stringify(positions);
    const result = await env.DB.prepare(`WITH binding(actor) AS (VALUES(?))
        INSERT INTO wing_organization_revisions (generation,version,request_id,term_id,actor_id,recorded_at,positions_json)
        SELECT ?,?,?,?,(SELECT actor FROM binding),?,? WHERE ${validBinding}
        AND ${wingPanelReadSql(actorSql)} AND ${manage}
        AND EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND accepting_commands=1)
        AND ${currentTerm}=? AND ${maxVersion}=?
        ON CONFLICT DO NOTHING RETURNING version`)
        .bind(req.principalId, generation, Number(req.expectedVersion)+1, req.requestId, req.termId,
            new Date().toISOString(), packed, env.ENVIRONMENT, generation, req.termId, generation, Number(req.expectedVersion))
        .first<{version:number}>();
    const replay = result ?? await env.DB.prepare(`WITH binding(actor) AS (VALUES(?))
        SELECT version FROM wing_organization_revisions WHERE generation=? AND request_id=? AND term_id=?
        AND actor_id=(SELECT actor FROM binding) AND positions_json=? AND version=? AND ${validBinding}
        AND ${wingPanelReadSql(actorSql)} AND ${manage} AND ${currentTerm}=term_id`)
        .bind(req.principalId, generation, req.requestId, req.termId, packed, Number(req.expectedVersion)+1,
            env.ENVIRONMENT, generation).first<{version:number}>();
    if (!replay) return conflict();
    return {termId:req.termId, canEdit:true, version:replay.version, positions};
}
