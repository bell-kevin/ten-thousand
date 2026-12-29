/**
 * The backup way between the host's phone and a joined phone, for when the
 * two can't reach each other directly. That's common on mobile data.
 *
 * Both sides leave notes for each other on public message boards (boards.ts
 * does the posting and the locking). A note can get lost, come twice or come
 * late, so this file makes a dependable link out of them: every message has a
 * number, every note repeats whatever the other side hasn't confirmed yet, and
 * a message that already arrived is skipped. It knows nothing about the
 * network, so the tests can drive it with boards that lose half of what's
 * posted.
 *
 * The idea comes from Connect 4 (https://github.com/bell-kevin/connect4game).
 */
import type { Link } from './host.ts';
import type { GuestMessage, HostMessage } from './protocol.ts';

/** Where notes are left. Whatever is posted reaches the ones it's for, or gets lost. */
export interface Board {
  /** Leaves a note for the other side, or for another page that hosts the same room. */
  post(note: unknown, reader?: 'hosts'): void;
  /** True while at least one board is listening. */
  up(): boolean;
  /** The page is back after being away, or on another network: connect again, in case the old connections died. */
  wake(): void;
  stop(): void;
}

export type OpenBoard = (side: 'host' | 'guest', on: { note(raw: unknown): void; up(): void }) => Board;

/** A message and its number. */
type Item = [number, unknown];

/** What the host's phone posts, for one or more joined phones at once. */
interface HostNote {
  f: 'host';
  /** Which page is hosting: the time it opened the room. A higher one has taken over from a lower one. */
  h: number;
  /** Goes up with every note, so one that comes late is noticed. */
  n: number;
  to: string[];
  /** Messages not confirmed yet. */
  k: Item[];
  /** For each phone, the last of its messages that arrived. */
  a: Record<string, number>;
  /** Asks for a sign of life. */
  p?: 1;
  /** The link is over. */
  x?: 1;
}

/** What a joined phone posts. */
interface GuestNote {
  /** A name made up for this link. */
  f: string;
  /** The hosting page it's talking to, or 0 when it's still looking for one. */
  h: number;
  n: number;
  k: Item[];
  /** The last of the host's messages that arrived. */
  a: number;
  x?: 1;
}

/** Send what wasn't confirmed again after this long. */
export const RESEND_MS = 2500;
/** The host asks its phones for a sign of life this often. */
export const PING_MS = 10_000;
/** A phone that has been silent for this long has dropped out. */
export const SILENT_MS = 32_000;
/** Notes from one phone are at least this far apart, so a burst of changes travels as one. */
const GAP_MS = 250;
/** How soon something new goes out when nothing went out just before. */
const SOON_MS = 30;
/** How soon a message is confirmed when there's nothing else to say. */
const CONFIRM_MS = 500;
/** A joined phone knocks this often until the host answers. */
const KNOCK_MS = 1200;
/** With a board listening, a host that's there answers well within this. */
export const NOBODY_MS = 5000;
/** How long to wait for a board to listen at all. */
export const NO_BOARD_MS = 9000;
/** More phones than could ever sit at one table, so strangers can't fill up the host's memory. */
const MOST = 24;

const isRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isItems = (v: unknown): v is Item[] => Array.isArray(v) && v.length <= 100 && v.every((i) => Array.isArray(i) && typeof i[0] === 'number');

function readHostNote(raw: unknown): HostNote | null {
  if (!isRecord(raw) || raw.f !== 'host' || typeof raw.h !== 'number' || typeof raw.n !== 'number') return null;
  if (!Array.isArray(raw.to) || !isItems(raw.k) || !isRecord(raw.a)) return null;
  return raw as unknown as HostNote;
}

function readGuestNote(raw: unknown): GuestNote | null {
  if (!isRecord(raw) || typeof raw.f !== 'string' || raw.f === 'host' || raw.f.length < 8 || raw.f.length > 64) return null;
  if (typeof raw.h !== 'number' || typeof raw.n !== 'number' || typeof raw.a !== 'number' || !isItems(raw.k)) return null;
  return raw as unknown as GuestNote;
}

/** Collects what's new for a moment, then sends it as one note, with a little space between notes. */
function pacer(send: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let due = 0;
  let last = 0;
  return {
    in(ms: number) {
      const at = Math.max(Date.now() + ms, last + GAP_MS);
      if (timer !== undefined && due <= at) return;
      clearTimeout(timer);
      due = at;
      timer = setTimeout(() => {
        timer = undefined;
        last = Date.now();
        send();
      }, at - Date.now());
    },
    stop: () => clearTimeout(timer),
  };
}

/* ------------------------------ The host's side ------------------------------ */

export interface HostBackupEvents {
  open(link: Link): void;
  receive(link: Link, raw: unknown): void;
  drop(link: Link): void;
  /** Another page has taken this room over. */
  replaced(): void;
  /** A board has started to listen. */
  up?(): void;
}

