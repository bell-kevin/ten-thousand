import { useState } from 'react';
import { Bot, Check, Copy, Crown, Loader2, Play, Plus, Share2, Smartphone, Trash2, X } from 'lucide-react';
import type { BotLevel } from '../engine/types.ts';
import { SEAT_COLORS } from '../lib/format.ts';
import { MAX_SEATS, NAME_MAX } from '../online/protocol.ts';
import type { HostControls } from '../online/useHost.ts';
import { joinLink } from '../online/protocol.ts';
import { RuleFields } from './RuleFields.tsx';

interface Props {
  host: HostControls;
  hostName: string;
  onHostName: (name: string) => void;
  onStart: () => void;
  onCancel: () => void;
}

/** The host's waiting room: the code to share, who has joined, computers and rules. */
export function HostLobby({ host, hostName, onHostName, onStart, onCancel }: Props) {
  const { room } = host;
  const [copied, setCopied] = useState(false);
  const link = room.code ? joinLink(room.code) : '';
  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';
  const ready = room.status === 'open' && room.seats.length >= 2;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link is on screen to copy by hand */
    }
  };
  const share = () => void navigator.share?.({ title: 'Ten Thousand', text: `Join my Ten Thousand game with code ${room.code}`, url: link }).catch(() => {});

  return (
    <div className="setup">
      <section className="card room-card">
        <h2>Your online game</h2>
        {room.status === 'opening' && (
          <p className="room-status">
            <Loader2 size={18} className="spin" aria-hidden="true" />{' '}
            {room.code ? `Getting room ${room.code} back. This can take up to a minute.` : 'Opening a room…'}
          </p>
        )}
        {room.status === 'error' && (
          <div className="room-error" role="alert">
            <p>{room.error}</p>
            <button className="btn" onClick={() => host.open(hostName, room.rules!)}>
              Try again
            </button>
          </div>
        )}
        {room.code && (
          <>
            <p className="muted small">Friends open this game on their phones, tap Join with a code and type:</p>
            <p className="room-code" aria-label={`Room code ${room.code.split('').join(' ')}`}>
              {room.code}
            </p>
            <div className="room-actions">
              {canShare && (
                <button className="btn btn-primary" onClick={share}>
                  <Share2 size={18} aria-hidden="true" /> Share link
                </button>
              )}
              <button className="btn" onClick={copy}>
                {copied ? <Check size={18} aria-hidden="true" /> : <Copy size={18} aria-hidden="true" />} {copied ? 'Copied' : 'Copy link'}
              </button>
            </div>
            <p className="muted small">Keep this screen open: your phone runs the game, and everyone’s turns go through it.</p>
            {room.error && <p className="room-warn">{room.error}</p>}
          </>
        )}
      </section>

      <section className="card">
        <h2>Players</h2>
        <ol className="seats">
          {room.seats.map((s, i) => (
            <li key={s.token ?? `${s.kind}-${i}`} className="seat lobby-seat" style={{ ['--pc' as string]: SEAT_COLORS[i] }}>
              <div className="seat-top">
                <span className="seat-num" aria-hidden="true">
                  {i + 1}
                </span>
                {s.kind === 'host' ? (
                  <input
                    className="lobby-name"
                    aria-label="Your name"
                    maxLength={NAME_MAX}
                    value={hostName}
                    placeholder="Your name"
                    onChange={(e) => onHostName(e.target.value)}
                  />
                ) : (
                  <span className="lobby-label">{s.name}</span>
                )}
                {s.kind === 'host' && (
                  <span className="lobby-tag">
                    <Crown size={14} aria-hidden="true" /> Host
                  </span>
                )}
                {s.kind === 'guest' && (
                  <span className="lobby-tag">
                    <Smartphone size={14} aria-hidden="true" /> Joined
                  </span>
                )}
                {s.kind === 'bot' && (
                  <select aria-label={`${s.name}'s level`} value={s.level} onChange={(e) => host.setBotLevel(i, e.target.value as BotLevel)}>
                    <option value="easy">Easy</option>
                    <option value="normal">Normal</option>
                    <option value="hard">Hard</option>
                  </select>
                )}
                {s.kind !== 'host' && (
                  <button className="icon-btn seat-remove" onClick={() => host.remove(i)} aria-label={s.kind === 'bot' ? `Remove ${s.name}` : `Send ${s.name} away`}>
                    {s.kind === 'bot' ? <Trash2 size={18} /> : <X size={18} />}
                  </button>
                )}
              </div>
            </li>
          ))}
        </ol>
        {room.seats.length < MAX_SEATS && (
          <button className="btn btn-ghost add-seat" onClick={() => host.addBot()}>
            <Plus size={18} aria-hidden="true" />
            <Bot size={18} aria-hidden="true" /> Add a computer
          </button>
        )}
        <p className="muted small">{room.seats.length < 2 ? 'Waiting for someone to join. You can also add computers.' : `${room.seats.length} of ${MAX_SEATS} seats taken.`}</p>
      </section>

      {room.rules && (
        <section className="card">
          <h2>Rules</h2>
          <RuleFields rules={room.rules} onChange={(r) => host.setRules(r)} />
        </section>
      )}

      <div className="lobby-foot">
        <button className="btn btn-ghost" onClick={onCancel}>
          Close the room
        </button>
        <button className="btn btn-primary btn-big" onClick={onStart} disabled={!ready}>
          <Play size={20} aria-hidden="true" /> Start game
        </button>
      </div>
    </div>
  );
}
