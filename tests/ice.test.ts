import assert from 'node:assert/strict';
import { test } from 'node:test';
import { iceServers, relayLogin } from '../src/online/ice.ts';

test('relay login follows the TURN REST scheme (checked against Python hmac)', async () => {
  const now = (1798242238 - 24 * 60 * 60) * 1000;
  const login = await relayLogin(now);
  assert.equal(login.username, '1798242238:tenk');
  assert.equal(login.credential, '0OCqHZMpHQzu7B1N+QZ+NJ2PwvY=');
});

test('direct-connection helpers come first, then the free relay on every port', async () => {
  const servers = await iceServers(0);
  assert.equal(servers.length, 2);
  assert.ok(String(servers[0].urls).startsWith('stun:'));
  const relay = servers[1];
  const urls = relay.urls as string[];
  assert.ok(urls.every((u) => u.includes('staticauth.openrelay.metered.ca')));
  assert.ok(urls.some((u) => u.endsWith('?transport=tcp')) && urls.some((u) => u.startsWith('turns:')));
  assert.ok(relay.username && relay.credential);
});
