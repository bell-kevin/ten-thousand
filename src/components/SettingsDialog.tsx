import type { Settings, Speed, ThemeChoice } from '../lib/settings.ts';
import { Dialog } from './Dialog.tsx';

interface Props {
  open: boolean;
  onClose: () => void;
  settings: Settings;
  onChange: (s: Settings) => void;
}

export function SettingsDialog({ open, onClose, settings, onChange }: Props) {
  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => onChange({ ...settings, [key]: value });
  const toggle = (key: 'sound' | 'vibrate' | 'hints', title: string, hint: string) => (
    <label className="switch-row">
      <span>
        <strong>{title}</strong>
        <small>{hint}</small>
      </span>
      <input type="checkbox" role="switch" checked={settings[key]} onChange={(e) => set(key, e.target.checked)} />
    </label>
  );
  return (
    <Dialog title="Settings" open={open} onClose={onClose}>
      <div className="field">
        <span className="field-label">Game speed</span>
        <div className="segmented" role="radiogroup" aria-label="Game speed">
          {(['relaxed', 'normal', 'fast'] as Speed[]).map((v) => (
            <button key={v} role="radio" aria-checked={settings.speed === v} className={settings.speed === v ? 'on' : ''} onClick={() => set('speed', v)}>
              {v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </div>
      <div className="field">
        <span className="field-label">Theme</span>
        <div className="segmented" role="radiogroup" aria-label="Theme">
          {(['system', 'light', 'dark'] as ThemeChoice[]).map((v) => (
            <button key={v} role="radio" aria-checked={settings.theme === v} className={settings.theme === v ? 'on' : ''} onClick={() => set('theme', v)}>
              {v === 'system' ? 'Device' : v[0].toUpperCase() + v.slice(1)}
            </button>
          ))}
        </div>
      </div>
      {toggle('hints', 'Show scoring dice', 'A soft glow on every die that can score.')}
      {toggle('sound', 'Sound', 'Dice, banks, busts and fanfares.')}
      {toggle('vibrate', 'Vibrate', 'On rolls and busts, on phones that support it.')}
      <p className="muted small">The dice tumble unless your device asks for reduced motion.</p>
    </Dialog>
  );
}
