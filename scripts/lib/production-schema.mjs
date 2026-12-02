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
const inventory = "SELECT type,name,sql FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('_cf_KV','_cf_METADATA') ORDER BY name";

export async function productionBootstrap(generation, commit) {
  if (!Number.isSafeInteger(generation) || generation < 1 || !/^[a-f0-9]{40}$/.test(commit)) throw Error('Invalid production generation or commit.');
  const sources = await readMigrationSources(new URL('../../database/migrations/', import.meta.url));
  if (sources.length !== 19) throw Error('Review production bootstrap for the new database schema.');
  const statements = [
    'CREATE TABLE shamrock_bootstrap_guard (ok INTEGER NOT NULL CHECK(ok=1))',
    "INSERT INTO shamrock_bootstrap_guard SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sqlite_schema WHERE name NOT GLOB 'sqlite_*' AND name NOT IN ('_cf_KV','_cf_METADATA','shamrock_bootstrap_guard')) THEN 1 ELSE 0 END",
    "CREATE TABLE shamrock_migrations (version INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, sha256 TEXT NOT NULL, source_commit TEXT NOT NULL, environment TEXT NOT NULL CHECK(environment='production'), applied_at TEXT NOT NULL)",
  ];
  for (const [index, source] of sources.entries()) {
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
  statements.push(`INSERT INTO system_control VALUES(1,'production',${generation},0)`, 'DROP TABLE shamrock_bootstrap_guard');
  const sql = statements.join(';\n') + ';\n';
  const rehearsal = new DatabaseSync(':memory:');
  try {
    rehearsal.exec(sql);
    const expectedSchema = schemaObjects(rehearsal.prepare(inventory).all());
    const ledgerQuery = 'SELECT version,name,sha256,source_commit,environment FROM shamrock_migrations ORDER BY version';
    return {sql, generation, inventory, ledgerQuery, expectedSchema, expectedLedger:rehearsal.prepare(ledgerQuery).all()};
  } finally { rehearsal.close(); }
}
