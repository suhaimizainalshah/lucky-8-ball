# Lucky 8 Ball 🎱

Play **8-ball pool** and **snooker** in your browser — against the computer,
against a friend, or on a free practice table. No downloads, no sign-up, no
tracking. Everything runs offline: the physics engine and the AI are original
code written for this project, and there are no external dependencies at all.

The landing page leads with the two Play buttons, and the AI vs AI demo is
one click away (`pool.html?mode=demo`, `snooker.html?mode=demo`) — the
computer plays both sides, shot after shot.

**Repo:** `suhaimizainalshah/lucky-8-ball`

## Play

```sh
python3 -m http.server
# then open http://localhost:8000/
```

Or enable GitHub Pages on the repo (Settings → Pages → main branch) and play
from the published URL. Opening `index.html` directly from disk also works in
Firefox; Chrome blocks ES modules from `file://`, so use the server above.

## Install and play offline

The game is an installable web app. There is no server, no account and no
network calls at all: the physics engine and the AI both run in your browser,
and a service worker (`sw.js`) caches the whole game on your phone so it
opens with no connection.

- **Android (Chrome):** open the site, tap the menu, then **Install app**
  (or **Add to Home screen**). It opens full-screen, like a native app.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**. iOS has
  no automatic install prompt, so this is the way in.
- Once installed, the game works offline: pool, snooker, practice and the
  AI vs AI demo all run from the cache. Visit the site once while online
  and it stays available afterwards.

## The games

- **8-Ball Pool** (`pool.html`) — 15 balls on a 9 ft table. Solids 1–7
  against stripes 9–15, 8-ball last. Break, then the table is open until
  somebody pots a ball and takes a group. Clear your group, then pot the
  8-ball to win.
- **Snooker** (`snooker.html`) — 15 reds and 6 colours on a 12 ft table.
  Red (1), colour, red, colour… Colours are worth 2 (yellow) to 7 (black)
  and come back while reds remain; once the reds are gone, take the colours
  in ascending order. Highest score wins.
- **Practice** (`practice.html`) — a free table with ball in hand whenever
  you want it. Good for learning the aim guide and trying long pots.

## How to play

1. **Aim** by moving the pointer around the cue ball. The guide shows the
   cue-ball path, the ghost ball at the contact point, the object ball's
   direction extended to the pocket it is heading for (highlighted), and
   the cue ball's deflection after contact. Fine-tune without touching
   power: ← → keys (0.5°, Shift for 2°), the **Aim** ◀ ▶ buttons (1°),
   **Snap aim to 1° steps**, or **Suggest aim**, which points the cue at
   the best pottable shot. The readout under Aim names the ball, the cut
   angle and the pocket in line.
2. **Set power separately** by pressing and dragging back, or with the
   power slider (↑ ↓ keys adjust it too), then release — or press
   **Shoot**.
3. **Ball in hand** (after a foul): press the button, then click the table
   to place the cue ball. If you do not place it, it is put back at the
   head spot automatically when you shoot.
4. **Difficulty** (against the computer): Easy misses sometimes on purpose,
   Medium plays a good game with a small aim error, Hard picks the best shot
   and barely misses. The planner is the same at every level — difficulty
   is purely how steady the cue is.

Deep links jump straight into a setup — handy for sharing a game or a demo:

- `pool.html?mode=demo` — watch two pool AIs play
- `snooker.html?mode=demo` — watch two snooker AIs play
- `pool.html?mode=pvp&difficulty=hard` — two players, Hard AI if you switch
  back to computer mode

## The AI

`js/ai.js` plans shots by ghost-ball aiming: for every legal target ball and
every pocket it works out the contact point, checks both the cue-ball path
and the object-ball path are clear, and scores the shot on distance, cut
angle, cue-ball safety (including scratch risk) and positional value —
in snooker it prefers the highest-value colour after a red. The UI calls
the planner; the planner never touches the DOM.

## Rules, honestly simplified

- **Pool:** the called pocket is not required for the 8-ball — any pocket
  wins. Potting an opponent's ball is a foul (the ball stays down). No
  three-foul rule, no jump shots.
- **Snooker:** a foul gives the opponent 4 points, or the value of the ball
  involved if higher. Ball in hand after a foul is anywhere on the table.
  No free ball, no "miss" rule, and no re-spotted black tie-break. If a
  colour's spot is occupied when it should come back, it goes on the
  highest-value free spot.
- **Physics:** no spin (no follow, draw or side) — the cue ball is struck
  dead centre. Cushions, pockets and rolling friction are modelled.

## Files

| File | What it is |
|---|---|
| `index.html` | Landing / cover page with the three games |
| `pool.html`, `snooker.html`, `practice.html` | Game pages |
| `styles.css` | Shared design, light/dark themes |
| `js/common.js` | Theme toggle |
| `js/physics.js` | Original 2D circle physics (collisions, cushions, pockets, friction) |
| `js/ai.js` | Shot-planning AI (ghost-ball aim, difficulty error) |
| `js/pool.js` | 8-ball rules |
| `js/snooker.js` | Snooker rules |
| `js/ui.js` | Canvas rendering, aiming (aim guide, pocket prediction, fine-aim controls, Suggest aim), sounds, scoreboard, AI vs AI demo mode |
| `test/test-games.mjs` | Node tests (`node test/test-games.mjs`) |

## Licence

MIT — see [LICENSE](LICENSE). You are welcome to copy, adapt and share this
project, provided you keep the copyright and licence notices.
