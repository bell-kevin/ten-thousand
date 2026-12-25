/**
 * The host's side of an online game: who is in the waiting room, which
 * phone is which seat, and passing taps from joined phones to the game.
 * It knows nothing about the network beyond the small Link interface, so
 * the tests can drive it with fake links.
 */
import type { BotLevel, PlayerSetup, Rules } from '../engine/types.ts';
import type { GuestMessage, HostMessage, LobbySeat, Snapshot } from './protocol.ts';
import { MAX_SEATS, PROTOCOL, readGuestMessage } from './protocol.ts';

/** One connection to a joined phone. */
export interface Link {
  send(message: HostMessage): void;
  close(): void;
}

export interface HostEvents {
  /** The waiting room or who is connected changed. */
  change(): void;
  /** A joined phone tapped something during the game. */
  action(token: string, message: Exclude<GuestMessage, { t: 'hello' }>): void;
}

const BOT_NAMES = ['Ada', 'Bo', 'Cass', 'Dex', 'Eve', 'Finn'];

export class HostSession {
  seats: LobbySeat[];
  rules: Rules;
  started = false;
  private links = new Map<Link, string | null>();
  private last: Snapshot | null = null;
  private readonly events: HostEvents;

  constructor(hostName: string, rules: Rules, events: HostEvents) {
    this.seats = [{ kind: 'host', name: hostName, level: 'normal', connected: true }];
    this.rules = rules;
    this.events = events;
  }

  /** Tokens of the joined phones that are connected now. */
  connected(): string[] {
    return this.seats.flatMap((s) => (s.kind === 'guest' && s.connected && s.token ? [s.token] : []));
  }

  /** Call when a joined phone's connection opens. */
  open(link: Link): void {
    this.links.set(link, null);
  }

  /** Call for every message that arrives on a link. */
  receive(link: Link, raw: unknown): void {
    const message = readGuestMessage(raw);
    if (!message) return;
    if (message.t === 'hello') {
      this.hello(link, message);
      return;
    }
    const token = this.links.get(link);
    if (!token || !this.started) return;
    this.events.action(token, message);
  }

  /** Call when a link closes or fails. */
  drop(link: Link): void {
    const token = this.links.get(link);
    this.links.delete(link);
    if (!token) return;
    // The same phone may already be back on a newer link.
    if ([...this.links.values()].includes(token)) return;
    const seat = this.seats.find((s) => s.token === token);
    if (!seat) return;
    if (this.started) seat.connected = false;
    else this.seats = this.seats.filter((s) => s !== seat);
    this.changed();
  }

  private hello(link: Link, m: Extract<GuestMessage, { t: 'hello' }>): void {
    if (m.v !== PROTOCOL) {
      this.refuse(link, 'This game was made with a different version. Reload the page on both phones and try again.');
      return;
    }
    const existing = this.seats.find((s) => s.kind === 'guest' && s.token === m.token);
    if (existing) {
      // The same phone coming back: close its older link and carry on.
      for (const [other, token] of this.links) if (token === m.token && other !== link) this.closeQuietly(other);
      existing.connected = true;
      if (!this.started && m.name) existing.name = this.uniqueName(m.name, existing);
    } else {
      if (this.started) {
        this.refuse(link, 'That game has already started.');
        return;
      }
      if (this.seats.length >= MAX_SEATS) {
        this.refuse(link, 'That game is full (6 players).');
        return;
      }
      const name = this.uniqueName(m.name || 'Player');
      this.seats.push({ kind: 'guest', name, level: 'normal', token: m.token, connected: true });
    }
    this.links.set(link, m.token);
    link.send({ t: 'welcome', token: m.token });
    if (this.started && this.last) link.send({ t: 'state', snap: this.last });
    this.changed();
  }

  private uniqueName(name: string, self?: LobbySeat): string {
    const taken = new Set(this.seats.filter((s) => s !== self).map((s) => s.name.toLowerCase()));
    if (!taken.has(name.toLowerCase())) return name;
    for (let n = 2; ; n++) {
      const candidate = `${name.slice(0, 11)} ${n}`;
      if (!taken.has(candidate.toLowerCase())) return candidate;
    }
  }

  private refuse(link: Link, reason: string): void {
    link.send({ t: 'refused', reason });
    this.links.delete(link);
    // Give the message a moment to arrive before hanging up.
    setTimeout(() => this.closeQuietly(link), 400);
  }

  private closeQuietly(link: Link): void {
    this.links.delete(link);
    try {
      link.close();
    } catch {
      /* already closed */
    }
  }

  /* ---------- Waiting room, changed by the host ---------- */

  setHostName(name: string): void {
    this.seats[0].name = name;
    this.changed();
  }

  setRules(rules: Rules): void {
    this.rules = rules;
    this.changed();
  }

  addBot(level: BotLevel = 'normal'): void {
    if (this.seats.length >= MAX_SEATS || this.started) return;
    const used = new Set(this.seats.map((s) => s.name));
    const name = BOT_NAMES.find((n) => !used.has(n)) ?? `Bot ${this.seats.length + 1}`;
    this.seats.push({ kind: 'bot', name, level, connected: true });
    this.changed();
  }

  setBotLevel(index: number, level: BotLevel): void {
    if (this.seats[index]?.kind === 'bot') this.seats[index].level = level;
    this.changed();
  }

  /** Removes a computer, or sends a joined phone away. */
  remove(index: number): void {
    const seat = this.seats[index];
    if (!seat || seat.kind === 'host' || this.started) return;
    this.seats.splice(index, 1);
    if (seat.token) for (const [link, token] of this.links) if (token === seat.token) this.refuse(link, 'The host removed you from the game.');
    this.changed();
  }

  /** The players for the game, in seat order. */
  players(): PlayerSetup[] {
    return this.seats.map((s) => ({
      name: s.name,
      kind: s.kind === 'bot' ? 'bot' : 'human',
      level: s.level,
      ...(s.kind === 'guest' && s.token ? { remote: s.token } : {}),
    }));
  }

  start(): void {
    this.started = true;
    this.changed();
  }

  /** After a game, back to the waiting room. Phones that left lose their seat. */
  backToLobby(): void {
    this.started = false;
    this.last = null;
    this.seats = this.seats.filter((s) => s.kind !== 'guest' || s.connected);
    this.changed();
  }

  /**
   * Picks a saved room back up after the host's page was closed or reloaded:
   * the same seats, every joined phone counted as away until it says hello again.
   */
  restore(seats: LobbySeat[], started: boolean): void {
    this.seats = seats.map((s) => ({ ...s, connected: s.kind !== 'guest' }));
    this.started = started;
    this.last = null;
    this.changed();
  }

  /** Sends the game to every joined phone. */
  broadcast(snap: Snapshot): void {
    this.last = snap;
    this.sendAll({ t: 'state', snap });
  }

  /** Ends the session and tells everyone. */
  close(): void {
    this.sendAll({ t: 'closed' });
    for (const link of [...this.links.keys()]) setTimeout(() => this.closeQuietly(link), 200);
  }

  private sendAll(message: HostMessage): void {
    for (const [link, token] of this.links) {
      if (!token) continue;
      try {
        link.send(message);
      } catch {
        /* a dropped link is handled by drop() */
      }
    }
  }

  private changed(): void {
    if (!this.started) this.sendAll({ t: 'lobby', seats: this.seats, rules: this.rules });
    this.events.change();
  }
}
