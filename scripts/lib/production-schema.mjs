// Fresh production authority only. The legacy migration files are immutable.
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { readMigrationSources, schemaObjects, splitMigrationSql } from './v3-migrations.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const environmentConstraints = new Map([
  [1, "CHECK (environment IN ('local', 'staging'))"],
  [5, "CHECK(environment IN ('local','staging'))"],
  [8, "CHECK(environment='staging')"],
  [9, "CHECK(environment IN ('local','staging'))"],
  [12, "CHECK(environment IN ('local','staging'))"],
  [16, "CHECK(environment IN ('local','staging'))"],
]);
const sharedMigrations = new URL('../../database/migrations/', import.meta.url);
const productionMigrations = new URL('../../database/production/', import.meta.url);
const literal = value => "'" + value.replaceAll("'", "''") + "'";

const productionMigrationNames = ['0021_retire_obsolete_tables.sql', '0022_directory_cip_format.sql'];

// Production already has two additional migrations after shared schema 20.
const feedbackSources = ['0021_training_feedback.sql','0022_llab_staffing.sql','0023_evaluation_groups.sql','0024_feedback_archive.sql'];
async function productionMigrationStatements(commit, shared) {
  const sources = await readMigrationSources(productionMigrations);
  if (sources.length !== productionMigrationNames.length || sources.some((source, i) => source.name !== productionMigrationNames[i])) {
    throw Error('Review the production-only migration inventory.');
  }
  const feedback = shared.slice(20);
  if (feedback.length !== feedbackSources.length || feedback.some((source, i) => source.name !== feedbackSources[i])) {
    throw Error('Review the shared feedback migration inventory.');
  }
  const mapped = feedback.map(({name,sql},i) => ({name: String(23+i).padStart(4,'0') + name.slice(4), sql}));
  return [...sources,...mapped].map((source, i) => ({
    version: 21+i,
    statements: [...splitMigrationSql(source.sql),
      `INSERT INTO shamrock_migrations VALUES(${21+i},${literal(source.name)},'${digest(source.sql)}','${commit}','production',strftime('%Y-%m-%dT%H:%M:%SZ','now'))`],
  }));
}

const inventory = "SELECT type,name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('_cf_KV','_cf_METADATA') ORDER BY name";

