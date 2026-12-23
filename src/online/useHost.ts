/** The host's room: opens it, mirrors the waiting room into React state, and closes it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotLevel, Rules } from '../engine/types.ts';
import { HostSession } from './host.ts';
import type { HostNetwork } from './peer.ts';
import { hostRoom } from './peer.ts';
import type { GuestMessage, LobbySeat, Snapshot } from './protocol.ts';

type Action = (token: string, m: Exclude<GuestMessage, { t: 'hello' }>) => void;

export interface HostRoom {
  status: 'off' | 'opening' | 'open' | 'error';
  code: string | null;
  error: string | null;
  seats: LobbySeat[];
  rules: Rules | null;
  connected: string[];
}

const OFF: HostRoom = { status: 'off', code: null, error: null, seats: [], rules: null, connected: [] };

export function useHost() {
  const [room, setRoom] = useState<HostRoom>(OFF);
  const session = useRef<HostSession | null>(null);
  const net = useRef<HostNetwork | null>(null);
  const action = useRef<Action>(() => {});

  const mirror = useCallback(() => {
    const s = session.current;
    if (!s) return;
    setRoom((r) => ({ ...r, seats: s.seats.map((x) => ({ ...x })), rules: s.rules, connected: s.connected() }));
  }, []);

  const open = useCallback(
    async (hostName: string, rules: Rules) => {
      net.current?.stop();
      const s = new HostSession(hostName, rules, {
        change: mirror,
        action: (token, m) => action.current(token, m),
      });
      session.current = s;
      setRoom({ ...OFF, status: 'opening', seats: s.seats.map((x) => ({ ...x })), rules });
      try {
        const n = await hostRoom(s, (error) => setRoom((r) => ({ ...r, error })));
        if (session.current !== s) {
          n.stop();
          return;
        }
        net.current = n;
        setRoom((r) => ({ ...r, status: 'open', code: n.code, error: null }));
      } catch (e) {
        if (session.current === s) setRoom((r) => ({ ...r, status: 'error', error: e instanceof Error ? e.message : String(e) }));
      }
    },
    [mirror],
  );

  const close = useCallback(() => {
    net.current?.stop();
    net.current = null;
    session.current = null;
    setRoom(OFF);
  }, []);

  // Close the room if the page goes away.
  useEffect(() => () => net.current?.stop(), []);

  const controls = useMemo(
    () => ({
      open,
      close,
      /** Where taps from joined phones go during a game. */
      setAction: (fn: Action) => {
        action.current = fn;
      },
      setHostName: (name: string) => session.current?.setHostName(name),
      setRules: (rules: Rules) => session.current?.setRules(rules),
      addBot: (level?: BotLevel) => session.current?.addBot(level),
      setBotLevel: (index: number, level: BotLevel) => session.current?.setBotLevel(index, level),
      remove: (index: number) => session.current?.remove(index),
      players: () => session.current?.players() ?? [],
      start: () => session.current?.start(),
      backToLobby: () => session.current?.backToLobby(),
      broadcast: (snap: Snapshot) => session.current?.broadcast(snap),
    }),
    [open, close],
  );

  return { room, ...controls };
}

export type HostControls = ReturnType<typeof useHost>;
