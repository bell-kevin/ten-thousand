import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/engine/rules.ts';
import { DEFAULT_RULES } from '../src/engine/types.ts';
import type { Link } from '../src/online/host.ts';
import { HostSession } from '../src/online/host.ts';
import { HOSTED_FOR_MS, readHostedRoom } from '../src/online/hostedRoom.ts';
import type { HostMessage, LobbySeat } from '../src/online/protocol.ts';
import { PROTOCOL } from '../src/online/protocol.ts';

const seats: LobbySeat[] = [
  { kind: 'host', name: 'Andrea', level: 'normal', connected: true },
  { kind: 'guest', name: 'Kevin', level: 'normal', token: 'token-kevin-0001', connected: true },
  { kind: 'bot', name: 'Ada', level: 'hard', connected: true },
];
const players = [
  { name: 'Andrea', kind: 'human' as const, level: 'normal' as const },
  { name: 'Kevin', kind: 'human' as const, level: 'normal' as const, remote: 'token-kevin-0001' },
  { name: 'Ada', kind: 'bot' as const, level: 'hard' as const },
];
const now = 1_800_000_000_000;
const room = (over: object = {}) => ({
  v: 1,
  code: 'AP6U7',
  savedAt: now - 60_000,
  tab: 'tab1',
  rules: DEFAULT_RULES,
  seats,
  game: createGame(players, DEFAULT_RULES),
  setup: { players, rules: DEFAULT_RULES },
  ...over,
});

test('a recently saved room with a game in progress can be picked back up', () => {
  const r = readHostedRoom(room(), now);
  assert.ok(r);
  assert.equal(r.code, 'AP6U7');
  assert.equal(r.game?.players[1].remote, 'token-kevin-0001');
});

test('a waiting room with no game can be picked back up too', () => {
  assert.ok(readHostedRoom(room({ game: null, setup: null }), now));
});

test('an old saved room is not offered', () => {
  assert.equal(readHostedRoom(room({ savedAt: now - HOSTED_FOR_MS - 1 }), now), null);
});

test('a saved room that does not add up is ignored', () => {
  assert.equal(readHostedRoom(null, now), null);
  assert.equal(readHostedRoom(room({ v: 2 }), now), null);
  assert.equal(readHostedRoom(room({ code: 'nope!' }), now), null);
  assert.equal(readHostedRoom(room({ seats: [seats[1], seats[0]] }), now), null);
  assert.equal(readHostedRoom(room({ seats: [seats[0], { ...seats[1], token: '' }, seats[2]] }), now), null);
  // The game's players must match the seats, so nobody's seat goes to the wrong phone.
  assert.equal(readHostedRoom(room({ seats: [seats[0], { ...seats[1], token: 'someone-else' }, seats[2]] }), now), null);
  assert.equal(readHostedRoom(room({ setup: null }), now), null);
});

class FakeLink implements Link {
  sent: HostMessage[] = [];
  send(m: HostMessage) {
    this.sent.push(JSON.parse(JSON.stringify(m)));
  }
  close() {}
}

test('a picked-up room keeps every seat, and a returning phone takes back its own', () => {
  const host = new HostSession('Andrea', DEFAULT_RULES, { change: () => {}, action: () => {} });
  host.restore(seats, true);
  assert.equal(host.seats.length, 3);
  assert.deepEqual(host.connected(), []);
  const link = new FakeLink();
  host.open(link);
  host.receive(link, { t: 'hello', v: PROTOCOL, name: 'Kevin', token: 'token-kevin-0001' });
  assert.equal(link.sent[0].t, 'welcome');
  assert.deepEqual(host.connected(), ['token-kevin-0001']);
  // A stranger can't take a seat in a game that's under way.
  const other = new FakeLink();
  host.open(other);
  host.receive(other, { t: 'hello', v: PROTOCOL, name: 'Zed', token: 'token-zed-00001' });
  assert.equal(other.sent[0].t, 'refused');
});