export interface HostBackup {
  up(): boolean;
  wake(): void;
  stop(): void;
}

interface Mate {
  id: string;
  link: Link;
  heardAt: number;
  /** The number of its last note, and of the last message from it. */
  n: number;
  got: number;
  /** Messages it hasn't confirmed. */
  out: Item[];
  sentAt: number;
  /** Something new to say to it. */
  due: boolean;
}

const isView = (m: unknown) => isRecord(m) && (m.t === 'lobby' || m.t === 'state');

/** The host's phone: answers every phone that knocks, and keeps a link to each. */
export function hostBackup(open: OpenBoard, events: HostBackupEvents): HostBackup {
  // Which page this is. The fraction keeps two that open in the same millisecond apart.
  const h = Date.now() + Math.random();
  const mates = new Map<string, Mate>();
  let count = 0;
  let number = 0;
  let newest: unknown = null;
  let stopped = false;
  let pingedAt = Date.now();
  let toldAt = 0;
  let telling: ReturnType<typeof setTimeout> | undefined;
  let tickAt = Date.now();
  const farewells = new Map<string, number>();

  const post = (to: string[], k: Item[] = [], extra: Pick<HostNote, 'p' | 'x'> = {}) => {
    count = Math.max(count + 1, Date.now());
    const a: Record<string, number> = {};
    for (const id of to) a[id] = mates.get(id)?.got ?? 0;
    const note: HostNote = { f: 'host', h, n: count, to, k, a, ...extra };
    board.post(note);
    return note;
  };
  /** Says which page is hosting now, to phones still linked to an older one and to that older page. */
  const announce = () => {
    toldAt = Date.now();
    board.post(post([]), 'hosts');
  };

  /** Sends each phone what it's missing. Phones that are missing the same share a note. */
  const flush = (all: Pick<HostNote, 'p' | 'x'> | null = null) => {
    const now = Date.now();
    const notes = new Map<string, Mate[]>();
    for (const mate of mates.values()) {
      if (!mate.due && !all) continue;
      const key = mate.out.map(([s]) => s).join();
      notes.set(key, [...(notes.get(key) ?? []), mate]);
    }
    for (const group of notes.values()) {
      post(group.map((m) => m.id), group[0].out, all ?? {});
      for (const mate of group) {
        mate.due = false;
        mate.sentAt = now;
      }
    }
    if (all) pingedAt = now;
  };
  const pace = pacer(() => flush());

  const farewell = (id: string, out: Item[] = []) => {
    const now = Date.now();
    if (now - (farewells.get(id) ?? 0) < 2000) return;
    if (farewells.size > 100) farewells.clear();
    farewells.set(id, now);
    post([id], out, { x: 1 });
  };

  const welcome = (id: string): Mate => {
    const mate: Mate = { id, link: null as unknown as Link, heardAt: Date.now(), n: 0, got: 0, out: [], sentAt: 0, due: true };
    mate.link = {
      send: (message: HostMessage) => {
        if (mates.get(id) !== mate) return;
        // The same message to everyone keeps one number, so it can travel in one note.
        if (message !== newest) {
          newest = message;
          number++;
        }
        // Only the newest look at the room or the game matters.
        if (isView(message)) mate.out = mate.out.filter(([, m]) => !isView(m));
        mate.out.push([number, message]);
        mate.due = true;
        pace.in(SOON_MS);
      },
      close: () => {
        if (mates.get(id) !== mate) return;
        mates.delete(id);
        farewell(id, mate.out);
        events.drop(mate.link);
      },
    };
    mates.set(id, mate);
    events.open(mate.link);
    return mate;
  };

  const note = (raw: unknown) => {
    if (stopped) return;
    const other = readHostNote(raw);
    if (other) {
      if (other.h > h) {
        // The host opened the room again on a newer page, so this one steps aside.
        stopped = true;
        finish();
        events.replaced();
      } else if (other.h < h && Date.now() - toldAt > 3000) announce();
      return;
    }
    const m = readGuestNote(raw);
    if (!m) return;
    let mate = mates.get(m.f);
    if (m.h === 0) {
      if (m.x) return;
      if (!mate && mates.size >= MOST) return;
      mate ??= welcome(m.f);
      mate.heardAt = Date.now();
      mate.due = true;
      pace.in(0);
      return;
    }
    if (!mate || m.h !== h) {
      // It's talking to a page or a link that's gone: say so, and it starts afresh.
      if (!m.x) farewell(m.f);
      return;
    }
    mate.heardAt = Date.now();
    if (m.n <= mate.n) return;
    mate.n = m.n;
    mate.out = mate.out.filter(([s]) => s > m.a);
    let fresh = false;
    for (const [s, message] of m.k) {
      if (s <= mate.got) continue;
      mate.got = s;
      fresh = true;
      events.receive(mate.link, message);
      if (mates.get(m.f) !== mate) return;
    }
    if (m.x) {
      mates.delete(mate.id);
      events.drop(mate.link);
      return;
    }
    if (fresh) {
      mate.due = true;
      pace.in(CONFIRM_MS);
    }
  };

  const board = open('host', {
    note,
    up: () => {
      if (stopped) return;
      clearTimeout(telling);
      telling = setTimeout(announce, 150);
      for (const mate of mates.values()) mate.due = true;
      if (mates.size > 0) pace.in(0);
      events.up?.();
    },
  });

  const tick = setInterval(() => {
    const now = Date.now();
    // After a sleep, give everyone a moment to be heard before counting them out.
    if (now - tickAt > 5000) {
      for (const mate of mates.values()) mate.heardAt = Math.max(mate.heardAt, now - SILENT_MS + 12_000);
      pingedAt = 0;
    }
    tickAt = now;
    for (const mate of [...mates.values()]) {
      if (now - mate.heardAt > SILENT_MS) {
        mates.delete(mate.id);
        events.drop(mate.link);
      } else if (mate.out.length > 0 && now - mate.sentAt > RESEND_MS) {
        mate.due = true;
        pace.in(0);
      }
    }
    if (mates.size > 0 && now - pingedAt >= PING_MS) flush({ p: 1 });
  }, 1000);

  const finish = () => {
    clearInterval(tick);
    clearTimeout(telling);
    pace.stop();
    // Give the last notes a moment to be locked and sent.
    setTimeout(() => board.stop(), 600);
  };

  return {
    up: () => !stopped && board.up(),
    wake: () => {
      if (!stopped) board.wake();
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      flush({ x: 1 });
      mates.clear();
      finish();
    },
  };
}

