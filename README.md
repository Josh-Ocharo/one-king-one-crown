# One King One Crown — online

A fan-made, free digital version of [One King One Crown](https://onecrown.store) for 4–8 players. Each player uses their own phone.

## Run it (Windows laptop)

1. Install Node.js LTS from https://nodejs.org (once).
2. Unzip this folder into `Desktop\one-king-one-crown`.
3. Open a terminal in that folder (in Explorer, type `cmd` in the address bar and press Enter), then run:

   ```
   npm install
   npm start
   ```

4. The terminal prints two addresses. Open the `localhost` one on the laptop. Everyone else opens the other one (`http://192.168.x.x:3000`) on their phone, or scans the QR code in the lobby. Everyone must be on the same Wi-Fi.
5. If Windows asks about the firewall, allow Node.js on **private networks**.

The host can end an active game at any time using **End game**. Other players can leave
using **Leave**; if fewer than four connected players remain, the game ends automatically.

To play alone, open the address and choose **Play against bots**. You can also open `dist/one-king-one-crown-solo.html`, which works offline with no server.

## What's in here

- `shared/engine.js`: the rules and all 41 card effects. The same code runs on the server and in solo mode.
- `shared/room.js`: lobby, timers and bots.
- `server.js`: Express + Socket.IO server (rooms, rejoining after a refresh, QR codes).
- `public/`: the phone UI.
- `tools/build-solo.js`: `npm run build:solo` rebuilds the single-file offline version.

## Rules

Follows the official Game Guide and FAQ from onecrown.store. Where they differ from older assumptions, the guide wins:

- **Crown draw:** everyone is dealt a character card face down; whoever gets the King card (marked 1000) starts as King. Nobles start with 600. Gold is always 0–2000.
- **Hands:** nobles hold noble cards, the King holds crown cards, at least 8 each. Lose or discard a card and you draw a replacement straight away.
- **Rounds:** 4 rounds, alternating clockwise and anticlockwise, each starting with the King. Each round is a playing phase, then (rounds 1–3) a negotiation phase of up to 2 minutes. Round 4 has no negotiation.
- **Negotiation:** give gold (nobody can receive more than 400 in one negotiation), swap cards one-for-one between nobles, gather Betrayal support. Nothing is binding.
- **The crown:** the moment a noble has more gold than the King, they swap seats and cards. If two nobles overtake at once they roll off; the lower roll loses 100.
- **Knights:** any card can go face down as a Knight (or a bluff). A real Knight blocks one Betrayal. The King can't protect himself from Betray the King; his Knight card is given to a noble.
- **Betrayal:** from round 2, during a turn or negotiation, and needs live support from other players.
- **Debt Collector:** only nobles can be picked, never the King (FAQ).
- **Winner:** whoever is King at the end of round 4.

## Troubleshooting

- **Port already in use:** the server tries the next port automatically and prints the address it ended up on. To pick one yourself: `set PORT=4000` then `npm start`.
- **Phones can't connect:** check they're on the same Wi-Fi (not guest Wi-Fi), and that Windows Firewall allows Node.js on private networks. Your network must be set to Private in Windows settings.
- **Old Node:** use Node 18 or newer (`node -v` to check).
- **Double-click start:** `start.bat` installs what's needed the first time, then starts the server.

## Testing

`node test/cards.test.js` checks every card against its printed text, `node test/flow.test.js` checks turns, betrayals, knights and the crown, `node test/sim.test.js 3000` plays thousands of bot games, and `node test/room.test.js` checks timers, bots, leaving and End game.

A player whose phone drops the connection (screen lock, refresh) keeps their seat for two minutes and plays automatically meanwhile; the game only ends early if fewer than four players remain after someone actually leaves or doesn't come back.

## Going online (Render)

The repo includes `render.yaml`, so Render sets everything up:

1. Push this folder to a GitHub repo.
2. On render.com, sign in with GitHub → **New** → **Blueprint** → pick the repo → **Apply**.
3. Wait for the first build (a few minutes). Your link is shown at the top, e.g. `https://one-king-one-crown.onrender.com`.

Render's free plan sleeps after 15 minutes without players; the first visit after that takes about a minute to wake up. Join links and QR codes use the public address automatically (Render provides it as `RENDER_EXTERNAL_URL`; set `PUBLIC_URL` yourself on any other host).

Spam limits (per network address): 30 connections, 4 open tables, 6 new tables a minute, 40 join attempts a minute, 15 messages a second per connection, 300 page requests a minute. Empty lobbies close after 2 minutes, abandoned games after 10. Tune them in `LIMITS` at the top of `server.js`.

## Licence

One King One Crown is by Yancey International (onecrown.store). Its print-and-play edition, including the rules, card names and card text, is released under CC BY-NC-SA 4.0. This is an unofficial fan adaptation, not endorsed by Yancey International: the rules and card text are adapted for digital play, with original artwork, animations and code. The whole adaptation is released under the same licence (see `LICENSE`): free, non-commercial, with credit.