export async function productionBootstrap(generation, commit) {
  if (!Number.isSafeInteger(generation) || generation < 1 || !/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid production generation or commit.');
  const sources = await readMigrationSources(sharedMigrations);
  if (sources.length !== 24) throw Error('Review production bootstrap for the new database schema.');
  const statements = [
    'CREATE TABLE shamrock_bootstrap_guard (ok INTEGER NOT NULL CHECK(ok=1))',
    "INSERT INTO shamrock_bootstrap_guard SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('_cf_KV','_cf_METADATA','shamrock_bootstrap_guard')) THEN 1 ELSE 0 END",
    "CREATE TABLE shamrock_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, source_commit TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='production'), applied_at TEXT NOT NULL)",
  ];
  for (const [index, source] of sources.slice(0,20).entries()) {
    const version = index + 1;
    if (!source.name.startsWith(String(version).padStart(4,'0') + '_')) throw Error('Missing production migration.');
    let sql = source.sql.replace(/^PRAGMA foreign_keys = ON;$/m, '');
    const constraint = environmentConstraints.get(version);
    if (constraint) {
      if (sql.split(constraint).length !== 2) throw Error('Unexpected environment constraint in ' + source.name);
      sql = sql.replace(constraint, "CHECK(environment='production')");
    }
    statements.push(...splitMigrationSql(sql), `INSERT INTO shamrock_migrations VALUES(${version},'${source.name}','${digest(sql)}','${commit}','production',strftime('%Y-%m-%dT%H:%M:%fZ','now'))`);
  }
  statements.push(`INSERT INTO system_control VALUES(1,'production',${generation},0)`,
    ...(await productionMigrationStatements(commit,sources)).flatMap(m => m.statements), 'DROP TABLE shamrock_bootstrap_guard');
  const sql = statements.join(';\n') + ';\n';
  const rehearsal = new DatabaseSync(':memory:');
  try {
    rehearsal.exec(sql);
    const expectedSchema = schemaObjects(rehearsal.prepare(inventory).all());
    const ledgerQuery = 'SELECT version,name,sha256,source_commit,environment FROM shamrock_migrations ORDER BY version';
    return {sql, statements, generation, inventory, ledgerQuery, expectedSchema, expectedLedger:rehearsal.prepare(ledgerQuery).all()};
  } finally { rehearsal.close(); }
}

// Apply as one transaction. The ledger and generation are checked inside the
// transaction so a concurrent schema change cannot invalidate the preflight.
export async function productionSchemaUpgrade(generation, commit, version) {
  const plan = await productionBootstrap(generation, commit);
  const migration = (await productionMigrationStatements(commit,await readMigrationSources(sharedMigrations))).find(m => m.version === version);
  if (!migration) throw Error('Unknown production migration.');
  const prior = plan.expectedLedger.filter(row => row.version < version).map(({version, name, sha256}) => ({version, name, sha256}));
  return {
    inventory: plan.inventory,
    ledgerQuery: plan.ledgerQuery,
    expectedLedger: plan.expectedLedger.filter(row => row.version <= version),
    statements: [
      'CREATE TABLE shamrock_upgrade_preflight (ok INTEGER NOT NULL CHECK (ok=1))',
      `INSERT INTO shamrock_upgrade_preflight
       SELECT EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment='production' AND generation=${generation})
         AND (SELECT COUNT(*) FROM shamrock_migrations)=${prior.length}
         AND NOT EXISTS (
           SELECT 1 FROM json_each(${literal(JSON.stringify(prior))}) expected
           WHERE NOT EXISTS (
             SELECT 1 FROM shamrock_migrations actual
             WHERE actual.version=json_extract(expected.value,'$.version')
               AND actual.name=json_extract(expected.value,'$.name')
               AND actual.sha256=json_extract(expected.value,'$.sha256')
               AND actual.environment='production'
           )
         )`,
      ...migration.statements,
      'DROP TABLE shamrock_upgrade_preflight',
    ],
  };
}

// Upgrade the empty source registry before enrolling any production Forms or web traffic.
// No table references this registry by foreign key. CREATE/INSERT/DROP execute atomically.
export function productionSourceRegistryUpgrade(generation) {
  if (!Number.isSafeInteger(generation) || generation < 1) throw Error('Invalid production generation.');
  return [
    'CREATE TABLE shamrock_registry_guard (ok INTEGER NOT NULL CHECK(ok=1))',
    `INSERT INTO shamrock_registry_guard SELECT CASE WHEN EXISTS(SELECT 1 FROM system_control WHERE singleton=1 AND environment='production' AND generation=${generation} AND accepting_commands=0)
      AND NOT EXISTS(SELECT 1 FROM adapter_sources) AND EXISTS(SELECT 1 FROM notification_delivery_control WHERE singleton=1 AND mode='suppressed' AND daily_recipient_budget=0)
      THEN 1 ELSE 0 END`,
    `CREATE TABLE production_adapter_sources (
      source_kind TEXT NOT NULL CHECK(source_kind IN ('form','sheet','web')),
      resource_key TEXT NOT NULL CHECK(source_kind <> 'web' OR resource_key='shamrock-web'),
      active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
      PRIMARY KEY(source_kind, resource_key)
    )`,
    'DROP TABLE adapter_sources',
    'ALTER TABLE production_adapter_sources RENAME TO adapter_sources',
    'DROP TABLE shamrock_registry_guard'
  ];
}

// Install only on the original, empty notice ledger, before admitting live commands.
// Reuse the immutable ledger definition so all foreign keys and indexes survive adoption.
export async function productionMailUpgrade(generation) {
  if (!Number.isSafeInteger(generation) || generation < 2) throw Error('Invalid mail generation.');
  const sources = await readMigrationSources(new URL('../../database/migrations/', import.meta.url));
  const schema = splitMigrationSql(sources.find(s=>s.name.startsWith('0005_')).sql);
  const table = name => {
    const sql = schema.find(s=>s.includes('CREATE TABLE '+name+' ('));
    if (!sql) throw Error('Missing notice ledger definition.');
    return sql.slice(sql.indexOf('CREATE TABLE'));
  };
  return [
    'CREATE TABLE shamrock_mail_upgrade_guard(ok INTEGER NOT NULL CHECK(ok=1))',
    `INSERT INTO shamrock_mail_upgrade_guard SELECT EXISTS(SELECT 1 FROM system_control WHERE environment='production' AND generation=${generation} AND accepting_commands=0)
      AND EXISTS(SELECT 1 FROM notification_delivery_control WHERE mode='suppressed' AND daily_recipient_budget=0)
      AND NOT EXISTS(SELECT 1 FROM notification_intents) AND NOT EXISTS(SELECT 1 FROM notification_attempts)`,
    'DROP TABLE notification_intents',
    table('notification_intents').replace("('local','staging')","('production')").replace("('staging','local-test')","('staging','production')"),
    'CREATE INDEX notification_state_created ON notification_intents(state,created_at,notice_id)',
    'ALTER TABLE notification_delivery_control RENAME TO previous_delivery_control',
    table('notification_delivery_control').replace("('suppressed','local-test')","('suppressed','production')").replace('BETWEEN 0 AND 500','BETWEEN 0 AND 100'),
    'INSERT INTO notification_delivery_control SELECT * FROM previous_delivery_control',
    'DROP TABLE previous_delivery_control',
    'DROP TABLE shamrock_mail_upgrade_guard',
  ];
}
