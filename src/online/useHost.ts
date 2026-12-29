/** The host's room: opens it, mirrors the waiting room into React state, and closes it. */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BotLevel, Rules } from '../engine/types.ts';
import { HostSession } from './host.ts';
import type { HostNetwork } from './peer.ts';
import type { HostedRoom } from './hostedRoom.ts';
import { hostedElsewhere } from './roomTabs.ts';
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

const REPLACED = 'This room was opened again in another tab or window, so this one stepped aside.';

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
    /** Opens a new room, or with `saved`, picks a saved room back up with the same code and seats. */
    async (hostName: string, rules: Rules, saved?: HostedRoom): Promise<boolean> => {
      net.current?.stop();
      const s = new HostSession(hostName, rules, {
        change: mirror,
        action: (token, m) => action.current(token, m),
      });
      if (saved) s.restore(saved.seats, saved.game !== null);
      session.current = s;
      setRoom({ ...OFF, status: 'opening', seats: s.seats.map((x) => ({ ...x })), rules, code: saved?.code ?? null });
      try {
        const n = await hostRoom(
          s,
          {
            problem: (error) => setRoom((r) => (session.current === s ? { ...r, error } : r)),
            replaced: () => {
              if (session.current !== s) return;
              session.current = null;
              net.current = null;
              setRoom((r) => ({ ...r, status: 'error', connected: [], error: REPLACED }));
            },
          },
          saved
            ? {
                code: saved.code,
                stillTrying: async () =>
                  session.current !== s
                    ? 'Stopped.'
                    : (await hostedElsewhere(saved.code))
                      ? `Room ${saved.code} is still open in another tab or window. Go back to that one, or start a new room here.`
                      : null,
              }
            : undefined,
        );
        if (session.current !== s) {
          n.stop();
          return false;
        }
        net.current = n;
        setRoom((r) => ({ ...r, status: 'open', code: n.code, error: null }));
        return true;
      } catch (e) {
        if (session.current === s) setRoom((r) => ({ ...r, status: 'error', error: e instanceof Error ? e.message : String(e) }));
        return false;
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
