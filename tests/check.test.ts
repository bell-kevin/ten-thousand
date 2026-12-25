import assert from 'node:assert/strict';
import { test } from 'node:test';
import { candidateType, pathFromStats } from '../src/online/check.ts';

test('reads the type of an ICE candidate', () => {
  assert.equal(candidateType('candidate:1 1 udp 41885439 203.0.113.5 50000 typ relay raddr 0.0.0.0 rport 0'), 'relay');
  assert.equal(candidateType('candidate:2 1 udp 1677729535 198.51.100.7 61000 typ srflx raddr 192.168.1.4 rport 61000'), 'srflx');
  assert.equal(candidateType('candidate:3 1 udp 2122260223 192.168.1.4 61000 typ host'), 'host');
  assert.equal(candidateType(''), null);
});

test('tells a relayed link from a direct one', () => {
  const relayed = [
    { id: 't', type: 'transport', selectedCandidatePairId: 'p1' },
    { id: 'p1', type: 'candidate-pair', localCandidateId: 'l1', remoteCandidateId: 'r1' },
    { id: 'l1', type: 'local-candidate', candidateType: 'relay' },
    { id: 'r1', type: 'remote-candidate', candidateType: 'srflx' },
  ];
  assert.equal(pathFromStats(relayed), 'relay');
  const direct = [
    { id: 'p2', type: 'candidate-pair', nominated: true, state: 'succeeded', localCandidateId: 'l2', remoteCandidateId: 'r2' },
    { id: 'l2', type: 'local-candidate', candidateType: 'srflx' },
    { id: 'r2', type: 'remote-candidate', candidateType: 'host' },
  ];
  assert.equal(pathFromStats(direct), 'direct');
  assert.equal(pathFromStats([]), null);
});
