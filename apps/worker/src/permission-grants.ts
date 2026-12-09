import {wingAdministratorGrants} from "../../../packages/domain/src/panel-read.js";

export const explicitWingAdministratorSql = (principal: string) => `(SELECT COUNT(*) FROM admin_grants
 WHERE principal_id=${principal} AND scope_kind='wing' AND scope_key='*'
 AND capability IN (${wingAdministratorGrants.map(value=>"'"+value+"'").join(",")}))=${wingAdministratorGrants.length}`;

/** Existing explicit grants remain independent. Derived grants fail closed if their source drifts. */
const validMember = `EXISTS(SELECT 1 FROM permission_policy_control pc WHERE pc.singleton=1 AND pc.enabled=1)
 AND EXISTS(SELECT 1 FROM role_permission_members rm JOIN principal_accounts a ON a.principal_id=rm.principal_id
   JOIN principals p ON p.principal_id=rm.principal_id AND p.active=1
   WHERE rm.principal_id=g.principal_id AND rm.policy_version=(SELECT version FROM permission_policy_control WHERE singleton=1) AND (
     (rm.source_kind='directory' AND EXISTS(SELECT 1 FROM directory_profiles d
       WHERE d.person_id=rm.source_id AND p.person_id=d.person_id AND d.version=rm.source_version AND lower(d.email)=a.email AND d.role=rm.source_role AND d.flight_id IS rm.source_flight_id AND d.flight_path_status=rm.source_status
       AND d.flight_path_status NOT IN ('Inactive','Commissioned','Dropped')
       AND EXISTS(SELECT 1 FROM memberships m WHERE m.person_id=d.person_id AND m.unit_id=d.flight_id AND m.active=1)
       AND COALESCE((SELECT c.contact_id FROM leadership_contacts c WHERE c.person_id=d.person_id),'')=COALESCE(rm.linked_contact_id,'')
       AND (SELECT c.active FROM leadership_contacts c WHERE c.person_id=d.person_id) IS rm.linked_contact_active
       AND COALESCE((SELECT c.version FROM leadership_contacts c WHERE c.person_id=d.person_id),0)=COALESCE(rm.linked_contact_version,0)))
     OR (rm.source_kind='leadership' AND p.person_id IS NULL AND EXISTS(SELECT 1 FROM leadership_contacts c
       WHERE c.contact_id=rm.source_id AND c.person_id IS NULL AND c.version=rm.source_version AND c.active=1 AND lower(c.email)=a.email AND c.role=rm.source_role))))`;
export const effectiveAccessGrants = `(SELECT principal_id,capability,unit_id,subject_scope FROM access_grants
 UNION SELECT g.principal_id,g.capability,g.unit_id,g.subject_scope FROM role_access_grants g WHERE ${validMember})`;
export const effectiveAdminGrants = `(SELECT principal_id,capability,scope_kind,scope_key FROM admin_grants
 UNION SELECT g.principal_id,g.capability,g.scope_kind,g.scope_key FROM role_admin_grants g WHERE ${validMember})`;

/** Current policy membership, including commanders whose Squadron has no current Flights. */
export const effectivePermissionMembers = `(SELECT g.* FROM role_permission_members g WHERE ${validMember})`;

/** Exactly the fullSnapshot predicate from resolvePanelAccess; broad derived read grants alone do not suffice. */
export const wingPanelReadSql = (principal: string) => `EXISTS(SELECT 1 FROM principals p WHERE p.principal_id=${principal} AND p.active=1 AND (
  EXISTS(SELECT 1 FROM admin_grants g WHERE g.principal_id=p.principal_id AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')
  OR EXISTS(SELECT 1 FROM permission_managers m JOIN ${effectiveAdminGrants} g ON g.principal_id=m.principal_id
    WHERE m.principal_id=p.principal_id AND m.active=1 AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')))`;
export const wingPanelAdministratorSql = (principal: string) => `(${wingPanelReadSql(principal)} AND (
  EXISTS(SELECT 1 FROM permission_managers WHERE principal_id=${principal} AND active=1) OR
  ${explicitWingAdministratorSql(principal)}))`;
