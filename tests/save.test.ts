import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canResume, validSeats } from '../src/lib/validateSave.ts';
import { roll } from '../src/engine/rules.ts';
import { dice, game, human } from './helpers.ts';

const g = game();
const setup = { players: [human('P1'), human('P2')], rules: g.rules };

test('a save can resume before rolling, when choosing dice and after a bust', () => {
  assert.ok(canResume(g, setup));
  assert.ok(canResume(roll(g, dice(1)), setup));
  assert.ok(canResume(roll(g, dice(2, 2, 3, 3, 4, 6)), setup));
});

test('partial saves and invalid dice do not offer resume', () => {
  assert.equal(validSeats([null, null]), false);
  assert.equal(canResume({ ...g, players: [] }, setup), false);
  assert.equal(canResume({ ...g, current: 3 }, setup), false);
  assert.equal(canResume({ ...g, dice: [] }, setup), false);
  assert.equal(canResume({ ...g, dice: g.dice.map((d) => ({ ...d, face: 7 })) }, setup), false);
  assert.equal(canResume({ ...g, phase: 'over' }, setup), false);
});
