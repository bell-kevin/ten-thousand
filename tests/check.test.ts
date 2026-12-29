import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidateType } from '../src/online/check.ts';

test('reads the type of an ICE candidate', () => {
  assert.equal(candidateType('candidate:2 1 udp 1677729535 198.51.100.7 61000 typ srflx raddr 192.168.1.4 rport 61000'), 'srflx');
  assert.equal(candidateType('candidate:3 1 udp 2122260223 192.168.1.4 61000 typ host'), 'host');
  assert.equal(candidateType(''), null);
});
