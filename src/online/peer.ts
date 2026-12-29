/**
 * The network for online play. There are two ways between the host's phone and
 * a joined phone, both free and with nothing to sign up for:
 *
 * - Directly, with PeerJS over WebRTC. Its free public server (0.peerjs.com)
 *   only introduces the phones. This is the first choice.
 * - The backup, for phones that can't reach each other directly, which is
 *   common on mobile data: locked notes on public message boards (backup.ts
 *   and boards.ts).
 *
 * A joined phone starts with the direct way, adds the backup when that doesn't
 * open quickly, and moves over to the direct way if it opens after all. The
 * host listens on both. Everything is loaded only when someone hosts or joins,
 * so the rest of the game stays light.
 */
import type { DataConnection, Peer } from 'peerjs';
import type { GuestBackup } from './backup.ts';
import { guestBackup, hostBackup } from './backup.ts';
import { openBoards } from './boards.ts';
import type { HostSession, Link } from './host.ts';
import type { GuestMessage } from './protocol.ts';
import { ADDRESS_SERVERS } from './ice.ts';
import { newCode, newToken, PEER_PREFIX } from './protocol.ts';

const loadPeer = () => import('peerjs').then((m) => m.Peer);
const PEER_OPTIONS = { debug: 0, config: { iceServers: ADDRESS_SERVERS } };

export const SERVER_DOWN = 'Can’t reach the free connection service. Check your internet connection and try again.';

const NO_SUCH_GAME = 'No game has that code right now. Check the code, and that the host still has the game open.';

const CANT_CONNECT =
  'Couldn’t connect to the host’s phone. Check that the host still has the game open on screen, then try again. If it keeps failing, try with both phones on the same Wi-Fi.';

/** The host's phone is known to the free server, but answers neither directly nor over the backup, which older versions don't have. */
export const OLDER_HOST =
  'Couldn’t reach the host’s phone. If the game is open on the host’s screen, that page may be an older version. Ask the host to reload it and tap Resume online game (or host again), then join again.';

const NO_BROWSER = 'This browser can’t play online. Try an up-to-date Chrome, Safari, Firefox or Edge.';

/** PeerJS errors about the line to the introduction server, not about the link between phones. */
const SERVER_TROUBLE = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected']);

const typeOf = (error: unknown): string => String((error as { type?: unknown } | null)?.type ?? '');

/** Nothing has come over a direct link for this long since the browser noticed: hang up. */
const HOST_QUIET_MS = 10_000;
const GUEST_QUIET_MS = 4000;

/**
 * When the other page is gone, browsers notice within seconds that nothing comes through any more,
 * but can keep the link open for minutes in case it does again. That would leave everyone waiting for
 * a player who has left, so hang up sooner. A phone that's still there just comes back in.
 */
function hangUpWhenQuiet(conn: DataConnection, ms: number): void {
  let timer: number | undefined;
  conn.on('iceStateChanged', (state) => {
    window.clearTimeout(timer);
    if (state === 'disconnected') timer = window.setTimeout(() => conn.close(), ms);
  });
}

/** A plain-words reason for a PeerJS error on the host's phone. */
function explain(type: string): string {
  if (type === 'browser-incompatible') return NO_BROWSER;
  return SERVER_TROUBLE.has(type) ? SERVER_DOWN : 'Something went wrong with the connection. Try again.';
}

/* ------------------------------ The host's phone ------------------------------ */

export interface HostNetwork {
  code: string;
  stop(): void;
}

export interface HostEvents {
  /** Something to tell the host about the room, or null when it's fine again. */
  problem(text: string | null): void;
  /** Another page has taken the room over. */
  replaced(): void;
}

/** How long to keep trying to take back a room's code after the host's page was closed. */
const TAKE_BACK_FOR_MS = 90_000;
/** With the backup listening, don't wait longer than this for the introduction server. */
const ENOUGH_MS = 5000;
/** Neither way works for this long: tell the host. */
const TROUBLE_AFTER_MS = 5000;

