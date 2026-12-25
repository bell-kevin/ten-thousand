import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isNewBuild } from '../src/hooks/useNewVersion.ts';

test('a different build on the site counts as newer', () => {
  assert.equal(isNewBuild({ build: 'b' }, 'a'), true);
  assert.equal(isNewBuild({ build: 'a' }, 'a'), false);
});

test('anything odd in version.json is ignored', () => {
  for (const bad of [null, 'x', 3, {}, { build: '' }, { build: 7 }, { build: 'x'.repeat(200) }]) assert.equal(isNewBuild(bad, 'a'), false);
});
