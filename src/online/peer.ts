/**
 * The network for online play, using PeerJS: phones talk to each other
 * directly over WebRTC, and PeerJS's free public server (0.peerjs.com) only
 * introduces them. When a direct path can't be found (common on mobile data),
 * a free relay passes the messages along (see ice.ts). Nothing to sign up for
 * and nothing to pay. PeerJS is
 * loaded only when someone hosts or joins, so the rest of the game stays light.
 */
import type { DataConnection, Peer } from 'peerjs';
import type { HostSession, Link } from './host.ts';
import type { GuestMessage } from './protocol.ts';
import { connectionPath } from './check.ts';
import { iceServers } from './ice.ts';
import { newCode, PEER_PREFIX } from './protocol.ts';

const loadPeer = () => import('peerjs').then((m) => m.Peer);

export const SERVER_DOWN = 'Can’t reach the free connection service. Check your internet connection and try again.';

const CANT_CONNECT =
  'Couldn’t connect to the host’s phone. Check that the host still has the game open on screen, then try again. If it keeps failing, try with both phones on the same Wi-Fi.';

/** PeerJS errors about the line to the introduction server, not about the link between phones. */
const SERVER_TROUBLE = new Set(['network', 'server-error', 'socket-error', 'socket-closed', 'disconnected']);

/** A plain-words reason for a PeerJS error. */
function explain(type: string | undefined): string {
  switch (type) {
    case 'peer-unavailable':
      return 'No game has that code right now. Check the code, and that the host still has the game open.';
    case 'browser-incompatible':
      return 'This browser can’t play online. Try an up-to-date Chrome, Safari, Firefox or Edge.';
    case 'network':
    case 'server-error':
    case 'socket-error':
    case 'socket-closed':
      return SERVER_DOWN;
    default:
      return 'Something went wrong with the connection. Try again.';
  }
}

export interface HostNetwork {
  code: string;
  stop(): void;
}

/** How long to keep trying to take back a room's code after the host's page was closed. */
const TAKE_BACK_FOR_MS = 90000;

/**
 * Opens a room for joined phones. Tries a new code if the first is taken.
 * With `sameCode`, takes back that room's code instead: the introduction server can hold on to it
 * for up to a minute after the old page was closed, so it keeps trying for a while. `stillTrying`
 * says whether to go on (false when the room turns out to be open in another tab).
 */
