/**
 * The message boards behind the backup way (backup.ts): public Nostr relays,
 * which anyone may use without an account and which many different people run.
 *
 * Every note is locked (AES-GCM) with a key made from the room's code, and is
 * marked as one the relays pass on but don't keep. Several relays carry each
 * note, so one that's down doesn't matter. Relays want every note signed, so
 * each page makes up a key for that, which says nothing about who it is.
 * https://github.com/nostr-protocol/nips/blob/master/01.md
 *
 * The usual answer to phones that can't reach each other is a TURN relay, but
 * those need an account and a key. The one that didn't, Metered's Open Relay,
 * stopped answering in December 2026.
 */
import type { Board } from './backup.ts';

export const RELAYS = ['wss://relay.primal.net', 'wss://nos.lol', 'wss://offchain.pub', 'wss://relay.snort.social'];
/** An "ephemeral" kind of event: relays hand it on and forget it. */
const KIND = 24_444;
/** Makes guessing codes slow. */
const ROUNDS = 150_000;
/** A relay that doesn't answer a question for this long gets a new connection. */
const DEAF_MS = 8000;
/** Ask a quiet relay something this often, to find out whether the connection still works. */
const PROBE_MS = 25_000;
/** ... and this soon after leaving a note with one that then said nothing. */
const NOTED_MS = 3000;
const LONGEST = 60_000;

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
const utf8 = (text: string) => new TextEncoder().encode(text);

export interface Keys {
  key: CryptoKey;
  topic: string;
}

/** From the room's code: the key that locks the notes, and the name they're left under. */
export async function keysFor(code: string, rounds: number = ROUNDS): Promise<Keys> {
  const secret = await crypto.subtle.importKey('raw', utf8(code), 'PBKDF2', false, ['deriveBits']);
  const bits = new Uint8Array(
    await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: utf8('ten-thousand-bk/1'), iterations: rounds }, secret, 384),
  );
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), 'AES-GCM', false, ['encrypt', 'decrypt']);
  return { key, topic: hex(bits.slice(32)) };
}

export async function lock(key: CryptoKey, value: unknown): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const locked = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, utf8(JSON.stringify(value))));
  let text = '';
  for (const b of iv) text += String.fromCharCode(b);
  for (const b of locked) text += String.fromCharCode(b);
  return btoa(text);
}

/** Opens a locked note, or returns null when it isn't one of this room's. */
export async function unlock(key: CryptoKey, text: unknown): Promise<unknown> {
  try {
    if (typeof text !== 'string' || text.length > LONGEST) return null;
    const bytes = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    return JSON.parse(new TextDecoder().decode(plain));
  } catch {
    return null;
  }
}

/** The last room's keys, so getting back in doesn't have to work them out again. */
let known: { code: string; keys: Promise<Keys> } | null = null;
function keysOf(code: string): Promise<Keys> {
  if (known?.code !== code) known = { code, keys: keysFor(code) };
  return known.keys;
}

/** Turns locked text into a signed event, ready to send to a relay. */
type Sign = (tag: string, content: string) => Promise<string>;

async function signer(): Promise<Sign> {
  const { schnorr, utils } = await import('@noble/secp256k1');
  const secret = utils.randomSecretKey();
  const pubkey = hex(schnorr.getPublicKey(secret));
  return async (tag, content) => {
    const created_at = Math.floor(Date.now() / 1000);
    const tags = [['x', tag]];
    const id = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(JSON.stringify([0, pubkey, created_at, KIND, tags, content]))));
    const sig = hex(await schnorr.signAsync(id, secret));
    return JSON.stringify(['EVENT', { id: hex(id), pubkey, created_at, kind: KIND, tags, content, sig }]);
  };
}

interface Line {
  socket: WebSocket;
  fails: number;
  retryAt: number;
  /** When the relay last said something, since when it owes an answer (0 when it doesn't), and when it was last given a note. */
  heardAt: number;
  askedAt: number;
  notedAt: number;
}

