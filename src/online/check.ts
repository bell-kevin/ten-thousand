/**
 * A connection check people can run before a game.
 *
 * It asks three things of this phone's network: can it reach the free server
 * that introduces the phones, does it show a public address (which the direct
 * way needs), and does a message get through over the backup. None of it needs
 * a second phone.
 */
import { guestBackup, hostBackup } from './backup.ts';
import type { GuestBackup, OpenBoard } from './backup.ts';
import { hex, openBoards } from './boards.ts';
import { ADDRESS_SERVERS } from './ice.ts';
import { newToken } from './protocol.ts';

export type Answer = 'yes' | 'no';

export interface CheckResult {
  /** Whether this browser can connect straight to another one at all. */
  browser: Answer;
  /** The free server that introduces the phones. */
  server: Answer;
  /** Whether this network shows a public address, which direct connections need. */
  direct: Answer;
  /** Whether a message got through over the backup. */
  backup: Answer;
}

/** The candidate type in an ICE candidate line ("host", "srflx", "relay" ...), if any. */
export function candidateType(line: string): string | null {
  const m = / typ ([a-z]+)/.exec(line);
  return m ? m[1] : null;
}

/** Whether an address server tells this phone its public address. */
async function showsAddress(waitMs: number): Promise<boolean> {
  if (typeof RTCPeerConnection === 'undefined') return false;
  const pc = new RTCPeerConnection({ iceServers: ADDRESS_SERVERS });
  try {
    return await new Promise<boolean>((resolve) => {
      window.setTimeout(() => resolve(false), waitMs);
      pc.onicecandidate = (e) => {
        if (e.candidate && candidateType(e.candidate.candidate) === 'srflx') resolve(true);
      };
      pc.createDataChannel('check');
      pc.createOffer()
        .then((offer) => pc.setLocalDescription(offer))
        .catch(() => resolve(false));
    });
  } finally {
    pc.close();
  }
}

async function reachesServer(waitMs: number): Promise<boolean> {
  try {
    const { Peer } = await import('peerjs');
    const peer = new Peer({ debug: 0 });
    const ok = await new Promise<boolean>((resolve) => {
      window.setTimeout(() => resolve(false), waitMs);
      peer.once('open', () => resolve(true));
      peer.once('error', () => resolve(false));
    });
    peer.destroy();
    return ok;
  } catch {
    return false;
  }
}

/** Plays both ends of a link over the backup, and sends a message each way. */
function backupWorks(waitMs: number): Promise<boolean> {
  const code = `CHECK-${hex(crypto.getRandomValues(new Uint8Array(8)))}`;
  return new Promise<boolean>((resolve) => {
    const open: OpenBoard = (side, on) => openBoards(code, side, on);
    const finish = (works: boolean) => {
      window.clearTimeout(timer);
      guest.stop();
      host.stop();
      resolve(works);
    };
    const timer = window.setTimeout(() => finish(false), waitMs);
    const host = hostBackup(open, {
      open: () => {},
      receive: (link) => link.send({ t: 'welcome', token: '' }),
      drop: () => {},
      replaced: () => {},
    });
    const guest: GuestBackup = guestBackup(
      open,
      {
        open: () => guest.send({ t: 'hello', v: 0, name: '', token: '' }),
        message: () => finish(true),
        close: () => finish(false),
      },
      newToken(),
    );
  });
}

/** Runs the checks side by side; takes up to about 10 seconds. */
export async function checkConnection(): Promise<CheckResult> {
  const [server, direct, backup] = await Promise.all([reachesServer(10_000), showsAddress(6000), backupWorks(10_000).catch(() => false)]);
  const yn = (b: boolean): Answer => (b ? 'yes' : 'no');
  return { browser: yn(typeof RTCPeerConnection !== 'undefined'), server: yn(server), direct: yn(direct), backup: yn(backup) };
}
