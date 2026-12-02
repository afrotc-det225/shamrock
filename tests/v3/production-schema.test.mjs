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
