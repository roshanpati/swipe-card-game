# SWIPE

Two thieves, one vault, two phones. An original 2-player card game.

## How to play

1. Tap **Start a game** and send the invite link to the other player. Each player opens the game on their own phone.
2. One loot card sits in the vault each turn. Both players pick a card at the same time: tap to pick, then tap again or drag up to lock it.
3. Both cards flip together. The higher card takes the loot. If the pot is negative (an alarm), the lower card takes it.
4. Equal cards are a standoff: both cards are spent and the pot stays for the next turn.
5. Each night has 11 turns and two new trick cards (Boss, Double, Shield, Echo, Dagger, Mirror, Spy, Thief). The **?** sheet lists them.
6. Highest loot after a night wins it. Three gems of one colour add +5. First to win 2 nights wins the match.

New here? **How to play** (landing), **Learn while you wait** (invite) or **Play the tour** (in the ? sheet) runs a 60-second practice round against a bot.

## Run locally

```sh
python3 -m http.server 8765        # then open http://localhost:8765/
```

Static files only (no build step), so the folder can go on any static host, sub-paths included.

## Tests

```sh
npm install                         # mqtt + playwright (dev only)
node --test test/rules.test.mjs     # rules engine
node test/sim.mjs 500               # 500 random matches through the engine
node test/net.live.mjs              # two-seat sync over the real public brokers
node test/e2e.mjs                   # full match on two headless phones (server must be running)
node test/e2e-tricks.mjs            # scripted Echo, Shield and Thief turns through the real screen
node test/e2e-tour.mjs              # guided practice round: every lesson, seat-2 offer, skip, replay from ?
```

`e2e.mjs` options: `TURNS=5` for a short smoke run, `SEED=11` for another bot game, `REDUCED=1` for Reduce Motion. Screenshots go to `test/shots/` (not committed).
