import assert from 'node:assert/strict';
import { afterEach, beforeEach, mock, test } from 'node:test';
import type { Board, GuestBackup, HostBackup, OpenBoard } from '../src/online/backup.ts';
import { guestBackup, hostBackup, NO_BOARD_MS, NOBODY_MS, SILENT_MS } from '../src/online/backup.ts';
import type { Link } from '../src/online/host.ts';
import { HostSession } from '../src/online/host.ts';
import type { GuestMessage, HostMessage, Snapshot } from '../src/online/protocol.ts';
import { PROTOCOL } from '../src/online/protocol.ts';
import { DEFAULT_RULES } from '../src/engine/types.ts';
import { createGame } from '../src/engine/rules.ts';

/** Message boards that can lose, repeat and delay what's posted, on made-up time. */
class Boards {
  loss = 0;
  posted: { side: string; note: Record<string, unknown> }[] = [];
  private users = new Set<{ side: string; on: Parameters<OpenBoard>[1]; up: boolean }>();
  private seed = 7;
  down = false;

  private random() {
    this.seed = (this.seed * 1103515245 + 12345) % 2147483648;
    return this.seed / 2147483648;
  }

  open: OpenBoard = (side, on): Board => {
    const user = { side, on, up: false };
    this.users.add(user);
    const listen = () => {
      if (this.down || !this.users.has(user)) return;
      user.up = true;
      on.up();
    };
    setTimeout(listen, 100);
    return {
      post: (note, reader) => {
        if (!user.up) return;
        const to = side === 'guest' || reader === 'hosts' ? 'host' : 'guest';
        const text = JSON.stringify(note);
        this.posted.push({ side, note: JSON.parse(text) });
        for (const other of this.users) {
          if (other === user || other.side !== to) continue;
          // Every relay passes it on, at its own speed. Here: twice, unless it's lost.
          if (this.random() < this.loss) continue;
          for (let copy = 0; copy < 2; copy++) {
            setTimeout(() => this.users.has(other) && other.up && other.on.note(JSON.parse(text)), 20 + this.random() * 300);
          }
        }
      },
      up: () => user.up,
      wake: () => {
        user.up = false;
        setTimeout(listen, 100);
      },
      stop: () => {
        user.up = false;
        this.users.delete(user);
      },
    };
  };
}

const wait = (ms: number) => {
  for (let t = 0; t < ms; t += 10) mock.timers.tick(10);
};

let boards: Boards;
const running: { stop(): void }[] = [];
beforeEach(() => {
  mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_800_000_000_000 });
  boards = new Boards();
});
afterEach(() => {
  running.splice(0).forEach((r) => r.stop());
  mock.timers.reset();
});

function room(name = 'Kevin') {
  const taps: [string, GuestMessage][] = [];
  const session = new HostSession(name, DEFAULT_RULES, { change: () => {}, action: (token, m) => taps.push([token, m]) });
  const state = { replaced: false };
  const links = new Set<Link>();
  const backup: HostBackup = hostBackup(boards.open, {
    open: (l) => (links.add(l), session.open(l)),
    receive: (l, raw) => session.receive(l, raw),
    drop: (l) => (links.delete(l), session.drop(l)),
    replaced: () => (state.replaced = true),
  });
  running.push(backup);
  return { session, backup, taps, state, links };
}

let ids = 0;
function phone(name: string, token = `token-${name}-0001`) {
  const heard: HostMessage[] = [];
  const state = { opened: false, closed: null as string | null };
  const backup: GuestBackup = guestBackup(
    boards.open,
    {
      open: () => {
        state.opened = true;
        backup.send({ t: 'hello', v: PROTOCOL, name, token });
      },
      message: (raw) => heard.push(raw as HostMessage),
      close: (why) => (state.closed = why),
    },
    `phone-${++ids}-abcdef`,
  );
  running.push(backup);
  const last = <T extends HostMessage['t']>(t: T) => [...heard].reverse().find((m) => m.t === t) as Extract<HostMessage, { t: T }> | undefined;
  return { ...backup, token, heard, state, last };
}

const PLAYERS = ['Ann', 'Bo', 'Cy', 'Di', 'Ed'];
function snapshot(turn: number): Snapshot {
  const game = createGame([
    { name: 'Kevin', kind: 'human', level: 'normal' },
    ...PLAYERS.map((name) => ({ name, kind: 'human' as const, level: 'normal' as const, remote: `token-${name}-0001` })),
  ]);
  return { game: { ...game, turn }, rolling: false, botPick: null, message: null, selection: [], connected: [] };
}

test('five phones join over the backup, and see the room and the game', () => {
  const { session, links } = room();
  wait(500);
  const phones = PLAYERS.map((name) => phone(name));
  wait(3000);
  assert.ok(phones.every((p) => p.state.opened));
  assert.deepEqual(session.seats.map((s) => s.name).sort(), [...PLAYERS, 'Kevin'].sort());
  for (const p of phones) {
    assert.equal(p.last('welcome')?.token, p.token);
    assert.equal(p.last('lobby')?.seats.length, 6);
  }
  assert.equal(links.size, 5);
  session.start();
  session.broadcast(snapshot(3));
  wait(1000);
  for (const p of phones) assert.equal(p.last('state')?.snap.game.turn, 3);
});

test('a change for everyone travels as one note, and only the newest one counts', () => {
  const { session } = room();
  wait(300);
  const phones = PLAYERS.map((name) => phone(name));
  wait(4000);
  session.start();
  session.broadcast(snapshot(1));
  wait(2000);
  const before = boards.posted.length;
  for (let turn = 2; turn <= 6; turn++) session.broadcast(snapshot(turn));
  wait(400);
  const notes = boards.posted.slice(before).filter((p) => p.side === 'host');
  assert.equal(notes.length, 1);
  assert.equal((notes[0].note.to as string[]).length, 5);
  wait(400);
  for (const p of phones) assert.equal(p.last('state')?.snap.game.turn, 6);
});

