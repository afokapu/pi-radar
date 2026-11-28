# pi-radar

**A terminal-native control tower for fleets of Pi coding agents.**

pi-radar is a standalone TypeScript CLI/TUI for supervising dozens of agents in Rex. It brings together execution state, attention requests, observed progress and work phases so a human can decide where to intervene next without navigating dozens of tabs.

It is a companion to [pi-atdd](https://github.com/afokapu/pi-atdd), not a Pi extension. One Radar process observes the fleet; it does not run a model or load into every agent.

## Design

- **Radar:** compact project or coach sectors, stable agent identities and state at a glance.
- **Attention:** prioritize explicit requests, errors, blocked work and observed lack of progress.
- **Timeline:** see how long a state has persisted and when it changed.
- **Scrumban:** see explicit work phases without guessing from terminal activity.
- **Navigation:** select a track to request focus of its Rex pane; configure a return shortcut.

The core heuristic is **neglect tolerance**: how long can an agent continue without human attention? Execution age, progress age, attention age and idle age are separate clocks. Intervention leverage measures how many dependent agents could resume work after one decision, when dependency evidence exists.

## Prototype status

Version 0.1.0 is under development. The initial local implementation passes 10 fixture tests and renders 50 simulated agents in a narrow terminal. Live Rex discovery, mouse focus and cross-session navigation require validation on an actual Rex host. The native Pi-ATDD observation producer is not implemented yet. Missing progress and phase data remain unknown, not inferred.

## Run

Requires Node.js 22.16 or newer. The commands below apply once the prototype source is present.

```sh
npm test
npm run demo              # 50 simulated agents
npm run demo -- --once    # one snapshot
npm start -- --once       # inspect live Rex visibility
npm start                # interactive terminal UI
```

| Key | Action |
|---|---|
| r | Radar |
| a | Attention |
| t | Timeline |
| s | Scrumban |
| Arrows / j / k | Select track |
| Enter / left click | Request Rex pane focus |
| q / Ctrl-C | Exit |

## Architecture

Rex provides terminal state and navigation. Pi-ATDD provides engineering governance, execution identities and attention semantics. Radar combines their read-only observations into a fleet-level view.

The integration boundary is a versioned, sanitized observation contract; no raw attention signing keys, ownership tokens, prompts or transcripts are needed. Radar does not grant authority, resolve attention items or alter execution seats.

Integration baseline: [Pi-ATDD 0.6.3](https://github.com/afokapu/pi-atdd/commit/5c6c19350e077beddbb687d084e9228cc30ab531).

**Project goal:** maximize productive agent work per minute of human attention.
