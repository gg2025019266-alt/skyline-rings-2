# Skyline Rings

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/gg2025019266-alt/skyline-rings-2/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/gg2025019266-alt/skyline-rings-2/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

An original arcade flight game for the desktop browser. One dawn patrol:
take off from the home strip, thread all **8 glowing rings** over a
procedural valley, then land on the destination runway before the
5-minute clock runs out.

## Play

Open `game/index.html` in a desktop browser. It is plain static files —
fully offline, no network requests, no build step, no assets to download.

## Controls

| Input | Action |
| --- | --- |
| `W` / `S` | Throttle up / down |
| `↑` / `↓` | Climb / descend (arcade pitch) |
| `A` / `D` or `←` / `→` | Bank and turn |
| Mouse move | Bank and pitch |
| `P` or `Esc` | Pause |
| `R` | Restart the flight |
| `Enter` | Start from the title screen |

## How a flight goes

1. **Take off** — throttle up with `W`, keep her straight, and rotate
   (climb) once you pass 30 m/s.
2. **Thread the rings** — the gold ring is next; the HUD arrow and
   distance readout point the way. Each ring scores 1,000 points plus a
   centre bonus for flying through the middle.
3. **Land** — after ring 8, line up on the destination runway. Touch
   down under 58 m/s, wings level, sink gentle, then roll to a stop.
   A slow, tidy arrival earns the bigger landing bonus, and leftover
   time converts to points.

Stall warning: below ~27 m/s airborne the nose drops and you sink —
add throttle and lower the nose. Hills, rough ground and arrivals that
are too fast, steep or sideways end the flight.

The chase view keeps the aircraft, terrain, runway/rings and a lit
instrument panel (airspeed, altitude, attitude, heading, throttle,
vertical speed) in frame, with altitude / speed / heading on the HUD.

## Layout

- `game/index.html` — entry point
- `game/src/game.js` — simulation and canvas rendering (no dependencies)
- `game/src/style.css` — title / end-screen styling
- `screenshots/` — real rendered captures (takeoff, ring, landing, finish)
- `main.ts` — Node 22 dossier generator: inventories `game/` and
  `screenshots/` (sizes + SHA-256), validates the package, and writes
  `out/dossier.json`
- `LICENSE` — MIT

Run the dossier generator with:

```sh
node main.ts
```