test('with half of all notes lost, every tap arrives once and in order, and every phone ends up with the last state', () => {
  const { session, taps } = room();
  const phones = PLAYERS.map((name) => phone(name));
  wait(3000);
  assert.ok(phones.every((p) => p.last('welcome')));
  boards.loss = 0.5;
  session.start();
  const sent: string[] = [];
  for (let i = 0; i < 30; i++) {
    const p = phones[i % phones.length];
    p.send({ t: 'act', act: 'keep', indices: [i] });
    sent.push(`${p.token}:${i}`);
    session.broadcast(snapshot(i));
    wait(700);
  }
  wait(30_000);
  const got = taps.map(([token, m]) => `${token}:${(m as { indices: number[] }).indices[0]}`);
  for (const p of phones) assert.deepEqual(got.filter((g) => g.startsWith(p.token)), sent.filter((g) => g.startsWith(p.token)));
  for (const p of phones) assert.equal(p.last('state')?.snap.game.turn, 29);
  assert.equal(session.connected().length, 5);
});

test('a phone that leaves counts as away at once, and gets its seat back over a new link', () => {
  const { session } = room();
  const ann = phone('Ann');
  phone('Bo');
  wait(3000);
  session.start();
  session.broadcast(snapshot(4));
  wait(1000);
  ann.stop();
  wait(1000);
  assert.deepEqual(session.connected(), ['token-Bo-0001']);
  const back = phone('Ann');
  wait(2000);
  assert.deepEqual(session.connected().sort(), ['token-Ann-0001', 'token-Bo-0001']);
  assert.equal(back.last('state')?.snap.game.turn, 4);
});

test('silence without a goodbye is noticed too, and quiet phones that are still there stay in', () => {
  const { session } = room();
  phone('Bo');
  let cut = false;
  const inner = boards.open;
  // Ann's board swallows everything once it's cut, both ways.
  const flaky: OpenBoard = (side, on) => {
    const board = inner(side, { ...on, note: (raw) => cut || on.note(raw) });
    return { ...board, post: (note, reader) => void (cut || board.post(note, reader)) };
  };
  const ann: GuestBackup = guestBackup(flaky, { open: () => ann.send({ t: 'hello', v: PROTOCOL, name: 'Ann', token: 'token-Ann-0001' }), message: () => {}, close: () => {} }, 'phone-ann-abcdef');
  running.push(ann);
  wait(3000);
  session.start();
  assert.equal(session.connected().length, 2);
  cut = true;
  wait(SILENT_MS - 12_000);
  assert.equal(session.connected().length, 2, 'not so soon');
  wait(16_000);
  assert.deepEqual(session.connected(), ['token-Bo-0001']);
  wait(120_000);
  assert.deepEqual(session.connected(), ['token-Bo-0001']);
});

test('when the host opens the room again on a new page, the phones hear it at once and the old page steps aside', () => {
  const old = room();
  const ann = phone('Ann');
  wait(3000);
  assert.ok(ann.last('welcome'));
  const fresh = room();
  wait(1000);
  assert.equal(ann.state.closed, 'gone');
  assert.equal(old.state.replaced, true);
  assert.equal(fresh.state.replaced, false);
  const back = phone('Ann');
  wait(1500);
  assert.ok(back.last('welcome'));
  assert.equal(fresh.session.seats.length, 2);
});

test('when a phone comes in on a newer link, its older link is told that it is gone', () => {
  const { session } = room();
  const ann = phone('Ann');
  wait(3000);
  session.start();
  const newer = phone('Ann');
  wait(2000);
  assert.equal(ann.state.closed, 'gone');
  assert.equal(newer.state.closed, null);
  assert.deepEqual(session.connected(), ['token-Ann-0001']);
});

test('a refused phone hears why, and a closed room says goodbye to everyone', () => {
  const { session, backup } = room();
  const ann = phone('Ann');
  wait(3000);
  session.start();
  const late = phone('Zed');
  wait(3000);
  assert.match(late.last('refused')!.reason, /already started/);
  assert.equal(late.state.closed, 'gone');
  session.close();
  backup.stop();
  wait(1500);
  assert.ok(ann.last('closed'));
  assert.equal(ann.state.closed, 'gone');
});

test('says nobody is there when no host answers, and says so when no board can be reached', () => {
  const alone = phone('Ann');
  wait(NOBODY_MS - 500);
  assert.equal(alone.state.closed, null);
  wait(1500);
  assert.equal(alone.state.closed, 'nobody');
  boards.down = true;
  const cutOff = phone('Bo');
  wait(NO_BOARD_MS + 1000);
  assert.equal(cutOff.state.closed, 'boards');
});

test('a host whose page slept does not count everyone out when it wakes', () => {
  const { session, backup } = room();
  phone('Ann');
  wait(3000);
  session.start();
  // Time jumps, as it does for a page the phone has put to sleep.
  mock.timers.setTime(Date.now() + 60_000);
  backup.wake();
  wait(5000);
  assert.equal(session.connected().length, 1);
});

test('notes that make no sense are ignored', () => {
  const { session } = room();
  const { post } = boards.open('guest', { note: () => {}, up: () => {} });
  wait(300);
  for (const bad of [null, 5, 'x', [], {}, { f: 'host' }, { f: 'abcdefgh', h: 'x' }, { f: 'abcdefgh', h: 0, n: 1, a: 0, k: 'no' }, { f: 'abcdefgh', h: 1, n: 1, a: 0, k: [['x', 1]] }]) post(bad);
  wait(1000);
  assert.equal(session.seats.length, 1);
});
