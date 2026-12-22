# Clear Sky — Design Brief

> **Larpathon • Dec 22, 2026** (Submission deadline: 6:00 PM IST)

## Official Problem Statement
Turn a real problem you face right now in your daily life into a playable game that shows what the problem feels like and how you actually face, handle, or solve it.

## Two-Sentence Devpost Pitch
Student life piles up deadlines, exams, and constant mental noise until your head feels cloudy, frustrated, and unable to reset. **Clear Sky** turns that overloaded feeling into a cozy, playable tiny globe where flying a biplane, drifting in a fishing boat, and gliding on a cloud carpet literally clears storm clouds into a sunlit island world—giving students a short, guilt-free mental escape that saves their calm streaks locally.

## Problem → Mechanic Mapping
| Game Element | Real-Life Student Problem | How the Player Solves It |
| --- | --- | --- |
| **Overcast Storm Sky → Sunlit Sky** | Mental clutter & frustration make everything feel heavy and grey | Every cleared ring, lantern, and cloud visibly shifts the planet from stormy dusk → golden sunset → bright turquoise daylight with warm village lights & a rainbow |
| **Storm Clouds (6 labeled stressors)** | Deadlines, Exams, Assignments, Pings, Sleep Debt, Overthinking | Fly/boost through **Breath Rings** or use **Exhale Pulse (`Space`)** to dissolve them into calm particles |
| **3 Pace Modes (`1` / `2` / `3`)** | Grinding at one frantic speed burns you out | **Biplane (`1`)** cuts through sky fog & rings; **Fishing Boat (`2`)** slows down on curved ocean to gather drifting lanterns; **Cloud Carpet (`3`)** floats peacefully over islands to collect starlight wisps |
| **Gentle Fog Halo (No Harsh Game Over)** | Games with punishing fail states add *more* frustration | Zero death/penalty loops — sitting inside a storm just softly dims your view until you exhale or glide into open sky |
| **Warm Reminder Notes** | Students forget to pause, breathe, or step back | Clearing a landmark pops a short, cozy reminder note (*"One task at a time."*, *"Drink some water."*) |
| **Calm Streak (Local Save)** | Guilt about taking a short break | Tracks `daysCleared`, `bestTime`, `totalCleared`, and `calmMinutes` 100% locally in `localStorage` |

## Controls
- **`W / S` or `↑ / ↓`** — throttle / brake (auto-cruises gently so it always feels effortless)
- **`A / D` or `← / →`** — steer left / right smoothly across the sphere
- **`Space`** — **Exhale / Calm Pulse** (dissolves nearby storm haze, boosts through rings, triggers chime)
- **`1` / `2` / `3`** — switch vehicle instantly (**Biplane**, **Fishing Boat**, **Cloud Carpet**) — *or click mode pills in HUD*
- **`M`** — toggle Web Audio soundscape & chimes
- **`H` / `?`** — show / hide compact controls card
- **Touch / Mobile** — on-screen gentle steer pad + pulse button on narrow screens

## Visual Direction
- **Sunlit stylized low-poly tiny globe** (`R = 12`): turquoise curved ocean with shimmering caustics, lush rounded islands, Santorini-style white/blue-dome village cottages, conical pines, lighthouse with warm beacon, observatory dome, volcano puffing soft clouds, hot-air balloons, floating sky islets, and starlight wisps.
- **Mood Progression (`clarity: 0 → 1`)**:
  - `0.00–0.35`: moody storm-indigo overcast + rain streaks + heavy grey clouds
  - `0.35–0.75`: warm dusk coral + peach horizon + glowing **rainbow arc** + lit cottage windows
  - `0.75–1.00`: radiant turquoise daylight + golden sun + drifting blossoms/lanterns
- **Minimal Frosted Glass UI**: top-left objective checklist (`Sky Rings`, `Ocean Lanterns`, `Starlight Wisps`, `Storm Clouds`), top-center gentle mood note popup + calm clarity ring/timer, bottom-center slim `CALM` progress bar + `1 / 2 / 3` mode switcher, bottom-right compact key legend.

## Architecture Decisions
- **Persistence:** 100% local in the browser (`localStorage` key `clear-sky:v1`, versioned JSON with safe fallback/reset — no backend, login, or external DB).
- **Simulation Purity:** All spherical-surface movement math, objectives, clarity score, mood transitions, notes, and storage live in `src/core/` with zero Three.js imports (`node --test` verified).
- **Rendering Budget:** Instanced props (`trees`, `houses`, `clouds`, `rain`, `stars`), flat-shaded stylized materials, DPR capped `<= 2`, `< 100` draw calls, instant procedural startup with optional Blender `.glb` hero enhancement.

## Submission Checklist (Due Dec 22, 2026 • 6:00 PM IST)
- [x] Public GitHub repo created after 11:45 AM IST: `https://github.com/ypatil2006-coder/larpathon-game`
- [x] Live browser link deployed & HTTPS verified: `https://ypatil2006-coder.github.io/larpathon-game/`
- [ ] Full playable **Clear Sky** loop shipped & verified on live URL
- [ ] 90-second demo video showing problem → storm globe → clearing → sunlit payoff
- [ ] Two-sentence Devpost pitch submitted
