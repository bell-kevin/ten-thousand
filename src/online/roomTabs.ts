/**
 * Asks the game's other tabs and windows in this browser whether one of them
 * is hosting a given room right now. A tab that's hosting answers at once; a
 * closed or reloaded one can't, so a host who reopens the game is offered
 * their room straight away, while a second tab of a room that's still open
 * isn't.
 *
 * Uses BroadcastChannel where the browser has it (Safari 15.4 and later,
 * Chrome, Firefox, and the Android browsers built on them), and storage
 * events otherwise.
 */
const CHANNEL = 'ten-thousand-rooms';
const WHO_KEY = 'ten-thousand:room-who';
const MINE_KEY = 'ten-thousand:room-mine';

type Message = { t: 'who'; code: string; id: string } | { t: 'mine'; code: string; id: string };

let holding: string | null = null;
let channel: BroadcastChannel | null = null;
let listening = false;

function isMessage(m: unknown): m is Message {
  const x = m as Message;
  return !!x && (x.t === 'who' || x.t === 'mine') && typeof x.code === 'string' && typeof x.id === 'string';
}

function answer(m: Message, reply: (r: Message) => void): void {
  if (m.t === 'who' && holding && m.code === holding) reply({ t: 'mine', code: holding, id: m.id });
}

function setUp(): void {
  if (listening) return;
  listening = true;
  if (typeof BroadcastChannel !== 'undefined') {
    channel = new BroadcastChannel(CHANNEL);
    channel.addEventListener('message', (e) => {
      if (isMessage(e.data)) answer(e.data, (r) => channel?.postMessage(r));
    });
    return;
  }
  window.addEventListener('storage', (e) => {
    if (e.key !== WHO_KEY || !e.newValue) return;
    try {
      const m: unknown = JSON.parse(e.newValue);
      if (isMessage(m)) answer(m, (r) => localStorage.setItem(MINE_KEY, JSON.stringify(r)));
    } catch {
      /* not ours */
    }
  });
}

/** Tells the other tabs which room this tab is hosting (null when none). */
export function holdRoom(code: string | null): void {
  holding = code;
  if (code) setUp();
}

/** True if another tab or window of this browser answers that it's hosting this room. */
export function hostedElsewhere(code: string, waitMs = 400): Promise<boolean> {
  setUp();
  const id = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    let done = false;
    const finish = (yes: boolean) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      if (ask) ask.close();
      window.removeEventListener('storage', onStorage);
      resolve(yes);
    };
    const timer = window.setTimeout(() => finish(false), waitMs);
    let ask: BroadcastChannel | null = null;
    const onStorage = (e: StorageEvent) => {
      if (e.key !== MINE_KEY || !e.newValue) return;
      try {
        const m: unknown = JSON.parse(e.newValue);
        if (isMessage(m) && m.t === 'mine' && m.id === id) finish(true);
      } catch {
        /* not ours */
      }
    };
    const question: Message = { t: 'who', code, id };
    if (typeof BroadcastChannel !== 'undefined') {
      // A channel of its own, so this tab's own answer (if it holds the room) doesn't count.
      ask = new BroadcastChannel(CHANNEL);
      ask.addEventListener('message', (e) => {
        if (isMessage(e.data) && e.data.t === 'mine' && e.data.id === id) finish(true);
      });
      ask.postMessage(question);
    } else {
      window.addEventListener('storage', onStorage);
      try {
        localStorage.setItem(WHO_KEY, JSON.stringify({ ...question, at: Date.now() }));
      } catch {
        finish(false);
      }
    }
  });
}
