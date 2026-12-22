# Clear Sky

A cozy 3D spherical-world escape game built with **Three.js + TypeScript + Vite + Blender** for **Larpathon (Dec 22, 2026)**.

- **Playable URL:** https://ypatil2006-coder.github.io/larpathon-game/
- **Repository:** https://github.com/ypatil2006-coder/larpathon-game (created after 11:45 AM IST on December 22, 2026)

## The Real Problem
Student life piles up deadlines, exams, and constant pressure until your mind feels overloaded—and taking a break by doomscrolling only breaks your rhythm more. **Clear Sky** is a small, quiet escape planet where you fly a biplane, drift on a cloud carpet, or sail a boat around a living archipelago to reset your headspace.

## Features
- **3 Playable Modes (instant switch with `1` / `2` / `3`):**
  - **Biplane** — glide through guiding sky rings with twin wingtip contrails
  - **Cloud Carpet** — hover quietly over coastal villages and collect starlight wisps
  - **Fishing Boat** — sail across a fully connected globe ocean with Kelvin V-wakes and coastal surf
- **Dynamic Atmosphere & Weather:** 30s menu / 90s gameplay day–night cycle (with extended aurora nights, glowing lighthouse beams, warm village windows, and fireflies), plus live `Clear / Breeze / Rain / Mist` weather with wind-driven rain and refracting glass droplets.
- **Hand-Sculpted Static Planet:** Stratovolcano with animated magma lake & branching lava rivers, 3 coastal lighthouses, 4 cobalt-dome villages, windmills, observatory, pyramid, real-life gore-panel hot air balloons, arched coconut palms, and 6-species forested groves.
- **100% Local Progress:** Player name, selected mode, freeplay toggle, vehicle levels, and recent log entries save directly in browser `localStorage` — no accounts, no backend.

## Controls
| Key | Action |
| --- | --- |
| `W` / `S` | Throttle / Slow & Stop (Boat & Carpet stay idle until `W` is held) |
| `A` / `D` | Turn |
| `↑` | Climb (Biplane & Carpet gently descend unless elevated) |
| `Space` | Exhale Pulse shockwave |
| `1` / `2` / `3` | Switch Biplane / Carpet / Boat |
| `C` | Toggle Orbit camera |
| `R` | New randomized checkpoint route |
| `M` | Toggle calm Web Audio soundscape |

## Local Development
```bash
npm install
npm run dev        # http://127.0.0.1:5173
npm run typecheck  # strict TypeScript check
npm test           # simulation, profile & ocean-connectivity unit tests
npm run build      # production bundle in dist/
```

## Architecture
- `src/core/` — pure simulation, input, and localStorage profile logic
- `src/world/` — Three.js scene, terrain (`SCULPTED_LOBES`), ocean shader, clouds, sky dome, volcano, hot air balloons, start banner
- `src/ui/` — title overlay, minimalist HUD, refracting glass rain droplet overlay
- `src/audio/` — calm procedural Web Audio ambience & chimes
- `assets-src/blender/` — native `.blend`, `.fbx`, and Python generator scripts
- `public/models/` — exported `.glb` vehicles & landmarks
- `.github/workflows/deploy.yml` — automatic GitHub Pages build, test & deploy on push to `main`
