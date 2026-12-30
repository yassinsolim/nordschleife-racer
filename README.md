# Nordschleife Racer

A browser racing game in **TypeScript + Three.js**: full laps of the Nürburgring Nordschleife and a floodlit drift park, 22 cars with their own physics, a day/night cycle, a tuning garage, real-time multiplayer, ghost replays and a global leaderboard.

![Graphite Mercedes-AMG C43 Coupe on the Nordschleife at sunset](static/images/og-image.jpg)

| Night on the Ring | The garage |
|---|---|
| ![The C43 at night with its headlights on](static/images/preview-night.jpg) | ![The C43 in the tuning garage](static/images/preview-garage.jpg) |

The game is developed inside my portfolio site, [yassin.app](https://yassin.app). This repo holds the racing part as a standalone app: it builds, runs and tests on its own.

---

## Run it

Node 20.10 or newer.

```bash
npm install
npm run fetch:assets   # car models and race recordings, about 145 MB
npm run dev            # or: npm run build && node scripts/serve-build.mjs
```

The car models and recordings are third-party work with their own licenses, so they are **not committed here**. `fetch:assets` downloads them from a pinned commit of the [portfolio repo](https://github.com/yassinsolim/personal-portfolio). With a local clone of it: `npm run fetch:assets -- --from <path>`.

Without a backend the game runs solo with a leaderboard in `localStorage`. Lobbies and the global board need a Supabase project: see [`docs/RACING_SUPABASE.md`](docs/RACING_SUPABASE.md) and [`supabase/racing.sql`](supabase/racing.sql).

---

## What's in it

- **Driving**: raycast suspension, tyre grip that changes with load, real gearing and torque curves, ABS, traction and stability assists, manual or automatic shifting, rewind.
- **22 cars**, from the Toyota Crown to the Koenigsegg Jesko, each with its real drivetrain, power, mass and top speed. The Mercedes-AMG C43 Coupe is the default.
- **Day and night**: an automatic cycle, or fixed day, sunset or night. Every car has working headlights, tail lights and brake lights; the track has streetlights, chevrons and cat's-eyes, and the drift park has floodlights. The hud shows the clock, and `L` switches the headlights.
- **Garage**: paint and finish, four rear wings fitted to each car (they replace the factory spoiler), rims with 3D previews, stance, interior colours with a cabin camera, upgrades, and Stock, Track, Drift and Street presets.
- **Cockpit**: live gauge clusters and a turning steering wheel. The front wheels steer in every view.
- **Multiplayer**: public and private lobbies with collisions and races over Supabase Realtime.
- **Leaderboards and ghosts**: stock and tuned boards, sector times and a live delta, replays of your own and other drivers' laps, drift scores.
- **Photo mode**, **gamepad** and **touch** controls.

## Controls

| Action | Keyboard | Gamepad |
|---|---|---|
| Throttle / brake | `W` / `S` or `↑` / `↓` | RT / LT |
| Steer | `A` / `D` or `←` / `→` | Left stick |
| Handbrake | `Space` | A |
| Shift down / up | `Q` / `E` | LB / RB |
| Camera (chase, far, bumper, hood, cockpit) | `C` | X |
| Headlights | `L` | |
| Horn | `H` | Left stick click |
| Rewind (hold) | `Z` | D-pad down |
| Back on track / restart lap | `R` / `T` | Y / View |
| Garage | `G` | |
| Menu | `M` or `Esc` | Menu |

---

## Performance

Only the selected car is loaded; on a first visit that is the C43, a 1.74 MB KTX2 model. The other 21 load when picked. Scenery and trackside lamps are instanced, and the graphics settings drop by themselves on weak GPUs and phones.

Measured with Playwright (Chromium, RTX 5080, 60 Hz so frame times are capped at 16.7 ms):

| Scene | Median frame | p99 frame | Draw calls |
|---|---|---|---|
| Showroom, 1600×900 | 16.6 ms | 17.7 ms | 146 |
| Nordschleife, day | 16.6 ms | 18.4 ms | 240 |
| Nordschleife, sunset | 16.7 ms | 18.0 ms | 252 |
| Nordschleife, night | 16.6 ms | 18.3 ms | 251 |
| Phone layout, low settings (emulated on the same GPU) | 16.6 ms | 17.5–18.1 ms | 95–99 |

---

## Code map

| Path | What |
|---|---|
| `src/Application/Racing/RaceManager.ts` | Ties a race together: car, track, camera, laps, lobby |
| `src/Application/Racing/Vehicle/` | Physics, tyres, assists, lights, cockpit |
| `src/Application/Racing/Track/` | Nordschleife and drift park, racing line, lamps |
| `src/Application/Racing/Visuals/` | Time of day, terrain, forest, graphics presets |
| `src/Application/Racing/Garage/` | Garage scene, wings, interiors, presets |
| `src/Application/Racing/Audio/` | Engine voices, tyres, wind, horns |
| `src/Application/Racing/Multiplayer/`, `Leaderboard/`, `Ghost/`, `Lap/` | Lobbies, boards, replays, timing |
| `src/Application/World/` | The showroom and car loading |
| `src/Application/UI/` | React hud, menus and garage panels |
| `src/Application/carOptions.ts` | The 22 cars and their data |
| `supabase/` | Leaderboard schema, row-level security and its SQL tests |

## Checks

```bash
npm run check            # TypeScript
npm test                 # unit tests
npm run test:drivetrain  # gearing and acceleration against reference data
npm run game:audit       # static audit of the game's files
```

Some tests read the car models, so run `fetch:assets` first.

---

## Credits and licensing

My code in this repo is under the [MIT License](LICENSE). The app shell grew out of [Henry Heffernan's portfolio](https://github.com/henryjeff/portfolio-website) (MIT).

The car models come from the Sketchfab community under Creative Commons licenses, some of them non-commercial. The engine recordings have their own licenses. [`CREDITS.md`](CREDITS.md) lists every author, license and change, and the sources of the performance data.

---

## Author

**Yassin Soliman** — [yassin.app](https://yassin.app) · [github.com/yassinsolim](https://github.com/yassinsolim)

Software Engineering @ University of Calgary.
