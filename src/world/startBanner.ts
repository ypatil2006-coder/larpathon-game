import * as THREE from 'three';

export interface BalloonBannerRig {
  group: THREE.Group;
  update(elapsed: number, windStrength: number): void;
}

const UP_Y = new THREE.Vector3(0, 1, 0);

interface GatePalette {
  primary: string;
  primaryDark: string;
  cream: string;
  gold: string;
  stripeAlt: string;
  pennantColors: [string, string, string];
  textFill: string;
  textOutline: string;
}

function getPalette(label: 'START' | 'FINISH', accentHex: string): GatePalette {
  if (label === 'START') {
    return {
      primary: accentHex || '#1f9d55',
      primaryDark: '#0d562d',
      cream: '#fff8e7',
      gold: '#f4b942',
      stripeAlt: '#15803d',
      pennantColors: ['#1f9d55', '#f4b942', '#fff8e7'],
      textFill: '#0e5c31',
      textOutline: '#fffdf7',
    };
  }
  return {
    primary: accentHex || '#c0392b',
    primaryDark: '#6e1913',
    cream: '#fff6e6',
    gold: '#f4b942',
    stripeAlt: '#96281b',
    pennantColors: ['#c0392b', '#222024', '#fff6e6'],
    textFill: '#8b1e16',
    textOutline: '#fffdf7',
  };
}

function makeCanvasTexture(canvas: HTMLCanvasElement, repeatX = 1, repeatY = 1): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.wrapS = repeatX > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.wrapT = repeatY > 1 ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.needsUpdate = true;
  return tex;
}

function makeBalloonEnvelopeTexture(palette: GatePalette, gores: number): THREE.CanvasTexture {
  const w = 512;
  const h = 512;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const goreW = w / gores;
  for (let i = 0; i < gores; i++) {
    const x = i * goreW;
    let fill = palette.primary;
    if (i % 2 === 1) {
      fill = palette.cream;
    } else if (i % 4 === 2) {
      fill = palette.stripeAlt;
    }
    ctx.fillStyle = fill;
    ctx.fillRect(x, 0, goreW + 1, h);

    // Subtle vertical gore highlight down the center of each panel
    const grad = ctx.createLinearGradient(x, 0, x + goreW, 0);
    grad.addColorStop(0, 'rgba(30, 18, 12, 0.22)');
    grad.addColorStop(0.22, 'rgba(255, 255, 255, 0.08)');
    grad.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)');
    grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.06)');
    grad.addColorStop(1, 'rgba(30, 18, 12, 0.22)');
    ctx.fillStyle = grad;
    ctx.fillRect(x, 0, goreW, h);

    // Delicate dark stitched seam line
    ctx.strokeStyle = 'rgba(42, 26, 18, 0.35)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Crown medallion band (top of envelope sits near V = 1 -> canvas y = 0)
  ctx.fillStyle = palette.gold;
  ctx.fillRect(0, 0, w, 58);
  ctx.fillStyle = palette.primaryDark;
  ctx.fillRect(0, 56, w, 10);

  // Decorative equator belly band with diamond motifs
  const bandY = Math.round(h * 0.44);
  const bandH = 62;
  ctx.fillStyle = palette.primaryDark;
  ctx.fillRect(0, bandY, w, bandH);
  ctx.fillStyle = palette.gold;
  ctx.fillRect(0, bandY + 6, w, 7);
  ctx.fillRect(0, bandY + bandH - 13, w, 7);

  for (let i = 0; i < gores; i++) {
    const cx = (i + 0.5) * goreW;
    const cy = bandY + bandH * 0.5;
    ctx.fillStyle = i % 2 === 0 ? palette.cream : palette.gold;
    ctx.beginPath();
    ctx.moveTo(cx, cy - 12);
    ctx.lineTo(cx + 11, cy);
    ctx.lineTo(cx, cy + 12);
    ctx.lineTo(cx - 11, cy);
    ctx.closePath();
    ctx.fill();
  }

  // Bottom skirt scalloped trim (near canvas y = h)
  const skirtY = h - 72;
  ctx.fillStyle = palette.primaryDark;
  ctx.fillRect(0, skirtY, w, 72);
  ctx.fillStyle = palette.gold;
  ctx.fillRect(0, skirtY, w, 9);
  for (let i = 0; i < gores; i++) {
    const cx = (i + 0.5) * goreW;
    ctx.fillStyle = palette.cream;
    ctx.beginPath();
    ctx.arc(cx, skirtY + 40, goreW * 0.3, 0, Math.PI, false);
    ctx.fill();
  }

  // Warm interior glow fade near the very bottom mouth opening
  const throatGlow = ctx.createLinearGradient(0, h - 38, 0, h);
  throatGlow.addColorStop(0, 'rgba(255, 168, 52, 0)');
  throatGlow.addColorStop(1, 'rgba(255, 168, 52, 0.42)');
  ctx.fillStyle = throatGlow;
  ctx.fillRect(0, h - 38, w, 38);

  const tex = makeCanvasTexture(canvas, 1, 1);
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

function makeWickerTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#5c3c24';
  ctx.fillRect(0, 0, size, size);

  const rows = 12;
  const cols = 8;
  const rh = size / rows;
  const cw = size / cols;

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const offset = (r % 2) * (cw * 0.5);
      const x = ((c * cw + offset) % size);
      const shade = ((r * 17 + c * 31) % 5) * 6;
      ctx.fillStyle = `rgb(${156 + shade}, ${106 + Math.round(shade * 0.7)}, ${62 + Math.round(shade * 0.45)})`;
      ctx.fillRect(x + 2, r * rh + 2, cw - 4, rh - 4);
      if (x + cw > size) {
        ctx.fillRect(x - size + 2, r * rh + 2, cw - 4, rh - 4);
      }
      ctx.fillStyle = 'rgba(255, 224, 178, 0.22)';
      ctx.fillRect(x + 2, r * rh + 2, cw - 4, 3);
      ctx.fillStyle = 'rgba(42, 22, 10, 0.35)';
      ctx.fillRect(x + 2, r * rh + rh - 5, cw - 4, 3);
    }
  }

  return makeCanvasTexture(canvas, 1, 1);
}

