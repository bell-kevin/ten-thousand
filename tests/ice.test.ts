import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ADDRESS_SERVERS } from '../src/online/ice.ts';

test('only asks for addresses: no relay, so nothing here needs an account or a key', () => {
  const urls = ADDRESS_SERVERS.flatMap((s) => s.urls);
  assert.ok(urls.length >= 2);
  assert.ok(urls.every((u) => u.startsWith('stun:')));
  assert.ok(ADDRESS_SERVERS.every((s) => !s.username && !s.credential));
});
