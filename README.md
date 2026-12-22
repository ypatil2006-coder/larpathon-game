# Larpathon Game

A browser-playable 3D game built with **Three.js + TypeScript + Vite** for **Larpathon (Dec 22, 2026)**.

- **Live URL:** _Deploying via GitHub Pages → `https://ypatil2006-coder.github.io/larpathon-game/`_
- **Repo:** Created after 11:45 AM IST on December 22, 2026.

## Local Development
```bash
npm install
npm run dev        # http://localhost:5173
npm run typecheck  # strict TypeScript check
npm test           # pure simulation unit tests
npm run build      # production bundle in dist/
npm run preview    # serve built dist/ locally
```

## Structure
- `src/core/` — pure simulation, input, and rules (zero Three.js imports)
- `src/world/` — Three.js scene, lighting, terrain/globe, sky
- `src/entities/` — player, obstacles, pickups, camera rig
- `src/vfx/` — particles, trails, impact feel
- `src/ui/` — minimal responsive HTML/CSS HUD
- `src/audio/` — Web Audio manager (unlock on first gesture)
- `src/assets/` — GLB loader & GPU disposal helpers
- `assets-src/blender/` — raw `.blend` & export scripts (not shipped to browser)
- `public/models/` — optimized single-file `.glb` assets
- `public/_headers` — edge cache + MIME headers (Cloudflare Pages / Netlify)
- `.github/workflows/deploy.yml` — automatic GitHub Pages build, test, and deploy on push to `main`
