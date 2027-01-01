# Swarm Command

[![CI](https://github.com/yassinsolim/swarm-drones-web/actions/workflows/ci.yml/badge.svg)](https://github.com/yassinsolim/swarm-drones-web/actions/workflows/ci.yml)

A light show of 512 simulated quadcopters over a bay at night, and a race course that runs through it.

**Fly: https://yassinsolim.github.io/swarm-drones-web/**

![512 drones write 2027 above the bay](docs/swarm.jpg)

- **Six figures:** stealth jet, Saturn, DNA, GT coupe, Earth, and any text you type.
- **Real flight:** every drone tilts to accelerate, with limited thrust, tilt and speed.
- **Collision avoidance:** nearby drones steer around each other, and morphs pick short routes for the whole fleet.
- **Trouble on demand:** raise the wind, send a gust, or switch off 10% of the fleet and watch the rest redraw the figure.
- **FPV race:** 12 gates, lap timer, split times and a saved best lap.
- **Photo mode** freezes the show and saves a PNG.

Needs WebGL2. Works with keyboard and mouse, gamepad and touch.

## Controls

| Show | |
| --- | --- |
| Turn and zoom | Drag, wheel or pinch |
| Follow a drone | C |
| Photo mode | P |
| Race | F |
| Mute | M |
| Gust, fail 10%, relaunch | G, X, R |
| Auto show | A |

| Race | Keyboard and mouse |
| --- | --- |
| Tilt | W A S D |
| Turn | Q E, or click for mouse look |
| Climb, sink | Space, C |
| Boost | Shift |
| Back to the last gate | R |

Gamepads use the two sticks. Phones get on-screen sticks.

## How it works

- `src/swarm` runs at a fixed time step. A position and velocity controller asks for an acceleration; the drone turns its thrust axis towards it and can only push along that axis.
- Morph targets are assigned to keep the total distance short.
- `src/formations` turns lines and a 5×7 pixel font into one point per drone.
- `src/render` draws the fleet with instancing. All models, textures and sounds are generated in code.

## Development

Node 24.

```sh
npm install
npm run dev
npm test                     # flight, avoidance, assignment, figures, failures and gates
npm run build
npx playwright install chromium
npm run test:e2e             # uses dist/ in Chromium; needs a GPU
npm run test:e2e -- --smoke  # short version for software rendering
```

MIT licensed.
