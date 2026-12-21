import { useCallback, useEffect, useState } from 'react';
import { CircleHelp, Home, Settings as SettingsIcon, Volume2, VolumeX } from 'lucide-react';
import { DiceTable } from './components/DiceTable.tsx';
import { Dialog } from './components/Dialog.tsx';
import { GameOver } from './components/GameOver.tsx';
import { RulesDialog } from './components/RulesDialog.tsx';
import { Scoreboard } from './components/Scoreboard.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { Logo, SetupScreen } from './components/SetupScreen.tsx';
import { DEFAULT_RULES } from './engine/types.ts';
import { loadSavedGame, useGame } from './hooks/useGame.ts';
import type { Settings } from './lib/settings.ts';
import { loadSettings, saveSettings } from './lib/settings.ts';
import { setSoundEnabled } from './lib/sound.ts';

const THEME = { light: '#f3efe6', dark: '#11151a' };

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const g = useGame(settings);
  const [saved, setSaved] = useState(loadSavedGame);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [overDismissed, setOverDismissed] = useState(false);

  const changeSettings = useCallback((s: Settings) => {
    setSettings(s);
    saveSettings(s);
  }, []);

  // Theme and sound follow the settings.
  useEffect(() => {
    setSoundEnabled(settings.sound);
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = settings.theme === 'dark' || (settings.theme === 'system' && media.matches);
      document.documentElement.classList.toggle('dark', dark);
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? THEME.dark : THEME.light);
    };
    apply();
    media.addEventListener('change', apply);
    return () => media.removeEventListener('change', apply);
  }, [settings]);

  const { game } = g;
  const dialogOpen = rulesOpen || settingsOpen || confirmLeave;

  // Keyboard: 1 to 6 pick dice, A picks every scoring die, Space or Enter rolls, B banks.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!game || dialogOpen || !g.humanTurn || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, select, textarea')) return;
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'enter') {
        // A focused button answers Space and Enter itself.
        if (target.closest('button')) return;
        e.preventDefault();
        if (game.phase === 'ready') g.roll();
        else if (game.phase === 'choosing' && g.score) g.keepAndRoll();
      } else if (key === 'r' && game.phase === 'ready') g.roll();
      else if (key === 'b' && game.phase === 'choosing' && g.bankable) g.bank();
      else if (key === 'a' && game.phase === 'choosing') g.selectBest();
      else if (/^[1-6]$/.test(key) && game.phase === 'choosing') {
        const free = game.dice.flatMap((d, i) => (d.kept ? [] : [i]));
        const index = free[Number(key) - 1];
        if (index !== undefined) g.toggle(index);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, g, dialogOpen]);

  const startNew = () => {
    g.quit();
    setSaved(null);
    setOverDismissed(false);
    setConfirmLeave(false);
  };
  const playAgain = () => {
    if (!g.setup) return;
    setOverDismissed(false);
    g.start(g.setup);
  };

  const topBar = (
    <TopBar
      settings={settings}
      onHome={game ? () => (game.phase === 'over' ? startNew() : setConfirmLeave(true)) : undefined}
      onSettings={() => setSettingsOpen(true)}
      onRules={() => setRulesOpen(true)}
      onSound={() => changeSettings({ ...settings, sound: !settings.sound })}
    />
  );
  const dialogs = (
    <>
      <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} rules={game?.rules ?? DEFAULT_RULES} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={changeSettings} />
    </>
  );

  if (!game) {
    return (
      <div className="app">
        {topBar}
        <main className="setup-wrap">
          <SetupScreen
            onStart={(setup) => {
              setOverDismissed(false);
              g.start(setup);
            }}
            onResume={saved ? () => g.resume(saved) : undefined}
            resumeLabel={saved ? `Resume game (${saved.game.players[saved.game.current].name} to play)` : undefined}
          />
        </main>
        {dialogs}
      </div>
    );
  }

  const over = game.phase === 'over';
  return (
    <div className="app">
      {topBar}
      <main className="game">
        <DiceTable
          game={game}
          selection={g.selection}
          rolling={g.rolling}
          botPick={g.botPick}
          humanTurn={g.humanTurn}
          hints={settings.hints}
          message={g.message}
          hint={g.hint}
          score={g.score}
          bankable={g.bankable}
          onToggle={g.toggle}
          onBest={g.selectBest}
          onRoll={g.roll}
          onKeepAndRoll={g.keepAndRoll}
          onBank={g.bank}
          onNext={g.nextTurn}
        />
        <Scoreboard game={game} />
        {over && overDismissed && (
          <div className="over-actions">
            <button className="btn btn-primary" onClick={playAgain}>
              Play again
            </button>
            <button className="btn btn-ghost" onClick={startNew}>
              New setup
            </button>
          </div>
        )}
      </main>

      {over && <GameOver game={game} open={!overDismissed} onClose={() => setOverDismissed(true)} onAgain={playAgain} onNew={startNew} />}
      {dialogs}
      <Dialog
        title="Leave this game?"
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirmLeave(false)}>
              Keep playing
            </button>
            <button className="btn btn-primary" onClick={startNew}>
              Leave and start over
            </button>
          </>
        }
      >
        <p>This game will be lost. To come back to it later instead, just close the page: it saves as you play.</p>
      </Dialog>
    </div>
  );
}

function TopBar(props: { settings: Settings; onHome?: () => void; onSettings: () => void; onRules: () => void; onSound: () => void }) {
  const { settings, onHome, onSettings, onRules, onSound } = props;
  return (
    <header className={`topbar ${onHome ? 'topbar-game' : ''}`}>
      <div className="brand">
        <Logo size={30} />
        <span>Ten Thousand</span>
      </div>
      <nav className="topbar-actions">
        {onHome && (
          <button className="icon-btn" onClick={onHome} aria-label="New game" title="New game">
            <Home size={20} />
          </button>
        )}
        <button className="icon-btn" onClick={onSound} aria-label={settings.sound ? 'Turn sound off' : 'Turn sound on'} aria-pressed={settings.sound} title="Sound">
          {settings.sound ? <Volume2 size={20} /> : <VolumeX size={20} />}
        </button>
        <button className="icon-btn" onClick={onRules} aria-label="How to play" title="How to play">
          <CircleHelp size={20} />
        </button>
        <button className="icon-btn" onClick={onSettings} aria-label="Settings" title="Settings">
          <SettingsIcon size={20} />
        </button>
      </nav>
    </header>
  );
}
