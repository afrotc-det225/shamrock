import test from 'node:test';
import assert from 'node:assert/strict';
import { AS_YEAR_DISPLAY_ORDER, compareAsYearsForDisplay, compareCadetsForDisplay, compareLeadershipForDisplay } from '../../.build/v3/packages/domain/src/cadet-display-order.js';

const cadet = (personId, asYear, lastName = 'Sample', firstName = 'Cadet') => ({ personId, asYear, lastName, firstName });

test('Directory seniority, normalized aliases and unknown years stay in display order', () => {
  const order = ['AS900', 'AS800', 'AS700', 'AS400', 'AS300', 'AS500', 'AS250', 'AS200', 'AS150', 'AS100', 'AF Civ'];
  assert.deepEqual(AS_YEAR_DISPLAY_ORDER, order);
  const groups = order.map(year => [year]);
  groups[3].push(' as 400 ');
  groups.at(-1).push('af civ');
  groups.push(['Unassigned'], ['AS600'], ['AS050'], ['']);
  for (const [i, left] of groups.entries()) for (const [j, right] of groups.entries()) {
    for (const a of left) for (const b of right) {
      assert.equal(Math.sign(compareAsYearsForDisplay(a, b)), Math.sign(i - j));
    }
  }
});

test('seniority precedes names, base-insensitive last names precede first names, then stable ID', () => {
  const rows = [cadet('gmc', 'AS500', 'A'), cadet('poc', 'AS300', 'Z'), cadet('junior', 'AS100', 'A'),
    cadet('b', 'AS400', 'ABLE', 'Bob'), cadet('a', 'AS400', 'able', 'Alice'),
    cadet('id-z', 'AS400', 'Equal', 'Name'), cadet('id-a', 'AS400', 'equal', 'name'),
    cadet('unknown-a', 'AS600'), cadet('unknown-b', 'AS050')];
  assert.deepEqual(rows.sort(compareCadetsForDisplay).map(row => row.personId), ['a', 'b', 'id-a', 'id-z', 'poc', 'gmc', 'junior', 'unknown-a', 'unknown-b']);
});

test('Leadership retains cadre, role and rank precedence with deterministic equal-name ties', () => {
  const leader = (contactId, rank, role, lastName = 'Sample', firstName = 'Cadet') => ({ contactId, rank, role, lastName, firstName });
  const rows = [leader('flight', 'C/Col', 'Alpha Flight Commander'), leader('wing', 'C/2d Lt', 'Wing Commander'),
    leader('cadre', 'Capt', 'Instructor'), leader('deputy', 'C/Col', 'Deputy Wing Commander'),
    leader('sq', 'C/Lt Col', 'Blue Squadron Commander'), leader('flight-junior', 'C/Maj', 'Alpha Flight Commander'),
    leader('name-b', 'C/Col', 'Bravo Flight Commander', 'Sample', 'Bob'), leader('name-a', 'C/Col', 'Bravo Flight Commander', 'sample', 'Alice'),
    leader('id-z', '', 'Other', 'Equal', 'Name'), leader('id-a', '', 'Other', 'equal', 'name')];
  assert.deepEqual(rows.sort(compareLeadershipForDisplay).map(row => row.contactId), ['cadre', 'wing', 'deputy', 'sq', 'flight', 'name-a', 'name-b', 'flight-junior', 'id-a', 'id-z']);
});