function makeBannerTexture(label: 'START' | 'FINISH', palette: GatePalette): THREE.CanvasTexture {
  const w = 1024;
  const h = 384;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Warm parchment linen base with subtle edge vignette
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#fffbf0');
  bg.addColorStop(0.5, palette.cream);
  bg.addColorStop(1, '#f3e7ce');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle woven canvas cross-hatch texture
  ctx.fillStyle = 'rgba(130, 102, 72, 0.045)';
  for (let x = 0; x < w; x += 6) ctx.fillRect(x, 0, 1, h);
  ctx.fillStyle = 'rgba(130, 102, 72, 0.04)';
  for (let y = 0; y < h; y += 6) ctx.fillRect(0, y, w, 1);

  // Soft vertical cloth-fold shading
  for (let i = 0; i < 6; i++) {
    const fx = (i + 0.5) * (w / 6);
    const fold = ctx.createLinearGradient(fx - 70, 0, fx + 70, 0);
    fold.addColorStop(0, 'rgba(70, 48, 28, 0)');
    fold.addColorStop(0.5, i % 2 === 0 ? 'rgba(70, 48, 28, 0.055)' : 'rgba(255, 255, 255, 0.08)');
    fold.addColorStop(1, 'rgba(70, 48, 28, 0)');
    ctx.fillStyle = fold;
    ctx.fillRect(fx - 70, 0, 140, h);
  }

  // Outer hem border frame
  const outerPad = 0;
  const band = 26;
  ctx.fillStyle = palette.primary;
  ctx.fillRect(outerPad, outerPad, w, band);
  ctx.fillRect(outerPad, h - band, w, band);
  ctx.fillRect(outerPad, outerPad, 34, h);
  ctx.fillRect(w - 34, outerPad, 34, h);

  // Inner gold pinstripe
  ctx.strokeStyle = palette.gold;
  ctx.lineWidth = 7;
  ctx.strokeRect(36, 28, w - 72, h - 56);

  // Label-specific race accents along top/bottom strips & side flaps
  if (label === 'FINISH') {
    const sq = 22;
    const cols = Math.floor((w - 84) / sq);
    const startX = Math.round((w - cols * sq) * 0.5);
    for (let i = 0; i < cols; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#1e1b1e' : '#fffdf7';
      ctx.fillRect(startX + i * sq, 34, sq, sq);
      ctx.fillStyle = i % 2 === 1 ? '#1e1b1e' : '#fffdf7';
      ctx.fillRect(startX + i * sq, h - 34 - sq, sq, sq);
    }
    // Side mini checkerboard accents
    const sideRows = Math.floor((h - 124) / sq);
    const sideY = Math.round((h - sideRows * sq) * 0.5);
    for (let r = 0; r < sideRows; r++) {
      for (let c = 0; c < 2; c++) {
        ctx.fillStyle = (r + c) % 2 === 0 ? '#1e1b1e' : '#fffdf7';
        ctx.fillRect(46 + c * sq, sideY + r * sq, sq, sq);
        ctx.fillRect(w - 46 - (c + 1) * sq, sideY + r * sq, sq, sq);
      }
    }
  } else {
    // Crisp emerald-and-gold double chevrons on both sides
    for (const dir of [-1, 1]) {
      const baseX = dir < 0 ? 114 : w - 114;
      for (let k = 0; k < 2; k++) {
        const ox = baseX + dir * (k * 26 - 10);
        ctx.fillStyle = k === 0 ? palette.primary : palette.gold;
        ctx.beginPath();
        ctx.moveTo(ox - dir * 14, h * 0.5 - 58);
        ctx.lineTo(ox + dir * 24, h * 0.5);
        ctx.lineTo(ox - dir * 14, h * 0.5 + 58);
        ctx.lineTo(ox - dir * 32, h * 0.5 + 58);
        ctx.lineTo(ox + dir * 6, h * 0.5);
        ctx.lineTo(ox - dir * 32, h * 0.5 - 58);
        ctx.closePath();
        ctx.fill();
      }
    }
  }

  // Hand-stitched dashed thread border
  ctx.save();
  ctx.strokeStyle = 'rgba(255, 250, 236, 0.85)';
  ctx.lineWidth = 3;
  ctx.setLineDash([12, 9]);
  ctx.strokeRect(14, 13, w - 28, h - 26);
  ctx.restore();

  // Corner brass grommet rings matching 3D corner hardware
  const grommets: Array<[number, number]> = [
    [22, 22],
    [w - 22, 22],
    [22, h - 22],
    [w - 22, h - 22],
  ];
  for (const [gx, gy] of grommets) {
    ctx.fillStyle = '#c89228';
    ctx.beginPath();
    ctx.arc(gx, gy, 10, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#3b2c20';
    ctx.beginPath();
    ctx.arc(gx, gy, 5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Bold, clean, high-contrast lettering centered inside the frame
  ctx.save();
  const fontSize = label === 'START' ? 196 : 168;
  ctx.font = `900 ${fontSize}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textY = h * 0.5 + 8;

  // Soft warm shadow
  ctx.fillStyle = 'rgba(30, 18, 12, 0.22)';
  ctx.fillText(label, w * 0.5 + 4, textY + 7);

  // Crisp light halo stroke
  ctx.lineJoin = 'round';
  ctx.lineWidth = 14;
  ctx.strokeStyle = palette.textOutline;
  ctx.strokeText(label, w * 0.5, textY);

  // Primary bold letter fill
  ctx.fillStyle = palette.textFill;
  ctx.fillText(label, w * 0.5, textY);

  // Subtle top highlight sheen on the lettering
  const textGrad = ctx.createLinearGradient(0, textY - fontSize * 0.45, 0, textY + fontSize * 0.45);
  textGrad.addColorStop(0, 'rgba(255, 255, 255, 0.25)');
  textGrad.addColorStop(0.5, 'rgba(255, 255, 255, 0)');
  textGrad.addColorStop(1, 'rgba(0, 0, 0, 0.14)');
  ctx.fillStyle = textGrad;
  ctx.fillText(label, w * 0.5, textY);
  ctx.restore();

  return makeCanvasTexture(canvas, 1, 1);
}

/**
 * Builds a classic pear/teardrop hot-air balloon envelope with subtly puffed
 * vertical gores and a gently scalloped lower mouth skirt.
 */
function createBalloonEnvelopeGeo(r: number, gores: number): THREE.BufferGeometry {
  const profile: Array<[number, number]> = [
    [r * 0.34, 0.0],
    [r * 0.37, r * 0.12],
    [r * 0.46, r * 0.28],
    [r * 0.62, r * 0.49],
    [r * 0.81, r * 0.75],
    [r * 0.95, r * 1.03],
    [r * 1.01, r * 1.28],
    [r * 0.99, r * 1.52],
    [r * 0.90, r * 1.75],
    [r * 0.74, r * 1.94],
    [r * 0.52, r * 2.09],
    [r * 0.27, r * 2.18],
    [0.001, r * 2.21],
  ];
  const pts = profile.map(([px, py]) => new THREE.Vector2(px, py));
  const radialSegs = gores * 3;
  const geo = new THREE.LatheGeometry(pts, radialSegs);

  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const rad = Math.hypot(x, z);
    if (rad < 0.02) continue;

    const ang = Math.atan2(z, x);
    const heightFrac = Math.min(1, Math.max(0, y / (r * 2.21)));
    // Soft puffy gore lobes peaking around the belly
    const puffWeight = Math.sin(heightFrac * Math.PI);
    const lobe = 1 + 0.036 * puffWeight * Math.abs(Math.sin(ang * (gores * 0.5)));
    // Scalloped lower skirt wave right around the mouth rim
    const skirtFactor = Math.max(0, 1 - heightFrac / 0.14);
    const scallopY = -Math.abs(Math.sin(ang * (gores * 0.5))) * r * 0.048 * skirtFactor;

    pos.setXYZ(i, x * lobe, y + scallopY, z * lobe);
  }
  geo.computeVertexNormals();
  return geo;
}

function orientSegment(
  mesh: THREE.Mesh,
  start: THREE.Vector3,
  end: THREE.Vector3,
  tmpDir: THREE.Vector3,
  tmpMid: THREE.Vector3,
): void {
  tmpDir.subVectors(end, start);
  const len = tmpDir.length();
  if (len < 1e-5) {
    mesh.visible = false;
    return;
  }
  mesh.visible = true;
  tmpMid.addVectors(start, end).multiplyScalar(0.5);
  mesh.position.copy(tmpMid);
  mesh.scale.set(1, len, 1);
  tmpDir.multiplyScalar(1 / len);
  mesh.quaternion.setFromUnitVectors(UP_Y, tmpDir);
}

interface SingleBalloonHandle {
  pivot: THREE.Group;
  innerTopAnchorLocal: THREE.Vector3;
  innerBotAnchorLocal: THREE.Vector3;
  flameInner: THREE.Mesh;
  flameOuter: THREE.Mesh;
  flameHalo: THREE.Mesh;
}

function createSingleBalloon(
  side: -1 | 1,
  r: number,
  basketW: number,
  basketH: number,
  basketD: number,
  envelopeTex: THREE.CanvasTexture,
  wickerTex: THREE.CanvasTexture,
  palette: GatePalette,
  ropeMat: THREE.Material,
  brassMat: THREE.Material,
): SingleBalloonHandle {
  const pivot = new THREE.Group();
  const gores = 12;

  // Woven wicker basket centered around y = 0 inside pivot
  const basketMat = new THREE.MeshStandardMaterial({
    map: wickerTex,
    roughness: 0.9,
    metalness: 0.04,
    flatShading: true,
  });
  const rimMat = new THREE.MeshStandardMaterial({
    color: '#4a2f1d',
    roughness: 0.72,
    metalness: 0.08,
    flatShading: true,
  });

  const basket = new THREE.Mesh(new THREE.BoxGeometry(basketW, basketH, basketD), basketMat);
  basket.castShadow = true;
  basket.receiveShadow = true;
  pivot.add(basket);

  const basketRim = new THREE.Mesh(new THREE.BoxGeometry(basketW * 1.13, basketH * 0.17, basketD * 1.13), rimMat);
  basketRim.position.y = basketH * 0.45;
  basketRim.castShadow = true;
  pivot.add(basketRim);

  // Subtle base trim plank
  const basketBase = new THREE.Mesh(new THREE.BoxGeometry(basketW * 1.05, basketH * 0.12, basketD * 1.05), rimMat);
  basketBase.position.y = -basketH * 0.46;
  pivot.add(basketBase);

  // Leather corner straps wrapping vertically up the basket corners
  const strapMat = new THREE.MeshStandardMaterial({ color: '#3b2416', roughness: 0.8 });
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const strap = new THREE.Mesh(
        new THREE.BoxGeometry(basketW * 0.09, basketH * 0.96, basketD * 0.09),
        strapMat,
      );
      strap.position.set(sx * basketW * 0.49, 0, sz * basketD * 0.49);
      pivot.add(strap);
    }
  }

  // Two cute sandbags hanging on the outer face of the basket
  const bagMat = new THREE.MeshStandardMaterial({
    color: '#cbb38a',
    roughness: 0.92,
    flatShading: true,
  });
  const bagGeo = new THREE.SphereGeometry(r * 0.085, 7, 6);
  for (const sz of [-1, 1]) {
    const bag = new THREE.Mesh(bagGeo, bagMat);
    bag.scale.set(0.85, 1.32, 0.85);
    bag.position.set(side * (basketW * 0.5 + r * 0.075), basketH * 0.14, sz * basketD * 0.24);
    bag.castShadow = true;
    pivot.add(bag);
    const knot = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.018, r * 0.018, r * 0.1, 5), ropeMat);
    knot.position.set(side * (basketW * 0.5 + r * 0.065), basketH * 0.29, sz * basketD * 0.24);
    knot.rotation.z = side * 0.35;
    pivot.add(knot);
  }

  // Brass tie-off rings on the inner face of the basket where banner bridle ropes attach
  const innerX = -side * (basketW * 0.5 + r * 0.03);
  const innerTopAnchorLocal = new THREE.Vector3(innerX, basketH * 0.35, 0);
  const innerBotAnchorLocal = new THREE.Vector3(innerX, -basketH * 0.32, 0);
  const ringGeo = new THREE.TorusGeometry(r * 0.042, r * 0.012, 6, 12);
  for (const anchor of [innerTopAnchorLocal, innerBotAnchorLocal]) {
    const ring = new THREE.Mesh(ringGeo, brassMat);
    ring.position.copy(anchor);
    ring.rotation.y = Math.PI * 0.5;
    pivot.add(ring);
  }

  // Burner assembly + flickering amber flame right inside the throat
  const mouthY = basketH * 0.5 + r * 0.58;
  const burnerY = basketH * 0.5 + r * 0.24;
  const burnerRing = new THREE.Mesh(new THREE.TorusGeometry(r * 0.13, r * 0.02, 6, 12), brassMat);
  burnerRing.rotation.x = Math.PI * 0.5;
  burnerRing.position.y = burnerY;
  pivot.add(burnerRing);

  const burnerNozzle = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.04, r * 0.055, r * 0.09, 8), brassMat);
  burnerNozzle.position.y = burnerY - r * 0.01;
  pivot.add(burnerNozzle);

  const flameOuter = new THREE.Mesh(
    new THREE.ConeGeometry(r * 0.11, r * 0.32, 8),
    new THREE.MeshBasicMaterial({
      color: '#ff8a1f',
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    }),
  );
  flameOuter.position.y = burnerY + r * 0.19;
  pivot.add(flameOuter);

  const flameInner = new THREE.Mesh(
    new THREE.ConeGeometry(r * 0.06, r * 0.21, 7),
    new THREE.MeshBasicMaterial({
      color: '#fff4a8',
      depthWrite: false,
    }),
  );
  flameInner.position.y = burnerY + r * 0.14;
  pivot.add(flameInner);

  const flameHalo = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.24, 10, 8),
    new THREE.MeshBasicMaterial({
      color: '#ff9d2e',
      transparent: true,
      opacity: 0.28,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    }),
  );
  flameHalo.position.y = burnerY + r * 0.2;
  pivot.add(flameHalo);

  // Envelope outer sculpted surface
  const envelopeMat = new THREE.MeshStandardMaterial({
    map: envelopeTex,
    emissiveMap: envelopeTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.22,
    roughness: 0.62,
    metalness: 0.04,
    flatShading: true,
  });
  const envelopeGeo = createBalloonEnvelopeGeo(r, gores);
  const envelope = new THREE.Mesh(envelopeGeo, envelopeMat);
  envelope.position.y = mouthY;
  envelope.castShadow = true;
  envelope.receiveShadow = true;
  pivot.add(envelope);

  // Warm glowing interior lining inside the throat opening
  const innerSkirtMat = new THREE.MeshBasicMaterial({
    color: '#ffad42',
    side: THREE.BackSide,
  });
  const innerSkirt = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 0.42, r * 0.33, r * 0.34, gores, 1, true),
    innerSkirtMat,
  );
  innerSkirt.position.y = mouthY + r * 0.16;
  pivot.add(innerSkirt);

  // Load ring collar around envelope mouth
  const collarMat = new THREE.MeshStandardMaterial({
    color: palette.primaryDark,
    roughness: 0.7,
    flatShading: true,
  });
  const collar = new THREE.Mesh(new THREE.TorusGeometry(r * 0.345, r * 0.025, 6, gores), collarMat);
  collar.rotation.x = Math.PI * 0.5;
  collar.position.y = mouthY + r * 0.01;
  pivot.add(collar);

  // Top decorative brass finial crown cap
  const finial = new THREE.Mesh(new THREE.SphereGeometry(r * 0.075, 8, 6), brassMat);
  finial.position.y = mouthY + r * 2.22;
  pivot.add(finial);

  // 4 thin angled rigging cords connecting basket upper corners to load ring collar
  const tmpDir = new THREE.Vector3();
  const tmpMid = new THREE.Vector3();
  const cordUnitGeo = new THREE.CylinderGeometry(Math.max(0.016, r * 0.013), Math.max(0.016, r * 0.013), 1, 5);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const start = new THREE.Vector3(sx * basketW * 0.46, basketH * 0.48, sz * basketD * 0.46);
      const end = new THREE.Vector3(sx * r * 0.25, mouthY + r * 0.01, sz * r * 0.25);
      const cord = new THREE.Mesh(cordUnitGeo, ropeMat);
      orientSegment(cord, start, end, tmpDir, tmpMid);
      pivot.add(cord);
    }
  }

  return {
    pivot,
    innerTopAnchorLocal,
    innerBotAnchorLocal,
    flameInner,
    flameOuter,
    flameHalo,
  };
}

interface DynamicRope {
  geo: THREE.BufferGeometry;
  radialSegs: number;
  count: number;
  radius: number;
}

function createDynamicRope(pointCount: number, radius: number, material: THREE.Material): {
  mesh: THREE.Mesh;
  rope: DynamicRope;
} {
  const radialSegs = 6;
  const vertCount = pointCount * (radialSegs + 1);
  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const indices: number[] = [];

  for (let i = 0; i < pointCount - 1; i++) {
    for (let j = 0; j < radialSegs; j++) {
      const a = i * (radialSegs + 1) + j;
      const b = a + 1;
      const c = a + (radialSegs + 1);
      const d = c + 1;
      indices.push(a, b, c, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setIndex(indices);

  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  return {
    mesh,
    rope: { geo, radialSegs, count: pointCount, radius },
  };
}

const _tTan = new THREE.Vector3();
const _tNrm = new THREE.Vector3();
const _tBin = new THREE.Vector3();

function updateDynamicRope(rope: DynamicRope, pts: THREE.Vector3[]): void {
  const posAttr = rope.geo.attributes.position as THREE.BufferAttribute;
  const nrmAttr = rope.geo.attributes.normal as THREE.BufferAttribute;
  const { radialSegs, count, radius } = rope;

  for (let i = 0; i < count; i++) {
    const prev = pts[Math.max(0, i - 1)];
    const next = pts[Math.min(count - 1, i + 1)];
    _tTan.subVectors(next, prev).normalize();
    if (Math.abs(_tTan.z) < 0.9) {
      _tNrm.set(0, 0, 1);
    } else {
      _tNrm.set(0, 1, 0);
    }
    _tBin.crossVectors(_tTan, _tNrm).normalize();
    _tNrm.crossVectors(_tBin, _tTan).normalize();

    const p = pts[i];
    for (let j = 0; j <= radialSegs; j++) {
      const ang = (j / radialSegs) * Math.PI * 2;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const nx = _tNrm.x * ca + _tBin.x * sa;
      const ny = _tNrm.y * ca + _tBin.y * sa;
      const nz = _tNrm.z * ca + _tBin.z * sa;
      const idx = i * (radialSegs + 1) + j;
      posAttr.setXYZ(idx, p.x + nx * radius, p.y + ny * radius, p.z + nz * radius);
      nrmAttr.setXYZ(idx, nx, ny, nz);
    }
  }
  posAttr.needsUpdate = true;
  nrmAttr.needsUpdate = true;
  rope.geo.computeBoundingSphere();
}

interface ClothSheet {
  frontMesh: THREE.Mesh;
  backMesh: THREE.Mesh;
  frontGeo: THREE.BufferGeometry;
  backGeo: THREE.BufferGeometry;
}

function createClothSheet(
  segX: number,
  segY: number,
  material: THREE.Material,
): ClothSheet {
  const buildSide = (front: boolean): THREE.BufferGeometry => {
    const vertCount = (segX + 1) * (segY + 1);
    const positions = new Float32Array(vertCount * 3);
    const uvs = new Float32Array(vertCount * 2);
    const indices: number[] = [];

    for (let iy = 0; iy <= segY; iy++) {
      const v = iy / segY; // 0 = bottom, 1 = top
      for (let ix = 0; ix <= segX; ix++) {
        const u = ix / segX; // 0 = left (-X), 1 = right (+X)
        const idx = iy * (segX + 1) + ix;
        // Front (+Z) reads left-to-right; Back (-Z) reverses U so text is never mirrored!
        uvs[idx * 2] = front ? u : 1 - u;
        uvs[idx * 2 + 1] = v;
      }
    }

    for (let iy = 0; iy < segY; iy++) {
      for (let ix = 0; ix < segX; ix++) {
        const a = iy * (segX + 1) + ix;
        const b = a + 1;
        const c = a + (segX + 1);
        const d = c + 1;
        if (front) {
          indices.push(a, b, d, a, d, c);
        } else {
          indices.push(a, d, b, a, c, d);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    return geo;
  };

  const frontGeo = buildSide(true);
  const backGeo = buildSide(false);
  const frontMesh = new THREE.Mesh(frontGeo, material);
  const backMesh = new THREE.Mesh(backGeo, material);
  frontMesh.castShadow = true;
  frontMesh.receiveShadow = true;
  backMesh.castShadow = true;
  backMesh.receiveShadow = true;

  return { frontMesh, backMesh, frontGeo, backGeo };
}

interface StreamerTail {
  mesh: THREE.Mesh;
  geo: THREE.BufferGeometry;
  side: -1 | 1;
  segs: number;
  length: number;
  halfWidth: number;
  phase: number;
  anchorIsTop: boolean;
}

function createStreamerTail(
  side: -1 | 1,
  length: number,
  width: number,
  phase: number,
  anchorIsTop: boolean,
  color: string,
): StreamerTail {
  const segs = 10;
  const vertCount = (segs + 1) * 2;
  const positions = new Float32Array(vertCount * 3);
  const indices: number[] = [];
  for (let i = 0; i < segs; i++) {
    const a = i * 2;
    const b = a + 1;
    const c = a + 2;
    const d = a + 3;
    indices.push(a, c, b, b, c, d);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(indices);

  const mat = new THREE.MeshStandardMaterial({
    color,
    emissive: color,
    emissiveIntensity: 0.2,
    roughness: 0.72,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.castShadow = false;
  mesh.receiveShadow = false;

  return { mesh, geo, side, segs, length, halfWidth: width * 0.5, phase, anchorIsTop };
}

function updateStreamerTail(tail: StreamerTail, anchor: THREE.Vector3, elapsed: number, wind: number): void {
  const posAttr = tail.geo.attributes.position as THREE.BufferAttribute;
  const { segs, length, halfWidth, side, phase } = tail;

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    const whip = t * t;
    // Slight swallow-tail taper toward tip
    const hw = halfWidth * (1 - 0.72 * t);
    const waveFreq = elapsed * (3.1 + wind * 2.4) + phase - t * 5.2;
    const px = anchor.x + side * t * length * (0.94 + 0.04 * wind);
    const py = anchor.y - t * t * length * 0.24 + Math.sin(waveFreq * 0.85) * whip * (0.1 + wind * 0.09);
    const pz = anchor.z + Math.sin(waveFreq) * whip * (0.14 + wind * 0.16);

    posAttr.setXYZ(i * 2, px, py + hw, pz);
    posAttr.setXYZ(i * 2 + 1, px, py - hw, pz);
  }
  posAttr.needsUpdate = true;
  tail.geo.computeVertexNormals();
  tail.geo.computeBoundingSphere();
}

export function buildBalloonBannerGate(
  label: 'START' | 'FINISH',
  accentHex: string,
  ringR: number,
): BalloonBannerRig {
  const group = new THREE.Group();
  const palette = getPalette(label, accentHex);

  // Core proportions calibrated so the biplane (wingspan ~2.1, height ~0.55)
  // flies cleanly through the wide, airy opening centered at y = 0.
  const balloonX = ringR * 1.18;
  const balloonR = ringR * 0.37;
  const basketW = balloonR * 0.56;
  const basketH = balloonR * 0.44;
  const basketD = balloonR * 0.52;
  const basketBaseY = ringR * 0.96;

  // Banner geometry dimensions
  const bannerHalfW = ringR * 0.90;
  const cornerTopY = ringR * 0.94;
  const cornerBotY = ringR * 0.47;
  const sagTop = ringR * 0.085;
  const sagBot = ringR * 0.115;
  const segX = 28;
  const segY = 6;
  const halfThick = Math.max(0.018, ringR * 0.0055);

  // Shared materials & procedural textures
  const envelopeTex = makeBalloonEnvelopeTexture(palette, 12);
  const wickerTex = makeWickerTexture();
  const bannerTex = makeBannerTexture(label, palette);

  const ropeMat = new THREE.MeshStandardMaterial({
    color: '#6e5037',
    roughness: 0.92,
    metalness: 0.02,
    flatShading: true,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: '#d9a441',
    roughness: 0.34,
    metalness: 0.72,
    flatShading: true,
  });
  const batonMat = new THREE.MeshStandardMaterial({
    color: '#5a3922',
    roughness: 0.78,
    metalness: 0.08,
    flatShading: true,
  });
  const bannerMat = new THREE.MeshStandardMaterial({
    map: bannerTex,
    emissiveMap: bannerTex,
    emissive: new THREE.Color('#ffffff'),
    emissiveIntensity: 0.34,
    roughness: 0.85,
    metalness: 0.02,
    side: THREE.FrontSide,
  });

  // Twin flanking hot air balloons
  const leftBalloon = createSingleBalloon(
    -1,
    balloonR,
    basketW,
    basketH,
    basketD,
    envelopeTex,
    wickerTex,
    palette,
    ropeMat,
    brassMat,
  );
  leftBalloon.pivot.position.set(-balloonX, basketBaseY, 0);
  group.add(leftBalloon.pivot);

  const rightBalloon = createSingleBalloon(
    1,
    balloonR,
    basketW,
    basketH,
    basketD,
    envelopeTex,
    wickerTex,
    palette,
    ropeMat,
    brassMat,
  );
  rightBalloon.pivot.position.set(balloonX, basketBaseY, 0);
  group.add(rightBalloon.pivot);

  // Double-sided curved catenary cloth banner (non-mirrored text on both sides!)
  const cloth = createClothSheet(segX, segY, bannerMat);
  group.add(cloth.frontMesh, cloth.backMesh);

  // Top & bottom continuous braided hem ropes glued along the cloth edges
  const ropeRadius = Math.max(0.026, ringR * 0.0085);
  const topHem = createDynamicRope(segX + 1, ropeRadius, ropeMat);
  const botHem = createDynamicRope(segX + 1, ropeRadius, ropeMat);
  group.add(topHem.mesh, botHem.mesh);

  // Turned wooden end-batons + brass finial caps & corner grommets pinning both edges
  const batonLen = cornerTopY - cornerBotY + ringR * 0.08;
  const batonGeo = new THREE.CylinderGeometry(ropeRadius * 1.15, ropeRadius * 1.15, batonLen, 8);
  const capGeo = new THREE.SphereGeometry(ropeRadius * 1.85, 8, 6);
  const leftBaton = new THREE.Mesh(batonGeo, batonMat);
  const rightBaton = new THREE.Mesh(batonGeo, batonMat);
  leftBaton.castShadow = true;
  rightBaton.castShadow = true;
  for (const baton of [leftBaton, rightBaton]) {
    const topCap = new THREE.Mesh(capGeo, brassMat);
    topCap.position.y = batonLen * 0.5;
    const botCap = new THREE.Mesh(capGeo, brassMat);
    botCap.position.y = -batonLen * 0.5;
    baton.add(topCap, botCap);
    group.add(baton);
  }

  // 4 dynamic braided bridle ropes linking each basket's brass rings to the baton corners
  const bridleGeo = new THREE.CylinderGeometry(ropeRadius * 0.85, ropeRadius * 0.85, 1, 6);
  const bridleLT = new THREE.Mesh(bridleGeo, ropeMat);
  const bridleLB = new THREE.Mesh(bridleGeo, ropeMat);
  const bridleRT = new THREE.Mesh(bridleGeo, ropeMat);
  const bridleRB = new THREE.Mesh(bridleGeo, ropeMat);
  group.add(bridleLT, bridleLB, bridleRT, bridleRB);

  // Charming fluttering triangular bunting pennants hanging along the bottom hem rope
  const pennantIndices = [2, 6, 10, 14, 18, 22, 26];
  const pennantW = ringR * 0.145;
  const pennantH = ringR * 0.19;
  const pennantShape = new THREE.BufferGeometry();
  pennantShape.setAttribute(
    'position',
    new THREE.BufferAttribute(
      new Float32Array([
        -pennantW * 0.5, 0, 0,
        pennantW * 0.5, 0, 0,
        0, -pennantH, 0,
      ]),
      3,
    ),
  );
  pennantShape.setIndex([0, 1, 2]);
  pennantShape.computeVertexNormals();

  const pennants: Array<{ mesh: THREE.Mesh; ix: number }> = [];
  pennantIndices.forEach((ix, idx) => {
    const col = palette.pennantColors[idx % palette.pennantColors.length];
    const pMat = new THREE.MeshStandardMaterial({
      color: col,
      emissive: col,
      emissiveIntensity: 0.2,
      roughness: 0.8,
      side: THREE.DoubleSide,
    });
    const pm = new THREE.Mesh(pennantShape, pMat);
    pm.castShadow = false;
    group.add(pm);
    pennants.push({ mesh: pm, ix });
  });

  // Trailing ribbon streamers fluttering off the outer ends of both batons
  const streamerLen = ringR * 0.48;
  const streamerW = ringR * 0.095;
  const streamers: StreamerTail[] = [
    createStreamerTail(-1, streamerLen, streamerW, 0.2, true, palette.primary),
    createStreamerTail(-1, streamerLen * 0.82, streamerW * 0.9, 1.8, false, palette.gold),
    createStreamerTail(1, streamerLen, streamerW, 0.9, true, palette.primary),
    createStreamerTail(1, streamerLen * 0.82, streamerW * 0.9, 2.5, false, palette.gold),
  ];
  for (const s of streamers) group.add(s.mesh);

  // Pre-allocated scratch buffers so update() allocates nothing per frame
  const topPts = Array.from({ length: segX + 1 }, () => new THREE.Vector3());
  const botPts = Array.from({ length: segX + 1 }, () => new THREE.Vector3());
  const _ltBasket = new THREE.Vector3();
  const _lbBasket = new THREE.Vector3();
  const _rtBasket = new THREE.Vector3();
  const _rbBasket = new THREE.Vector3();
  const _ltCorner = new THREE.Vector3();
  const _lbCorner = new THREE.Vector3();
  const _rtCorner = new THREE.Vector3();
  const _rbCorner = new THREE.Vector3();
  const _tmpDir = new THREE.Vector3();
  const _tmpMid = new THREE.Vector3();

  const update = (elapsed: number, windStrength: number): void => {
    const wind = Number.isFinite(windStrength) ? Math.max(0, Math.min(2.5, windStrength)) : 0.6;

    // 1. Gently bob & sway both flanking balloons out of phase
    const bobL = Math.sin(elapsed * 0.95) * (ringR * 0.048);
    const bobR = Math.sin(elapsed * 0.95 + 2.15) * (ringR * 0.048);

    leftBalloon.pivot.position.set(-balloonX, basketBaseY + bobL, Math.sin(elapsed * 0.44) * ringR * 0.02);
    leftBalloon.pivot.rotation.set(
      Math.cos(elapsed * 0.52) * (0.018 + 0.015 * wind),
      Math.sin(elapsed * 0.34) * 0.045,
      Math.sin(elapsed * 0.62) * (0.024 + 0.02 * wind) + 0.015,
    );

    rightBalloon.pivot.position.set(balloonX, basketBaseY + bobR, Math.sin(elapsed * 0.44 + 1.9) * ringR * 0.02);
    rightBalloon.pivot.rotation.set(
      Math.cos(elapsed * 0.52 + 1.6) * (0.018 + 0.015 * wind),
      Math.sin(elapsed * 0.34 + 2.4) * 0.045,
      Math.sin(elapsed * 0.62 + 2.1) * (0.024 + 0.02 * wind) - 0.015,
    );

    leftBalloon.pivot.updateMatrix();
    rightBalloon.pivot.updateMatrix();

    // 2. Soft organic burner flame flicker for magical sunset & night warmth
    const flickerL = 0.86 + Math.sin(elapsed * 9.3) * 0.1 + Math.sin(elapsed * 17.7) * 0.07;
    const flickerR = 0.86 + Math.sin(elapsed * 8.7 + 1.9) * 0.1 + Math.sin(elapsed * 16.1 + 0.8) * 0.07;
    leftBalloon.flameOuter.scale.set(0.95 + flickerL * 0.1, flickerL, 0.95 + flickerL * 0.1);
    leftBalloon.flameInner.scale.set(0.92 + flickerL * 0.1, flickerL * 1.04, 0.92 + flickerL * 0.1);
    (leftBalloon.flameHalo.material as THREE.MeshBasicMaterial).opacity = 0.2 + flickerL * 0.14;

    rightBalloon.flameOuter.scale.set(0.95 + flickerR * 0.1, flickerR, 0.95 + flickerR * 0.1);
    rightBalloon.flameInner.scale.set(0.92 + flickerR * 0.1, flickerR * 1.04, 0.92 + flickerR * 0.1);
    (rightBalloon.flameHalo.material as THREE.MeshBasicMaterial).opacity = 0.2 + flickerR * 0.14;

    // 3. Transform basket brass ring anchors into gate-local space
    _ltBasket.copy(leftBalloon.innerTopAnchorLocal).applyMatrix4(leftBalloon.pivot.matrix);
    _lbBasket.copy(leftBalloon.innerBotAnchorLocal).applyMatrix4(leftBalloon.pivot.matrix);
    _rtBasket.copy(rightBalloon.innerTopAnchorLocal).applyMatrix4(rightBalloon.pivot.matrix);
    _rbBasket.copy(rightBalloon.innerBotAnchorLocal).applyMatrix4(rightBalloon.pivot.matrix);

    // Subtle coupled end-baton rise so banner feels suspended from the floating baskets
    const endLiftL = bobL * 0.55;
    const endLiftR = bobR * 0.55;

    // 4. Update curved catenary cloth banner with corner-pinned travelling wind wave
    const frontPos = cloth.frontGeo.attributes.position as THREE.BufferAttribute;
    const backPos = cloth.backGeo.attributes.position as THREE.BufferAttribute;

    for (let ix = 0; ix <= segX; ix++) {
      const u = ix / segX; // 0 = left, 1 = right
      const xNorm = u * 2 - 1; // -1 .. +1
      const x = xNorm * bannerHalfW;
      // Classic parabolic catenary droop peaking cleanly at the center (xNorm = 0)
      const sagFactor = 1 - xNorm * xNorm;
      const endLift = endLiftL * (1 - u) + endLiftR * u;
      // Pin = 0 at both wooden end-batons so edges never separate from the batons!
      const pin = Math.sin(Math.PI * u);

      const topYBase = cornerTopY - sagTop * sagFactor + endLift;
      const botYBase = cornerBotY - sagBot * sagFactor + endLift;

      for (let iy = 0; iy <= segY; iy++) {
        const v = iy / segY; // 0 = bottom, 1 = top
        // Gentle billowing belly wave traveling horizontally across the cloth
        const phaseW = elapsed * (2.15 + wind * 1.9) - u * 7.2;
        const primaryWave = Math.sin(phaseW);
        const rippleWave = Math.sin(phaseW * 1.85 + v * 2.4);
        const hemLoose = 0.65 + 0.35 * (1 - v); // bottom edge ripples slightly more freely
        const waveZ = (primaryWave * 0.68 + rippleWave * 0.24) * (0.075 + wind * 0.13) * pin * hemLoose;
        const waveY = Math.sin(phaseW * 1.3 + 0.6) * (0.02 + wind * 0.032) * pin;

        const y = botYBase + (topYBase - botYBase) * v + waveY;
        const idx = iy * (segX + 1) + ix;
        frontPos.setXYZ(idx, x, y, waveZ + halfThick);
        backPos.setXYZ(idx, x, y, waveZ - halfThick);

        if (iy === segY) topPts[ix].set(x, y, waveZ);
        if (iy === 0) botPts[ix].set(x, y, waveZ);
      }
    }

    frontPos.needsUpdate = true;
    backPos.needsUpdate = true;
    cloth.frontGeo.computeVertexNormals();
    cloth.backGeo.computeVertexNormals();
    cloth.frontGeo.computeBoundingSphere();
    cloth.backGeo.computeBoundingSphere();

    // 5. Update top & bottom braided hem ropes flush against the cloth edges
    updateDynamicRope(topHem.rope, topPts);
    updateDynamicRope(botHem.rope, botPts);

    // 6. Position wooden end-batons and re-aim all 4 bridle ropes so nothing ever detaches
    _ltCorner.copy(topPts[0]);
    _lbCorner.copy(botPts[0]);
    _rtCorner.copy(topPts[segX]);
    _rbCorner.copy(botPts[segX]);

    leftBaton.position.set(_ltCorner.x, (_ltCorner.y + _lbCorner.y) * 0.5, (_ltCorner.z + _lbCorner.z) * 0.5);
    rightBaton.position.set(_rtCorner.x, (_rtCorner.y + _rbCorner.y) * 0.5, (_rtCorner.z + _rbCorner.z) * 0.5);

    orientSegment(bridleLT, _ltBasket, _ltCorner, _tmpDir, _tmpMid);
    orientSegment(bridleLB, _lbBasket, _lbCorner, _tmpDir, _tmpMid);
    orientSegment(bridleRT, _rtBasket, _rtCorner, _tmpDir, _tmpMid);
    orientSegment(bridleRB, _rbBasket, _rbCorner, _tmpDir, _tmpMid);

    // 7. Flutter the triangular bunting pennants hanging from the bottom rope edge
    for (const p of pennants) {
      const anchor = botPts[p.ix];
      p.mesh.position.copy(anchor);
      const flutter = Math.sin(elapsed * (3.1 + wind * 2.2) - p.ix * 0.55);
      p.mesh.rotation.x = flutter * (0.18 + 0.24 * wind);
      p.mesh.rotation.z = Math.sin(elapsed * 2.2 + p.ix) * (0.06 + 0.08 * wind);
    }

    // 8. Ripple the outer trailing ribbon streamers
    for (const s of streamers) {
      const anchor = s.side < 0
        ? (s.anchorIsTop ? _ltCorner : _lbCorner)
        : (s.anchorIsTop ? _rtCorner : _rbCorner);
      updateStreamerTail(s, anchor, elapsed, wind);
    }
  };

  // Run one initial layout pass so geometry & ropes are valid before the first render frame
  update(0, 0.7);

  return { group, update };
}
