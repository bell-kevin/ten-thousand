/**
 * A connection check people can run before a game, and the way a joined
 * phone tells whether it's connected directly or through the relay.
 *
 * The check asks three things of this phone's network: can it reach the
 * free introduction server, does the free relay answer it, and does the
 * network show a public address (which direct connections need). None of
 * it needs a second phone.
 */
import { iceServers } from './ice.ts';

export type Answer = 'yes' | 'no';

export interface CheckResult {
  /** Whether this browser can make WebRTC connections at all. */
  browser: Answer;
  /** The free server that introduces the phones. */
  server: Answer;
  /** The free relay used when phones can't reach each other directly. */
  relay: Answer;
  /** Whether this network shows a public address, which direct connections need. */
  direct: Answer;
}

/** The candidate type in an ICE candidate line ("host", "srflx", "relay" ...), if any. */
export function candidateType(line: string): string | null {
  const m = / typ ([a-z]+)/.exec(line);
  return m ? m[1] : null;
}

/** Gathers candidates with the given servers and says whether one of the wanted type turned up. */
export async function finds(type: 'relay' | 'srflx', servers: RTCIceServer[], waitMs: number): Promise<boolean> {
  if (typeof RTCPeerConnection === 'undefined' || servers.length === 0) return false;
  const pc = new RTCPeerConnection({ iceServers: servers, iceTransportPolicy: type === 'relay' ? 'relay' : 'all' });
  try {
    return await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), waitMs);
      pc.onicecandidate = (e) => {
        if (e.candidate && candidateType(e.candidate.candidate) === type) {
          window.clearTimeout(timer);
          resolve(true);
        }
      };
      pc.onicegatheringstatechange = () => {
        if (pc.iceGatheringState === 'complete') {
          window.clearTimeout(timer);
          // Give a last candidate a moment to arrive.
          window.setTimeout(() => resolve(false), 200);
        }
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
      const timer = window.setTimeout(() => resolve(false), waitMs);
      peer.once('open', () => {
        window.clearTimeout(timer);
        resolve(true);
      });
      peer.once('error', () => {
        window.clearTimeout(timer);
        resolve(false);
      });
    });
    peer.destroy();
    return ok;
  } catch {
    return false;
  }
}

/** Runs the three checks side by side; takes up to about 10 seconds. */
export async function checkConnection(): Promise<CheckResult> {
  const servers = await iceServers();
  const relayServers = servers.filter((s) => [s.urls].flat().some((u) => u.startsWith('turn')));
  const stunServers = servers.filter((s) => [s.urls].flat().every((u) => u.startsWith('stun')));
  const [server, relay, direct] = await Promise.all([
    reachesServer(10000),
    finds('relay', relayServers, 10000),
    finds('srflx', stunServers, 6000),
  ]);
  const yn = (b: boolean): Answer => (b ? 'yes' : 'no');
  return { browser: yn(typeof RTCPeerConnection !== 'undefined'), server: yn(server), relay: yn(relay), direct: yn(direct) };
}

/** Minimal shape of the WebRTC stats this needs. */
interface Stat {
  id: string;
  type: string;
  selectedCandidatePairId?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  state?: string;
  nominated?: boolean;
  selected?: boolean;
  candidateType?: string;
}

/** From a connection's stats: does the pair in use go through a relay? */
export function pathFromStats(stats: Iterable<Stat>): 'direct' | 'relay' | null {
  const all = [...stats];
  const byId = new Map(all.map((s) => [s.id, s]));
  const transport = all.find((s) => s.type === 'transport' && s.selectedCandidatePairId);
  const pair =
    (transport && byId.get(transport.selectedCandidatePairId!)) ||
    all.find((s) => s.type === 'candidate-pair' && (s.selected || (s.nominated && s.state === 'succeeded')));
  if (!pair) return null;
  const local = pair.localCandidateId ? byId.get(pair.localCandidateId) : undefined;
  const remote = pair.remoteCandidateId ? byId.get(pair.remoteCandidateId) : undefined;
  if (!local?.candidateType && !remote?.candidateType) return null;
  return local?.candidateType === 'relay' || remote?.candidateType === 'relay' ? 'relay' : 'direct';
}

/** Which way a WebRTC connection is going right now. */
export async function connectionPath(pc: RTCPeerConnection | undefined | null): Promise<'direct' | 'relay' | null> {
  if (!pc || typeof pc.getStats !== 'function') return null;
  try {
    const report = await pc.getStats();
    return pathFromStats(report.values() as Iterable<Stat>);
  } catch {
    return null;
  }
}
