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
import { load, loadRaw, save } from '../lib/storage.ts';
import type { GuestNetwork, Path } from './peer.ts';
import { joinRoom, SERVER_DOWN } from './peer.ts';
import type { GuestMessage, LobbySeat, Snapshot } from './protocol.ts';
import { newToken, PROTOCOL, readHostMessage, turnKeyOf } from './protocol.ts';

const TOKEN_KEY = 'ten-thousand:token';
/** Which tab of this browser last got into which room. Tabs share the token, so only one can hold the seat. */
const ACTIVE_KEY = 'ten-thousand:active-tab';
const TAB_ID = Math.random().toString(36).slice(2);

interface ActiveTab {
  tab: string;
  code: string;
  at: number;
}

/** True when another tab of this browser got into the same room after this one did. */
function anotherTabTookOver(code: string, since: number): boolean {
  const a = loadRaw<ActiveTab>(ACTIVE_KEY);
  return !!a && a.tab !== TAB_ID && a.code === code && a.at >= since;
}

const STEPPED_ASIDE = 'This game is open in another tab or window, so this one stepped aside. Tap Reconnect to play here instead.';

/** This phone's token, kept so a dropped connection can take back the same seat. */
function myToken(): string {
  const stored = load<{ token: string }>(TOKEN_KEY, { token: '' }).token;
  if (stored) return stored;
  const token = newToken();
  save(TOKEN_KEY, { token });
  return token;
}

/** How long an unanswered tap is worth sending again after getting back in. */
const TAP_KEEP_MS = 60000;

export type GuestPhase = 'idle' | 'connecting' | 'lobby' | 'playing' | 'ended';

/** How long a phone keeps trying to get back in by itself (while its screen is on) before showing Reconnect. */
const REJOIN_FOR_MS = 60000;
/** After that it keeps trying quietly, this often, for this long: the host may be reopening a closed browser. */
const SLOW_RETRY_MS = 8000;
const KEEP_TRYING_MS = 15 * 60 * 1000;
/** How often a joined phone checks that the host still answers, and how long it waits for the answer. */
const CHECK_EVERY_MS = 20000;
const CHECK_WAIT_MS = 6000;
/** Coming back to the page after switching apps: wait only briefly for the host before rejoining. */
const RETURN_WAIT_MS = 2500;
/** Away from the page at least this long: open a spare link at once, in case the old one died meanwhile. */
const SPARE_AFTER_HIDDEN_MS = 3000;