/** Waits under the room's code for phones to call directly, and keeps that up until it's stopped. */
function directDoor(code: string, session: HostSession, on: { up(): void; down(why: 'taken' | string): void }) {
  let peer: Peer | null = null;
  let stopped = false;
  let timer: number | undefined;

  const later = (ms: number) => {
    window.clearTimeout(timer);
    if (!stopped) timer = window.setTimeout(revive, ms);
  };

  const start = async () => {
    let PeerCtor;
    try {
      PeerCtor = await loadPeer();
    } catch {
      on.down(SERVER_DOWN);
      later(5000);
      return;
    }
    if (stopped) return;
    const mine: Peer = new PeerCtor(PEER_PREFIX + code, PEER_OPTIONS);
    peer = mine;
    mine.on('open', () => {
      if (peer !== mine) return;
      window.clearTimeout(timer);
      on.up();
    });
    mine.on('error', (error) => {
      const type = typeOf(error);
      if (stopped || peer !== mine || type === 'peer-unavailable' || type === 'webrtc') return;
      on.down(type === 'unavailable-id' ? 'taken' : explain(type));
      if (type !== 'browser-incompatible') later(3000);
    });
    // Losing the line to the introduction server doesn't drop connected phones, but dropped phones
    // need it to get back in. So keep trying to get it back.
    mine.on('disconnected', () => {
      if (peer === mine) later(300);
    });
    mine.on('connection', (conn: DataConnection) => {
      const link: Link = {
        send: (m) => {
          if (conn.open) void conn.send(m);
        },
        close: () => conn.close(),
      };
      let opened = false;
      hangUpWhenQuiet(conn, HOST_QUIET_MS);
      conn.on('open', () => {
        opened = true;
        session.open(link);
      });
      conn.on('data', (data) => {
        if (opened) session.receive(link, data);
      });
      conn.on('close', () => session.drop(link));
      conn.on('error', () => session.drop(link));
    });
  };

  function revive() {
    window.clearTimeout(timer);
    if (stopped) return;
    if (!peer || peer.destroyed) {
      void start();
      return;
    }
    if (!peer.disconnected) return;
    try {
      peer.reconnect();
    } catch {
      /* tried again below */
    }
    later(5000);
  }

  void start();
  return {
    up: () => !!peer?.open && !peer.disconnected,
    revive,
    stop: () => {
      stopped = true;
      window.clearTimeout(timer);
      const last = peer;
      setTimeout(() => last?.destroy(), 300);
    },
  };
}

/** Opens a room under this code, on both ways. Says 'taken' when another room has the code. */
async function openRoom(code: string, session: HostSession, events: HostEvents, stillTrying?: () => Promise<string | null>): Promise<HostNetwork | 'taken'> {
  let settle: (result: 'ok' | 'taken' | string) => void = () => {};
  const result = new Promise<'ok' | 'taken' | string>((resolve) => {
    settle = resolve;
  });
  let settled = false;
  let why = SERVER_DOWN;
  let checking = false;

  const began = Date.now();
  const direct = directDoor(code, session, {
    up: () => settle('ok'),
    down: (reason) => {
      if (reason !== 'taken') {
        why = reason;
        return;
      }
      if (!stillTrying) {
        settle('taken');
        return;
      }
      // The server can hold on to a closed page's code for a minute. The room is only gone if another tab has it.
      if (settled || checking) return;
      checking = true;
      void stillTrying().then((stop) => {
        checking = false;
        if (stop) settle(stop);
      });
    },
  });
  const backup = hostBackup((side, on) => openBoards(code, side, on), {
    open: (link) => session.open(link),
    receive: (link, raw) => session.receive(link, raw),
    drop: (link) => session.drop(link),
    replaced: () => {
      stop();
      settle('Stopped.');
      events.replaced();
    },
  });

  // Usually the introduction server answers at once, and says whether the code is free. But a room that's
  // being taken back, or one the server can't be reached for, opens on the backup alone.
  let downSince = 0;
  let told = false;
  const tick = window.setInterval(() => {
    const now = Date.now();
    if (!settled) {
      if (backup.up() && (stillTrying || now - began > ENOUGH_MS)) settle('ok');
      else if (now - began > (stillTrying ? TAKE_BACK_FOR_MS : 12_000)) settle(why);
      return;
    }
    if (direct.up() || backup.up()) {
      downSince = 0;
      if (told) events.problem(null);
      told = false;
    } else if (!downSince) downSince = now;
    else if (!told && now - downSince > TROUBLE_AFTER_MS && document.visibilityState === 'visible') {
      told = true;
      events.problem(SERVER_DOWN);
    }
  }, 500);

  // Connections often die without a word while the page is away, so get them back at once.
  let hiddenAt = 0;
  const wake = () => {
    direct.revive();
    backup.wake();
  };
  const onShow = () => {
    if (document.visibilityState !== 'visible') {
      hiddenAt ||= Date.now();
      return;
    }
    const away = hiddenAt ? Date.now() - hiddenAt : 0;
    hiddenAt = 0;
    if (away > 3000) wake();
    else direct.revive();
  };
  const onPageShow = (e: PageTransitionEvent) => {
    if (e.persisted) wake();
  };
  document.addEventListener('visibilitychange', onShow);
  window.addEventListener('pageshow', onPageShow);
  window.addEventListener('online', wake);

  let stopped = false;
  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearInterval(tick);
    document.removeEventListener('visibilitychange', onShow);
    window.removeEventListener('pageshow', onPageShow);
    window.removeEventListener('online', wake);
    backup.stop();
    direct.stop();
  }

  const outcome = await result;
  settled = true;
  if (outcome === 'ok') {
    return {
      code,
      stop: () => {
        session.close();
        stop();
      },
    };
  }
  stop();
  if (outcome === 'taken') return 'taken';
  throw new Error(outcome);
}

