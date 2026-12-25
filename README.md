<a name="readme-top"></a>

# Ten Thousand

Play it here: <https://bell-kevin.github.io/ten-thousand/>

The classic push-your-luck dice game for 2 to 6 players, in your browser on a phone, tablet or computer. Roll six dice, keep the ones that score, and decide whether to roll the rest or bank your points before a bust wipes out the turn. Play against the computer, pass one device around, play online with friends on their own phones, or mix them. Nothing to install, no account, no ads, and the whole thing is free and open source.

Ten Thousand is a traditional game played under many names, including Farkle, Zilch, Greed, Dix Mille and Hot Dice. This version uses the traditional name and the most common rules, with the usual house rules as options.

## What's in it

- **The full rules,** with the standard scoring table, hot dice, busts, a last round for everyone once someone reaches the target, and shared wins on a tie.
- **Computer players at three levels.** Easy keeps every scoring die and banks early. Normal banks at sensible totals but doesn't always think about which dice to leave. Hard works out the expected value of every position in a turn and plays the best move, keeps rolling in the last round until it's ahead, and takes more risks when it's far behind someone close to winning.
- **Pass and play** for up to six people on one device, in any mix with computer players.
- **Online play, free:** one phone hosts and shares a five-letter code or a link, and friends join from their own phones, anywhere. Add computer players to fill seats. No accounts and nothing to pay (see [Online play](#online-play)).
- **Made for every screen.** On a phone the dice table sits above the scores. On a tablet or computer the scores move beside the table. Phones held sideways get a side-by-side layout too. Sizes follow your text size, so large text still fits.
- **Easy to learn.** Scoring dice glow, the buttons say how many dice you'll roll and how much you'd bank, one button picks every scoring die, and the help sheet shows the scoring table for the rules you're playing.
- **Animated and tactile.** The dice tumble, a Bust stamp lands when nothing scores, and hot dice get a fanfare. Sound effects and vibration, with reduced motion when your device asks for it.
- **Saves as you play,** so closing the tab doesn't lose your game.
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

1. One person taps **Host a game**. Their phone shows a five-letter room code, with buttons to share or copy a link.
2. Everyone else opens the game on their own phone, taps **Join with a code** and types the code (or just opens the link), then their name.
3. The host can add computer players and change the rules, then taps **Start game**.

How it works, and what it relies on:

- **Phones talk to each other directly** over WebRTC, the same technology video calls use. The game itself never passes through a server.
- **[PeerJS](https://peerjs.com/)** handles the connection. Its free public server (`0.peerjs.com`) introduces the phones to each other. When phones can't reach each other directly, which is common on mobile data, the moves go through [Open Relay](https://www.metered.ca/tools/openrelay/), a free relay service from Metered that needs no account (`src/online/ice.ts`). The relay passes along messages that stay encrypted between the phones, so it can't read them. Nobody needs an account, and it costs nothing. The free relay has a shared monthly allowance and no promise of uptime; a game uses very little.
- **The host's phone runs the game.** It checks every roll and keeps the scores, and the other phones show what it sends. The game keeps the host's screen on where the browser allows it, but if the host closes the page, the game ends for everyone.
- **Dropped connections:** if a phone loses its connection, it gets back into the game by itself, and the computer plays that person's turns until it does. A phone also checks every so often that the host still answers, and right away when its screen comes back on. **Reconnect** only shows if it can't get back in for about a minute.

Limits to know about:

- Some networks block direct connections between devices, like some work, school or hotel Wi-Fi and many mobile carriers. The game then falls back to the free relay. If joining still fails, putting both phones on the same Wi-Fi usually fixes it.
- The free PeerJS server comes with no promise that it's always up. If hosting fails with "Can't reach the free connection service", try again a little later.
- Online games aren't saved, since the other phones can't be brought back with them. Games on one device still are.
- Up to six players in total, as in a game on one device.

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
- `src/hooks/useGame.ts`: runs a game in the browser: rolling, computer turns, sounds and saving. In an online game it runs on the host's phone.
- `src/online`: online play. `protocol.ts` defines the messages between phones, `host.ts` the waiting room and seats (no network code, so it's tested directly), `peer.ts` the PeerJS connection, `ice.ts` the servers that help phones find a path (including the free relay), and `useHost.ts` and `useGuest.ts` connect them to the screens.
- `src/components`: the dice table, scores, setup screen and dialogs.
- `tests`: the scoring, rules, computer player and online room tests, run with Node's built-in test runner.

Built with React, TypeScript, Vite, Tailwind CSS and PeerJS.

## License

Free software under the [GNU Affero General Public License v3.0 or later](LICENSE).

<p align="right"><a href="#readme-top">Back to top</a></p>
