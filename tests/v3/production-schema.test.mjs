import assert from 'node:assert/strict';
import test from 'node:test';
import {DatabaseSync} from 'node:sqlite';
import {productionBootstrap} from '../../scripts/lib/production-schema.mjs';

test('fresh production schema starts paused and refuses to adopt a populated target', async () => {
  const plan = await productionBootstrap(2,'a'.repeat(40));
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('CREATE TABLE existing_data (value TEXT)');
    assert.throws(() => db.exec('BEGIN;' + plan.sql + 'COMMIT;'), /CHECK constraint/);
    db.exec('ROLLBACK; DROP TABLE existing_data');
    db.exec(plan.sql);
    assert.deepEqual({...db.prepare('SELECT * FROM system_control').get()},
      {singleton:1, environment:'production', generation:2, accepting_commands:0});
    assert.throws(() => db.exec("UPDATE system_control SET environment='staging'"), /CHECK constraint/);
    assert.deepEqual(db.prepare(plan.ledgerQuery).all(), plan.expectedLedger);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
    assert.throws(() => db.exec('BEGIN;' + plan.sql + 'COMMIT;'), /CHECK constraint/);
    db.exec('ROLLBACK');
  } finally { db.close(); }
});

test('production web registration preserves the paused authority and rejects test sources', async () => {
  const {productionSourceRegistryUpgrade} = await import('../../scripts/lib/production-schema.mjs');
  const db = new DatabaseSync(':memory:');
  try {
    db.exec((await productionBootstrap(2,'a'.repeat(40))).sql);
    const upgrade = generation => db.exec('BEGIN;' + productionSourceRegistryUpgrade(generation).join(';') + ';COMMIT;');
    assert.throws(() => upgrade(1), /CHECK constraint/);
    db.exec('ROLLBACK');
    upgrade(2);
    assert.throws(() => db.exec("INSERT INTO adapter_sources VALUES('test','fixture',1)"), /CHECK constraint/);
    assert.throws(() => db.exec("INSERT INTO adapter_sources VALUES('web','other',1)"), /CHECK constraint/);
    db.exec("INSERT INTO adapter_sources VALUES('web','shamrock-web',1)");
    assert.throws(() => upgrade(2), /CHECK constraint/);
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM adapter_sources').get().n,1);
  } finally { db.close(); }
});

test('production mail adoption retains foreign keys, starts suppressed and refuses live writers',async()=>{
  const {productionMailUpgrade}=await import('../../scripts/lib/production-schema.mjs');
  const db=new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    db.exec((await productionBootstrap(2,'a'.repeat(40))).sql);
    const upgrade='BEGIN;'+(await productionMailUpgrade(2)).join(';')+';COMMIT;';
    db.exec('UPDATE system_control SET accepting_commands=1');
    assert.throws(()=>db.exec(upgrade),/CHECK constraint/);
    db.exec('ROLLBACK; UPDATE system_control SET accepting_commands=0');
    db.exec(upgrade);
    assert.equal(db.prepare('SELECT mode FROM notification_delivery_control').get().mode,'suppressed');
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
    assert.ok(db.prepare('PRAGMA foreign_key_list(notification_attempts)').all().some(f=>f.table==='notification_intents'));
    assert.throws(()=>db.exec("UPDATE notification_delivery_control SET mode='production',daily_recipient_budget=101"),/CHECK constraint/);
  } finally {db.close();}
});

test('production retirement rejects occupied tables and preserves committed maintenance evidence', async () => {
  const {productionSchemaUpgrade} = await import('../../scripts/lib/production-schema.mjs');
  const commit = 'a'.repeat(40);
  const bootstrap = await productionBootstrap(2, commit);
  const oldSchemaEnd = bootstrap.statements.findIndex(sql => sql.startsWith('CREATE TABLE shamrock_retirement_guard ('));
  assert(oldSchemaEnd > 0);
  const upgrade = await productionSchemaUpgrade(2, commit, 21);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    db.exec(bootstrap.statements.slice(0, oldSchemaEnd).join(';') + '; DROP TABLE shamrock_bootstrap_guard;');
    db.exec(`UPDATE system_control SET accepting_commands=1;
      INSERT INTO principals VALUES('owner',NULL,1);
      INSERT INTO command_registry VALUES('maintenance.cutover-fixture-cleanup.g2','admin');
      INSERT INTO admin_commands VALUES(
        'maintenance.cutover-fixture-cleanup.g2','hash','owner','maintenance.removeFixture','fixture','directory.manage',
        '[]','test','fixture','fixture',1,'2026-12-03T00:00:00Z','{}');
      INSERT INTO admin_audit_events(command_id,actor_id,actor_evidence,operation,target_id,accepted_at,before_json,after_json)
        VALUES('maintenance.cutover-fixture-cleanup.g2','owner','authenticated-confirmation','maintenance.removeFixture',
          'fixture','2026-12-03T00:00:00Z','{}','{}');
      INSERT INTO command_assertions VALUES('maintenance.cutover-fixture-cleanup.g2',1),('unrelated',1);`);
    // Rehearse refusal even when old evidence bypassed relational constraints.
    db.exec(`PRAGMA foreign_keys=OFF;
      INSERT INTO owner_mail_audit VALUES(1,'retained-case',NULL,'owner','prepare','2026-12-03T00:00:00Z','{}');
      PRAGMA foreign_keys=ON;`);
    const apply = () => db.exec('BEGIN;' + upgrade.statements.join(';') + ';COMMIT;');
    assert.throws(apply, /CHECK constraint/);
    db.exec('ROLLBACK;');
    assert.equal(db.prepare('SELECT count(*) n FROM owner_mail_audit').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) n FROM excusal_requests').get().n, 0);
    assert.equal(db.prepare('SELECT max(version) version FROM shamrock_migrations').get().version, 20);
    db.exec('DELETE FROM owner_mail_audit;');
    apply();
    assert.deepEqual(db.prepare(upgrade.inventory).all().map(x => x.name),
      bootstrap.expectedSchema.map(x => x.name).filter(name => !name.startsWith('directory_cip_format_') && !name.startsWith('feedback_')));
    assert.equal(db.prepare('SELECT count(*) n FROM admin_commands').get().n, 1);
    assert.equal(db.prepare('SELECT count(*) n FROM admin_audit_events').get().n, 1);
    assert.deepEqual(db.prepare('SELECT command_id FROM command_assertions').all().map(x => x.command_id), ['unrelated']);
    assert.equal(db.prepare('SELECT accepting_commands FROM system_control').get().accepting_commands, 1);
    assert.deepEqual(db.prepare(upgrade.ledgerQuery).all(), upgrade.expectedLedger);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length, 0);
  } finally { db.close(); }
});

