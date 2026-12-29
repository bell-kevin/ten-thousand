import { useCallback, useEffect, useState } from 'react';
import { CircleHelp, Home, Loader2, RefreshCw, Settings as SettingsIcon, Volume2, VolumeX, Wifi } from 'lucide-react';
import { DiceTable } from './components/DiceTable.tsx';
import { Dialog } from './components/Dialog.tsx';
import { GameOver } from './components/GameOver.tsx';
import { HostLobby } from './components/HostLobby.tsx';
import { GuestEnded, JoinScreen } from './components/JoinScreen.tsx';
import { RulesDialog } from './components/RulesDialog.tsx';
import { Scoreboard } from './components/Scoreboard.tsx';
import { SettingsDialog } from './components/SettingsDialog.tsx';
import { Logo, SetupScreen } from './components/SetupScreen.tsx';
import type { Rules } from './engine/types.ts';
import { DEFAULT_RULES } from './engine/types.ts';
import { loadSavedGame, useGame } from './hooks/useGame.ts';
import { useNewVersion } from './hooks/useNewVersion.ts';
import { useWakeLock } from './hooks/useWakeLock.ts';
import type { Settings } from './lib/settings.ts';
import { loadSettings, saveSettings } from './lib/settings.ts';
import { setSoundEnabled } from './lib/sound.ts';
import { load, save } from './lib/storage.ts';
import { validRules } from './lib/validateSave.ts';
import { cleanName, normalizeCode } from './online/protocol.ts';
import { useGuest } from './online/useGuest.ts';
import type { HostedRoom } from './online/hostedRoom.ts';
import { clearHostedRoom, loadHostedRoom, saveHostedRoom, touchHostedRoom, TOUCH_EVERY_MS } from './online/hostedRoom.ts';
import { holdRoom, hostedElsewhere } from './online/roomTabs.ts';
import type { HostRoom } from './online/useHost.ts';
import { useHost } from './online/useHost.ts';

const THEME = { light: '#f3efe6', dark: '#11151a' };
const NAME_KEY = 'ten-thousand:online-name';

/** 'local': everyone at this device. 'host': this phone runs an online game. 'join': this phone joined one. */
type Mode = 'local' | 'host' | 'join';

/** A code in the address (?join=ABCDE) opens the join screen with it filled in. */
const codeFromAddress = () => normalizeCode(new URLSearchParams(window.location.search).get('join') ?? '');

