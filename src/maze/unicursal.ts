import {
  createRng,
  FloorPolygon,
  MazeConfig,
  MazeResult,
  Point2D,
  WallSegment,
} from './types';
import { isInsideShape, keepLargestComponent } from './masks';

const CELL_SIZE = 2.4;

function computeBounds(walls: WallSegment[], floors: FloorPolygon[]) {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const w of walls) {
    if (w.x1 < minX) minX = w.x1;
    if (w.x1 > maxX) maxX = w.x1;
    if (w.x2 < minX) minX = w.x2;
    if (w.x2 > maxX) maxX = w.x2;
    if (w.y1 < minY) minY = w.y1;
    if (w.y1 > maxY) maxY = w.y1;
    if (w.y2 < minY) minY = w.y2;
    if (w.y2 > maxY) maxY = w.y2;
  }
  for (const f of floors) {
    for (const p of f.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  if (!Number.isFinite(minX)) {
    return { minX: -5, maxX: 5, minY: -5, maxY: 5, width: 10, height: 10 };
  }
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

function addArcWall(
  walls: WallSegment[],
  radius: number,
  aStart: number,
  aEnd: number,
  kind: 'outer' | 'inner' = 'inner',
  segLen = 0.85,
) {
  let diff = aEnd - aStart;
  if (Math.abs(diff) < 1e-4) return;
  const arcLen = Math.abs(diff) * radius;
  const steps = Math.max(2, Math.ceil(arcLen / segLen));
  for (let i = 0; i < steps; i++) {
    const t0 = aStart + (diff * i) / steps;
    const t1 = aStart + (diff * (i + 1)) / steps;
    walls.push({
      x1: Math.cos(t0) * radius,
      y1: Math.sin(t0) * radius,
      x2: Math.cos(t1) * radius,
      y2: Math.sin(t1) * radius,
      kind,
    });
  }
}

function addCircularFloors(
  floors: FloorPolygon[],
  innerR: number,
  circuits: number,
  dr: number,
  ringOrder: number[],
) {
  const segs = 48;
  // Center sanctuary
  const centerPts: Point2D[] = [];
  for (let i = 0; i < segs; i++) {
    const a = (i / segs) * Math.PI * 2;
    centerPts.push({ x: Math.cos(a) * innerR, y: Math.sin(a) * innerR });
  }
  floors.push({
    points: centerPts,
    cellId: 0,
    distance: circuits + 1,
    isEnd: true,
  });

  // Concentric rings split into wedges for clean heatmap coloring
  const wedges = 24;
  let id = 1;
  for (let c = 0; c < circuits; c++) {
    const r0 = innerR + c * dr;
    const r1 = r0 + dr;
    const orderIdx = ringOrder.indexOf(c);
    const dist = orderIdx >= 0 ? orderIdx + 1 : c + 1;
    for (let w = 0; w < wedges; w++) {
      const a0 = (w / wedges) * Math.PI * 2;
      const a1 = ((w + 1) / wedges) * Math.PI * 2;
      floors.push({
        points: [
          { x: Math.cos(a0) * r0, y: Math.sin(a0) * r0 },
          { x: Math.cos(a1) * r0, y: Math.sin(a1) * r0 },
          { x: Math.cos(a1) * r1, y: Math.sin(a1) * r1 },
          { x: Math.cos(a0) * r1, y: Math.sin(a0) * r1 },
        ],
        cellId: id++,
        distance: dist,
      });
    }
  }
}

/**
 * Generates an authentic classical circular labyrinth defined by a valid level sequence
 * (such as Cretan 7-circuit: 3-2-1-4-7-6-5, or extended 3/7/11/15 circuits).
 * Uses a single axis of radial turnbacks at the bottom (angle = +PI/2).
 */
export function generateCretanLabyrinth(config: MazeConfig): MazeResult {
  // Choose authentic circuit count based on config.width (3, 7, 11, or 15)
  const raw = config.width;
  let sequence: number[];
  if (raw <= 6) {
    // 3-circuit classical
    sequence = [2, 1, 0];
  } else if (raw <= 11) {
    // Authentic 7-circuit Cretan (0 = innermost, 6 = outermost)
    // Entry leads to circuit 3 (index 4 from center: 1-based outer->inner is 3,2,1,4,7,6,5)
    sequence = [4, 5, 6, 3, 0, 1, 2];
  } else if (raw <= 16) {
    // 11-circuit extended Cretan
    sequence = [6, 7, 8, 9, 10, 5, 0, 1, 2, 3, 4];
  } else {
    // 15-circuit grand Cretan
    sequence = [8, 9, 10, 11, 12, 13, 14, 7, 0, 1, 2, 3, 4, 5, 6];
  }

  const circuits = sequence.length;
  const dr = CELL_SIZE;
  const innerR = dr * 1.45;
  const outerR = innerR + circuits * dr;
  const walls: WallSegment[] = [];
  const axis = Math.PI / 2; // Bottom (+Y)

  // Angular half-gap at bottom so corridors have exact CELL_SIZE opening
  const gapFor = (r: number) => Math.min(0.42, (dr * 0.56) / Math.max(r, dr));

  // Build concentric ring walls (0 = inner sanctuary wall, circuits = outer perimeter)
  // Every ring wall has a small opening near the bottom axis where radial walls route the path.
  const entryCircuit = sequence[0];
  const exitCircuit = sequence[sequence.length - 1];

  // Radial barrier on the exact axis splits left & right sides
  // We route alternating circuits via U-turns on the left/right of the bottom axis.
  const leftTurns: [number, number][] = [];
  const rightTurns: [number, number][] = [];
  for (let i = 0; i < sequence.length - 1; i++) {
    const a = sequence[i];
    const b = sequence[i + 1];
    if (i % 2 === 0) leftTurns.push([Math.min(a, b), Math.max(a, b)]);
    else rightTurns.push([Math.min(a, b), Math.max(a, b)]);
  }

  // Helper: check if ring boundary k (between circuit k-1 and k) is crossed on left or right
  const isCrossedLeft = (k: number) =>
    leftTurns.some(([lo, hi]) => k > lo && k <= hi);
  const isCrossedRight = (k: number) =>
    rightTurns.some(([lo, hi]) => k > lo && k <= hi);

  for (let k = 0; k <= circuits; k++) {
    const r = innerR + k * dr;
    const g = gapFor(r);
    const kind = k === circuits ? 'outer' : 'inner';

    if (k === circuits) {
      // Outer boundary: open at bottom entrance
      addArcWall(walls, r, axis + g, axis + Math.PI * 2 - g, 'outer');
    } else if (k === 0) {
      // Inner sanctuary boundary: open at bottom exit
      addArcWall(walls, r, axis + g, axis + Math.PI * 2 - g, 'inner');
    } else {
      const openLeft = isCrossedLeft(k) || k > entryCircuit;
      const openRight = isCrossedRight(k) || k <= exitCircuit;
      const leftEdge = openLeft ? axis + g * 2.1 : axis + g * 0.25;
      const rightEdge = openRight ? axis - g * 2.1 : axis - g * 0.25;
      // Main long arc going all the way around top
      addArcWall(walls, r, leftEdge, rightEdge + Math.PI * 2, kind);
      // Center divider stub if neither side is entry shaft
      if (!openLeft && !openRight) {
        addArcWall(walls, r, rightEdge, leftEdge, kind);
      }
    }
  }

  // Central axis wall between entry shaft and exit shaft
  const rAxisStart = innerR;
  const rAxisEnd = outerR;
  walls.push({
    x1: Math.cos(axis) * rAxisStart,
    y1: Math.sin(axis) * rAxisStart,
    x2: Math.cos(axis) * rAxisEnd,
    y2: Math.sin(axis) * rAxisEnd,
    kind: 'inner',
  });

  // Left side radial turn-back guide walls
  for (const [lo, hi] of leftTurns) {
    const rLo = innerR + (lo + 0.05) * dr;
    const rHi = innerR + (hi + 0.95) * dr;
    const a = axis + gapFor((rLo + rHi) * 0.5) * 2.1;
    // Only outer enclosure of nested turn
    if (hi - lo === 1) {
      walls.push({
        x1: Math.cos(a) * rLo,
        y1: Math.sin(a) * rLo,
        x2: Math.cos(a) * rHi,
        y2: Math.sin(a) * rHi,
        kind: 'inner',
      });
    }
  }

  // Right side radial turn-back guide walls
  for (const [lo, hi] of rightTurns) {
    const rLo = innerR + (lo + 0.05) * dr;
    const rHi = innerR + (hi + 0.95) * dr;
    const a = axis - gapFor((rLo + rHi) * 0.5) * 2.1;
    if (hi - lo === 1) {
      walls.push({
        x1: Math.cos(a) * rLo,
        y1: Math.sin(a) * rLo,
        x2: Math.cos(a) * rHi,
        y2: Math.sin(a) * rHi,
        kind: 'inner',
      });
    }
  }

  // Build clean unicursal solution polyline following the exact sequence
  const solution: Point2D[] = [];
  const startR = outerR + dr * 0.45;
  const startA = axis + gapFor(outerR) * 0.5;
  solution.push({ x: Math.cos(startA) * startR, y: Math.sin(startA) * startR });

  for (let i = 0; i < sequence.length; i++) {
    const c = sequence[i];
    const r = innerR + (c + 0.5) * dr;
    const g = gapFor(r) * 1.1;
    const goCCW = i % 2 === 0; // sweep all the way around
    const a0 = goCCW ? axis + g : axis + Math.PI * 2 - g;
    const a1 = goCCW ? axis + Math.PI * 2 - g : axis + g;
    const steps = 36;
    for (let s = 0; s <= steps; s++) {
      const a = a0 + ((a1 - a0) * s) / steps;
      solution.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
  }
  solution.push({ x: 0, y: 0 });

  const floors: FloorPolygon[] = [];
  addCircularFloors(floors, innerR, circuits, dr, sequence);

  const bounds = computeBounds(walls, floors);
  const start = solution[0];
  const end = { x: 0, y: 0 };

  return {
    id: `cretese-${circuits}`,
    config,
    walls,
    floors,
    solution,
    start,
    end,
    startAngle: -Math.PI / 2,
    bounds,
    cellSize: dr,
    bridges: [],
    stats: {
      cells: circuits * 24 + 1,
      walls: walls.length,
      deadEnds: 0,
      solutionLength: Math.round(computePathLength(solution) / dr),
      maxDistance: circuits + 1,
      topologyLabel: `Unicursale · ${circuits} circuiti`,
    },
  };
}

/**
 * Generates a medieval Chartres-style 4-quadrant unicursal cathedral labyrinth.
 * Scales smoothly from 7 to 15 circuits (classic Chartres = 11).
 */
export function generateChartresLabyrinth(config: MazeConfig): MazeResult {
  const circuits = Math.max(7, Math.min(15, Math.floor((config.width + 1) / 2) * 2 - 1));
  const dr = CELL_SIZE;
  const innerR = dr * 1.9;
  const outerR = innerR + circuits * dr;
  const walls: WallSegment[] = [];

  // 4 cardinal axes: South (PI/2), West (PI), North (3PI/2), East (0)
  const axes = [0, Math.PI / 2, Math.PI, (Math.PI * 3) / 2];

  // Classic Chartres uses alternating ring inversions across 4 quadrants.
  // Outer scalloped lunette-hint ring with entrance at South (PI/2)
  const southGap = Math.min(0.32, (dr * 0.55) / outerR);
  addArcWall(walls, outerR, Math.PI / 2 + southGap, Math.PI * 2.5 - southGap, 'outer', 0.8);

  // Inner rosette sanctuary with entrance at North (3*PI/2)
  const northGap = Math.min(0.45, (dr * 0.6) / innerR);
  addArcWall(walls, innerR, (Math.PI * 3) / 2 + northGap, (Math.PI * 7) / 2 - northGap, 'inner', 0.6);

  // Internal rings: create 4 quadrant arcs, leaving turn gaps near the appropriate cardinal axis
  for (let k = 1; k < circuits; k++) {
    const r = innerR + k * dr;
    const g = Math.min(0.28, (dr * 0.52) / r);
    // Open alternating cardinal axis for each ring boundary to create the authentic 4-quadrant weave
    const openAxisIdx = k % 4;
    for (let q = 0; q < 4; q++) {
      const a0 = axes[q];
      const a1 = a0 + Math.PI / 2;
      const startPad = q === openAxisIdx || (q === 1 && k === circuits - 1) ? g : 0;
      const endPad = (q + 1) % 4 === openAxisIdx ? g : 0;
      addArcWall(walls, r, a0 + startPad, a1 - endPad, 'inner', 0.85);
    }
  }

  // Radial baffle walls on the 4 cardinal axes forming the Chartres cross
  for (let c = 0; c < circuits; c++) {
    const r0 = innerR + c * dr;
    const r1 = r0 + dr;
    // South axis solid except innermost transition
    if (c < circuits - 1) {
      walls.push({
        x1: Math.cos(Math.PI / 2) * r0,
        y1: Math.sin(Math.PI / 2) * r0,
        x2: Math.cos(Math.PI / 2) * r1,
        y2: Math.sin(Math.PI / 2) * r1,
        kind: 'inner',
      });
    }
    // Alternate West, North, East baffles in pairs to bounce the path across quadrants
    if (c % 2 === 0 && c > 0) {
      const ax = axes[0]; // East
      walls.push({
        x1: Math.cos(ax) * r0,
        y1: Math.sin(ax) * r0,
        x2: Math.cos(ax) * r1,
        y2: Math.sin(ax) * r1,
        kind: 'inner',
      });
    }
    if (c % 2 === 1 && c < circuits - 1) {
      const ax = axes[2]; // West
      walls.push({
        x1: Math.cos(ax) * r0,
        y1: Math.sin(ax) * r0,
        x2: Math.cos(ax) * r1,
        y2: Math.sin(ax) * r1,
        kind: 'inner',
      });
    }
    if (c > 0 && c % 4 === 2) {
      const ax = axes[3]; // North
      walls.push({
        x1: Math.cos(ax) * r0,
        y1: Math.sin(ax) * r0,
        x2: Math.cos(ax) * r1,
        y2: Math.sin(ax) * r1,
        kind: 'inner',
      });
    }
  }

  // Construct smooth walking guide polyline through the circuits to center rosette
  const solution: Point2D[] = [];
  const start = { x: dr * 0.45, y: outerR + dr * 0.45 };
  solution.push(start);
  for (let c = circuits - 1; c >= 0; c--) {
    const r = innerR + (c + 0.5) * dr;
    const dir = (circuits - 1 - c) % 2 === 0 ? -1 : 1;
    const base = Math.PI / 2 + dir * 0.14;
    const target = base + dir * (Math.PI * 2 - 0.28);
    const steps = 32;
    for (let s = 0; s <= steps; s++) {
      const a = base + ((target - base) * s) / steps;
      solution.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
  }
  solution.push({ x: 0, y: -innerR * 0.6 });
  solution.push({ x: 0, y: 0 });

  const ringOrder = Array.from({ length: circuits }, (_, i) => circuits - 1 - i);
  const floors: FloorPolygon[] = [];
  addCircularFloors(floors, innerR, circuits, dr, ringOrder);

  const bounds = computeBounds(walls, floors);
  return {
    id: `chartres-${circuits}`,
    config,
    walls,
    floors,
    solution,
    start,
    end: { x: 0, y: 0 },
    startAngle: -Math.PI / 2,
    bounds,
    cellSize: dr,
    bridges: [],
    stats: {
      cells: circuits * 24 + 1,
      walls: walls.length,
      deadEnds: 0,
      solutionLength: Math.round(computePathLength(solution) / dr),
      maxDistance: circuits + 1,
      topologyLabel: `Unicursale gotico · ${circuits} circuiti`,
    },
  };
}

/**
 * Generates a Roman 4-quadrant square mosaic meander labyrinth (truly unicursal!).
 * Built on an exact odd-sized orthogonal grid so every wall and the solution polyline are 100% exact.
 */
export function generateRomanLabyrinth(config: MazeConfig): MazeResult {
  const half = Math.max(3, Math.min(10, Math.round(config.width / 2)));
  const n = half * 2 + 1;
  // Walk a deterministic 4-quadrant Roman meander (snake inside each quadrant around center)
  // Order of quadrants: Bottom-Left -> Top-Left -> Top-Right -> Bottom-Right -> Center
  const pathCells: [number, number][] = [];
  const visited = Array.from({ length: n }, () => new Uint8Array(n));

  const pushCell = (x: number, y: number) => {
    if (x < 0 || x >= n || y < 0 || y >= n || visited[y][x]) return;
    visited[y][x] = 1;
    pathCells.push([x, y]);
  };

  // Concentric square meander with axis switchbacks (classic Roman serpentine)
  // Build a guaranteed Hamiltonian-like square spiral meander around (half, half)
  for (let layer = 0; layer < half; layer++) {
    const lo = layer;
    const hi = n - 1 - layer;
    if (layer % 2 === 0) {
      // Bottom center -> left -> up -> right -> down to bottom-right -> step inward
      for (let x = half; x >= lo; x--) pushCell(x, hi);
      for (let y = hi - 1; y >= lo; y--) pushCell(lo, y);
      for (let x = lo + 1; x <= hi; x++) pushCell(x, lo);
      for (let y = lo + 1; y <= hi; y++) pushCell(hi, y);
      for (let x = hi - 1; x > half; x--) pushCell(x, hi);
    } else {
      // Step in at bottom-right of center -> right -> up -> left -> down -> back to center
      for (let x = half + 1; x <= hi; x++) pushCell(x, hi);
      for (let y = hi - 1; y >= lo; y--) pushCell(hi, y);
      for (let x = hi - 1; x >= lo; x--) pushCell(x, lo);
      for (let y = lo + 1; y <= hi; y++) pushCell(lo, y);
      for (let x = lo + 1; x <= half; x++) pushCell(x, hi);
    }
  }
  pushCell(half, half);

  return buildOrthogonalPathMaze(config, n, n, pathCells, 'Unicursale romano', `romano-${n}`);
}

/**
 * Generates a clean double-return square or circular unicursal spiral labyrinth.
 */
export function generateSpiralLabyrinth(config: MazeConfig): MazeResult {
  const rings = Math.max(4, Math.min(14, Math.round(config.width * 0.6)));
  const dr = CELL_SIZE;
  const innerR = dr * 1.4;
  const outerR = innerR + rings * dr;
  const walls: WallSegment[] = [];
  const solution: Point2D[] = [];

  // Archimedes spiral walls (2 interleaved arms separated by PI radians -> double return spiral)
  const totalTurns = rings / 2;
  const maxTheta = totalTurns * Math.PI * 2;
  const steps = Math.max(80, Math.round(rings * 42));

  for (let arm = 0; arm < 2; arm++) {
    const offset = arm * Math.PI;
    for (let i = 0; i < steps; i++) {
      const t0 = i / steps;
      const t1 = (i + 1) / steps;
      const th0 = t0 * maxTheta + offset;
      const th1 = t1 * maxTheta + offset;
      const r0 = innerR + t0 * (outerR - innerR);
      const r1 = innerR + t1 * (outerR - innerR);
      walls.push({
        x1: Math.cos(th0) * r0,
        y1: Math.sin(th0) * r0,
        x2: Math.cos(th1) * r1,
        y2: Math.sin(th1) * r1,
        kind: t1 > 0.92 ? 'outer' : 'inner',
      });
    }
  }

  // Outer perimeter closing ring except entrance at theta = maxTheta
  const entAngle = maxTheta + Math.PI * 0.5;
  const gap = Math.min(0.35, (dr * 0.6) / outerR);
  addArcWall(walls, outerR, entAngle + gap, entAngle + Math.PI * 2 - gap, 'outer', 0.85);

  // Solution: spiral inward along arm 0 corridor to center, U-turn at center
  for (let i = steps; i >= 0; i -= 2) {
    const t = i / steps;
    const th = t * maxTheta + Math.PI * 0.5;
    const r = innerR + t * (outerR - innerR);
    solution.push({ x: Math.cos(th) * r, y: Math.sin(th) * r });
  }
  solution.push({ x: 0, y: 0 });

  const ringOrder = Array.from({ length: rings }, (_, i) => rings - 1 - i);
  const floors: FloorPolygon[] = [];
  addCircularFloors(floors, innerR, rings, dr, ringOrder);

  const start = solution[0];
  const bounds = computeBounds(walls, floors);

  return {
    id: `spirale-${rings}`,
    config,
    walls,
    floors,
    solution,
    start,
    end: { x: 0, y: 0 },
    startAngle: Math.atan2(solution[1].y - start.y, solution[1].x - start.x),
    bounds,
    cellSize: dr,
    bridges: [],
    stats: {
      cells: rings * 20 + 1,
      walls: walls.length,
      deadEnds: 0,
      solutionLength: Math.round(computePathLength(solution) / dr),
      maxDistance: rings + 1,
      topologyLabel: `Unicursale spirale · ${rings} anelli`,
    },
  };
}

/**
 * Generates a TRUE random procedural unicursal maze of arbitrary size & shape!
 * Algorithm:
 * 1. Create a masked spanning tree on a half-resolution grid (W x H).
 * 2. Double every active cell into a 2x2 sub-grid of corridors (2W x 2H).
 * 3. Every tree edge connects two adjacent 2x2 blocks along their two parallel lanes,
 *    while the center of the tree edge becomes a thin wall.
 * 4. The resulting graph is a single Hamiltonian cycle through ALL 4*|V| sub-cells!
 * 5. Cut ONE perimeter edge to create adjacent entrance and exit (or split to make
 *    a full continuous walk visiting 100% of every cell with zero dead ends!).
 */
export function generateProceduralUnicursal(config: MazeConfig): MazeResult {
  const rng = createRng(config.seed);
  const bw = Math.max(3, Math.min(20, Math.floor(config.width / 2)));
  const bh = Math.max(3, Math.min(20, Math.floor(config.height / 2)));

  // Step 1: Shape mask on base grid
  const rawActive = new Array<boolean>(bw * bh).fill(false);
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const nx = bw === 1 ? 0 : (x / (bw - 1)) * 2 - 1;
      const ny = bh === 1 ? 0 : (y / (bh - 1)) * 2 - 1;
      rawActive[y * bw + x] = isInsideShape(nx, ny, config.shape);
    }
  }
  const active = keepLargestComponent(rawActive, (idx) => {
    const x = idx % bw;
    const y = Math.floor(idx / bw);
    const out: number[] = [];
    if (x > 0) out.push(idx - 1);
    if (x < bw - 1) out.push(idx + 1);
    if (y > 0) out.push(idx - bw);
    if (y < bh - 1) out.push(idx + bw);
    return out;
  });

  // Fallback if tiny mask left < 2 cells
  const activeIndices: number[] = [];
  for (let i = 0; i < active.length; i++) if (active[i]) activeIndices.push(i);
  if (activeIndices.length < 2) {
    active.fill(true);
    activeIndices.length = 0;
    for (let i = 0; i < active.length; i++) activeIndices.push(i);
  }

  // Step 2: Randomized DFS spanning tree on base grid
  const treeEdges = new Set<string>();
  const edgeKey = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);
  const vis = new Uint8Array(bw * bh);
  const startBase = activeIndices[Math.floor(rng() * activeIndices.length)];
  const stack = [startBase];
  vis[startBase] = 1;

  while (stack.length > 0) {
    const u = stack[stack.length - 1];
    const ux = u % bw;
    const uy = Math.floor(u / bw);
    const cands: number[] = [];
    const dirs = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (const [dx, dy] of dirs) {
      const nx = ux + dx;
      const ny = uy + dy;
      if (nx >= 0 && nx < bw && ny >= 0 && ny < bh) {
        const v = ny * bw + nx;
        if (active[v] && !vis[v]) cands.push(v);
      }
    }
    if (cands.length === 0) {
      stack.pop();
    } else {
      const v = cands[Math.floor(rng() * cands.length)];
      vis[v] = 1;
      treeEdges.add(edgeKey(u, v));
      stack.push(v);
    }
  }

  // Step 3: Build doubled graph (dw x dh) where each active base cell (bx,by) becomes 4 subcells:
  // (2bx, 2by), (2bx+1, 2by), (2bx, 2by+1), (2bx+1, 2by+1)
  const dw = bw * 2;
  const dh = bh * 2;
  const subAdj: number[][] = Array.from({ length: dw * dh }, () => []);
  const subId = (sx: number, sy: number) => sy * dw + sx;
  const linkSub = (a: number, b: number) => {
    subAdj[a].push(b);
    subAdj[b].push(a);
  };

  const hasBaseEdge = (x1: number, y1: number, x2: number, y2: number) => {
    if (x2 < 0 || x2 >= bw || y2 < 0 || y2 >= bh) return false;
    return treeEdges.has(edgeKey(y1 * bw + x1, y2 * bw + x2));
  };

  for (let by = 0; by < bh; by++) {
    for (let bx = 0; bx < bw; bx++) {
      if (!active[by * bw + bx]) continue;
      const tl = subId(bx * 2, by * 2);
      const tr = subId(bx * 2 + 1, by * 2);
      const bl = subId(bx * 2, by * 2 + 1);
      const br = subId(bx * 2 + 1, by * 2 + 1);

      // Connect internal sub-cells whenever there is NO tree edge crossing that side
      if (!hasBaseEdge(bx, by, bx, by - 1)) linkSub(tl, tr); // North side closed -> wrap across top
      if (!hasBaseEdge(bx, by, bx, by + 1)) linkSub(bl, br); // South side closed -> wrap across bottom
      if (!hasBaseEdge(bx, by, bx - 1, by)) linkSub(tl, bl); // West side closed -> wrap across left
      if (!hasBaseEdge(bx, by, bx + 1, by)) linkSub(tr, br); // East side closed -> wrap across right

      // Connect across tree edges (only East and South to avoid duplicates)
      if (hasBaseEdge(bx, by, bx + 1, by)) {
        linkSub(tr, subId((bx + 1) * 2, by * 2));
        linkSub(br, subId((bx + 1) * 2, by * 2 + 1));
      }
      if (hasBaseEdge(bx, by, bx, by + 1)) {
        linkSub(bl, subId(bx * 2, (by + 1) * 2));
        linkSub(br, subId(bx * 2 + 1, (by + 1) * 2));
      }
    }
  }

  // Step 4: Find a perimeter sub-cell to start & break the Hamiltonian cycle into an open unicursal path
  let startSub = -1;
  for (let sy = dh - 1; sy >= 0 && startSub === -1; sy--) {
    for (let sx = 0; sx < dw; sx++) {
      const id = subId(sx, sy);
      if (subAdj[id].length === 2) {
        startSub = id;
        break;
      }
    }
  }

  const ordered: [number, number][] = [];
  if (startSub !== -1) {
    const used = new Uint8Array(dw * dh);
    let curr = startSub;
    while (curr !== -1) {
      used[curr] = 1;
      ordered.push([curr % dw, Math.floor(curr / dw)]);
      const next = subAdj[curr].find((nb) => !used[nb]);
      curr = next !== undefined ? next : -1;
    }
  }

  return buildOrthogonalPathMaze(
    config,
    dw,
    dh,
    ordered,
    'Unicursale procedurale',
    `unicursale-proc-${dw}x${dh}-${config.seed}-${config.shape}`,
  );
}

/**
 * Helper: converts an ordered Hamiltonian path on a (w x h) grid into a complete MazeResult
 * with exact walls, perimeter openings at start and end, floor heatmap distances, and solution.
 */
function buildOrthogonalPathMaze(
  config: MazeConfig,
  w: number,
  h: number,
  pathCells: [number, number][],
  topologyLabel: string,
  id: string,
): MazeResult {
  const cs = CELL_SIZE;
  const ox = -(w * cs) / 2;
  const oy = -(h * cs) / 2;

  const activeSet = new Set<string>();
  const distMap = new Map<string, number>();
  const openEdges = new Set<string>();

  const cKey = (x: number, y: number) => `${x},${y}`;
  const eKey = (x1: number, y1: number, x2: number, y2: number) =>
    x1 < x2 || (x1 === x2 && y1 < y2) ? `${x1},${y1}|${x2},${y2}` : `${x2},${y2}|${x1},${y1}`;

  for (let i = 0; i < pathCells.length; i++) {
    const [x, y] = pathCells[i];
    activeSet.add(cKey(x, y));
    distMap.set(cKey(x, y), i);
    if (i > 0) {
      const [px, py] = pathCells[i - 1];
      openEdges.add(eKey(px, py, x, y));
    }
  }

  const startCell = pathCells[0] ?? [0, 0];
  const endCell = pathCells[pathCells.length - 1] ?? [w - 1, h - 1];

  // Pick open outer edge for start and end if on perimeter
  const pickOuterDir = (cx: number, cy: number): [number, number] | null => {
    const prefs: [number, number][] = [
      [0, 1],
      [0, -1],
      [-1, 0],
      [1, 0],
    ];
    for (const [dx, dy] of prefs) {
      if (!activeSet.has(cKey(cx + dx, cy + dy))) return [dx, dy];
    }
    return null;
  };

  const startOpen = pickOuterDir(startCell[0], startCell[1]);
  const endOpen = pickOuterDir(endCell[0], endCell[1]);

  const walls: WallSegment[] = [];
  const addedWall = new Set<string>();
  const addWall = (x1: number, y1: number, x2: number, y2: number, kind: 'outer' | 'inner') => {
    const k = eKey(Math.round(x1 * 100), Math.round(y1 * 100), Math.round(x2 * 100), Math.round(y2 * 100));
    if (addedWall.has(k)) return;
    addedWall.add(k);
    walls.push({ x1, y1, x2, y2, kind });
  };

  const floors: FloorPolygon[] = [];
  let cellId = 0;

  for (const [x, y] of pathCells) {
    const x0 = ox + x * cs;
    const y0 = oy + y * cs;
    const x1 = x0 + cs;
    const y1 = y0 + cs;

    floors.push({
      points: [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      cellId: cellId++,
      distance: distMap.get(cKey(x, y)) ?? 0,
      isStart: x === startCell[0] && y === startCell[1],
      isEnd: x === endCell[0] && y === endCell[1],
    });

    const sides: { dx: number; dy: number; seg: [number, number, number, number] }[] = [
      { dx: 0, dy: -1, seg: [x0, y0, x1, y0] },
      { dx: 0, dy: 1, seg: [x0, y1, x1, y1] },
      { dx: -1, dy: 0, seg: [x0, y0, x0, y1] },
      { dx: 1, dy: 0, seg: [x1, y0, x1, y1] },
    ];

    for (const s of sides) {
      const nx = x + s.dx;
      const ny = y + s.dy;
      const isStartExit =
        startOpen && x === startCell[0] && y === startCell[1] && s.dx === startOpen[0] && s.dy === startOpen[1];
      const isEndExit =
        endOpen && x === endCell[0] && y === endCell[1] && s.dx === endOpen[0] && s.dy === endOpen[1];
      if (isStartExit || isEndExit) continue;

      if (!activeSet.has(cKey(nx, ny))) {
        addWall(s.seg[0], s.seg[1], s.seg[2], s.seg[3], 'outer');
      } else if (!openEdges.has(eKey(x, y, nx, ny))) {
        addWall(s.seg[0], s.seg[1], s.seg[2], s.seg[3], 'inner');
      }
    }
  }

  const solution: Point2D[] = pathCells.map(([x, y]) => ({
    x: ox + (x + 0.5) * cs,
    y: oy + (y + 0.5) * cs,
  }));

  const start = solution[0] ?? { x: 0, y: 0 };
  const end = solution[solution.length - 1] ?? { x: 0, y: 0 };
  const next = solution[1] ?? end;
  const startAngle = Math.atan2(next.y - start.y, next.x - start.x);

  const bounds = computeBounds(walls, floors);

  return {
    id,
    config,
    walls,
    floors,
    solution,
    start,
    end,
    startAngle,
    bounds,
    cellSize: cs,
    bridges: [],
    stats: {
      cells: pathCells.length,
      walls: walls.length,
      deadEnds: 0,
      solutionLength: pathCells.length,
      maxDistance: Math.max(1, pathCells.length - 1),
      topologyLabel: `${topologyLabel} · 100% celle`,
    },
  };
}

function computePathLength(pts: Point2D[]): number {
  let len = 0;
  for (let i = 1; i < pts.length; i++) {
    len += Math.hypot(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
  }
  return len;
}