/**
 * Opens a room for joined phones. Tries a new code if the first is taken.
 * With `saved`, takes back that room's code instead. `stillTrying` says whether to go on (it gives a
 * reason not to when the room turns out to be open in another tab).
 */
export async function hostRoom(
  session: HostSession,
  events: HostEvents,
  saved?: { code: string; stillTrying: () => Promise<string | null> },
): Promise<HostNetwork> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const room = await openRoom(saved?.code ?? newCode(), session, events, saved?.stillTrying);
    if (room !== 'taken') return room;
  }
  throw new Error('Couldn’t get a free room code. Try again.');
}

/* ------------------------------- A joined phone ------------------------------- */

/** Which way the link to the host goes: straight from phone to phone, or over the message boards. */
export type Path = 'direct' | 'backup';

export interface GuestHandlers {
  open(): void;
  message(raw: unknown): void;
  /** The link goes the other way from now on (usually: the direct way opened after the backup did). The host has to be told who's calling. */
  moved(): void;
  /** The connection ended (or never opened); `reason` is set when we know why. */
  close(reason?: string): void;
}

export interface GuestNetwork {
  send(message: GuestMessage): void;
  stop(): void;
  /** Which way the link goes (null when there's none yet). */
  path(): Path | null;
}

/** How long the direct way gets before the backup is started beside it. */
const HEAD_START_MS = 2500;
/** With the backup at work, the direct way is tried again after these waits. */
const DIRECT_AGAIN_MS = [30_000, 60_000, 120_000];
const DIRECT_WAIT_MS = 15_000;
/** Once the backup found nobody, the direct way gets this much longer. */
const LAST_CHANCE_MS = 5000;

/** Set once the backup was needed on this phone, so getting back in doesn't wait for the direct way first. */
let backupNeeded = false;

/** Why the direct way isn't open: the server can't be reached, doesn't know the code, or introduced the phones in vain. */
type DirectTrouble = 'server' | 'nobody' | 'blocked' | 'browser';

/** Calls the host's phone directly, once. */
function directCall(code: string, waitMs: number, on: { open(): void; message(raw: unknown): void; close(why: DirectTrouble | null): void }) {
  let peer: Peer | null = null;
  let conn: DataConnection | null = null;
  let opened = false;
  let ended = false;
  let introduced = false;
  const finish = () => {
    ended = true;
    window.clearTimeout(timer);
    const last = peer;
    setTimeout(() => last?.destroy(), 300);
  };
  const end = (why: DirectTrouble | null) => {
    if (ended) return;
    finish();
    on.close(why);
  };
  const timer = window.setTimeout(() => end(introduced ? 'blocked' : 'server'), waitMs);

  const start = async () => {
    let PeerCtor;
    try {
      PeerCtor = await loadPeer();
    } catch {
      end('server');
      return;
    }
    if (ended) return;
    const mine: Peer = new PeerCtor(PEER_OPTIONS);
    peer = mine;
    mine.on('open', () => {
      if (conn || ended) return;
      introduced = true;
      conn = mine.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
      conn.on('open', () => {
        if (ended) return;
        opened = true;
        window.clearTimeout(timer);
        hangUpWhenQuiet(conn!, GUEST_QUIET_MS);
        on.open();
      });
      conn.on('data', (data) => {
        if (!ended) on.message(data);
      });
      // Before the link opens, a close or error means the phones couldn't find a way to each other,
      // not that a working game was lost.
      conn.on('close', () => end(opened ? null : 'blocked'));
      conn.on('error', () => end(opened ? null : 'blocked'));
    });
    mine.on('disconnected', () => {
      // Already connected phones keep playing; only reconnect to the introduction server if still trying.
      if (!conn?.open && !ended && !mine.destroyed) mine.reconnect();
    });
    mine.on('error', (error) => {
      const type = typeOf(error);
      // Once the game link is open, the introduction server isn't needed any more. Its line drops now
      // and then (mobile networks close quiet ones), and PeerJS reports that as an error; ending the game
      // link over it used to throw players out of a game that was still working.
      if (conn?.open && SERVER_TROUBLE.has(type)) return;
      end(opened ? null : type === 'peer-unavailable' ? 'nobody' : type === 'browser-incompatible' ? 'browser' : type === 'webrtc' ? 'blocked' : 'server');
    });
  };
  void start();

  return {
    send: (m: GuestMessage) => {
      if (conn?.open) void conn.send(m);
    },
    stop: () => {
      if (ended) return;
      finish();
      conn?.close();
    },
  };
}

