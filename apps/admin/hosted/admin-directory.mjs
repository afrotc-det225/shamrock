import {effectiveAdminGrants,explicitWingAdministratorSql} from "../../../.build/v3/apps/worker/src/permission-grants.js";

const normalize=text=>text.trim().toLowerCase().replace(/\s+/g," ").replace(/[?.! ]+$/,"");
export function asksForAdministrators(message){
  if(message?.role!=="user" || typeof message.content!=="string")return false;
  const text=normalize(message.content)
    .replace(/^(?:(?:can|could|would) you )?(?:please )?/,"")
    .replace(/ (?:right now|currently|today|at the moment)$/,"")
    .replace(/ (?:of|for|in|on|to) (?:the )?(?:shamrock|system|panel)(?: panel)?$/,"");
  return /^(?:who (?:are|is|(?:currently )?has)|which (?:users|accounts|people) (?:are|have)|(?:list|show|display|name)(?: me)?) (?:all )?(?:(?:the|our|current|currently|shamrock|system|panel|wing|staging) )*admin(?:istrator)?s?(?: access| privileges| permissions| names)?$/.test(text);
}

// A chat turn describes what to display. Only the signed-in panel fetches the names.
export function administratorList(){
  return {toolPlan:{kind:"administrators"}};
}
export function administratorLookup(messages){
  const question=normalize(messages.at(-1).content);
  if(asksForAdministrators(messages.at(-1)))return administratorList();
  const prior=messages.at(-2);
  const reply=prior?.role==="assistant" ? prior.content : "";
  const aboutAdmins=asksForAdministrators(messages.at(-3)) || /\b(?:shamrock administrators|admin(?:istrator)? (?:access|accounts|names|identity)|panel access records)\b/i.test(reply);
  const names=/^(?:(?:can|could|would) you )?(?:please )?(?:(?:show|display|list|give|tell)(?: me)? )?(?:their|the) (?:(?:actual|real|full|display) )?names(?:,? or .+)?$/.test(question);
  // Resolve a choice in an older conversation only if the selected item itself
  // offers a permissioned lookup. Other numbered suggestions stay with the router.
  const choice=question.match(/^(?:please )?(?:go with |choose |use )?option (\d+)$/);
  const item=choice && reply.split("\n").find(line=>line.trim().startsWith(choice[1]+". "));
  const permissioned=aboutAdmins && item && /\b(?:permissioned|approved|permission-based) lookup\b/i.test(item);
  if(permissioned || (aboutAdmins && names) || /^(?:request |start )?(?:a )?permissioned admin(?:istrator)? lookup$/.test(question))return administratorList();
  return null;
}
// Describe records to the model using only labels the requester supplied in chat.
export function accessEvidence({administrators,workbook},history){
  const text=history.filter(m=>m.role==="user").map(m=>m.content.toLowerCase()).join(" ");
  const mentioned=(...labels)=>labels.filter(label=>label && text.includes(label.toLowerCase()));
  return {
    panelCount:administrators.length,permissionManagers:administrators.filter(r=>r.managesAccess).length,
    panel:administrators.map(r=>({mentionedAs:mentioned(r.name,r.principalId,r.email),
      linkedDirectoryPerson:Boolean(r.personLinked),linkedVerifiedEmail:Boolean(r.email),
      permissionManager:Boolean(r.managesAccess)})).filter(r=>r.mentionedAs.length),
    workbookCheckedAt:workbook?.checkedAt ?? null,
    workbookCount:workbook?.admins.length ?? null,
    workbook:workbook?.admins.map(r=>({mentionedAs:mentioned(r.label,r.account),role:r.role})).filter(r=>r.mentionedAs.length) ?? null
  };
}
// Match resolvePanelAccess's full administrator capability. Wing read alone is insufficient.
export async function currentAdministrators(db){
  const {results}=await db.prepare(`WITH wing AS (
    SELECT r.principal_id FROM admin_grants r WHERE r.capability='frontend.read' AND r.scope_kind='wing' AND r.scope_key='*'
      AND ${explicitWingAdministratorSql("r.principal_id")}
    UNION SELECT m.principal_id FROM permission_managers m JOIN ${effectiveAdminGrants} g ON g.principal_id=m.principal_id
    WHERE m.active=1 AND g.capability='frontend.read' AND g.scope_kind='wing' AND g.scope_key='*')
    SELECT coalesce(nullif(trim(d.first_name||' '||d.last_name),''),nullif(trim(pe.display_name),''),
      nullif(trim(c.first_name||' '||c.last_name),'')) AS name,
    p.principal_id AS principalId,p.person_id IS NOT NULL AS personLinked,a.email,
    EXISTS(SELECT 1 FROM permission_managers m WHERE m.active=1 AND m.principal_id=p.principal_id) AS managesAccess
    FROM wing JOIN principals p ON p.principal_id=wing.principal_id AND p.active=1
    LEFT JOIN principal_accounts a ON a.principal_id=p.principal_id
    LEFT JOIN people pe ON pe.person_id=p.person_id
    LEFT JOIN directory_profiles d ON d.person_id=coalesce(p.person_id,(
      SELECT min(person_id) FROM directory_profiles WHERE email<>'' AND lower(email)=a.email HAVING count(*)=1))
    LEFT JOIN leadership_contacts c ON c.contact_id=(
      SELECT min(contact_id) FROM leadership_contacts WHERE active=1 AND email<>'' AND lower(email)=a.email
        AND (p.person_id IS NULL OR person_id=p.person_id) HAVING count(*)=1)
    ORDER BY name COLLATE NOCASE NULLS LAST,p.principal_id`).all();
  return {administrators:results};
}
