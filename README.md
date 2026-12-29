<a name="readme-top"></a>

# Ten Thousand

Play it here: <https://bell-kevin.github.io/ten-thousand/>

The classic push-your-luck dice game for 2 to 6 players, in your browser on a phone, tablet or computer. Roll six dice, keep the ones that score, and decide whether to roll the rest or bank your points before a bust wipes out the turn. Play against the computer, pass one device around, play online with friends on their own phones, or mix them. Nothing to install, no account, no ads, and the whole thing is free and open source.

Ten Thousand is a traditional game played under many names, including Farkle, Zilch, Greed, Dix Mille and Hot Dice. This version uses the traditional name and the most common rules, with the usual house rules as options.

## What's in it

- **The full rules,** with the standard scoring table, hot dice, busts, a last round for everyone once someone reaches the target, and shared wins on a tie.
- **Computer players at three levels.** Easy keeps every scoring die and banks early. Normal banks at sensible totals but doesn't always think about which dice to leave. Hard works out the expected value of every position in a turn and plays the best move, keeps rolling in the last round until it's ahead, and takes more risks when it's far behind someone close to winning.
- **Pass and play** for up to six people on one device, in any mix with computer players.
- **Online play, free:** one phone hosts and shares a five-letter code or a link, and friends join from their own phones, anywhere, on Wi-Fi or mobile data. Add computer players to fill seats. No accounts and nothing to pay (see [Online play](#online-play)).
- **Made for every screen.** On a phone the dice table sits above the scores. On a tablet or computer the scores move beside the table. Phones held sideways get a side-by-side layout too. Sizes follow your text size, so large text still fits.
- **Easy to learn.** Scoring dice glow, the buttons say how many dice you'll roll and how much you'd bank, one button picks every scoring die, and the help sheet shows the scoring table for the rules you're playing.
- **Animated and tactile.** The dice tumble, a Bust stamp lands when nothing scores, and hot dice get a fanfare. Sound effects and vibration, with reduced motion when your device asks for it.
- **Saves as you play,** so closing the tab doesn't lose a game on one device.
- **Light and dark themes,** keyboard play, and screen reader labels.
- **Installable:** add it to your home screen and it opens full screen like an app.

## How to play

1. **Goal:** be the first to bank 10,000 points.
2. **Your turn:** roll all six dice. Set aside at least one scoring die, then either roll the dice that are left or bank the points you've set aside this turn.
3. **Bust:** if a roll has nothing that scores, you lose every point from that turn and the dice pass on.
4. **Hot dice:** if all six dice end up set aside, you get all six back and keep adding to the same turn.
5. **Combinations count within one roll.** Two 5s kept earlier and a third 5 on the next roll are three single 5s, not three of a kind.
6. **Last round:** once someone banks 10,000 or more, everyone else gets one more turn to beat them. The highest score wins.

### Scoring

| Dice | Standard table | Classic table |
| --- | --- | --- |
| Each 1 | 100 | 100 |
| Each 5 | 50 | 50 |
| Three 1s | 1,000 | 1,000 |
| Three 2s, 3s, 4s, 5s or 6s | 100 × the number | 100 × the number |
| Four of a kind | 1,000 | Double three of a kind |
| Five of a kind | 2,000 | 4 × three of a kind |
| Six of a kind | 3,000 | 8 × three of a kind |
| Straight (1 to 6) | 1,500 | 1,500 |
| Three pairs | 1,500 | 1,000 |
| Four of a kind and a pair | 1,500 | 1,000 (as three pairs) |
| Two triplets | 2,500 | Scored as two triples |

When dice could be counted more than one way, you get the higher score.

### House rules

These can be changed when you set up a game:

| Option | Default | Alternatives |
| --- | --- | --- |
| Play to | 10,000 | 2,500 or 5,000 for a quicker game |
| Scoring table | Standard | Classic |
| To get on the board | Any score | 350, 500 or 1,000 in one turn before your first score counts |
| Three busts in a row | No penalty | Lose 500 or 1,000 (never below zero) |

The rules and their variations follow [Wikipedia's page on the game](https://en.wikipedia.org/wiki/Farkle).

## Online play

Getting started:

1. One person taps **Host a game**. Their phone shows a five-letter room code, with buttons to share or copy a link.
2. Everyone else opens the game on their own phone, taps **Join with a code** and types the code (or just opens the link), then their name.
3. The host can add computer players and change the rules, then taps **Start game**.
4. **Not sure a phone's network will work?** Tap **Check this phone's connection** under Play online. In about 10 seconds it says whether the phone can reach the free connection service, whether its network allows direct connections, and whether a test message gets through over the backup. Run it on each phone, on the network it will play on (Wi-Fi off to test mobile data).
5. **The host keeps the game open on screen until the end.** The host's phone runs the game for everyone, so while it's away from the page, nobody can play. Everyone else can switch apps or lock their phone between turns.

During the game:

- **How you're connected:** a joined phone's top line says whether it's connected directly or over the backup.
- **Your turn:** your phone plays a short sound and buzzes when your turn starts (if sound and vibration are on in Settings).
- **If a phone drops:** it gets back into the game by itself, with the same seat and score. Coming back from another app, a phone opens a fresh connection at once and keeps whichever answers first, so it's usually back within a moment. A phone in the background keeps trying quietly, and checks again as soon as its screen comes back on.
- **A tap as the connection drops:** if a player taps Roll, Keep or Bank just as their connection drops, the phone sends it again once it's back, unless the host already got it.
- **While someone is away:** the game waits 20 seconds for them ("Waiting for Ann to come back"). If they're still gone, the computer plays their turns until they're back.
- **Reconnect:** this button only shows if a phone can't get back in for about a minute with its screen on. Even then, the phone keeps trying by itself every few seconds for 15 minutes.
- **If the host's page closes:** when the host opens the game again on the same phone, the start screen offers **Resume online game (room ABCDE)**. It brings back the same room code, seats, scores and turn, and the other phones get back in by themselves. Resume is offered for 30 minutes, but not after the host closes the room on purpose, and **Host a game** asks first before starting a new room in its place.
- **Two tabs:** if the same player opens the game in a second tab, the older tab steps aside and says so, instead of the two knocking each other out.
- **Updates:** when a newer version of the game goes live, the start and join screens offer a **Reload** button. It never shows during a game, so nobody gets interrupted.

How it works:

- **Direct first:** the phones talk straight to each other over WebRTC, the same technology video calls use, whenever their networks allow it. [PeerJS](https://peerjs.com/) handles that, and its free public server (`0.peerjs.com`) only introduces the phones to each other.
- **A backup when needed:** when the phones can't reach each other directly, which is common on mobile data, the moves go over public [Nostr](https://nostr.com/) relays instead. Those are small message boards that anyone may use without an account, run by many different people. The host's phone listens to four of them for as long as the room is open, and every message is left with all four, so one that's down doesn't matter, and marks it as one to pass on and not keep (`src/online/boards.ts`). A joining phone adds the backup if the direct way hasn't opened within 2.5 seconds, keeps trying the direct way a few more times, and moves over by itself if that opens.
- **What the relays can see:** messages are encrypted with a key made from the room code, so the relays see that something is sent, how often, and from which internet address, but not the game or the names. The code has only five characters, so treat it like the code of a game room and not like a password.
- **The host's phone runs the game.** It checks every roll and keeps the scores, and the other phones show what it sends. It keeps the host's screen on where the browser allows it.
- **Staying connected:** each joined phone checks every 20 seconds, and right away when its screen comes back on, that the host still answers, so a connection that died without a word is noticed and replaced. When a player closes the page or their phone switches off, the host's phone notices within about half a minute and counts them as away. The host's phone gets its line to the free server back by itself if it drops.
- **Joining:** a phone tries for up to 20 seconds (15 seconds for each automatic try to get back in). If neither way works, it says why and suggests what to try.
- **Different versions:** a phone with the version from before the backup can still play with a newer one whenever they reach each other directly. When they can't, the newer phone asks for the host's page to be reloaded.

Limits to know about:

- An online game is kept only on the host's phone, for 30 minutes after its page closes. If the host clears the browser's data, uses a private tab, or opens the game on another phone, it can't be resumed.
- The free PeerJS server and the Nostr relays come with no promise that they're always up. Either one is enough to play over, except that phones that can't reach each other directly need the relays. If hosting fails with "Can't reach the free connection service", try again a little later.
- Some networks block connections between devices entirely, like some work, school or hotel Wi-Fi. If joining still fails, putting everyone on the same Wi-Fi usually fixes it.
- Up to six players in total, as in a game on one device. Nobody can join a game that has already started.

## Controls

- **Touch or mouse:** tap the dice to keep, then Roll or Bank.
- **Keyboard:** 1 to 6 pick the dice in the tray, A picks every scoring die, Space or Enter rolls, and B banks.

## Running it yourself

You need Node.js 22 or newer.

```bash
npm ci          # install exactly what package-lock.json lists
npm run dev     # start a local server with live reload
npm test        # run the rules and computer player tests
npm run build   # type check, then build the site into dist/
```

Every pull request runs the lint, type check, tests and build. Every push to `main` runs the tests and the build, then deploys the site to GitHub Pages.

### How the code is laid out

- `src/engine`: the rules, with no browser code. `scoring.ts` scores any set of dice, `rules.ts` runs the turns, and `ai.ts` holds the computer players. Every function returns a new game state, so the game, the computer players and the tests all share one set of rules.
- `src/hooks`: `useGame.ts` runs a game in the browser (rolling, computer turns, sounds and saving; in an online game it runs on the host's phone), `useWakeLock.ts` keeps the screen on during online games, and `useNewVersion.ts` notices when a newer version is live.
- `src/online`: online play. `protocol.ts` defines the messages between phones, `host.ts` the waiting room and seats (no network code, so it's tested directly), `peer.ts` the two ways between phones and the choice between them, `ice.ts` the servers that tell a phone its own address, `backup.ts` a dependable link made out of messages that can get lost, `boards.ts` the relays that carry them, `check.ts` the connection check, `useHost.ts` the host's room, `hostedRoom.ts` and `roomTabs.ts` keeping it for Resume, and `useGuest.ts` a joined phone, including getting back in after a drop.
- `src/components`: the dice table, scores, setup screen and dialogs.
- `tests`: the scoring, rules, computer player, online room, backup and version check tests, run with Node's built-in test runner.

Built with React, TypeScript, Vite, Tailwind CSS and PeerJS.

## License

Free software under the [GNU Affero General Public License v3.0 or later](LICENSE).

<p align="right"><a href="#readme-top">Back to top</a></p>
