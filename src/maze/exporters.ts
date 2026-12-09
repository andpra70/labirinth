import { getAlgorithmMeta, MATERIAL_THEMES, MazeResult } from './types';
import { heatmapColor } from './generators';

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function baseFilename(maze: MazeResult): string {
  const { algorithm, tessellation, shape, width, height, seed } = maze.config;
  const meta = getAlgorithmMeta(algorithm);
  const dims = meta.supportsTessellation && tessellation === 'polar'
    ? `r${width}`
    : `${width}x${height}`;
  const shapePart = meta.supportsShape && tessellation !== 'polar' ? `-${shape}` : '';
  return `dedalo-${algorithm}${shapePart}-${dims}-s${seed}`;
}

/** Generates a clean, scalable architectural SVG string (ready for print, plotter, or laser cutting) */
export function buildMazeSVG(
  maze: MazeResult,
  options: { includeSolution: boolean; printLight: boolean; includeHeatmap: boolean },
): string {
  const { bounds, cellSize, walls, floors, solution, start, end, bridges, stats } = maze;
  const theme = MATERIAL_THEMES[maze.config.material];
  const pad = cellSize * 1.3;
  const vx = bounds.minX - pad;
  const vy = bounds.minY - pad;
  const vw = bounds.width + pad * 2;
  const vh = bounds.height + pad * 2;

  const strokeW = Math.max(0.14, cellSize * maze.config.wallThickness);
  const bg = options.printLight ? '#FFFFFF' : theme.svgBg;
  const wallColor = options.printLight ? '#111318' : theme.svgWall;
  const floorColor = options.printLight ? '#F7F6F2' : theme.svgFloor;
  const solColor = options.printLight ? '#B87414' : '#E2B45C';

  const floorPaths = floors
    .map((f) => {
      const pts = f.points.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ');
      const fill = options.includeHeatmap
        ? heatmapColor(f.distance / Math.max(1, stats.maxDistance))
        : floorColor;
      return `<polygon points="${pts}" fill="${fill}" />`;
    })
    .join('\n    ');

  const bridgeMarkup = bridges
    .map((b) => {
      const w = b.horizontal ? b.length : b.width;
      const h = b.horizontal ? b.width : b.length;
      return `<rect x="${(b.x - w / 2).toFixed(2)}" y="${(b.y - h / 2).toFixed(2)}" width="${w.toFixed(2)}" height="${h.toFixed(2)}" fill="${options.printLight ? '#EAE6DC' : '#252B36'}" stroke="${wallColor}" stroke-width="${(strokeW * 0.65).toFixed(2)}" />`;
    })
    .join('\n    ');

  const wallPathD = walls
    .map((w) => `M${w.x1.toFixed(2)} ${w.y1.toFixed(2)}L${w.x2.toFixed(2)} ${w.y2.toFixed(2)}`)
    .join('');

  const solMarkup =
    options.includeSolution && solution.length > 1
      ? `<polyline points="${solution.map((p) => `${p.x.toFixed(2)},${p.y.toFixed(2)}`).join(' ')}" fill="none" stroke="${solColor}" stroke-width="${(cellSize * 0.22).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" stroke-opacity="0.92" />`
      : '';

  const markerR = cellSize * 0.26;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="${vx.toFixed(2)} ${vy.toFixed(2)} ${vw.toFixed(2)} ${vh.toFixed(2)}" width="1600" height="${Math.round((1600 * vh) / vw)}">
  <title>Dedalo — ${getAlgorithmMeta(maze.config.algorithm).name}</title>
  <rect x="${vx.toFixed(2)}" y="${vy.toFixed(2)}" width="${vw.toFixed(2)}" height="${vh.toFixed(2)}" fill="${bg}" />
  <g id="floors">
    ${floorPaths}
  </g>
  ${bridges.length ? `<g id="bridges">\n    ${bridgeMarkup}\n  </g>` : ''}
  <g id="solution">
    ${solMarkup}
  </g>
  <g id="walls">
    <path d="${wallPathD}" fill="none" stroke="${wallColor}" stroke-width="${strokeW.toFixed(2)}" stroke-linecap="round" stroke-linejoin="round" />
  </g>
  <g id="markers">
    <circle cx="${start.x.toFixed(2)}" cy="${start.y.toFixed(2)}" r="${markerR.toFixed(2)}" fill="#34D399" />
    <circle cx="${end.x.toFixed(2)}" cy="${end.y.toFixed(2)}" r="${markerR.toFixed(2)}" fill="#D4A14A" />
  </g>
</svg>`;
}

export function downloadSVG(
  maze: MazeResult,
  options: { includeSolution: boolean; printLight: boolean; includeHeatmap: boolean },
) {
  const svg = buildMazeSVG(maze, options);
  triggerDownload(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }), `${baseFilename(maze)}.svg`);
}

/** High-resolution PNG export (2400px longest side) via offscreen Canvas */
export function downloadPNG(
  maze: MazeResult,
  options: { includeSolution: boolean; printLight: boolean; includeHeatmap: boolean },
) {
  const { bounds, cellSize, walls, floors, solution, start, end, bridges, stats } = maze;
  const theme = MATERIAL_THEMES[maze.config.material];
  const pad = cellSize * 1.4;
  const vw = bounds.width + pad * 2;
  const vh = bounds.height + pad * 2;
  const maxDim = 2400;
  const scale = maxDim / Math.max(vw, vh);

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(vw * scale);
  canvas.height = Math.round(vh * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const bg = options.printLight ? '#FFFFFF' : theme.svgBg;
  const wallColor = options.printLight ? '#111318' : theme.svgWall;
  const floorColor = options.printLight ? '#F6F4EF' : theme.svgFloor;
  const solColor = options.printLight ? '#B87414' : '#E2B45C';

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-(bounds.minX - pad), -(bounds.minY - pad));

  // Floors
  for (const f of floors) {
    if (f.points.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(f.points[0].x, f.points[0].y);
    for (let i = 1; i < f.points.length; i++) ctx.lineTo(f.points[i].x, f.points[i].y);
    ctx.closePath();
    ctx.fillStyle = options.includeHeatmap
      ? heatmapColor(f.distance / Math.max(1, stats.maxDistance))
      : floorColor;
    ctx.fill();
  }

  // Bridges
  for (const b of bridges) {
    const bw = b.horizontal ? b.length : b.width;
    const bh = b.horizontal ? b.width : b.length;
    ctx.fillStyle = options.printLight ? '#E7E2D6' : '#262D3A';
    ctx.fillRect(b.x - bw / 2, b.y - bh / 2, bw, bh);
  }

  // Solution
  if (options.includeSolution && solution.length > 1) {
    ctx.beginPath();
    ctx.moveTo(solution[0].x, solution[0].y);
    for (let i = 1; i < solution.length; i++) ctx.lineTo(solution[i].x, solution[i].y);
    ctx.strokeStyle = solColor;
    ctx.lineWidth = cellSize * 0.22;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.stroke();
  }

  // Walls
  ctx.beginPath();
  for (const w of walls) {
    ctx.moveTo(w.x1, w.y1);
    ctx.lineTo(w.x2, w.y2);
  }
  ctx.strokeStyle = wallColor;
  ctx.lineWidth = Math.max(0.14, cellSize * maze.config.wallThickness);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Markers
  ctx.fillStyle = '#34D399';
  ctx.beginPath();
  ctx.arc(start.x, start.y, cellSize * 0.26, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#D4A14A';
  ctx.beginPath();
  ctx.arc(end.x, end.y, cellSize * 0.26, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();

  canvas.toBlob((blob) => {
    if (blob) triggerDownload(blob, `${baseFilename(maze)}.png`);
  }, 'image/png');
}

/** Builds a clean list of oriented 3D boxes (base plate + extruded wall segments) for STL & OBJ export */
interface BoxTris {
  verts: [number, number, number][];
  faces: [number, number, number][];
}

function buildWallBoxesMesh(maze: MazeResult): BoxTris {
  const verts: [number, number, number][] = [];
  const faces: [number, number, number][] = [];

  // Scale so longest dimension is ~140mm (ready for 3D printing!)
  const maxSpan = Math.max(maze.bounds.width, maze.bounds.height, 1);
  const s = 140 / maxSpan;
  const thick = Math.max(1.2, maze.cellSize * maze.config.wallThickness * s);
  const wallH = Math.max(4, maze.config.wallHeight * s * 1.15);
  const baseH = 2.0;

  const pushBox = (
    cx: number,
    cy: number,
    z0: number,
    z1: number,
    len: number,
    wid: number,
    angle: number,
  ) => {
    const ca = Math.cos(angle);
    const sa = Math.sin(angle);
    const hl = len * 0.5;
    const hw = wid * 0.5;
    const corners: [number, number][] = [
      [-hl, -hw],
      [hl, -hw],
      [hl, hw],
      [-hl, hw],
    ];
    const base = verts.length;
    for (const [lx, ly] of corners) {
      verts.push([cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, z0]);
    }
    for (const [lx, ly] of corners) {
      verts.push([cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, z1]);
    }
    // Bottom, top, 4 sides (CCW outward)
    faces.push(
      [base + 0, base + 2, base + 1],
      [base + 0, base + 3, base + 2],
      [base + 4, base + 5, base + 6],
      [base + 4, base + 6, base + 7],
      [base + 0, base + 1, base + 5],
      [base + 0, base + 5, base + 4],
      [base + 1, base + 2, base + 6],
      [base + 1, base + 6, base + 5],
      [base + 2, base + 3, base + 7],
      [base + 2, base + 7, base + 6],
      [base + 3, base + 0, base + 4],
      [base + 3, base + 4, base + 7],
    );
  };

  // Base plate
  const pad = thick * 2.5;
  const bcx = ((maze.bounds.minX + maze.bounds.maxX) * 0.5) * s;
  const bcy = (-(maze.bounds.minY + maze.bounds.maxY) * 0.5) * s;
  pushBox(bcx, bcy, 0, baseH, maze.bounds.width * s + pad * 2, maze.bounds.height * s + pad * 2, 0);

  // Wall segments (extend slightly by thick*0.95 at ends to close corners cleanly)
  for (const w of maze.walls) {
    const x1 = w.x1 * s;
    const y1 = -w.y1 * s;
    const x2 = w.x2 * s;
    const y2 = -w.y2 * s;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const len = Math.hypot(dx, dy);
    if (len < 0.01) continue;
    const ang = Math.atan2(dy, dx);
    const z0 = baseH + (w.elevation ? w.elevation * wallH : 0);
    const z1 = z0 + wallH * (w.heightScale ?? 1);
    pushBox((x1 + x2) * 0.5, (y1 + y2) * 0.5, z0, z1, len + thick * 0.92, thick, ang);
  }

  return { verts, faces };
}

/** Binary STL export (compact, fast, compatible with PrusaSlicer, Cura, Bambu Studio) */
export function downloadSTL(maze: MazeResult) {
  const { verts, faces } = buildWallBoxesMesh(maze);
  const buffer = new ArrayBuffer(84 + faces.length * 50);
  const view = new DataView(buffer);

  const header = `Dedalo 3D Maze STL - ${maze.config.algorithm}`;
  for (let i = 0; i < Math.min(80, header.length); i++) {
    view.setUint8(i, header.charCodeAt(i));
  }
  view.setUint32(80, faces.length, true);

  let offset = 84;
  for (const [i0, i1, i2] of faces) {
    const a = verts[i0];
    const b = verts[i1];
    const c = verts[i2];
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nl = Math.hypot(nx, ny, nz) || 1;
    nx /= nl; ny /= nl; nz /= nl;

    view.setFloat32(offset, nx, true);
    view.setFloat32(offset + 4, ny, true);
    view.setFloat32(offset + 8, nz, true);
    view.setFloat32(offset + 12, a[0], true);
    view.setFloat32(offset + 16, a[1], true);
    view.setFloat32(offset + 20, a[2], true);
    view.setFloat32(offset + 24, b[0], true);
    view.setFloat32(offset + 28, b[1], true);
    view.setFloat32(offset + 32, b[2], true);
    view.setFloat32(offset + 36, c[0], true);
    view.setFloat32(offset + 40, c[1], true);
    view.setFloat32(offset + 44, c[2], true);
    view.setUint16(offset + 48, 0, true);
    offset += 50;
  }

  triggerDownload(new Blob([buffer], { type: 'application/octet-stream' }), `${baseFilename(maze)}.stl`);
}

/** Wavefront OBJ 3D export */
export function downloadOBJ(maze: MazeResult) {
  const { verts, faces } = buildWallBoxesMesh(maze);
  const lines: string[] = [
    `# Dedalo 3D Maze (${getAlgorithmMeta(maze.config.algorithm).name})`,
    `o DedaloMaze`,
  ];
  for (const [x, y, z] of verts) {
    lines.push(`v ${x.toFixed(3)} ${z.toFixed(3)} ${(-y).toFixed(3)}`);
  }
  for (const [a, b, c] of faces) {
    lines.push(`f ${a + 1} ${b + 1} ${c + 1}`);
  }
  triggerDownload(new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' }), `${baseFilename(maze)}.obj`);
}

/** Full JSON data export */
export function downloadJSON(maze: MazeResult) {
  const payload = {
    generator: 'Dedalo',
    config: maze.config,
    stats: maze.stats,
    bounds: maze.bounds,
    start: maze.start,
    end: maze.end,
    walls: maze.walls,
    bridges: maze.bridges,
    solution: maze.solution,
  };
  triggerDownload(
    new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }),
    `${baseFilename(maze)}.json`,
  );
}
