import { useState } from 'react';
import { Bot, Crown, Loader2, LogIn, RefreshCw, Smartphone } from 'lucide-react';
import { fmt, SEAT_COLORS } from '../lib/format.ts';
import { CODE_LENGTH, NAME_MAX, normalizeCode } from '../online/protocol.ts';
import type { GuestControls } from '../online/useGuest.ts';

interface Props {
  guest: GuestControls;
  initialCode: string;
  name: string;
  onName: (name: string) => void;
  onBack: () => void;
}

/** Joining a friend's game: type the code and a name, then wait for the host to start. */
export function JoinScreen({ guest, initialCode, name, onName, onBack }: Props) {
  const [code, setCode] = useState(initialCode);
  const valid = code.length === CODE_LENGTH && name.trim().length > 0;
  const { phase, reason, lobby } = guest;

  if (phase === 'lobby' && lobby) {
    const host = lobby.seats.find((s) => s.kind === 'host');
    return (
      <div className="setup">
        <section className="card">
          <h2>You’re in</h2>
          <p className="room-status">
            <Loader2 size={18} className="spin" aria-hidden="true" />{' '}
            {guest.rejoining ? 'The connection dropped. Getting back in…' : `Waiting for ${host?.name ?? 'the host'} to start the game…`}
          </p>
          <ol className="seats">
            {lobby.seats.map((s, i) => (
              <li key={s.token ?? `${s.kind}-${i}`} className="seat lobby-seat" style={{ ['--pc' as string]: SEAT_COLORS[i] }}>
                <div className="seat-top">
                  <span className="seat-num" aria-hidden="true">
                    {i + 1}
                  </span>
                  <span className="lobby-label">
                    {s.name}
                    {s.token === guest.token && <span className="score-you"> (you)</span>}
                  </span>
                  <span className="lobby-tag">
                    {s.kind === 'host' ? <Crown size={14} aria-hidden="true" /> : s.kind === 'bot' ? <Bot size={14} aria-hidden="true" /> : <Smartphone size={14} aria-hidden="true" />}
                    {s.kind === 'host' ? 'Host' : s.kind === 'bot' ? `Computer, ${s.level}` : 'Joined'}
                  </span>
                </div>
              </li>
            ))}
          </ol>
          <p className="muted small">
            Play to {fmt(lobby.rules.target)}, {lobby.rules.table} scoring
            {lobby.rules.entryMinimum > 0 ? `, ${fmt(lobby.rules.entryMinimum)} to get on the board` : ''}
            {lobby.rules.threeBustPenalty > 0 ? `, three busts in a row cost ${fmt(lobby.rules.threeBustPenalty)}` : ''}.
          </p>
        </section>
        <button className="btn btn-ghost" onClick={() => (guest.leave(), onBack())}>
          Leave
        </button>
      </div>
    );
  }

  const connecting = phase === 'connecting';
  return (
    <div className="setup">
      <section className="card">
        <h2>Join an online game</h2>
        <p className="muted small">Ask the host for the {CODE_LENGTH}-letter code on their screen.</p>
        <form
          className="join-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (valid && !connecting) void guest.connect(code, name.trim());
          }}
        >
          <label className="field">
            <span className="field-label">Room code</span>
            <input
              className="code-input"
              value={code}
              onChange={(e) => setCode(normalizeCode(e.target.value))}
              autoCapitalize="characters"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
              inputMode="text"
              maxLength={CODE_LENGTH + 4}
              placeholder="ABCDE"
            />
          </label>
          <label className="field">
            <span className="field-label">Your name</span>
            <input className="name-input" value={name} onChange={(e) => onName(e.target.value.slice(0, NAME_MAX))} maxLength={NAME_MAX} placeholder="Your name" autoComplete="nickname" />
          </label>
          {reason && phase === 'ended' && (
            <p className="room-error" role="alert">
              {reason}
            </p>
          )}
          <button className="btn btn-primary btn-big" type="submit" disabled={!valid || connecting}>
            {connecting ? <Loader2 size={20} className="spin" aria-hidden="true" /> : <LogIn size={20} aria-hidden="true" />}
            {connecting ? 'Connecting…' : 'Join'}
          </button>
        </form>
      </section>
      <button className="btn btn-ghost" onClick={() => (guest.leave(), onBack())}>
        Back
      </button>
    </div>
  );
}

/** Shown over the game on a joined phone when the connection ends. */
export function GuestEnded({ guest, onBack }: { guest: GuestControls; onBack: () => void }) {
  return (
    <div className="connection-banner" role="alert">
      <p>{guest.reason}</p>
      <div className="connection-actions">
        <button className="btn btn-primary" onClick={guest.reconnect}>
          <RefreshCw size={18} aria-hidden="true" /> Reconnect
        </button>
        <button className="btn" onClick={() => (guest.leave(), onBack())}>
          Leave
        </button>
      </div>
    </div>
  );
}
