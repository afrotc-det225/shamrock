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