/* ----------------------------- A joined phone's side ----------------------------- */

export interface GuestBackupEvents {
  /** The host's phone answered. */
  open(): void;
  message(raw: unknown): void;
  /** nobody: a board is listening but no host answers. boards: no board can be reached. gone: the host's page closed or replaced the link. */
  close(why: 'nobody' | 'boards' | 'gone'): void;
}

export interface GuestBackup {
  send(message: GuestMessage): void;
  stop(): void;
}

/** A joined phone: knocks until the host answers, then keeps a link to it. */
export function guestBackup(open: OpenBoard, events: GuestBackupEvents, id: string): GuestBackup {
  const began = Date.now();
  let h = 0;
  let count = 0;
  let number = 0;
  let out: Item[] = [];
  let sentAt = 0;
  /** The number of the host's last note, and of its last message. */
  let last = 0;
  let got = 0;
  let upAt = 0;
  let over = false;

  const flush = (bye = false) => {
    count = Math.max(count + 1, Date.now());
    sentAt = Date.now();
    board.post({ f: id, h, n: count, k: out, a: got, ...(bye ? { x: 1 as const } : {}) } satisfies GuestNote);
  };
  const pace = pacer(() => {
    if (!over) flush();
  });

  const finish = () => {
    over = true;
    clearInterval(tick);
    pace.stop();
    setTimeout(() => board.stop(), 600);
  };
  const close = (why: 'nobody' | 'boards' | 'gone') => {
    if (over) return;
    finish();
    events.close(why);
  };

  const note = (raw: unknown) => {
    const m = over ? null : readHostNote(raw);
    if (!m) return;
    if (h !== 0 && m.h > h) {
      close('gone');
      return;
    }
    if (!m.to.includes(id) || (h !== 0 && m.h < h)) return;
    if (h === 0) {
      if (m.x) return;
      h = m.h;
      events.open();
      if (over) return;
    }
    if (m.n <= last) return;
    last = m.n;
    const confirmed = m.a[id];
    if (typeof confirmed === 'number') out = out.filter(([s]) => s > confirmed);
    let fresh = false;
    for (const [s, message] of m.k) {
      if (s <= got) continue;
      got = s;
      fresh = true;
      events.message(message);
      if (over) return;
    }
    if (m.x) close('gone');
    else if (m.p) flush();
    else if (fresh) pace.in(CONFIRM_MS);
  };

  const board = open('guest', {
    note,
    up: () => {
      if (over) return;
      upAt ||= Date.now();
      // A knock, or whatever hasn't been confirmed yet.
      if (h === 0 || out.length > 0) flush();
    },
  });

  const tick = setInterval(() => {
    const now = Date.now();
    if (h === 0) {
      if (upAt ? now - upAt > NOBODY_MS : now - began > NO_BOARD_MS) close(upAt ? 'nobody' : 'boards');
      else if (upAt && now - sentAt >= KNOCK_MS) flush();
    } else if (out.length > 0 && now - sentAt > RESEND_MS) flush();
  }, 300);

  return {
    send: (message) => {
      if (over) return;
      // Only the last pick of dice matters, and one hello is enough.
      if (message.t !== 'act') out = out.filter(([, m]) => (m as GuestMessage).t !== message.t);
      out.push([++number, message]);
      pace.in(SOON_MS);
    },
    stop: () => {
      if (over) return;
      if (h !== 0) flush(true);
      finish();
    },
  };
}
