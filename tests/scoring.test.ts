import { test } from 'node:test';
import assert from 'node:assert/strict';
import { hasScore, keepOptions, ofAKindValue, scoreDice, scoringPositions, scoringTable } from '../src/engine/scoring.ts';

const pts = (faces: number[], table: 'standard' | 'classic' = 'standard') => scoreDice(faces, table)?.points ?? null;

test('single 1s and 5s score 100 and 50', () => {
  assert.equal(pts([1]), 100);
  assert.equal(pts([5]), 50);
  assert.equal(pts([1, 5]), 150);
  assert.equal(pts([1, 1]), 200);
  assert.equal(pts([5, 5]), 100);
});

test('other single dice do not score', () => {
  for (const f of [2, 3, 4, 6]) assert.equal(pts([f]), null);
  assert.equal(pts([1, 2]), null, 'a selection with any dead die is not allowed');
  assert.equal(pts([5, 5, 6]), null);
  assert.equal(pts([]), null);
});

test('three of a kind scores 100 times the face, and three 1s score 1,000', () => {
  assert.equal(pts([1, 1, 1]), 1000);
  assert.equal(pts([2, 2, 2]), 200);
  assert.equal(pts([3, 3, 3]), 300);
  assert.equal(pts([4, 4, 4]), 400);
  assert.equal(pts([5, 5, 5]), 500);
  assert.equal(pts([6, 6, 6]), 600);
});

test('three of a kind can be combined with single 1s and 5s', () => {
  assert.equal(pts([4, 4, 4, 1]), 500);
  assert.equal(pts([4, 4, 4, 1, 5]), 550);
  assert.equal(pts([2, 2, 2, 3, 3, 3]), 2500, 'two triplets');
  assert.equal(pts([2, 2, 2, 1, 1]), 400);
});

test('standard table: four, five and six of a kind', () => {
  assert.equal(pts([2, 2, 2, 2]), 1000);
  assert.equal(pts([6, 6, 6, 6, 6]), 2000);
  assert.equal(pts([3, 3, 3, 3, 3, 3]), 3000);
  // Four 1s: three 1s and a single 1 (1,100) beats four of a kind (1,000).
  assert.equal(pts([1, 1, 1, 1]), 1100);
  assert.equal(pts([5, 5, 5, 5]), 1000);
});

test('classic table: each die past three doubles the triple', () => {
  assert.equal(ofAKindValue(2, 4, 'classic'), 400);
  assert.equal(ofAKindValue(2, 5, 'classic'), 800);
  assert.equal(ofAKindValue(2, 6, 'classic'), 1600);
  assert.equal(ofAKindValue(1, 4, 'classic'), 2000);
  assert.equal(pts([4, 4, 4, 4], 'classic'), 800);
  assert.equal(pts([1, 1, 1, 1, 1, 1], 'classic'), 8000);
});

test('six-dice patterns: straight, three pairs, four and a pair, two triplets', () => {
  assert.equal(pts([1, 2, 3, 4, 5, 6]), 1500);
  assert.equal(pts([6, 4, 2, 5, 3, 1]), 1500);
  assert.equal(pts([2, 2, 3, 3, 4, 4]), 1500);
  assert.equal(pts([2, 2, 2, 2, 3, 3]), 1500);
  assert.equal(pts([3, 3, 3, 4, 4, 4]), 2500);
  assert.equal(pts([1, 2, 3, 4, 5, 6], 'classic'), 1500);
  assert.equal(pts([2, 2, 3, 3, 4, 4], 'classic'), 1000);
  assert.equal(pts([2, 2, 2, 2, 3, 3], 'classic'), 1000);
  // Classic has no two-triplets bonus: they score as two triples.
  assert.equal(pts([3, 3, 3, 4, 4, 4], 'classic'), 700);
});

test('the best way to count the dice is used', () => {
  // Three pairs of 1s, 5s and 6s: 1,500 beats 300 for the singles... which can't be kept with the 6s anyway.
  assert.equal(pts([1, 1, 5, 5, 6, 6]), 1500);
  // Four 2s and two 1s: four-and-a-pair 1,500 beats 1,000 + 200.
  assert.equal(pts([2, 2, 2, 2, 1, 1]), 1500);
  // Six 1s: 3,000 beats two triplets of 1s.
  assert.equal(pts([1, 1, 1, 1, 1, 1]), 3000);
  // Five 1s and a 5: 2,000 + 50.
  assert.equal(pts([1, 1, 1, 1, 1, 5]), 2050);
});

test('the breakdown names each part and adds up', () => {
  const s = scoreDice([4, 4, 4, 1, 5], 'standard')!;
  assert.deepEqual(
    s.combos.map((c) => c.label),
    ['One 1', 'Three 4s', 'One 5'],
  );
  assert.equal(
    s.combos.reduce((t, c) => t + c.points, 0),
    s.points,
  );
  assert.equal(scoreDice([2, 2, 3, 3, 4, 4], 'standard')!.combos[0].label, 'Three pairs');
});

test('a roll with nothing that scores is a bust', () => {
  assert.equal(hasScore([2, 3, 4, 6, 2, 3], 'standard'), false);
  assert.equal(hasScore([2, 3], 'standard'), false);
  assert.equal(hasScore([6], 'standard'), false);
  assert.equal(hasScore([5], 'standard'), true);
  assert.equal(hasScore([2, 2, 2], 'standard'), true);
  assert.equal(hasScore([2, 2, 3, 3, 4, 4], 'standard'), true, 'three pairs with no 1s or 5s still scores');
  assert.equal(hasScore([2, 2, 3, 3, 4, 4], 'classic'), true);
});

test('keep options list each distinct choice once', () => {
  const opts = keepOptions([5, 5, 2, 3, 4, 6], 'standard');
  // One 5, or both 5s.
  assert.deepEqual(
    opts.map((o) => o.points).sort((a, b) => a - b),
    [50, 100],
  );
  assert.equal(keepOptions([2, 3, 4, 6, 2, 3], 'standard').length, 0);
  // A straight offers keeping the 1, the 5, both, or all six.
  const straight = keepOptions([1, 2, 3, 4, 5, 6], 'standard');
  assert.deepEqual(
    straight.map((o) => o.points).sort((a, b) => a - b),
    [50, 100, 150, 1500],
  );
});

test('hints mark every die that can score', () => {
  assert.deepEqual([...scoringPositions([1, 2, 5, 5, 3, 3], 'standard')].sort(), [0, 2, 3]);
  assert.deepEqual([...scoringPositions([2, 2, 3, 3, 4, 4], 'standard')].sort(), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual([...scoringPositions([2, 4, 4, 4, 6, 3], 'standard')].sort(), [1, 2, 3]);
});

test('the help table lists the right rows for each table', () => {
  assert.ok(scoringTable('standard').some((r) => r.label === 'Two triplets'));
  assert.ok(!scoringTable('classic').some((r) => r.label === 'Two triplets'));
});
