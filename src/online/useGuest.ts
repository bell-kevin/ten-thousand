/**
 * A joined phone: connects to the host's room, shows the waiting room and
 * then the game the host sends, and sends this player's taps back.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { canBankWith, selectionScore } from '../engine/rules.ts';
import type { Rules } from '../engine/types.ts';
import type { Message } from '../lib/messages.ts';
import { bestSelection, selectionHint } from '../lib/play.ts';
import type { Settings } from '../lib/settings.ts';
import { buzz, sounds } from '../lib/sound.ts';
import { load, save } from '../lib/storage.ts';
import type { GuestNetwork } from './peer.ts';
import { joinRoom } from './peer.ts';
import type { LobbySeat, Snapshot } from './protocol.ts';
import { newToken, PROTOCOL, readHostMessage } from './protocol.ts';

const TOKEN_KEY = 'ten-thousand:token';

/** This phone's token, kept so a dropped connection can take back the same seat. */
function myToken(): string {
  const stored = load<{ token: string }>(TOKEN_KEY, { token: '' }).token;
  if (stored) return stored;
  const token = newToken();
  save(TOKEN_KEY, { token });
  return token;
}

export type GuestPhase = 'idle' | 'connecting' | 'lobby' | 'playing' | 'ended';

export function useGuest(settings: Settings) {
  const [phase, setPhase] = useState<GuestPhase>('idle');
  const [reason, setReason] = useState<string | null>(null);
  const [lobby, setLobby] = useState<{ seats: LobbySeat[]; rules: Rules } | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [join, setJoin] = useState<{ code: string; name: string } | null>(null);
  const [token] = useState(myToken);
  const net = useRef<GuestNetwork | null>(null);
  /** Set once the host has said why we're done, so the hang-up that follows doesn't replace the reason. */
  const told = useRef(false);

  const stop = useCallback(() => {
    net.current?.stop();
    net.current = null;
  }, []);

  const connect = useCallback(
    async (code: string, name: string) => {
      stop();
      setJoin({ code, name });
      told.current = false;
      setPhase('connecting');
      setReason(null);
      const mine: { n: GuestNetwork | null } = { n: null };
      try {
        const n = await joinRoom(code, {
          open: () => mine.n?.send({ t: 'hello', v: PROTOCOL, name, token }),
          message: (raw) => {
            const m = readHostMessage(raw);
            if (!m || net.current !== mine.n) return;
            if (m.t === 'welcome') setPhase((p) => (p === 'playing' ? p : 'lobby'));
            else if (m.t === 'lobby') {
              setLobby({ seats: m.seats, rules: m.rules });
              setSnap(null);
              setPhase('lobby');
            } else if (m.t === 'state') {
              setSnap(m.snap);
              setPhase('playing');
            } else if (m.t === 'refused' || m.t === 'closed') {
              told.current = true;
              setReason(m.t === 'closed' ? 'The host ended the game.' : m.reason);
              setPhase('ended');
              stop();
            }
          },
          close: (why) => {
            if (net.current !== mine.n && mine.n !== null) return;
            net.current = null;
            if (told.current) return;
            setReason(why ?? 'Lost the connection to the host’s phone.');
            setPhase('ended');
          },
        });
        mine.n = n;
        net.current = n;
      } catch (e) {
        setReason(e instanceof Error ? e.message : String(e));
        setPhase('ended');
      }
    },
    [stop, token],
  );

  const leave = useCallback(() => {
    stop();
    setPhase('idle');
    setSnap(null);
    setLobby(null);
    setReason(null);
  }, [stop]);

  const reconnect = useCallback(() => {
    if (join) void connect(join.code, join.name);
  }, [connect, join]);

  useEffect(() => () => net.current?.stop(), []);

  /* ---------- The game as this phone sees it ---------- */

  const game = snap?.game ?? null;
  const rolling = !!snap?.rolling;
  const current = game ? game.players[game.current] : null;
  const myTurn = !!game && game.phase !== 'over' && current?.remote === token && !rolling;

  // This player's picks are kept here so taps feel instant; they reset with each roll.
  const turnKey = game ? `${game.turn}:${game.rolls}:${game.phase}` : '';
  const [picked, setPicked] = useState<{ key: string; indices: number[] }>({ key: '', indices: [] });
  const hostSelection = snap?.selection;
  const selection = useMemo(
    () => (myTurn ? (picked.key === turnKey ? picked.indices : []) : (hostSelection ?? [])),
    [myTurn, picked, turnKey, hostSelection],
  );

  const pick = useCallback(
    (indices: number[]) => {
      setPicked({ key: turnKey, indices });
      net.current?.send({ t: 'select', indices });
    },
    [turnKey],
  );

  const toggle = useCallback(
    (index: number) => {
      if (!game || !myTurn || game.phase !== 'choosing' || game.dice[index].kept) return;
      const on = selection.includes(index);
      if (on) sounds.unpick();
      else sounds.pick();
      pick(on ? selection.filter((i) => i !== index) : [...selection, index]);
    },
    [game, myTurn, selection, pick],
  );

  const selectBest = useCallback(() => {
    if (!game || !myTurn) return;
    const best = bestSelection(game);
    if (best.length === 0) return;
    sounds.pick();
    pick(best);
  }, [game, myTurn, pick]);

  const score = useMemo(() => (game ? selectionScore(game, selection) : null), [game, selection]);
  const bankable = !!game && !!score && canBankWith(game, score.points);
  const hint = useMemo<Message | null>(() => (game && myTurn ? selectionHint(game, selection, score, bankable) : null), [game, myTurn, selection, score, bankable]);

  // Sounds for what the host's game just did.
  const heard = useRef('');
  useEffect(() => {
    if (!snap) return;
    const e = snap.game.last;
    const key = `${snap.game.turn}:${snap.game.rolls}:${snap.rolling}:${e.type}`;
    if (key === heard.current) return;
    heard.current = key;
    if (snap.rolling) sounds.roll(6);
    else if (e.type === 'bust') {
      sounds.bust();
      if (settings.vibrate && snap.game.players[e.player]?.remote === token) buzz([60, 40, 60]);
    } else if (e.type === 'bank') sounds.bank();
    else if (e.type === 'over') sounds.win();
    else if (e.type === 'roll' && e.hot) sounds.hot();
  }, [snap, settings.vibrate, token]);

  const act = (a: 'roll' | 'keep' | 'bank' | 'next') => {
    sounds.unlock();
    net.current?.send({ t: 'act', act: a, indices: a === 'keep' || a === 'bank' ? selection : undefined });
  };

  return {
    phase,
    reason,
    lobby,
    token,
    join,
    connect,
    leave,
    reconnect,
    connected: snap?.connected ?? [],
    view: {
      game,
      selection,
      rolling,
      botPick: snap?.botPick ?? null,
      message: snap?.message ?? null,
      hint,
      score,
      bankable,
      humanTurn: myTurn,
      toggle,
      selectBest,
      roll: () => act('roll'),
      keepAndRoll: () => act('keep'),
      bank: () => act('bank'),
      nextTurn: () => act('next'),
    },
  };
}

export type GuestControls = ReturnType<typeof useGuest>;
