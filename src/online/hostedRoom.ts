/**
 * The host's room, kept on the host's phone so that a closed browser or a
 * reloaded page doesn't end the game for everyone. When the host opens the
 * game again, it can take back the same room code, seats, scores and turn,
 * and the joined phones find it again by themselves.
 *
 * A saved room is offered for a while only (HOSTED_FOR_MS), and is cleared
 * when the host ends the room on purpose or opens a new one.
 */
import type { Game, Rules } from '../engine/types.ts';
import type { Setup } from '../hooks/useGame.ts';
import { loadRaw, remove, save } from '../lib/storage.ts';
import { canResume, validRules } from '../lib/validateSave.ts';
import type { LobbySeat } from './protocol.ts';
import { cleanName, isCode, MAX_SEATS } from './protocol.ts';

const KEY = 'ten-thousand:hosted-room';
/** How long after the host's page last saved the room it can still be picked back up. */
export const HOSTED_FOR_MS = 30 * 60 * 1000;
/** While a room is open, its page touches the save this often, so another tab can tell it's still open. */
export const TOUCH_EVERY_MS = 4000;

export interface HostedRoom {
  v: 1;
  code: string;
  /** When the page holding the room last saved or touched it. */
  savedAt: number;
  /** Which tab holds it. */
  tab: string;
  rules: Rules;
  seats: LobbySeat[];
  /** The game in progress, if any (with the setup it started from). */
  game: Game | null;
  setup: Setup | null;
}

export const TAB = Math.random().toString(36).slice(2);

function validSeat(s: LobbySeat): boolean {
  return (
    !!s &&
    ['host', 'guest', 'bot'].includes(s.kind) &&
    typeof s.name === 'string' &&
    cleanName(s.name) === s.name &&
    ['easy', 'normal', 'hard'].includes(s.level) &&
    (s.kind !== 'guest' || (typeof s.token === 'string' && s.token.length > 0 && s.token.length <= 64))
  );
}

/** Checks a saved room; returns it only if it can be picked back up now. */
export function readHostedRoom(raw: unknown, now: number = Date.now()): HostedRoom | null {
  const r = raw as HostedRoom | null;
  if (!r || r.v !== 1 || typeof r.code !== 'string' || !isCode(r.code)) return null;
  if (!Number.isFinite(r.savedAt) || now - r.savedAt > HOSTED_FOR_MS || r.savedAt - now > 60000) return null;
  if (typeof r.tab !== 'string' || !validRules(r.rules)) return null;
  if (!Array.isArray(r.seats) || r.seats.length < 1 || r.seats.length > MAX_SEATS || r.seats[0]?.kind !== 'host' || !r.seats.every(validSeat)) return null;
  if (r.game !== null) {
    if (!r.setup || !canResume(r.game, r.setup)) return null;
    // The game's players must be the room's seats.
    if (r.game.players.length !== r.seats.length) return null;
    const ok = r.game.players.every((p, i) => (r.seats[i].kind === 'guest' ? p.remote === r.seats[i].token : !p.remote));
    if (!ok) return null;
  }
  return r;
}

export function loadHostedRoom(now: number = Date.now()): HostedRoom | null {
  return readHostedRoom(loadRaw<HostedRoom>(KEY), now);
}

export function saveHostedRoom(room: Omit<HostedRoom, 'v' | 'savedAt' | 'tab'>): void {
  save(KEY, { ...room, v: 1, savedAt: Date.now(), tab: TAB } satisfies HostedRoom);
}

/** Marks the saved room as still open in this tab. */
export function touchHostedRoom(): void {
  const r = loadRaw<HostedRoom>(KEY);
  if (r && r.tab === TAB) save(KEY, { ...r, savedAt: Date.now() });
}

export function clearHostedRoom(): void {
  remove(KEY);
}

/** True when another tab or window is holding this room open right now. */
export function openElsewhere(code: string, now: number = Date.now()): boolean {
  const r = loadRaw<HostedRoom>(KEY);
  return !!r && r.code === code && r.tab !== TAB && now - r.savedAt < TOUCH_EVERY_MS * 2.5;
}
