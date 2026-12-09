import * as THREE from 'three';
import { MaterialThemeId, MATERIAL_THEMES } from './types';

export interface ProceduralTextureSet {
  wallMap: THREE.CanvasTexture;
  wallBump: THREE.CanvasTexture;
  floorMap: THREE.CanvasTexture;
  floorBump: THREE.CanvasTexture;
  dispose: () => void;
}

function seededRand(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** Generates sharp procedural PBR albedo + bump textures per architectural material theme */
export function createMazeTextures(
  themeId: MaterialThemeId,
  maxAnisotropy: number,
): ProceduralTextureSet {
  const theme = MATERIAL_THEMES[themeId];
  const size = 256;
  const rand = seededRand(
    themeId === 'travertino' ? 101 : themeId === 'siepe' ? 202 : themeId === 'marmo' ? 303 : 404,
  );

  // ---- Wall Albedo & Bump ----
  const wCol = document.createElement('canvas');
  wCol.width = size;
  wCol.height = size;
  const wc = wCol.getContext('2d')!;

  const wBmp = document.createElement('canvas');
  wBmp.width = size;
  wBmp.height = size;
  const wb = wBmp.getContext('2d')!;

  wc.fillStyle = theme.wallHex;
  wc.fillRect(0, 0, size, size);
  wb.fillStyle = '#888888';
  wb.fillRect(0, 0, size, size);

  if (themeId === 'travertino') {
    // Stratified Roman travertine ashlar blocks
    const rows = 4;
    const rowH = size / rows;
    for (let r = 0; r < rows; r++) {
      const y = r * rowH;
      const offset = (r % 2) * (size / 2);
      for (let b = -1; b <= 2; b++) {
        const x = b * (size / 2) + offset;
        const delta = (rand() - 0.5) * 14;
        wc.fillStyle = `rgb(${216 + delta}, ${206 + delta}, ${188 + delta})`;
        wc.fillRect(x + 1, y + 1, size / 2 - 2, rowH - 2);
      }
      // Subtle horizontal pores/veins
      for (let v = 0; v < 26; v++) {
        const vy = y + rand() * rowH;
        const vx = rand() * size;
        const vw = 12 + rand() * 52;
        wc.fillStyle = `rgba(110, 98, 82, ${0.06 + rand() * 0.1})`;
        wc.fillRect(vx, vy, vw, 1 + rand() * 1.4);
        wb.fillStyle = `rgba(40, 40, 40, ${0.2 + rand() * 0.2})`;
        wb.fillRect(vx, vy, vw, 1.2);
      }
      // Mortar groove
      wc.fillStyle = 'rgba(92, 82, 68, 0.36)';
      wc.fillRect(0, y, size, 2);
      wb.fillStyle = '#252525';
      wb.fillRect(0, y, size, 2.5);
      for (let b = 0; b <= 2; b++) {
        const vx = (b * (size / 2) + offset) % size;
        wc.fillRect(vx, y, 2, rowH);
        wb.fillRect(vx, y, 2.5, rowH);
      }
    }
  } else if (themeId === 'siepe') {
    // Rich layered boxwood hedge leaves
    for (let i = 0; i < 2400; i++) {
      const lx = rand() * size;
      const ly = rand() * size;
      const lr = 2.2 + rand() * 4.2;
      const shade = rand();
      const r = Math.round(28 + shade * 42);
      const g = Math.round(62 + shade * 68);
      const b = Math.round(32 + shade * 30);
      wc.fillStyle = `rgb(${r},${g},${b})`;
      wc.beginPath();
      wc.ellipse(lx, ly, lr, lr * 0.62, rand() * Math.PI, 0, Math.PI * 2);
      wc.fill();

      const bv = Math.round(50 + shade * 185);
      wb.fillStyle = `rgb(${bv},${bv},${bv})`;
      wb.beginPath();
      wb.arc(lx, ly, lr * 0.7, 0, Math.PI * 2);
      wb.fill();
    }
  } else if (themeId === 'marmo') {
    // Nero Marquina dark marble with fine warm-gold & alabaster veins
    for (let i = 0; i < 260; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const rad = 12 + rand() * 34;
      wc.fillStyle = `rgba(255, 255, 255, ${rand() * 0.018})`;
      wc.beginPath();
      wc.arc(gx, gy, rad, 0, Math.PI * 2);
      wc.fill();
    }
    for (let v = 0; v < 14; v++) {
      let x = rand() * size;
      let y = rand() * size;
      const gold = v % 3 === 0;
      wc.strokeStyle = gold
        ? `rgba(212, 165, 82, ${0.22 + rand() * 0.25})`
        : `rgba(235, 232, 224, ${0.12 + rand() * 0.18})`;
      wc.lineWidth = gold ? 0.9 + rand() * 1.1 : 0.6 + rand() * 1.4;
      wc.beginPath();
      wc.moveTo(x, y);
      for (let s = 0; s < 18; s++) {
        x += 8 + rand() * 14;
        y += (rand() - 0.35) * 18;
        wc.lineTo(x, y);
      }
      wc.stroke();
    }
    // Subtle polished slab joints
    wc.strokeStyle = 'rgba(10, 12, 16, 0.45)';
    wc.lineWidth = 1.5;
    wc.strokeRect(1, 1, size - 2, size - 2);
    wb.strokeStyle = '#303030';
    wb.lineWidth = 2;
    wb.strokeRect(1, 1, size - 2, size - 2);
  } else {
    // Brushed slate panels
    const rows = 4;
    const rh = size / rows;
    for (let r = 0; r < rows; r++) {
      const delta = (rand() - 0.5) * 14;
      wc.fillStyle = `rgb(${68 + delta}, ${80 + delta}, ${94 + delta})`;
      wc.fillRect(0, r * rh + 1, size, rh - 2);
    }
    for (let i = 0; i < 650; i++) {
      const y = rand() * size;
      wc.fillStyle = `rgba(220, 232, 244, ${rand() * 0.045})`;
      wc.fillRect(0, y, size, 1);
      wb.fillStyle = `rgba(${100 + rand() * 80}, ${100 + rand() * 80}, ${100 + rand() * 80}, 0.35)`;
      wb.fillRect(rand() * size, y, 25 + rand() * 55, 1.2);
    }
    wc.fillStyle = 'rgba(18, 22, 28, 0.55)';
    for (let r = 0; r < rows; r++) wc.fillRect(0, r * rh, size, 2);
  }

  // ---- Floor Albedo & Bump ----
  const fCol = document.createElement('canvas');
  fCol.width = size;
  fCol.height = size;
  const fc = fCol.getContext('2d')!;

  const fBmp = document.createElement('canvas');
  fBmp.width = size;
  fBmp.height = size;
  const fb = fBmp.getContext('2d')!;

  fc.fillStyle = theme.floorHex;
  fc.fillRect(0, 0, size, size);
  fb.fillStyle = '#808080';
  fb.fillRect(0, 0, size, size);

  if (themeId === 'siepe') {
    // Fine garden gravel
    for (let i = 0; i < 3200; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const d = (rand() - 0.5) * 38;
      fc.fillStyle = `rgb(${198 + d}, ${182 + d}, ${152 + d})`;
      fc.fillRect(gx, gy, 2, 2);
      const bv = Math.round(80 + rand() * 120);
      fb.fillStyle = `rgb(${bv},${bv},${bv})`;
      fb.fillRect(gx, gy, 2, 2);
    }
  } else {
    // Subtle architectural stone paving tiles
    const tiles = 4;
    const ts = size / tiles;
    for (let ty = 0; ty < tiles; ty++) {
      for (let tx = 0; tx < tiles; tx++) {
        const shade = (rand() - 0.5) * 14;
        const c = new THREE.Color(theme.floorHex);
        const r = Math.max(0, Math.min(255, Math.round(c.r * 255 + shade)));
        const g = Math.max(0, Math.min(255, Math.round(c.g * 255 + shade)));
        const b = Math.max(0, Math.min(255, Math.round(c.b * 255 + shade)));
        fc.fillStyle = `rgb(${r},${g},${b})`;
        fc.fillRect(tx * ts + 1, ty * ts + 1, ts - 2, ts - 2);
      }
    }
    fc.strokeStyle = 'rgba(0,0,0,0.22)';
    fc.lineWidth = 2;
    fb.strokeStyle = '#323232';
    fb.lineWidth = 2;
    for (let i = 0; i <= tiles; i++) {
      const p = i * ts;
      fc.beginPath();
      fc.moveTo(p, 0);
      fc.lineTo(p, size);
      fc.moveTo(0, p);
      fc.lineTo(size, p);
      fc.stroke();
      fb.beginPath();
      fb.moveTo(p, 0);
      fb.lineTo(p, size);
      fb.moveTo(0, p);
      fb.lineTo(size, p);
      fb.stroke();
    }
  }

  const configure = (canvas: HTMLCanvasElement, isColor: boolean, repeat: number) => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeat, repeat);
    tex.anisotropy = Math.max(1, maxAnisotropy);
    tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    tex.needsUpdate = true;
    return tex;
  };

  const wallMap = configure(wCol, true, 1);
  const wallBump = configure(wBmp, false, 1);
  const floorMap = configure(fCol, true, 16);
  const floorBump = configure(fBmp, false, 16);

  return {
    wallMap,
    wallBump,
    floorMap,
    floorBump,
    dispose: () => {
      wallMap.dispose();
      wallBump.dispose();
      floorMap.dispose();
      floorBump.dispose();
    },
  };
}