/** Why a phone couldn't join, from what each way ran into. */
export function whyNot(direct: DirectTrouble | null, backup: 'nobody' | 'boards' | 'gone' | null): string {
  if (backup === 'boards') return direct === 'server' ? SERVER_DOWN : direct === 'nobody' ? NO_SUCH_GAME : direct === 'browser' ? NO_BROWSER : CANT_CONNECT;
  return direct === 'blocked' ? OLDER_HOST : backup === 'nobody' ? NO_SUCH_GAME : CANT_CONNECT;
}

/** Connects to a host's room, directly if the networks allow it and over the backup if not. */
export function joinRoom(code: string, handlers: GuestHandlers, waitMs = 20_000): GuestNetwork {
  let path: Path | null = null;
  let ended = false;
  let direct: ReturnType<typeof directCall> | null = null;
  let backup: GuestBackup | null = null;
  let directWhy: DirectTrouble | null = null;
  let backupWhy: 'nobody' | 'boards' | 'gone' | null = null;
  let tries = 0;
  let again: number | undefined;

  const finish = () => {
    ended = true;
    window.clearTimeout(headStart);
    window.clearTimeout(timer);
    window.clearTimeout(again);
    direct?.stop();
    backup?.stop();
  };
  const end = (reason?: string) => {
    if (ended) return;
    finish();
    handlers.close(reason);
  };

  const callDirectly = () => {
    direct = directCall(code, path ? DIRECT_WAIT_MS : waitMs, {
      open: () => {
        const before = path;
        path = 'direct';
        backupNeeded = false;
        window.clearTimeout(headStart);
        window.clearTimeout(timer);
        if (before) handlers.moved();
        else handlers.open();
      },
      message: (raw) => {
        // The direct way really works, so the backup can go.
        if (backup) {
          backup.stop();
          backup = null;
        }
        handlers.message(raw);
      },
      close: (why) => {
        direct = null;
        if (path === 'direct') {
          // It broke before anything came over it: the backup is still there to go on with.
          if (backup) {
            path = 'backup';
            backupNeeded = true;
            handlers.moved();
          } else end();
          return;
        }
        directWhy = why;
        if (path === 'backup') {
          backupNeeded = true;
          if (tries < DIRECT_AGAIN_MS.length) again = window.setTimeout(callDirectly, DIRECT_AGAIN_MS[tries++]);
        } else if (backupWhy) end(whyNot(directWhy, backupWhy));
        else startBackup();
      },
    });
  };

  const startBackup = () => {
    window.clearTimeout(headStart);
    if (backup || backupWhy || ended) return;
    backup = guestBackup(
      (side, on) => openBoards(code, side, on),
      {
        open: () => {
          if (path) return;
          path = 'backup';
          window.clearTimeout(timer);
          handlers.open();
          if (!direct) {
            backupNeeded = true;
            again = window.setTimeout(callDirectly, DIRECT_AGAIN_MS[tries++]);
          }
        },
        message: (raw) => handlers.message(raw),
        close: (why) => {
          backup = null;
          if (path === 'direct') return;
          if (path === 'backup') {
            end();
            return;
          }
          backupWhy = why;
          if (directWhy) end(whyNot(directWhy, backupWhy));
          else {
            // Nobody there. The direct way had a good start already, so give it only a little longer.
            window.clearTimeout(timer);
            timer = window.setTimeout(() => end(whyNot(directWhy ?? 'blocked', backupWhy)), LAST_CHANCE_MS);
          }
        },
      },
      newToken(),
    );
  };

  let timer = window.setTimeout(() => end(whyNot(directWhy ?? 'blocked', backupWhy ?? 'boards')), waitMs + 500);
  const headStart = window.setTimeout(startBackup, backupNeeded ? 0 : HEAD_START_MS);
  callDirectly();

  return {
    send: (m) => (path === 'direct' ? direct?.send(m) : backup?.send(m)),
    path: () => path,
    stop: () => {
      if (!ended) finish();
    },
  };
}