test('production CIP guard preserves blank codes and leading zeros and rejects malformed writes', async () => {
  const {productionSchemaUpgrade} = await import('../../scripts/lib/production-schema.mjs');
  const commit = 'a'.repeat(40);
  const bootstrap = await productionBootstrap(2, commit);
  const guardIndex = bootstrap.statements.findIndex(sql => sql.startsWith('CREATE TABLE shamrock_cip_preflight'));
  assert(guardIndex > 0);
  const migration = await productionSchemaUpgrade(2, commit, 22);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys=ON');
    db.exec(bootstrap.statements.slice(0, guardIndex).join(';') + '; DROP TABLE shamrock_bootstrap_guard;');
    db.exec("INSERT INTO people VALUES('sample','Example Cadet'),('new','New Cadet')");
    const add = db.prepare(`INSERT INTO directory_profiles VALUES
      (?,1,NULL,'Example','Cadet','AS100','','','','','','','05 - Area Studies',?,'','','','',NULL,'Dropped','','2026-12-01T00:00:00Z')`);
    const update = db.prepare("UPDATE directory_profiles SET cip_code=? WHERE person_id='sample'");
    add.run('sample', '5.0101');
    const apply = () => db.exec('BEGIN;' + migration.statements.join(';') + ';COMMIT;');
    assert.throws(apply, /CHECK constraint/);
    db.exec('ROLLBACK');
    assert.equal(db.prepare('SELECT max(version) AS v FROM shamrock_migrations').get().v, 21);
    update.run('05.0101');
    apply();
    assert.equal(db.prepare("SELECT cip_code FROM directory_profiles WHERE person_id='sample'").get().cip_code, '05.0101');
    for (const invalid of ['5.0101', '05.101', '05.01010', '05-0101', ' 05.0101', '05.0101\0extra']) {
      assert.throws(() => update.run(invalid), /CIP code must use/);
      assert.throws(() => add.run('new', invalid), /CIP code must use/);
    }
    assert.equal(db.prepare("SELECT cip_code FROM directory_profiles WHERE person_id='sample'").get().cip_code, '05.0101');
    add.run('new', '');
    update.run('');
    update.run('05.0101');
    assert.deepEqual(db.prepare(migration.ledgerQuery).all(), migration.expectedLedger);
  } finally { db.close(); }
});

test('feedback extends production 22 without replacing the retirement and CIP ledger', async () => {
  const {productionSchemaUpgrade} = await import('../../scripts/lib/production-schema.mjs');
  const commit = 'b'.repeat(40);
  const bootstrap = await productionBootstrap(2,commit);
  const first = bootstrap.statements.findIndex(sql => sql.startsWith('CREATE TABLE feedback_plans'));
  assert(first > 0);
  const db = new DatabaseSync(':memory:');
  try {
    db.exec(bootstrap.statements.slice(0,first).join(';') + ';DROP TABLE shamrock_bootstrap_guard;');
    const ledger = () => db.prepare(bootstrap.ledgerQuery).all();
    const before = ledger();
    assert.equal(before.length,22);
    const apply = async version => {
      const migration = await productionSchemaUpgrade(2,commit,version);
      try { db.exec('BEGIN;' + migration.statements.join(';') + ';COMMIT;'); }
      catch (error) { db.exec('ROLLBACK'); throw error; }
    };
    await assert.rejects(apply(24),/CHECK constraint/);
    for (const version of [23,24,25,26]) await apply(version);
    await assert.rejects(apply(23),/CHECK constraint/);
    assert.deepEqual(ledger().slice(0,22),before);
    assert.deepEqual(ledger(),bootstrap.expectedLedger);
    assert.deepEqual(ledger().slice(-4).map(row => row.name),
      ['0023_training_feedback.sql','0024_llab_staffing.sql','0025_evaluation_groups.sql','0026_feedback_archive.sql']);
    assert.equal(db.prepare("SELECT count(*) n FROM pragma_table_info('feedback_plans') WHERE name IN ('roles','confirmed','evaluation_groups')").get().n,3);
    assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
  } finally { db.close(); }
});
