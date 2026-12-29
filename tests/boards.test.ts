import assert from 'node:assert/strict';
import { test } from 'node:test';
import { keysFor, lock, RELAYS, unlock } from '../src/online/boards.ts';

/** Fewer rounds than the game uses, so the tests are quick. */
const keys = (code: string) => keysFor(code, 10);

test('a room’s notes open with its own code only', async () => {
  const [a, same, other] = await Promise.all([keys('ABCDE'), keys('ABCDE'), keys('ABCDF')]);
  const note = { f: 'host', k: [[1, { t: 'state', name: 'Zoë 🎲' }]] };
  const locked = await lock(a.key, note);
  assert.ok(!locked.includes('host'));
  assert.deepEqual(await unlock(same.key, locked), note);
  assert.equal(await unlock(other.key, locked), null);
  assert.equal(a.topic, same.topic);
  assert.notEqual(a.topic, other.topic);
  assert.ok(!a.topic.includes('ABCDE'));
});

test('what isn’t a note comes out as nothing', async () => {
  const { key } = await keys('ABCDE');
  for (const bad of [null, 7, '', 'not base64!', 'QUJD', 'A'.repeat(70_000)]) assert.equal(await unlock(key, bad), null);
});

test('the same note never looks the same twice', async () => {
  const { key } = await keys('ABCDE');
  assert.notEqual(await lock(key, 'x'), await lock(key, 'x'));
});

test('more than one board, all of them over a safe connection', () => {
  assert.ok(RELAYS.length >= 3);
  assert.ok(RELAYS.every((r) => r.startsWith('wss://')));
});
