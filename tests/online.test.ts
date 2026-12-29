import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/engine/rules.ts';
import { DEFAULT_RULES } from '../src/engine/types.ts';
import { cleanIndices } from '../src/lib/play.ts';
import type { Link } from '../src/online/host.ts';
import { HostSession } from '../src/online/host.ts';
import type { HostMessage, Snapshot } from '../src/online/protocol.ts';
import { CODE_ALPHABET, CODE_LENGTH, isCode, joinLink, newCode, normalizeCode, PROTOCOL, readGuestMessage, readHostMessage, turnKeyOf } from '../src/online/protocol.ts';

class FakeLink implements Link {
  sent: HostMessage[] = [];
  closed = false;
  send(m: HostMessage) {
    this.sent.push(JSON.parse(JSON.stringify(m)));
  }
  close() {
    this.closed = true;
  }
  last<T extends HostMessage['t']>(t: T) {
    return [...this.sent].reverse().find((m) => m.t === t) as Extract<HostMessage, { t: T }> | undefined;
  }
}

function setup() {
  const actions: [string, unknown][] = [];
  let changes = 0;
  const host = new HostSession('Kevin', DEFAULT_RULES, {
    change: () => changes++,
    action: (token, m) => actions.push([token, m]),
  });
  const join = (name: string, token = `token-${name}-0001`) => {
    const link = new FakeLink();
    host.open(link);
    host.receive(link, { t: 'hello', v: PROTOCOL, name, token });
    return link;
  };
  return { host, actions, join, changes: () => changes };
}

const snap = (): Snapshot => ({
  game: createGame([{ name: 'Kevin', kind: 'human', level: 'normal' }, { name: 'Ann', kind: 'human', level: 'normal', remote: 'token-Ann-0001' }]),
  rolling: false,
  botPick: null,
  message: null,
  selection: [],
  connected: ['token-Ann-0001'],
});

test('room codes use only easy-to-read characters', () => {
  for (let i = 0; i < 200; i++) {
    const code = newCode();
    assert.equal(code.length, CODE_LENGTH);
    assert.ok([...code].every((c) => CODE_ALPHABET.includes(c)), code);
    assert.ok(isCode(code));
  }
  assert.ok(!/[01IOL]/.test(CODE_ALPHABET), 'no 0/O or 1/I/L to confuse');
});

test('typed codes are tidied up', () => {
  assert.equal(normalizeCode(' ab-cd e '), 'ABCDE');
  assert.equal(normalizeCode('abcdefgh'), 'ABCDE');
  assert.equal(normalizeCode('a b'), 'AB');
  assert.equal(isCode('AB'), false);
});

test('the join link carries the code and drops anything else in the address', () => {
  assert.equal(joinLink('ABCDE', 'https://bell-kevin.github.io/ten-thousand/?x=1#top'), 'https://bell-kevin.github.io/ten-thousand/?join=ABCDE');
});

test('a phone that says hello gets a seat, a welcome and the waiting room', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  assert.deepEqual(ann.sent[0], { t: 'welcome', token: 'token-Ann-0001' });
  const lobby = ann.last('lobby')!;
  assert.deepEqual(
    lobby.seats.map((s) => [s.kind, s.name]),
    [
      ['host', 'Kevin'],
      ['guest', 'Ann'],
    ],
  );
  assert.equal(lobby.rules.target, 10000);
  assert.deepEqual(host.connected(), ['token-Ann-0001']);
});

test('everyone in the room hears about each change', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  join('Bo');
  host.addBot('hard');
  assert.deepEqual(
    ann.last('lobby')!.seats.map((s) => s.name),
    ['Kevin', 'Ann', 'Bo', 'Ada'],
  );
  host.setRules({ ...DEFAULT_RULES, target: 5000 });
  assert.equal(ann.last('lobby')!.rules.target, 5000);
});

test('names are kept apart and trimmed', () => {
  const { host, join } = setup();
  join('Kevin', 'token-a-00000001');
  join('  A very long name indeed  ', 'token-b-00000001');
  assert.equal(host.seats[1].name, 'Kevin 2');
  assert.equal(host.seats[2].name, 'A very long na');
});

test('a full room turns the seventh player away', () => {
  const { host, join } = setup();
  for (let i = 0; i < 5; i++) join(`P${i}`);
  assert.equal(host.seats.length, 6);
  const late = join('Late');
  assert.equal(late.last('refused')?.reason, 'That game is full (6 players).');
  assert.equal(host.seats.length, 6);
});

test('a different version is turned away', () => {
  const { host } = setup();
  const link = new FakeLink();
  host.open(link);
  host.receive(link, { t: 'hello', v: PROTOCOL + 1, name: 'Old', token: 'token-old-00001' });
  assert.ok(link.last('refused'));
  assert.equal(host.seats.length, 1);
});

test('leaving the waiting room frees the seat', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  host.drop(ann);
  assert.equal(host.seats.length, 1);
});