export async function hostRoom(
  session: HostSession,
  onError: (text: string | null) => void,
  sameCode?: { code: string; stillTrying: () => Promise<string | null> },
): Promise<HostNetwork> {
  const [PeerCtor, servers] = await Promise.all([loadPeer(), iceServers()]);
  const started = Date.now();
  for (let attempt = 0; sameCode ? Date.now() - started < TAKE_BACK_FOR_MS : attempt < 4; attempt++) {
    const code = sameCode?.code ?? newCode();
    const peer: Peer = new PeerCtor(PEER_PREFIX + code, { debug: 0, config: { iceServers: servers } });
    const result = await new Promise<'ok' | 'taken' | string>((resolve) => {
      peer.once('open', () => resolve('ok'));
      peer.once('error', (err: { type?: string }) => resolve(err.type === 'unavailable-id' ? 'taken' : explain(err.type)));
    });
    if (result === 'taken') {
      peer.destroy();
      if (sameCode) {
        const stop = await sameCode.stillTrying();
        if (stop) throw new Error(stop);
        await new Promise((r) => setTimeout(r, 3000));
      }
      continue;
    }
    if (result !== 'ok') {
      peer.destroy();
      throw new Error(result);
    }
    peer.on('connection', (conn: DataConnection) => {
      const link: Link = {
        send: (m) => {
          if (conn.open) void conn.send(m);
        },
        close: () => conn.close(),
      };
      let opened = false;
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
    // Losing the line to the introduction server doesn't drop connected phones, but dropped phones
    // need it to get back in. So keep trying to get it back, and right away when the screen comes back on.
    let retry: number | undefined;
    const revive = () => {
      window.clearTimeout(retry);
      if (peer.destroyed || !peer.disconnected) return;
      try {
        peer.reconnect();
      } catch {
        /* tried again below */
      }
      retry = window.setTimeout(revive, 5000);
    };
    const onShow = () => {
      if (document.visibilityState === 'visible') revive();
    };
    peer.on('disconnected', () => {
      retry = window.setTimeout(revive, 300);
    });
    peer.on('open', () => {
      window.clearTimeout(retry);
      onError(null);
    });
    peer.on('error', (err: { type?: string }) => {
      if (err.type === 'peer-unavailable') return;
      onError(explain(err.type));
      if (peer.disconnected) {
        window.clearTimeout(retry);
        retry = window.setTimeout(revive, 3000);
      }
    });
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('pageshow', revive);
    window.addEventListener('online', revive);
    return {
      code,
      stop: () => {
        window.clearTimeout(retry);
        document.removeEventListener('visibilitychange', onShow);
        window.removeEventListener('pageshow', revive);
        window.removeEventListener('online', revive);
        session.close();
        setTimeout(() => peer.destroy(), 300);
      },
    };
  }
  throw new Error(
    sameCode
      ? `Couldn’t get room ${sameCode.code} back. It may still be open on another phone or tab. You can start a new room instead.`
      : 'Couldn’t get a free room code. Try again.',
  );
}

export interface GuestHandlers {
  open(): void;
  message(raw: unknown): void;
  /** The connection ended (or never opened); `reason` is set when we know why. */
  close(reason?: string): void;
}

export interface GuestNetwork {
  send(message: GuestMessage): void;
  stop(): void;
  /** Whether the link to the host goes directly or through the relay (null when not known yet). */
  path(): Promise<'direct' | 'relay' | null>;
}

/** Connects to a host's room. */
export async function joinRoom(code: string, handlers: GuestHandlers, waitMs = 30000): Promise<GuestNetwork> {
  const [PeerCtor, servers] = await Promise.all([loadPeer(), iceServers()]);
  const peer: Peer = new PeerCtor({ debug: 0, config: { iceServers: servers } });
  let conn: DataConnection | null = null;
  let opened = false;
  let ended = false;
  const end = (reason?: string) => {
    if (ended) return;
    ended = true;
    window.clearTimeout(timer);
    handlers.close(reason);
    setTimeout(() => peer.destroy(), 300);
  };
  // Going through the relay can take a while to set up, but don't leave anyone waiting forever.
  const timer = window.setTimeout(() => end(CANT_CONNECT), waitMs);
  peer.on('open', () => {
    conn = peer.connect(PEER_PREFIX + code, { reliable: true, serialization: 'json' });
    conn.on('open', () => {
      opened = true;
      window.clearTimeout(timer);
      handlers.open();
    });
    conn.on('data', (data) => handlers.message(data));
    // Before the link opens, a close or error means the phones couldn't find a way to each other,
    // not that a working game was lost.
    conn.on('close', () => end(opened ? undefined : CANT_CONNECT));
    conn.on('error', () => end(opened ? undefined : CANT_CONNECT));
  });
  peer.on('disconnected', () => {
    // Already connected phones keep playing; only reconnect to the introduction server if still trying.
    if (!conn?.open && !peer.destroyed) peer.reconnect();
  });
  peer.on('error', (err: { type?: string }) => {
    // Once the game link is open, the introduction server isn't needed any more. Its line drops now
    // and then (mobile networks close quiet ones), and PeerJS reports that as an error; ending the game
    // link over it used to throw players out of a game that was still working.
    if (conn?.open && SERVER_TROUBLE.has(err.type ?? '')) return;
    end(explain(err.type));
  });
  return {
    send: (m) => {
      if (conn?.open) void conn.send(m);
    },
    path: () => connectionPath(conn?.open ? conn.peerConnection : null),
    stop: () => {
      ended = true;
      window.clearTimeout(timer);
      conn?.close();
      setTimeout(() => peer.destroy(), 300);
    },
  };
}
