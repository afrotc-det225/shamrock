// The attendance correction review resolves exact inputs against current event
// versions before checking facts or submitting commands.
export function reconciliationTargetsSql(pairRevisionSql) {
    return `WITH targets AS MATERIALIZED (
      SELECT json_extract(j.value,'$.name') AS name,json_extract(j.value,'$.event') AS label,
        p.person_id AS personId,d.event_id AS eventId,d.version AS eventVersion,d.term_id AS termId
      FROM json_each(?) j
      CROSS JOIN people p ON p.display_name=json_extract(j.value,'$.name')
      CROSS JOIN events e ON e.label=json_extract(j.value,'$.event') AND e.active=1
      CROSS JOIN event_details d ON d.event_id=e.event_id AND d.status='active'
      CROSS JOIN terms term ON term.term_id=d.term_id AND term.is_current=1
      CROSS JOIN event_roster_members m ON m.event_id=d.event_id AND m.version=d.version AND m.person_id=p.person_id
    ) SELECT t.*, ${pairRevisionSql('t.eventId','t.personId')} AS baseVersion FROM targets t`;
}

// Use the small supplied pair set to seek the fact table's pair index.
export function reconciliationPairsFrom(table) {
    return `FROM (SELECT DISTINCT json_extract(value,'$.eventId') AS eventId,
        json_extract(value,'$.personId') AS personId FROM json_each(?)) pairs
      CROSS JOIN ${table} f ON f.event_id=pairs.eventId AND f.person_id=pairs.personId`;
}

// Scan the effect kind once. A JSON join can compare every effect with every
// command in the reviewed set when admin_effects has no command ID index.
export const reconciliationEffectCountsSql = `SELECT state,count(*) AS n
    FROM admin_effects
    WHERE kind='frontend.refresh' AND command_id IN (SELECT value FROM json_each(?))
    GROUP BY state`;