/** Opens the boards for a room. The host reads what guests leave, and the other way around. */
export function openBoards(
  code: string,
  side: 'host' | 'guest',
  on: { note(raw: unknown): void; up(): void },
  relays: readonly string[] = RELAYS,
): Board {
  const lines = new Map<string, Line>();
  const seen = new Set<string>();
  let stopped = false;
  let ready: (Keys & { sign: Sign }) | null = null;
  const tagOf = (reader: 'host' | 'guest') => `${ready!.topic}${reader === 'host' ? 'h' : 'g'}`;

  const read = async (line: Line, data: unknown) => {
    line.heardAt = Date.now();
    line.askedAt = 0;
    let parts: unknown;
    try {
      parts = JSON.parse(String(data));
    } catch {
      return;
    }
    if (!Array.isArray(parts) || parts[0] !== 'EVENT' || !ready) return;
    const event = parts[2] as { id?: unknown; content?: unknown } | undefined;
    // The same note comes from every relay.
    if (typeof event?.id !== 'string' || seen.has(event.id)) return;
    seen.add(event.id);
    if (seen.size > 1000) for (const id of [...seen].slice(0, 500)) seen.delete(id);
    const note = await unlock(ready.key, event.content);
    if (!stopped && note !== null) on.note(note);
  };

  const ask = (line: Line, name: string, filter: object) => {
    line.socket.send(JSON.stringify(['REQ', name, filter]));
    line.askedAt ||= Date.now();
  };

  const connect = (url: string, fails = 0) => {
    if (stopped || !ready) return;
    let socket: WebSocket;
    try {
      socket = new WebSocket(url);
    } catch {
      return;
    }
    const now = Date.now();
    const line: Line = { socket, fails: fails + 1, retryAt: now + Math.min(1500 * 2 ** fails, 60_000), heardAt: now, askedAt: 0, notedAt: 0 };
    lines.set(url, line);
    socket.onopen = () => {
      if (stopped || lines.get(url) !== line) {
        socket.close();
        return;
      }
      line.fails = 0;
      // Phones' clocks can be a little apart, so look back further than needed.
      ask(line, 'room', { kinds: [KIND], '#x': [tagOf(side)], since: Math.floor(Date.now() / 1000) - 600 });
      on.up();
    };
    socket.onmessage = (e) => void read(line, e.data);
  };

  const begin = async () => {
    const [keys, sign] = await Promise.all([keysOf(code), signer()]);
    if (stopped) return;
    ready = { ...keys, sign };
    for (const url of relays) connect(url);
  };
  begin().catch(() => {
    /* an old browser without what this needs: the direct way is all there is */
  });

  const tick = setInterval(() => {
    const now = Date.now();
    for (const [url, line] of lines) {
      const { socket } = line;
      const deaf = line.askedAt > 0 && now - line.askedAt > DEAF_MS;
      if (socket.readyState > 1 || deaf || (socket.readyState === 0 && now - line.retryAt > DEAF_MS)) {
        if (now < line.retryAt) continue;
        connect(url, line.fails);
        socket.close();
      } else if (socket.readyState === 1 && !line.askedAt) {
        const quiet = now - line.heardAt > PROBE_MS || (line.notedAt > line.heardAt && now - line.notedAt > NOTED_MS);
        // Asks for a note that doesn't exist. A relay that's there answers that it has none.
        if (quiet) ask(line, 'probe', { ids: ['0'.repeat(64)], limit: 1 });
      }
    }
  }, 1000);

  return {
    post(note, reader) {
      if (!ready || stopped) return;
      const { key, sign } = ready;
      void lock(key, note)
        .then((content) => sign(tagOf(side === 'guest' || reader === 'hosts' ? 'host' : 'guest'), content))
        .then((text) => {
          for (const line of lines.values()) {
            if (line.socket.readyState !== 1) continue;
            line.socket.send(text);
            line.notedAt = Date.now();
          }
        })
        .catch(() => {
          /* sent again when nobody confirms it */
        });
    },
    up: () => [...lines.values()].some((l) => l.socket.readyState === 1),
    wake() {
      for (const [url, { socket }] of [...lines]) {
        connect(url);
        socket.close();
      }
    },
    stop() {
      stopped = true;
      clearInterval(tick);
      for (const { socket } of lines.values()) socket.close();
    },
  };
}
