import { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, XCircle } from 'lucide-react';
import type { CheckResult } from '../online/check.ts';
import { checkConnection } from '../online/check.ts';
import { Dialog } from './Dialog.tsx';

const LINES: { key: Exclude<keyof CheckResult, 'browser'>; label: string; yes: string; no: string }[] = [
  {
    key: 'server',
    label: 'Free connection service',
    yes: 'Reachable. It introduces the phones to each other.',
    no: 'Can’t be reached from this network right now. Phones can only meet over the backup until it can.',
  },
  {
    key: 'direct',
    label: 'Direct connections',
    yes: 'This network shows this phone’s public address, so phones can often connect directly.',
    no: 'This network seems to block them, so this phone will need the backup.',
  },
  {
    key: 'backup',
    label: 'Backup connection',
    yes: 'Works. A test message got through, so phones that can’t reach each other directly, as often on mobile data, can still play.',
    no: 'The test message didn’t get through. On this network, phones can only play if they reach each other directly.',
  },
];

function summary(r: CheckResult): string {
  if (r.backup === 'yes') return 'This phone is ready for online play, including on mobile data.';
  if (r.browser === 'no') return 'This browser can’t connect straight to other phones, and the backup didn’t answer. Try an up-to-date Chrome, Safari, Firefox or Edge.';
  if (r.server === 'no') return 'This phone can’t play online on this network right now. Check your internet connection, or try again in a little while.';
  if (r.direct === 'yes') return 'This phone is ready for online play when the other phones can reach it directly, as on the same Wi-Fi.';
  return 'This phone may have trouble playing online on this network. Try the same Wi-Fi as the others.';
}

/** A check people can run on their own phone before a game: no second phone needed. */
export function ConnectionCheck({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [result, setResult] = useState<CheckResult | null>(null);
  const [run, setRun] = useState(0);

  useEffect(() => {
    if (!open) return;
    let live = true;
    void checkConnection().then((r) => {
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [open, run]);

  const again = () => {
    setResult(null);
    setRun((n) => n + 1);
  };
  const close = () => {
    setResult(null);
    onClose();
  };

  return (
    <Dialog
      title="Check this phone’s connection"
      open={open}
      onClose={close}
      footer={
        <>
          <button className="btn btn-ghost" onClick={again} disabled={!result}>
            Check again
          </button>
          <button className="btn btn-primary" onClick={close}>
            Done
          </button>
        </>
      }
    >
      <ul className="check-list">
        {LINES.map((l) => {
          const answer = result?.[l.key];
          return (
            <li key={l.key} className="check-line">
              {!answer ? (
                <Loader2 size={20} className="spin" aria-hidden="true" />
              ) : answer === 'yes' ? (
                <CheckCircle2 size={20} className="check-yes" aria-hidden="true" />
              ) : (
                <XCircle size={20} className="check-no" aria-hidden="true" />
              )}
              <span>
                <strong>{l.label}:</strong> {!answer ? 'Checking…' : answer === 'yes' ? l.yes : l.no}
              </span>
            </li>
          );
        })}
      </ul>
      <p role="status">{result ? summary(result) : 'This takes up to 10 seconds.'}</p>
      <p className="muted small">Run it on each phone, on the network it will play on (Wi-Fi off to test mobile data). During a game, a joined phone shows whether it’s connected directly or over the backup.</p>
    </Dialog>
  );
}