/** The rules last used on the setup screen, as a starting point for an online game. */
function lastRules(): Rules {
  const rules = { ...DEFAULT_RULES, ...load<{ rules?: Rules }>('ten-thousand:setup', {}).rules };
  return validRules(rules) ? rules : DEFAULT_RULES;
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [mode, setMode] = useState<Mode>(() => (codeFromAddress() ? 'join' : 'local'));
  const host = useHost();
  const guest = useGuest(settings);
  const g = useGame(settings, mode === 'host' ? host.room.connected : null);
  const [saved, setSaved] = useState(loadSavedGame);
  /** A room this phone was hosting when its page closed, if it can still be picked back up. */
  const [hosted, setHosted] = useState<HostedRoom | null>(null);
  const [confirmNewRoom, setConfirmNewRoom] = useState(false);
  const [rulesOpen, setRulesOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [overDismissed, setOverDismissed] = useState(false);
  const [onlineName, setOnlineName] = useState(() => load(NAME_KEY, { name: '' }).name);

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

  // Hosting: taps from joined phones go to the game, and every change goes back out to them.
  const { setAction, broadcast } = host;
  useEffect(() => setAction(g.remoteAction), [setAction, g.remoteAction]);
  useEffect(() => {
    if (mode !== 'host' || !g.game) return;
    broadcast({ game: g.game, rolling: g.rolling, botPick: g.botPick, message: g.message, selection: g.selection, connected: host.room.connected });
  }, [mode, g.game, g.rolling, g.botPick, g.message, g.selection, host.room.connected, broadcast]);

  // Keep the screen on while hosting or playing online, so the game doesn't stall.
  // Offer a newer version only where reloading can't cost anyone a game: never while hosting or joined
  // to a room, and in a local game only once it's over (local games are saved and resume anyway).
  const newer = useNewVersion();
  const offerReload =
    newer &&
    (mode === 'local' ? !g.game || g.game.phase === 'over' : mode === 'join' ? guest.phase === 'idle' || guest.phase === 'ended' : false);
  const reloadNotice = offerReload ? (
    <div className="update-banner" role="status">
      <span>A newer version of the game is ready.</span>
      <button className="btn btn-primary" onClick={() => window.location.reload()}>
        <RefreshCw size={18} aria-hidden="true" /> Reload
      </button>
    </div>
  ) : null;
  // Keep the hosted room on this phone, so a closed browser or a reload doesn't end it for everyone.
  const hostOpen = mode === 'host' && host.room.status === 'open' && !!host.room.code && !!host.room.rules;
  useEffect(() => {
    if (!hostOpen || !host.room.code || !host.room.rules) return;
    const playing = g.game && g.setup && g.game.phase !== 'over' ? g.game : null;
    saveHostedRoom({ code: host.room.code, rules: host.room.rules, seats: host.room.seats, game: playing, setup: playing ? g.setup : null });
  }, [hostOpen, host.room.code, host.room.rules, host.room.seats, g.game, g.setup]);
  useEffect(() => {
    if (!hostOpen) return;
    const id = window.setInterval(touchHostedRoom, TOUCH_EVERY_MS);
    return () => window.clearInterval(id);
  }, [hostOpen]);
  // Answer other tabs that ask whether this one is hosting the room.
  useEffect(() => {
    holdRoom(hostOpen ? host.room.code : null);
  }, [hostOpen, host.room.code]);
  // On the start screen, offer a room this phone was hosting when its page closed, unless another
  // tab of this browser still holds it. Look again now and then, in case that tab closes.
  const onStartScreen = mode === 'local' && !g.game;
  useEffect(() => {
    if (!onStartScreen) return;
    let live = true;
    const look = async () => {
      const room = loadHostedRoom();
      const elsewhere = room ? await hostedElsewhere(room.code) : false;
      if (live) setHosted(room && !elsewhere ? room : null);
    };
    void look();
    const id = window.setInterval(() => void look(), 3000);
    return () => {
      live = false;
      window.clearInterval(id);
    };
  }, [onStartScreen]);
  useWakeLock(mode === 'host' ? host.room.status === 'open' : mode === 'join' && (guest.phase === 'lobby' || guest.phase === 'playing'));

  // On a joined phone the game comes from the host; otherwise it runs here.
  const joined = mode === 'join' && (guest.phase === 'playing' || (guest.phase === 'ended' && !!guest.view.game));
  const play = joined ? guest.view : g;
  const game = mode === 'join' ? (joined ? guest.view.game : null) : g.game;
  const dialogOpen = rulesOpen || settingsOpen || confirmLeave;

  // A new game from the host reopens the end-of-game sheet next time.
  const gameKey = game ? `${game.players.length}:${game.turn === 1 && game.rolls === 0}` : '';
  const [overFor, setOverFor] = useState('');
  if (game && game.phase !== 'over' && overDismissed && overFor !== gameKey) {
    setOverFor(gameKey);
    setOverDismissed(false);
  }

  // Keyboard: 1 to 6 pick dice, A picks every scoring die, Space or Enter rolls, B banks.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!game || dialogOpen || !play.humanTurn || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target.closest('input, select, textarea')) return;
      const key = e.key.toLowerCase();
      if (key === ' ' || key === 'enter') {
        // A focused button answers Space and Enter itself.
        if (target.closest('button')) return;
        e.preventDefault();
        if (game.phase === 'ready') play.roll();
        else if (game.phase === 'choosing' && play.score) play.keepAndRoll();
      } else if (key === 'r' && game.phase === 'ready') play.roll();
      else if (key === 'b' && game.phase === 'choosing' && play.bankable) play.bank();
      else if (key === 'a' && game.phase === 'choosing') play.selectBest();
      else if (/^[1-6]$/.test(key) && game.phase === 'choosing') {
        const free = game.dice.flatMap((d, i) => (d.kept ? [] : [i]));
        const index = free[Number(key) - 1];
        if (index !== undefined) play.toggle(index);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [game, play, dialogOpen]);

  const clearAddress = () => {
    if (window.location.search) window.history.replaceState(null, '', window.location.pathname);
  };
  const changeName = (name: string) => {
    setOnlineName(name);
    save(NAME_KEY, { name });
    if (mode === 'host') host.setHostName(cleanName(name) || 'Host');
  };

  const toLocal = () => {
    g.quit();
    if (mode === 'host') {
      // Ended on purpose: don't offer this room back later.
      host.close();
      clearHostedRoom();
      setHosted(null);
    }
    if (mode === 'join') guest.leave();
    clearAddress();
    setMode('local');
    setSaved(loadSavedGame());
    setOverDismissed(false);
    setConfirmLeave(false);
  };
  const startNew = () => {
    if (mode !== 'local') {
      if (mode === 'host') {
        // Back to the waiting room with the same friends.
        g.quit();
        host.backToLobby();
        setOverDismissed(false);
        setConfirmLeave(false);
        return;
      }
      toLocal();
      return;
    }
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
  const startHosting = () => {
    // A room that can still be picked back up: ask before throwing it away.
    if (hosted && !confirmNewRoom) {
      setConfirmNewRoom(true);
      return;
    }
    setConfirmNewRoom(false);
    clearHostedRoom();
    setHosted(null);
    setMode('host');
    void host.open(cleanName(onlineName) || 'Host', lastRules());
  };
  /** Picks the saved room back up: same code, seats, scores and turn. The joined phones find it by themselves. */
  const resumeHosting = async () => {
    const room = loadHostedRoom();
    setHosted(null);
    setConfirmNewRoom(false);
    if (!room || (await hostedElsewhere(room.code))) return;
    setMode('host');
    setOverDismissed(false);
    const ok = await host.open(room.seats[0].name, room.rules, room);
    if (ok && room.game && room.setup) g.resume({ game: room.game, setup: room.setup, version: 1 });
  };
  const startOnlineGame = () => {
    if (!host.room.rules) return;
    host.start();
    setOverDismissed(false);
    g.start({ players: host.players(), rules: host.room.rules });
  };

  const topBar = (
    <TopBar
      settings={settings}
      onHome={game ? () => (game.phase === 'over' && mode === 'local' ? startNew() : setConfirmLeave(true)) : undefined}
      onSettings={() => setSettingsOpen(true)}
      onRules={() => setRulesOpen(true)}
      onSound={() => changeSettings({ ...settings, sound: !settings.sound })}
    />
  );
  const dialogs = (
    <>
      <RulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} rules={game?.rules ?? DEFAULT_RULES} />
      <SettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} settings={settings} onChange={changeSettings} />
      <Dialog
        title="Start a new room?"
        open={confirmNewRoom}
        onClose={() => setConfirmNewRoom(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={startHosting}>
              Start a new room
            </button>
            <button className="btn btn-primary" onClick={() => void resumeHosting()}>
              Resume room {hosted?.code}
            </button>
          </>
        }
      >
        <p>Your game in room {hosted?.code} can still be picked back up, and the other phones are waiting to get back in. Starting a new room ends that game.</p>
      </Dialog>
    </>
  );

  if (!game) {
    let screen;
    if (mode === 'host') {
      screen = <HostLobby host={host} hostName={onlineName} onHostName={changeName} onStart={startOnlineGame} onCancel={toLocal} />;
    } else if (mode === 'join') {
      screen = <JoinScreen guest={guest} initialCode={codeFromAddress()} name={onlineName} onName={changeName} onBack={toLocal} />;
    } else {
      screen = (
        <SetupScreen
          onStart={(setup) => {
            setOverDismissed(false);
            g.start(setup);
          }}
          onResume={saved ? () => g.resume(saved) : undefined}
          resumeLabel={saved ? `Resume game (${saved.game.players[saved.game.current].name} to play)` : undefined}
          onHost={startHosting}
          onResumeOnline={hosted ? () => void resumeHosting() : undefined}
          resumeOnlineLabel={hosted ? `Resume online game (room ${hosted.code})` : undefined}
          onJoin={() => setMode('join')}
        />
      );
    }
    return (
      <div className="app">
        {topBar}
        <main className="setup-wrap">
          {reloadNotice}
          {screen}
        </main>
        {dialogs}
      </div>
    );
  }

  const over = game.phase === 'over';
  const current = game.players[game.current];
  const me = mode === 'host' ? 'host' : mode === 'join' ? guest.token : null;
  const mine = mode === 'host' ? current.kind === 'human' && !current.remote : mode === 'join' ? current.remote === guest.token : false;
  const connected = mode === 'host' ? host.room.connected : mode === 'join' ? guest.connected : null;
  const hostName = game.players.find((p) => p.kind === 'human' && !p.remote)?.name ?? 'the host';
  return (
    <div className="app">
      {topBar}
      <main className="game">
        {reloadNotice}
        {mode !== 'local' && (
          <p className="online-strip" role="status">
            {mode === 'join' && guest.rejoining ? <Loader2 size={16} className="spin" aria-hidden="true" /> : <Wifi size={16} aria-hidden="true" />}
            {mode === 'host'
              ? host.room.status === 'error'
                ? host.room.error
                : `Online game, room ${host.room.code ?? ''}. ${hostText(host.room, game.players.filter((p) => p.remote).length)}`
              : guest.rejoining
                ? 'The connection dropped. Getting back in…'
                : `Online game hosted by ${hostName}.${guest.path === 'backup' ? ' Connected over the backup.' : guest.path === 'direct' ? ' Connected directly.' : ''}`}
          </p>
        )}
        {mode === 'join' && guest.phase === 'ended' && <GuestEnded guest={guest} onBack={toLocal} />}
        <DiceTable
          game={game}
          selection={play.selection}
          rolling={play.rolling}
          botPick={play.botPick}
          humanTurn={play.humanTurn}
          hints={settings.hints}
          message={play.message}
          hint={play.hint}
          score={play.score}
          bankable={play.bankable}
          onToggle={play.toggle}
          onBest={play.selectBest}
          onRoll={play.roll}
          onKeepAndRoll={play.keepAndRoll}
          onBank={play.bank}
          onNext={play.nextTurn}
          mine={mode === 'local' ? undefined : mine}
          canPass={mode !== 'join' || mine}
        />
        <Scoreboard game={game} connected={connected} me={me} />
        {over && overDismissed && (
          <div className="over-actions">
            {mode !== 'join' && (
              <button className="btn btn-primary" onClick={playAgain}>
                Play again
              </button>
            )}
            <button className="btn btn-ghost" onClick={startNew}>
              {mode === 'host' ? 'Back to the room' : mode === 'join' ? 'Leave' : 'New setup'}
            </button>
          </div>
        )}
      </main>

      {over && (
        <GameOver
          game={game}
          open={!overDismissed}
          onClose={() => setOverDismissed(true)}
          onAgain={playAgain}
          onNew={startNew}
          newLabel={mode === 'host' ? 'Back to the room' : mode === 'join' ? 'Leave' : 'New setup'}
          guest={mode === 'join'}
        />
      )}
      {dialogs}
      <Dialog
        title={mode === 'local' ? 'Leave this game?' : 'Leave the online game?'}
        open={confirmLeave}
        onClose={() => setConfirmLeave(false)}
        footer={
          <>
            <button className="btn btn-ghost" onClick={() => setConfirmLeave(false)}>
              Keep playing
            </button>
            <button className="btn btn-primary" onClick={mode === 'local' ? startNew : toLocal}>
              {mode === 'local' ? 'Leave and start over' : mode === 'host' ? 'End it for everyone' : 'Leave'}
            </button>
          </>
        }
      >
        <p>
          {mode === 'local'
            ? 'This game will be lost. To come back to it later instead, just close the page: it saves as you play.'
            : mode === 'host'
              ? 'Your phone runs this game, so leaving ends it for everyone who joined.'
              : 'The others can carry on: the computer plays your turns while you’re gone.'}
        </p>
      </Dialog>
    </div>
  );
}

/** What the host's strip says about the other phones. Trouble with the line only matters while someone is missing. */
function hostText(room: HostRoom, phones: number): string {
  return room.error && room.connected.length < phones ? room.error : connectedText(phones, room.connected.length);
}

function connectedText(phones: number, connected: number): string {
  if (phones === 0) return '';
  if (connected === phones) return phones === 1 ? 'The other phone is connected.' : `All ${phones} phones are connected.`;
  return `${connected} of ${phones} phones connected.`;
}

function TopBar(props: { settings: Settings; onHome?: () => void; onSettings: () => void; onRules: () => void; onSound: () => void }) {
  const { settings, onHome, onSettings, onRules, onSound } = props;
  return (
    <header className={`topbar ${onHome ? 'topbar-game' : ''}`}>
      <div className="brand">
        <Logo size={30} />
        <span className="brand-full">Ten Thousand</span>
        <span className="brand-short" aria-hidden="true">
          10,000
        </span>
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