export function useGuest(settings: Settings) {
  const [phase, setPhase] = useState<GuestPhase>('idle');
  const [reason, setReason] = useState<string | null>(null);
  const [lobby, setLobby] = useState<{ seats: LobbySeat[]; rules: Rules } | null>(null);
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const [join, setJoin] = useState<{ code: string; name: string } | null>(null);
  const [token] = useState(myToken);
  /** True while the phone is getting back into the room by itself after a drop. */
  const [rejoining, setRejoining] = useState(false);
  /** Whether the link to the host goes directly or over the backup. */
  const [path, setPath] = useState<Path | null>(null);
  const net = useRef<GuestNetwork | null>(null);
  /** Set once the host has said why we're done, so the hang-up that follows doesn't replace the reason. */
  const told = useRef(false);
  /** Set once the host has let this phone in, so a later drop means "get back in" rather than "couldn't join". */
  const inRoom = useRef(false);
  /** The current run of automatic tries: when it began (0 when none), how many so far, the next one, and the last reason. */
  const retrySince = useRef(0);
  const retryTries = useRef(0);
  const retryTimer = useRef<number | undefined>(undefined);
  const retryWhy = useRef<string | undefined>(undefined);
  /** When this run of drops began (0 when connected), for the slow tries after Reconnect shows. */
  const droppedSince = useRef(0);
  /** When a "still there?" check was sent and not yet answered. */
  const checkSent = useRef(0);
  /** When the host last answered. */
  const lastAnswer = useRef(0);
  /** How long the current check waits for an answer. */
  const checkWait = useRef(CHECK_WAIT_MS);
  /** When this tab last got into the room. */
  const welcomedAt = useRef(0);
  const roomCode = useRef('');
  const again = useRef<() => void>(() => {});
  /** The last tap that the host's game hasn't shown yet, sent again if the link died before it got there. */
  const pendingTap = useRef<{ msg: GuestMessage; key: string; at: number } | null>(null);
  /** Set when a new link says hello, and then when it has just been let in, so the game that follows can tell whether a tap was lost. */
  const newLink = useRef(false);
  const justIn = useRef(false);
  /** A spare link opened when the page comes back, used only if it opens before the old link answers. */
  const spare = useRef<GuestNetwork | null>(null);
  /** Bumped to call off a spare link that's still on its way. */
  const spareGen = useRef(0);
  /** True from the moment a spare starts until it takes over, fails or is called off. */
  const sparePending = useRef(false);
  /** Automatic tries of a first join that hit a hiccup with the introduction server. */
  const firstTries = useRef(0);

  const dropSpare = useCallback(() => {
    spareGen.current++;
    sparePending.current = false;
    spare.current?.stop();
    spare.current = null;
  }, []);

  const stop = useCallback(() => {
    dropSpare();
    net.current?.stop();
    net.current = null;
  }, [dropSpare]);

  const stopRetrying = useCallback(() => {
    window.clearTimeout(retryTimer.current);
    retrySince.current = 0;
    retryTries.current = 0;
    retryWhy.current = undefined;
    droppedSince.current = 0;
    setRejoining(false);
  }, []);

  /** The host let this seat in from another tab, which closed this tab's link: don't fight over it. */
  const steppedAside = useCallback(() => {
    if (!welcomedAt.current || !anotherTabTookOver(roomCode.current, welcomedAt.current)) return false;
    window.clearTimeout(retryTimer.current);
    retrySince.current = 0;
    retryTries.current = 0;
    inRoom.current = false;
    checkSent.current = 0;
    setRejoining(false);
    setReason(STEPPED_ASIDE);
    setPhase('ended');
    return true;
  }, []);

  /** Lost the room: try to get back in by itself, and give up only after a while. */
  const dropped = useCallback((why?: string) => {
    checkSent.current = 0;
    if (steppedAside()) return;
    // Only time with the screen on counts toward giving up: a phone in the background or locked
    // keeps trying quietly, and starts a fresh minute when it comes back.
    if (!retrySince.current || document.visibilityState !== 'visible') retrySince.current = Date.now();
    if (why) retryWhy.current = why;
    window.clearTimeout(retryTimer.current);
    if (!droppedSince.current) droppedSince.current = Date.now();
    if (Date.now() - retrySince.current > REJOIN_FOR_MS) {
      const last = retryWhy.current;
      const tries = retryTries.current;
      setRejoining(false);
      setReason(
        last && tries <= 1
          ? last
          : 'Can’t reach the host’s phone right now. If the game closed there, the host can open it again and tap Resume online game; this phone keeps trying by itself.',
      );
      setPhase('ended');
      // Keep trying quietly for a while: the host may be reopening a closed browser.
      if (Date.now() - droppedSince.current < KEEP_TRYING_MS) {
        retryTimer.current = window.setTimeout(() => again.current(), SLOW_RETRY_MS);
      } else {
        retrySince.current = 0;
        retryTries.current = 0;
        retryWhy.current = undefined;
        droppedSince.current = 0;
      }
      return;
    }
    setRejoining(true);
    const n = retryTries.current;
    const wait = n === 0 ? 300 : Math.min(1000 * 2 ** (n - 1), 5000);
    retryTries.current = n + 1;
    retryTimer.current = window.setTimeout(() => again.current(), wait);
  }, [steppedAside]);

  const connect = useCallback(
    async (code: string, name: string, automatic = false, asSpare = false) => {
      // A spare opens alongside the current link and takes over only if it opens first.
      const gen = asSpare ? ++spareGen.current : 0;
      if (asSpare) sparePending.current = true;
      if (!asSpare) stop();
      setJoin({ code, name });
      roomCode.current = code;
      if (!asSpare) {
        told.current = false;
        checkSent.current = 0;
      }
      if (!automatic) {
        stopRetrying();
        firstTries.current = 0;
        inRoom.current = false;
        setPhase('connecting');
        setReason(null);
      }
      const mine: { n: GuestNetwork | null } = { n: null };
      try {
        const n = joinRoom(code, {
          open: () => {
            if (!mine.n) return;
            if (asSpare) {
              // The old link hasn't answered yet: switch to this one. Saying hello here makes the host
              // move the seat to this link (and close the old one) without counting it as a leave.
              if (spareGen.current !== gen) return;
              spare.current = null;
              sparePending.current = false;
              const old = net.current;
              net.current = mine.n;
              old?.stop();
              checkSent.current = Date.now();
              checkWait.current = CHECK_WAIT_MS;
            }
            newLink.current = true;
            mine.n.send({ t: 'hello', v: PROTOCOL, name, token });
          },
          moved: () => {
            // The direct way opened after all. Saying hello on it moves the seat over from the backup.
            if (!mine.n || net.current !== mine.n) return;
            newLink.current = true;
            checkSent.current = Date.now();
            checkWait.current = CHECK_WAIT_MS;
            mine.n.send({ t: 'hello', v: PROTOCOL, name, token });
          },
          message: (raw) => {
            const m = readHostMessage(raw);
            if (!m || net.current !== mine.n) return;
            if (m.t === 'welcome') {
              if (pendingTap.current && newLink.current) justIn.current = true;
              newLink.current = false;
              // The link in use answered, so a spare still on its way isn't needed.
              if (spare.current !== mine.n) dropSpare();
              inRoom.current = true;
              checkSent.current = 0;
              lastAnswer.current = Date.now();
              if (!welcomedAt.current || Date.now() - welcomedAt.current > 1000) {
                welcomedAt.current = Date.now();
                save(ACTIVE_KEY, { tab: TAB_ID, code, at: welcomedAt.current } satisfies ActiveTab);
              }
              stopRetrying();
              // Coming back from the "can't reach" screen, wait for the room or the game to say which to show.
              setPhase((p) => (p === 'playing' || p === 'ended' ? p : 'lobby'));
            } else if (m.t === 'lobby') {
              setLobby({ seats: m.seats, rules: m.rules });
              setSnap(null);
              setPhase('lobby');
            } else if (m.t === 'state') {
              const tap = pendingTap.current;
              if (tap) {
                const g = m.snap.game;
                if (m.snap.rolling || turnKeyOf(g) !== tap.key || Date.now() - tap.at > TAP_KEEP_MS) {
                  // The host acted on it (or moved on): nothing to send again.
                  pendingTap.current = null;
                } else if (justIn.current && g.players[g.current]?.remote === token) {
                  // Back in, and the game is just where it was when this player tapped: the tap was lost on the old link.
                  mine.n?.send(tap.msg);
                }
              }
              justIn.current = false;
              setSnap(m.snap);
              setPhase('playing');
            } else if (m.t === 'refused' || m.t === 'closed') {
              told.current = true;
              inRoom.current = false;
              stopRetrying();
              setReason(m.t === 'closed' ? 'The host ended the game.' : m.reason);
              setPhase('ended');
              stop();
            }
          },
          close: (why) => {
            if (asSpare && net.current !== mine.n) {
              // A spare that never took over. If the old link was already given up on, this was the way back in.
              if (spare.current === mine.n) spare.current = null;
              if (spareGen.current !== gen) return;
              sparePending.current = false;
              if (!net.current && inRoom.current && !told.current) dropped(why);
              return;
            }
            if (net.current !== mine.n && mine.n !== null) return;
            net.current = null;
            if (told.current) return;
            if (inRoom.current && sparePending.current) {
              // This link died, but a spare is already on its way in: let it finish rather than starting over.
              setRejoining(true);
              return;
            }
            if (inRoom.current) {
              dropped(why);
              return;
            }
            // A first join that only hit a hiccup with the introduction server tries again by itself a couple of times.
            if (why === SERVER_DOWN && firstTries.current < 2) {
              firstTries.current++;
              retryTimer.current = window.setTimeout(() => again.current(), 1500 * firstTries.current);
              return;
            }
            setReason(why ?? 'Lost the connection to the host’s phone.');
            setPhase('ended');
          },
        },
        // Getting back in by itself: give up on one try sooner, since another follows.
        automatic ? 15000 : 20000,
      );
        mine.n = n;
        if (asSpare) {
          if (spareGen.current !== gen) n.stop();
          else spare.current = n;
          return;
        }
        net.current = n;
      } catch (e) {
        if (asSpare) {
          if (spareGen.current === gen) {
            sparePending.current = false;
            if (!net.current && inRoom.current) dropped(e instanceof Error ? e.message : String(e));
          }
          return;
        }
        if (inRoom.current) dropped(e instanceof Error ? e.message : String(e));
        else {
          setReason(e instanceof Error ? e.message : String(e));
          setPhase('ended');
        }
      }
    },
    [stop, stopRetrying, dropped, dropSpare, token],
  );

  useEffect(() => {
    again.current = () => {
      if (join && !steppedAside()) void connect(join.code, join.name, true);
    };
  }, [connect, join, steppedAside]);

  const leave = useCallback(() => {
    stopRetrying();
    inRoom.current = false;
    welcomedAt.current = 0;
    stop();
    setPhase('idle');
    setSnap(null);
    setLobby(null);
    setReason(null);
  }, [stop, stopRetrying]);

  const reconnect = useCallback(() => {
    if (join) void connect(join.code, join.name);
  }, [connect, join]);

  // Keep checking that the host still answers, and act at once when the screen comes back on:
  // phones often lose the link while locked without either side being told.
  const inGame = phase === 'lobby' || phase === 'playing';
  useEffect(() => {
    if (!inGame || !join) return;
    const check = (now = false) => {
      if (document.visibilityState !== 'visible') return;
      if (retrySince.current) {
        if (now) {
          // Back on screen while getting back in: start a fresh run of tries at once.
          retrySince.current = Date.now();
          retryTries.current = 0;
          dropped();
        }
        return;
      }
      if (!net.current) return;
      if (checkSent.current) {
        if (Date.now() - checkSent.current > checkWait.current) {
          // The host didn't answer: the link is dead even if it still looks open.
          net.current.stop();
          net.current = null;
          checkSent.current = 0;
          if (sparePending.current) {
            // A spare is already on its way in: let it finish rather than starting over.
            setRejoining(true);
            return;
          }
          stop();
          dropped();
        }
        return;
      }
      if (now || Date.now() - lastAnswer.current > CHECK_EVERY_MS) {
        // Saying hello again is answered with "welcome" (and the game), by this version and older ones.
        checkSent.current = Date.now();
        checkWait.current = now ? RETURN_WAIT_MS : CHECK_WAIT_MS;
        net.current.send({ t: 'hello', v: PROTOCOL, name: join.name, token });
      }
    };
    const startSpare = () => {
      if (retrySince.current || !net.current || sparePending.current) return;
      void connect(join.code, join.name, true, true);
    };
    const soon = (fresh: boolean) => {
      check(true);
      // Back after a while, or on a new network: the old link may be dead, so open a spare at once
      // and use whichever answers first, instead of waiting to find out.
      if (fresh) startSpare();
      window.setTimeout(() => check(), RETURN_WAIT_MS + 200);
      window.setTimeout(() => check(), CHECK_WAIT_MS + 200);
    };
    let hiddenAt = document.visibilityState === 'visible' ? 0 : Date.now();
    const onVisibility = () => {
      if (document.visibilityState !== 'visible') {
        if (!hiddenAt) hiddenAt = Date.now();
        return;
      }
      const away = hiddenAt ? Date.now() - hiddenAt : 0;
      hiddenAt = 0;
      soon(away >= SPARE_AFTER_HIDDEN_MS);
    };
    const onPageShow = (e: PageTransitionEvent) => soon(e.persisted);
    const onOnline = () => soon(true);
    const tick = window.setInterval(() => check(), 2000);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pageshow', onPageShow);
    window.addEventListener('online', onOnline);
    return () => {
      window.clearInterval(tick);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pageshow', onPageShow);
      window.removeEventListener('online', onOnline);
    };
  }, [inGame, join, token, stop, dropped, connect]);

  // Look now and then whether the link goes directly or over the backup, to show it.
  useEffect(() => {
    if (!inGame) return;
    const look = () => setPath((p) => net.current?.path() ?? p);
    const first = window.setTimeout(look, 200);
    const tick = window.setInterval(look, 2000);
    return () => {
      window.clearTimeout(first);
      window.clearInterval(tick);
    };
  }, [inGame]);

  // Still trying quietly behind the "can't reach" screen: try at once when the screen comes back on.
  useEffect(() => {
    if (phase !== 'ended') return;
    const now = () => {
      if (document.visibilityState !== 'visible' || !droppedSince.current) return;
      window.clearTimeout(retryTimer.current);
      again.current();
    };
    document.addEventListener('visibilitychange', now);
    window.addEventListener('online', now);
    return () => {
      document.removeEventListener('visibilitychange', now);
      window.removeEventListener('online', now);
    };
  }, [phase]);

  useEffect(() => () => window.clearTimeout(retryTimer.current), []);

  useEffect(
    () => () => {
      spare.current?.stop();
      net.current?.stop();
    },
    [],
  );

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

  // A soft cue and a buzz when this player's turn begins.
  const myTurnStarts = !!game && game.phase === 'ready' && game.rolls === 0 && current?.remote === token ? game.turn : -1;
  const cued = useRef(-1);
  useEffect(() => {
    if (myTurnStarts < 0 || cued.current === myTurnStarts) return;
    cued.current = myTurnStarts;
    sounds.turn();
    if (settings.vibrate) buzz(40);
  }, [myTurnStarts, settings.vibrate]);

  const act = (a: 'roll' | 'keep' | 'bank' | 'next') => {
    sounds.unlock();
    const msg: GuestMessage = { t: 'act', act: a, indices: a === 'keep' || a === 'bank' ? selection : undefined, ...(game ? { at: turnKeyOf(game) } : {}) };
    if (game) pendingTap.current = { msg, key: turnKeyOf(game), at: Date.now() };
    net.current?.send(msg);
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
    rejoining,
    path,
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
