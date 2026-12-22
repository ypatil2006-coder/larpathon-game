/**
 * Screen-space rain droplets with real live-canvas optical refraction.
 * Renders a lightweight 2D canvas overlay inside #rain-layer right after each WebGL frame:
 * - Droplets smoothly appear with gentle radius growth when weather === 'rain'
 * - Small drops cling via surface tension; larger/merged drops break free and drip down with stick-slip wobble
 * - Dripping drops leave glistening refraction trails and shed tiny trailing micro-droplets
 * - Each drop clips a magnified/inverted slice of the live #game-canvas for genuine refraction,
 *   plus glass meniscus shading, inner caustic arc, and crisp specular highlights
 */

interface Droplet {
  x: number;
  y: number;
  r: number;
  targetR: number;
  vy: number;
  vxDrift: number;
  wobblePhase: number;
  stretch: number;
  stuck: boolean;
  life: number;
  maxLife: number;
  fade: number;
  trailTick: number;
  isTrail: boolean;
}

interface TrailSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  r: number;
  alpha: number;
}

export interface RainDropletOverlay {
  update(dt: number, elapsed: number, isRaining: boolean, dayFactor: number): void;
  resize(): void;
  dispose(): void;
}

export function createRainDropletOverlay(
  container: HTMLElement | null,
  sourceCanvas: HTMLCanvasElement,
): RainDropletOverlay {
  if (!container) {
    return { update() {}, resize() {}, dispose() {} };
  }

  const canvas = document.createElement('canvas');
  canvas.id = 'rain-droplet-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  container.appendChild(canvas);

  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return { update() {}, resize() {}, dispose: () => canvas.remove() };
  }

  const reducedMotion =
    typeof window !== 'undefined' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  let width = 1;
  let height = 1;
  let dpr = 1;
  const drops: Droplet[] = [];
  const trails: TrailSegment[] = [];
  let spawnAccum = 0;
  let globalAlpha = 0;

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    width = Math.max(1, window.innerWidth);
    height = Math.max(1, window.innerHeight);
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
  };
  resize();

  const spawnDrop = (isTrail = false, tx = 0, ty = 0, tr = 0) => {
    let r: number;
    if (isTrail) {
      r = tr;
    } else {
      const roll = Math.random();
      if (roll < 0.60) {
        // Fine mist & small clinging beads
        r = 2.2 + Math.random() * 4.5;
      } else if (roll < 0.86) {
        // Medium glistening drops
        r = 6.7 + Math.random() * 7.8;
      } else {
        // Oversized heavy storm globules (big dramatic magnifying lenses!)
        r = 14.5 + Math.random() * 12.5;
      }
    }
    const heavy = r > 7.5;
    drops.push({
      x: isTrail ? tx : Math.random() * width,
      y: isTrail ? ty : Math.random() * height,
      r: isTrail ? r * 0.85 : r * 0.25,
      targetR: r,
      vy: isTrail ? 0 : heavy ? 42 + Math.random() * 115 : 0,
      vxDrift: (Math.random() - 0.5) * 48 - 18, // violent diagonal storm gust push
      wobblePhase: Math.random() * Math.PI * 2,
      stretch: 1,
      stuck: isTrail || r <= 7.5,
      life: 0,
      maxLife: isTrail ? 3.5 + Math.random() * 3 : 6 + Math.random() * 8,
      fade: isTrail ? 0.68 : 0,
      trailTick: 0,
      isTrail,
    });
  };

  const traceDropPath = (x: number, y: number, r: number, stretch: number) => {
    const ry = r * stretch;
    const topPinch = r * (stretch > 1.08 ? 0.78 : 0.95);
    ctx.beginPath();
    ctx.moveTo(x, y - ry);
    ctx.bezierCurveTo(
      x + topPinch, y - ry * 0.35,
      x + r * 1.06, y + ry * 0.42,
      x, y + ry * 0.96,
    );
    ctx.bezierCurveTo(
      x - r * 1.06, y + ry * 0.42,
      x - topPinch, y - ry * 0.35,
      x, y - ry,
    );
    ctx.closePath();
  };

  const update = (dt: number, elapsed: number, isRaining: boolean, dayFactor: number) => {
    const targetAlpha = isRaining ? 1 : 0;
    globalAlpha += (targetAlpha - globalAlpha) * Math.min(1, dt * (isRaining ? 1.8 : 0.9));

    if (globalAlpha < 0.01 && drops.length === 0 && trails.length === 0) {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      return;
    }

    // Spawn violent randomized raindrops while raining (includes big heavy storm globules!)
    if (isRaining && !reducedMotion && drops.length < 128) {
      const gustBoost = 0.8 + 0.55 * Math.max(0, Math.sin(elapsed * 2.1));
      spawnAccum += dt * 28.0 * gustBoost;
      while (spawnAccum >= 1 && drops.length < 128) {
        spawnAccum -= 1;
        spawnDrop();
      }
    } else if (isRaining && reducedMotion && drops.length < 28) {
      spawnAccum += dt * 4;
      if (spawnAccum >= 1) {
        spawnAccum -= 1;
        spawnDrop();
      }
    }

    // Fade old wet drip trails
    for (let i = trails.length - 1; i >= 0; i--) {
      trails[i].alpha -= dt * 0.24;
      if (trails[i].alpha <= 0.01) trails.splice(i, 1);
    }

    // Update droplet physics: growth, surface-tension release, wobble drip & collisions
    for (let i = drops.length - 1; i >= 0; i--) {
      const d = drops[i];
      d.life += dt;
      d.r += (d.targetR - d.r) * Math.min(1, dt * 4.5);
      d.fade = Math.min(1, d.fade + dt * 2.2);

      if (!isRaining && !d.stuck) {
        d.vy = Math.max(d.vy, 38);
      }

      if (!reducedMotion) {
        // Larger drops break free quickly in violent wind and race across the glass
        if (d.stuck && !d.isTrail && d.r > 5.0 && Math.random() < dt * (0.28 + (d.r - 5.0) * 0.22)) {
          d.stuck = false;
          d.vy = 28 + Math.random() * 55;
        }
        if (!d.stuck) {
          const prevX = d.x;
          const prevY = d.y;
          // Violent gusting stick-slip cascade down the lens
          const gust = 0.75 + 0.85 * Math.max(0, Math.sin(elapsed * 5.2 + d.wobblePhase));
          const targetVy = (d.r * d.r * 1.45 + 62) * gust;
          d.vy += (targetVy - d.vy) * Math.min(1, dt * 5.2);
          const windPush = -26 - 32 * Math.max(0, Math.sin(elapsed * 1.9 + d.wobblePhase * 0.4));
          d.x += (Math.sin(elapsed * 3.8 + d.wobblePhase + d.y * 0.028) * 38 + d.vxDrift + windPush) * dt;
          d.y += d.vy * dt;
          d.stretch = Math.min(1.68, 1.0 + d.vy * 0.0026);

          // Leave glistening wet streak behind racing drop
          if (Math.hypot(d.x - prevX, d.y - prevY) > 0.6 && trails.length < 360) {
            trails.push({
              x1: prevX,
              y1: prevY,
              x2: d.x,
              y2: d.y,
              r: Math.min(8.5, d.r * 0.42),
              alpha: 0.48,
            });
          }
          d.trailTick += dt;
          if (d.trailTick > 0.08 + Math.random() * 0.10 && drops.length < 146 && d.r > 5.5) {
            d.trailTick = 0;
            spawnDrop(true, d.x + (Math.random() - 0.5) * d.r * 0.35, d.y - d.r * 1.15, 1.6 + Math.random() * 2.8);
          }
        } else {
          d.stretch += (1.0 - d.stretch) * Math.min(1, dt * 5.0);
        }
      }

      // Fade out expired or off-screen drops cleanly
      const offBottom = d.y - d.r * 2 > height;
      const expired = d.life > d.maxLife;
      if (offBottom || expired) {
        if (expired) {
          d.fade -= dt * 1.6;
          if (d.fade <= 0.02) {
            drops.splice(i, 1);
            continue;
          }
        } else {
          drops.splice(i, 1);
          continue;
        }
      }
      if (!isRaining && d.stuck) {
        d.fade -= dt * 0.85;
        if (d.fade <= 0.02) drops.splice(i, 1);
      }
    }

    // Merge colliding droplets so heavier drops naturally break free & race down the screen
    for (let i = drops.length - 1; i >= 0; i--) {
      const a = drops[i];
      if (!a) continue;
      for (let j = i - 1; j >= 0; j--) {
        const b = drops[j];
        const dist = Math.hypot(a.x - b.x, a.y - b.y);
        if (dist < (a.r + b.r) * 0.72) {
          const area = a.targetR * a.targetR + b.targetR * b.targetR;
          const mergedR = Math.min(30, Math.sqrt(area));
          b.x = (b.x * b.r + a.x * a.r) / Math.max(0.01, a.r + b.r);
          b.y = (b.y * b.r + a.y * a.r) / Math.max(0.01, a.r + b.r);
          b.targetR = mergedR;
          b.r = Math.max(b.r, mergedR * 0.88);
          b.isTrail = false;
          b.maxLife = Math.max(b.maxLife, 8 + Math.random() * 6);
          if (mergedR > 5.0) {
            b.stuck = false;
            b.vy = Math.max(b.vy, a.vy, 32 + mergedR * 4.5);
          }
          drops.splice(i, 1);
          break;
        }
      }
    }

    // Render trails + live-refracted glass droplets
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const srcW = sourceCanvas.width;
    const srcH = sourceCanvas.height;
    const canRefract = srcW > 0 && srcH > 0;
    const scaleX = canRefract ? srcW / width : 1;
    const scaleY = canRefract ? srcH / height : 1;

    // Subtle atmosphere-matched glass tint so drops over transparent CSS sky also read crystalline
    const nightAmt = Math.max(0, 1 - dayFactor * 1.7);
    const sunsetAmt = Math.max(0, 1 - Math.abs(dayFactor - 0.5) * 2.5);
    const tintR = Math.round(165 + sunsetAmt * 85 + nightAmt * -45);
    const tintG = Math.round(215 + sunsetAmt * -45 + nightAmt * -65);
    const tintB = Math.round(245 + sunsetAmt * -65 + nightAmt * 5);

    // 1. Faint wet drip streaks
    ctx.lineCap = 'round';
    for (let i = 0; i < trails.length; i++) {
      const tr = trails[i];
      const a = tr.alpha * globalAlpha;
      if (a <= 0.01) continue;
      ctx.strokeStyle = `rgba(${tintR}, ${tintG}, ${tintB}, ${(a * 0.34).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.8, tr.r);
      ctx.beginPath();
      ctx.moveTo(tr.x1, tr.y1);
      ctx.lineTo(tr.x2, tr.y2);
      ctx.stroke();

      ctx.strokeStyle = `rgba(255, 255, 255, ${(a * 0.24).toFixed(3)})`;
      ctx.lineWidth = Math.max(0.5, tr.r * 0.36);
      ctx.beginPath();
      ctx.moveTo(tr.x1 - tr.r * 0.22, tr.y1);
      ctx.lineTo(tr.x2 - tr.r * 0.22, tr.y2);
      ctx.stroke();
    }

    // 2. Refracted droplets
    for (let i = 0; i < drops.length; i++) {
      const d = drops[i];
      const a = d.fade * globalAlpha * (d.isTrail ? 0.8 : 1.0);
      if (a <= 0.01 || d.r < 0.7) continue;

      const r = d.r;
      const ry = r * d.stretch;

      // Soft contact shadow directly below/right of the drop on the glass
      ctx.save();
      ctx.globalAlpha = a * 0.34;
      traceDropPath(d.x + r * 0.14, d.y + r * 0.24, r * 1.04, d.stretch);
      ctx.fillStyle = 'rgba(6, 12, 26, 0.55)';
      ctx.fill();
      ctx.restore();

      // Clip to teardrop lens and draw refracted, magnified, slightly inverted live WebGL slice!
      ctx.save();
      ctx.globalAlpha = a;
      traceDropPath(d.x, d.y, r, d.stretch);
      ctx.clip();

      // Subtle translucent base glass fill so drops remain luminous even over open sky
      const baseGrad = ctx.createRadialGradient(
        d.x - r * 0.28, d.y - ry * 0.32, r * 0.08,
        d.x, d.y + ry * 0.15, ry * 1.25,
      );
      baseGrad.addColorStop(0, `rgba(${Math.min(255, tintR + 40)}, ${Math.min(255, tintG + 30)}, 255, 0.28)`);
      baseGrad.addColorStop(0.55, `rgba(${Math.max(0, tintR - 35)}, ${Math.max(0, tintG - 25)}, ${Math.max(0, tintB - 10)}, 0.16)`);
      baseGrad.addColorStop(1, `rgba(18, 28, 48, 0.42)`);
      ctx.fillStyle = baseGrad;
      ctx.fillRect(d.x - r * 1.2, d.y - ry * 1.2, r * 2.4, ry * 2.4);

      // Actual inverted + magnified optical refraction of the live rendered world behind this drop
      if (canRefract && r >= 1.7) {
        const sampleR = r * 2.25;
        const sx = Math.max(0, Math.min(srcW - 2, (d.x - sampleR) * scaleX));
        const sy = Math.max(0, Math.min(srcH - 2, (d.y - sampleR * d.stretch) * scaleY));
        const sw = Math.min(srcW - sx, sampleR * 2 * scaleX);
        const sh = Math.min(srcH - sy, sampleR * 2 * d.stretch * scaleY);
        if (sw > 1 && sh > 1) {
          ctx.save();
          ctx.translate(d.x, d.y);
          // Optical convex lens flips the background subtly inside the droplet
          ctx.scale(-1.08, -1.08);
          ctx.globalAlpha = a * 0.88;
          ctx.drawImage(sourceCanvas, sx, sy, sw, sh, -r * 1.15, -ry * 1.15, r * 2.3, ry * 2.3);
          ctx.restore();
        }
      }

      // Inner dark top meniscus & warm bottom caustic arc (tells the eye it's curved thick water!)
      const rimGrad = ctx.createLinearGradient(d.x, d.y - ry, d.x, d.y + ry);
      rimGrad.addColorStop(0, 'rgba(8, 16, 36, 0.48)');
      rimGrad.addColorStop(0.42, 'rgba(255, 255, 255, 0.0)');
      rimGrad.addColorStop(0.84, `rgba(${Math.min(255, tintR + 75)}, ${Math.min(255, tintG + 65)}, 255, 0.56)`);
      rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.78)');
      ctx.fillStyle = rimGrad;
      ctx.fillRect(d.x - r * 1.2, d.y - ry * 1.2, r * 2.4, ry * 2.4);

      ctx.restore();

      // Subtle glass outline rim
      ctx.save();
      ctx.globalAlpha = a * 0.42;
      traceDropPath(d.x, d.y, r, d.stretch);
      ctx.strokeStyle = `rgba(${Math.min(255, tintR + 50)}, ${Math.min(255, tintG + 45)}, 255, 0.65)`;
      ctx.lineWidth = Math.max(0.6, Math.min(1.4, r * 0.12));
      ctx.stroke();

      // Crisp upper-left window specular highlight dot
      if (r >= 1.5) {
        ctx.globalAlpha = a * 0.9;
        ctx.fillStyle = 'rgba(255, 255, 255, 0.95)';
        ctx.beginPath();
        ctx.ellipse(d.x - r * 0.34, d.y - ry * 0.36, Math.max(0.7, r * 0.24), Math.max(0.5, r * 0.16), -0.55, 0, Math.PI * 2);
        ctx.fill();

        if (r >= 4.2) {
          ctx.globalAlpha = a * 0.55;
          ctx.beginPath();
          ctx.arc(d.x + r * 0.28, d.y + ry * 0.38, Math.max(0.5, r * 0.11), 0, Math.PI * 2);
          ctx.fill();
        }
      }
      ctx.restore();
    }
  };

  return {
    update,
    resize,
    dispose() {
      canvas.remove();
    },
  };
}