test('the host can remove a computer or send a phone away', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  host.addBot();
  host.remove(2);
  assert.equal(host.seats.length, 2);
  host.remove(1);
  assert.equal(host.seats.length, 1);
  assert.ok(ann.last('refused'));
  host.remove(0);
  assert.equal(host.seats.length, 1, 'the host stays');
});

test('players for the game carry each phone token', () => {
  const { host, join } = setup();
  join('Ann');
  host.addBot('easy');
  assert.deepEqual(host.players(), [
    { name: 'Kevin', kind: 'human', level: 'normal' },
    { name: 'Ann', kind: 'human', level: 'normal', remote: 'token-Ann-0001' },
    { name: 'Ada', kind: 'bot', level: 'easy' },
  ]);
});

test('taps reach the game only from welcomed phones and only once it has started', () => {
  const { host, join, actions } = setup();
  const ann = join('Ann');
  host.receive(ann, { t: 'act', act: 'roll' });
  assert.equal(actions.length, 0, 'not started yet');
  host.start();
  host.receive(ann, { t: 'act', act: 'keep', indices: [0, 1] });
  host.receive(ann, { t: 'select', indices: [2] });
  host.receive(ann, { t: 'act', act: 'cheat' });
  assert.deepEqual(actions, [
    ['token-Ann-0001', { t: 'act', act: 'keep', indices: [0, 1] }],
    ['token-Ann-0001', { t: 'select', indices: [2] }],
  ]);
  const stranger = new FakeLink();
  host.open(stranger);
  host.receive(stranger, { t: 'act', act: 'roll' });
  assert.equal(actions.length, 2);
});

test('after the start new phones are turned away, but a dropped phone can come back', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  host.start();
  host.broadcast(snap());
  assert.ok(ann.last('state'));
  assert.ok(join('Late', 'token-late-0001').last('refused'));

  host.drop(ann);
  assert.equal(host.seats[1].connected, false, 'the seat is kept');
  assert.deepEqual(host.connected(), []);

  const back = join('Ann', 'token-Ann-0001');
  assert.equal(back.sent[0].t, 'welcome');
  assert.ok(back.last('state'), 'gets the game straight away');
  assert.deepEqual(host.connected(), ['token-Ann-0001']);
});

test('a phone that reconnects before the old link notices keeps its seat', () => {
  const { host, join } = setup();
  const first = join('Ann');
  host.start();
  const second = join('Ann', 'token-Ann-0001');
  assert.ok(first.closed, 'the old link is closed');
  host.drop(first);
  assert.deepEqual(host.connected(), ['token-Ann-0001']);
  assert.ok(!second.closed);
});

test('back to the waiting room after a game drops phones that left', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  join('Bo');
  host.start();
  host.drop(ann);
  host.backToLobby();
  assert.deepEqual(
    host.seats.map((s) => s.name),
    ['Kevin', 'Bo'],
  );
  assert.equal(host.started, false);
});

test('closing the room tells everyone', () => {
  const { host, join } = setup();
  const ann = join('Ann');
  host.close();
  assert.ok(ann.last('closed'));
});

test('messages from other phones are checked before use', () => {
  assert.equal(readGuestMessage(null), null);
  assert.equal(readGuestMessage('hello'), null);
  assert.equal(readGuestMessage({ t: 'hello', token: 'short' }), null);
  assert.deepEqual(readGuestMessage({ t: 'hello', v: 1, name: 42, token: 'abcdefgh12' }), { t: 'hello', v: 1, name: '', token: 'abcdefgh12' });
  assert.equal(readGuestMessage({ t: 'act', act: 'delete' }), null);
  assert.deepEqual(cleanIndices([0, 0, 5, 6, -1, 2.5, '3', 3]), [0, 5, 3]);
  assert.deepEqual(cleanIndices('nope'), []);
  assert.deepEqual(cleanIndices([0, 1, 2, 3, 4, 5, 0]), [0, 1, 2, 3, 4, 5]);
  assert.deepEqual(cleanIndices(new Array(50).fill(1)), []);

  assert.equal(readHostMessage({ t: 'state', snap: { game: { players: [], dice: [] } } }), null);
  assert.ok(readHostMessage({ t: 'state', snap: snap() }));
  assert.equal(readHostMessage({ t: 'refused', reason: 'x'.repeat(500) })!.t, 'refused');
  assert.equal(readHostMessage({ t: 'whatever' }), null);
});

test('a tap says where the game stood, so one that arrives twice counts once', () => {
  const g = createGame([{ name: 'Kevin', kind: 'human', level: 'normal' }, { name: 'Ann', kind: 'human', level: 'normal' }]);
  assert.equal(turnKeyOf(g), `${g.turn}:0:ready`);
  assert.deepEqual(readGuestMessage({ t: 'act', act: 'roll', at: '3:1:choosing' }), { t: 'act', act: 'roll', indices: undefined, at: '3:1:choosing' });
  // Older versions leave it out, and are still understood.
  assert.deepEqual(readGuestMessage({ t: 'act', act: 'roll' }), { t: 'act', act: 'roll', indices: undefined });
  assert.deepEqual(readGuestMessage({ t: 'act', act: 'roll', at: 5 }), { t: 'act', act: 'roll', indices: undefined });
});
