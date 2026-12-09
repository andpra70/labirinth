import {
  BridgeDeck,
  createRng,
  FloorPolygon,
  getAlgorithmMeta,
  MazeConfig,
  MazeResult,
  Point2D,
  WallSegment,
} from './types';
import { isInsideShape, keepLargestComponent } from './masks';
import {
  generateChartresLabyrinth,
  generateCretanLabyrinth,
  generateProceduralUnicursal,
  generateRomanLabyrinth,
  generateSpiralLabyrinth,
} from './unicursal';

const CELL_SIZE = 2.4;

interface GraphEdge {
  id: number;
  a: number;
  b: number; // -1 means outer perimeter wall
  segments: { x1: number; y1: number; x2: number; y2: number }[];
  midpoint: Point2D;
  open: boolean;
}

interface GraphCell {
  id: number;
  center: Point2D;
  polygon: Point2D[];
  edgeIds: number[];
  isPerimeter: boolean;
  isCenter?: boolean;
  gridX?: number;
  gridY?: number;
}

interface MazeGraph {
  cells: GraphCell[];
  edges: GraphEdge[];
  cellSize: number;
}

function makeArcSegments(
  r: number,
  a0: number,
  a1: number,
  maxSegLen = 0.85,
): { x1: number; y1: number; x2: number; y2: number }[] {
  const len = Math.abs(a1 - a0) * r;
  const steps = Math.max(1, Math.ceil(len / maxSegLen));
  const segs: { x1: number; y1: number; x2: number; y2: number }[] = [];
  for (let i = 0; i < steps; i++) {
    const t0 = a0 + ((a1 - a0) * i) / steps;
    const t1 = a0 + ((a1 - a0) * (i + 1)) / steps;
    segs.push({
      x1: Math.cos(t0) * r,
      y1: Math.sin(t0) * r,
      x2: Math.cos(t1) * r,
      y2: Math.sin(t1) * r,
    });
  }
  return segs;
}

/** Build an orthogonal (square) masked graph */
function buildOrthoGraph(w: number, h: number, shape: MazeConfig['shape']): MazeGraph {
  const cs = CELL_SIZE;
  const ox = -(w * cs) / 2;
  const oy = -(h * cs) / 2;

  const rawActive = new Array<boolean>(w * h).fill(false);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const nx = w === 1 ? 0 : (x / (w - 1)) * 2 - 1;
      const ny = h === 1 ? 0 : (y / (h - 1)) * 2 - 1;
      rawActive[y * w + x] = isInsideShape(nx, ny, shape);
    }
  }
  const active = keepLargestComponent(rawActive, (idx) => {
    const x = idx % w;
    const y = Math.floor(idx / w);
    const out: number[] = [];
    if (x > 0) out.push(idx - 1);
    if (x < w - 1) out.push(idx + 1);
    if (y > 0) out.push(idx - w);
    if (y < h - 1) out.push(idx + w);
    return out;
  });

  if (active.filter(Boolean).length < 4) active.fill(true);

  const indexToCell = new Int32Array(w * h).fill(-1);
  const cells: GraphCell[] = [];
  const edges: GraphEdge[] = [];

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const idx = y * w + x;
      if (!active[idx]) continue;
      const id = cells.length;
      indexToCell[idx] = id;
      const x0 = ox + x * cs;
      const y0 = oy + y * cs;
      const x1 = x0 + cs;
      const y1 = y0 + cs;
      cells.push({
        id,
        center: { x: x0 + cs * 0.5, y: y0 + cs * 0.5 },
        polygon: [
          { x: x0, y: y0 },
          { x: x1, y: y0 },
          { x: x1, y: y1 },
          { x: x0, y: y1 },
        ],
        edgeIds: [],
        isPerimeter: false,
        gridX: x,
        gridY: y,
      });
    }
  }

  const addEdge = (a: number, b: number, x1: number, y1: number, x2: number, y2: number) => {
    const eid = edges.length;
    edges.push({
      id: eid,
      a,
      b,
      segments: [{ x1, y1, x2, y2 }],
      midpoint: { x: (x1 + x2) * 0.5, y: (y1 + y2) * 0.5 },
      open: false,
    });
    cells[a].edgeIds.push(eid);
    if (b >= 0) cells[b].edgeIds.push(eid);
    else cells[a].isPerimeter = true;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const a = indexToCell[y * w + x];
      if (a < 0) continue;
      const x0 = ox + x * cs;
      const y0 = oy + y * cs;
      const x1 = x0 + cs;
      const y1 = y0 + cs;

      // North
      if (y === 0 || indexToCell[(y - 1) * w + x] < 0) {
        addEdge(a, -1, x0, y0, x1, y0);
      }
      // West
      if (x === 0 || indexToCell[y * w + (x - 1)] < 0) {
        addEdge(a, -1, x0, y0, x0, y1);
      }
      // East
      const east = x + 1 < w ? indexToCell[y * w + (x + 1)] : -1;
      addEdge(a, east, x1, y0, x1, y1);
      // South
      const south = y + 1 < h ? indexToCell[(y + 1) * w + x] : -1;
      addEdge(a, south, x0, y1, x1, y1);
    }
  }

  return { cells, edges, cellSize: cs };
}

/** Build a Polar (Theta / circular concentric) graph with adaptive angular subdivision */
function buildPolarGraph(ringsCount: number): MazeGraph {
  const rings = Math.max(3, Math.min(20, Math.round(ringsCount * 0.65)));
  const dr = CELL_SIZE;
  const cells: GraphCell[] = [];
  const edges: GraphEdge[] = [];

  // Ring 0 is single central circular cell
  const ringCounts: number[] = [1];
  for (let r = 1; r <= rings; r++) {
    const innerCircumference = 2 * Math.PI * (r * dr);
    const prev = ringCounts[r - 1];
    const ratio = Math.round(innerCircumference / (prev * dr));
    const mult = r === 1 ? 6 : ratio >= 2 ? 2 : 1;
    ringCounts.push(prev * mult);
  }

  const ringOffsets: number[] = [];
  for (let r = 0; r <= rings; r++) {
    ringOffsets.push(cells.length);
    const count = ringCounts[r];
    if (r === 0) {
      const poly: Point2D[] = [];
      const steps = 18;
      for (let s = 0; s < steps; s++) {
        const a = (s / steps) * Math.PI * 2;
        poly.push({ x: Math.cos(a) * dr, y: Math.sin(a) * dr });
      }
      cells.push({
        id: 0,
        center: { x: 0, y: 0 },
        polygon: poly,
        edgeIds: [],
        isPerimeter: false,
        isCenter: true,
      });
    } else {
      const r0 = r * dr;
      const r1 = (r + 1) * dr;
      const step = (Math.PI * 2) / count;
      for (let i = 0; i < count; i++) {
        const a0 = i * step;
        const a1 = (i + 1) * step;
        const am = (a0 + a1) * 0.5;
        const rm = (r0 + r1) * 0.5;
        cells.push({
          id: cells.length,
          center: { x: Math.cos(am) * rm, y: Math.sin(am) * rm },
          polygon: [
            { x: Math.cos(a0) * r0, y: Math.sin(a0) * r0 },
            { x: Math.cos(a1) * r0, y: Math.sin(a1) * r0 },
            { x: Math.cos(a1) * r1, y: Math.sin(a1) * r1 },
            { x: Math.cos(a0) * r1, y: Math.sin(a0) * r1 },
          ],
          edgeIds: [],
          isPerimeter: r === rings,
        });
      }
    }
  }

  const addEdge = (
    a: number,
    b: number,
    segments: { x1: number; y1: number; x2: number; y2: number }[],
    midpoint: Point2D,
  ) => {
    const eid = edges.length;
    edges.push({ id: eid, a, b, segments, midpoint, open: false });
    cells[a].edgeIds.push(eid);
    if (b >= 0) cells[b].edgeIds.push(eid);
    else cells[a].isPerimeter = true;
  };

  for (let r = 1; r <= rings; r++) {
    const count = ringCounts[r];
    const prevCount = ringCounts[r - 1];
    const ratio = count / prevCount;
    const step = (Math.PI * 2) / count;
    const r0 = r * dr;
    const r1 = (r + 1) * dr;

    for (let i = 0; i < count; i++) {
      const currId = ringOffsets[r] + i;
      const a0 = i * step;
      const a1 = (i + 1) * step;
      const am = (a0 + a1) * 0.5;

      // Inward radial neighbor (parent in ring r - 1)
      const parentIdx = r === 1 ? 0 : Math.floor(i / ratio);
      const parentId = ringOffsets[r - 1] + parentIdx;
      addEdge(currId, parentId, makeArcSegments(r0, a0, a1, 0.75), {
        x: Math.cos(am) * r0,
        y: Math.sin(am) * r0,
      });

      // CW angular neighbor in same ring
      const nextId = ringOffsets[r] + ((i + 1) % count);
      addEdge(
        currId,
        nextId,
        [
          {
            x1: Math.cos(a1) * r0,
            y1: Math.sin(a1) * r0,
            x2: Math.cos(a1) * r1,
            y2: Math.sin(a1) * r1,
          },
        ],
        { x: Math.cos(a1) * ((r0 + r1) * 0.5), y: Math.sin(a1) * ((r0 + r1) * 0.5) },
      );

      // Outer perimeter arc on outermost ring
      if (r === rings) {
        addEdge(currId, -1, makeArcSegments(r1, a0, a1, 0.75), {
          x: Math.cos(am) * r1,
          y: Math.sin(am) * r1,
        });
      }
    }
  }

  return { cells, edges, cellSize: dr };
}

/** Build a Hexagonal (Sigma) masked graph (pointy-top hexagons, odd-r offset) */
function buildHexGraph(w: number, h: number, shape: MazeConfig['shape']): MazeGraph {
  const radius = CELL_SIZE * 0.68;
  const hexW = Math.sqrt(3) * radius;
  const hexH = 2 * radius;
  const vertStep = hexH * 0.75;

  const totalW = w * hexW + hexW * 0.5;
  const totalH = (h - 1) * vertStep + hexH;
  const ox = -totalW / 2 + hexW / 2;
  const oy = -totalH / 2 + radius;

  const rawActive = new Array<boolean>(w * h).fill(false);
  const centers: Point2D[] = new Array(w * h);

  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const idx = r * w + c;
      const cx = ox + c * hexW + (r % 2 === 1 ? hexW * 0.5 : 0);
      const cy = oy + r * vertStep;
      centers[idx] = { x: cx, y: cy };
      const nx = totalW > 0 ? (cx / (totalW * 0.5)) : 0;
      const ny = totalH > 0 ? (cy / (totalH * 0.5)) : 0;
      rawActive[idx] = isInsideShape(nx, ny, shape);
    }
  }

  const neighborCoords = (c: number, r: number): [number, number][] => {
    // 6 neighbors matching pointy-top hex edge order starting at -30 deg..+30 deg (East = 0)
    const odd = r % 2 === 1;
    return odd
      ? [
          [c + 1, r],     // 0: E
          [c + 1, r + 1], // 1: SE
          [c, r + 1],     // 2: SW
          [c - 1, r],     // 3: W
          [c, r - 1],     // 4: NW
          [c + 1, r - 1], // 5: NE
        ]
      : [
          [c + 1, r],     // 0: E
          [c, r + 1],     // 1: SE
          [c - 1, r + 1], // 2: SW
          [c - 1, r],     // 3: W
          [c - 1, r - 1], // 4: NW
          [c, r - 1],     // 5: NE
        ];
  };

  const active = keepLargestComponent(rawActive, (idx) => {
    const c = idx % w;
    const r = Math.floor(idx / w);
    const out: number[] = [];
    for (const [nc, nr] of neighborCoords(c, r)) {
      if (nc >= 0 && nc < w && nr >= 0 && nr < h) out.push(nr * w + nc);
    }
    return out;
  });

  if (active.filter(Boolean).length < 4) active.fill(true);

  const indexToCell = new Int32Array(w * h).fill(-1);
  const cells: GraphCell[] = [];
  const edges: GraphEdge[] = [];

  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const idx = r * w + c;
      if (!active[idx]) continue;
      const id = cells.length;
      indexToCell[idx] = id;
      const ctr = centers[idx];
      const poly: Point2D[] = [];
      for (let i = 0; i < 6; i++) {
        // Pointy top: corner 0 at -30 deg, corner 1 at +30 deg -> edge 0 faces East (0 deg)
        const a = (Math.PI / 180) * (60 * i - 30);
        poly.push({ x: ctr.x + Math.cos(a) * radius, y: ctr.y + Math.sin(a) * radius });
      }
      cells.push({
        id,
        center: ctr,
        polygon: poly,
        edgeIds: [],
        isPerimeter: false,
        gridX: c,
        gridY: r,
      });
    }
  }

  for (let r = 0; r < h; r++) {
    for (let c = 0; c < w; c++) {
      const a = indexToCell[r * w + c];
      if (a < 0) continue;
      const nbs = neighborCoords(c, r);
      const poly = cells[a].polygon;
      for (let dir = 0; dir < 6; dir++) {
        const [nc, nr] = nbs[dir];
        const b = nc >= 0 && nc < w && nr >= 0 && nr < h ? indexToCell[nr * w + nc] : -1;
        if (b >= 0 && b < a) continue; // already added from lower id
        const p0 = poly[dir];
        const p1 = poly[(dir + 1) % 6];
        const eid = edges.length;
        edges.push({
          id: eid,
          a,
          b,
          segments: [{ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y }],
          midpoint: { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 },
          open: false,
        });
        cells[a].edgeIds.push(eid);
        if (b >= 0) cells[b].edgeIds.push(eid);
        else cells[a].isPerimeter = true;
      }
    }
  }

  return { cells, edges, cellSize: hexW * 0.9 };
}

/** Build a Triangular (Delta) masked graph (alternating upright & inverted equilateral triangles) */
function buildTriGraph(w: number, h: number, shape: MazeConfig['shape']): MazeGraph {
  const cols = Math.max(6, Math.round(w * 1.45));
  const rows = Math.max(4, h);
  const side = CELL_SIZE * 1.35;
  const triH = (Math.sqrt(3) / 2) * side;
  const halfSide = side * 0.5;

  const totalW = (cols + 1) * halfSide;
  const totalH = rows * triH;
  const ox = -totalW / 2;
  const oy = -totalH / 2;

  const isUp = (c: number, r: number) => (c + r) % 2 === 0;

  const rawActive = new Array<boolean>(cols * rows).fill(false);
  const polys: Point2D[][] = new Array(cols * rows);
  const centers: Point2D[] = new Array(cols * rows);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const xLeft = ox + c * halfSide;
      const yTop = oy + r * triH;
      const up = isUp(c, r);
      const p: Point2D[] = up
        ? [
            { x: xLeft + halfSide, y: yTop },           // top apex
            { x: xLeft + side, y: yTop + triH },        // bottom-right
            { x: xLeft, y: yTop + triH },               // bottom-left
          ]
        : [
            { x: xLeft, y: yTop },                      // top-left
            { x: xLeft + side, y: yTop },               // top-right
            { x: xLeft + halfSide, y: yTop + triH },    // bottom apex
          ];
      polys[idx] = p;
      const cx = (p[0].x + p[1].x + p[2].x) / 3;
      const cy = (p[0].y + p[1].y + p[2].y) / 3;
      centers[idx] = { x: cx, y: cy };
      const nx = totalW > 0 ? cx / (totalW * 0.48) : 0;
      const ny = totalH > 0 ? cy / (totalH * 0.48) : 0;
      rawActive[idx] = isInsideShape(nx, ny, shape);
    }
  }

  const neighborCoords = (c: number, r: number): [number, number][] => {
    if (isUp(c, r)) {
      return [
        [c + 1, r], // edge 0->1 (right slope)
        [c, r + 1], // edge 1->2 (bottom base)
        [c - 1, r], // edge 2->0 (left slope)
      ];
    }
    return [
      [c, r - 1], // edge 0->1 (top base)
      [c + 1, r], // edge 1->2 (right slope)
      [c - 1, r], // edge 2->0 (left slope)
    ];
  };

  const active = keepLargestComponent(rawActive, (idx) => {
    const c = idx % cols;
    const r = Math.floor(idx / cols);
    const out: number[] = [];
    for (const [nc, nr] of neighborCoords(c, r)) {
      if (nc >= 0 && nc < cols && nr >= 0 && nr < rows) out.push(nr * cols + nc);
    }
    return out;
  });

  if (active.filter(Boolean).length < 6) active.fill(true);

  const indexToCell = new Int32Array(cols * rows).fill(-1);
  const cells: GraphCell[] = [];
  const edges: GraphEdge[] = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      if (!active[idx]) continue;
      const id = cells.length;
      indexToCell[idx] = id;
      cells.push({
        id,
        center: centers[idx],
        polygon: polys[idx],
        edgeIds: [],
        isPerimeter: false,
        gridX: c,
        gridY: r,
      });
    }
  }

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const a = indexToCell[r * cols + c];
      if (a < 0) continue;
      const nbs = neighborCoords(c, r);
      const poly = cells[a].polygon;
      for (let dir = 0; dir < 3; dir++) {
        const [nc, nr] = nbs[dir];
        const b = nc >= 0 && nc < cols && nr >= 0 && nr < rows ? indexToCell[nr * cols + nc] : -1;
        if (b >= 0 && b < a) continue;
        const p0 = poly[dir];
        const p1 = poly[(dir + 1) % 3];
        const eid = edges.length;
        edges.push({
          id: eid,
          a,
          b,
          segments: [{ x1: p0.x, y1: p0.y, x2: p1.x, y2: p1.y }],
          midpoint: { x: (p0.x + p1.x) * 0.5, y: (p0.y + p1.y) * 0.5 },
          open: false,
        });
        cells[a].edgeIds.push(eid);
        if (b >= 0) cells[b].edgeIds.push(eid);
        else cells[a].isPerimeter = true;
      }
    }
  }

  return { cells, edges, cellSize: triH * 0.72 };
}

function otherCell(e: GraphEdge, cellId: number): number {
  return e.a === cellId ? e.b : e.a;
}

function shuffle<T>(arr: T[], rng: () => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

// ============================================================================
// GENERIC GRAPH CARVING ALGORITHMS
// ============================================================================

function carveBacktracker(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const vis = new Uint8Array(n);
  const start = Math.floor(rng() * n);
  const stack = [start];
  vis[start] = 1;

  while (stack.length > 0) {
    const u = stack[stack.length - 1];
    const cands: GraphEdge[] = [];
    for (const eid of graph.cells[u].edgeIds) {
      const e = graph.edges[eid];
      const v = otherCell(e, u);
      if (v >= 0 && !vis[v]) cands.push(e);
    }
    if (cands.length === 0) {
      stack.pop();
    } else {
      const e = cands[Math.floor(rng() * cands.length)];
      e.open = true;
      const v = otherCell(e, u);
      vis[v] = 1;
      stack.push(v);
    }
  }
}

function carvePrim(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const vis = new Uint8Array(n);
  const start = Math.floor(rng() * n);
  vis[start] = 1;
  const frontier: number[] = [];

  for (const eid of graph.cells[start].edgeIds) {
    if (otherCell(graph.edges[eid], start) >= 0) frontier.push(eid);
  }

  while (frontier.length > 0) {
    const pick = Math.floor(rng() * frontier.length);
    const eid = frontier[pick];
    frontier[pick] = frontier[frontier.length - 1];
    frontier.pop();

    const e = graph.edges[eid];
    if (e.b < 0) continue;
    const va = vis[e.a];
    const vb = vis[e.b];
    if (va === vb) continue;
    e.open = true;
    const next = va ? e.b : e.a;
    vis[next] = 1;
    for (const neid of graph.cells[next].edgeIds) {
      const ne = graph.edges[neid];
      const nb = otherCell(ne, next);
      if (nb >= 0 && !vis[nb]) frontier.push(neid);
    }
  }
}

function carveKruskal(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const parent = new Int32Array(n);
  const rank = new Uint8Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;

  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };

  const internal = graph.edges.filter((e) => e.b >= 0);
  shuffle(internal, rng);

  for (const e of internal) {
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) {
      e.open = true;
      if (rank[ra] < rank[rb]) parent[ra] = rb;
      else if (rank[ra] > rank[rb]) parent[rb] = ra;
      else {
        parent[rb] = ra;
        rank[ra]++;
      }
    }
  }
}

function carveAldousBroder(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const vis = new Uint8Array(n);
  let curr = Math.floor(rng() * n);
  vis[curr] = 1;
  let remaining = n - 1;
  // Safety cap for huge graphs so UI stays instant
  const maxSteps = n * 450;
  let steps = 0;

  while (remaining > 0 && steps < maxSteps) {
    steps++;
    const eids = graph.cells[curr].edgeIds;
    const internal = eids.filter((id) => otherCell(graph.edges[id], curr) >= 0);
    if (internal.length === 0) break;
    const eid = internal[Math.floor(rng() * internal.length)];
    const e = graph.edges[eid];
    const next = otherCell(e, curr);
    if (!vis[next]) {
      vis[next] = 1;
      e.open = true;
      remaining--;
    }
    curr = next;
  }

  // If safety cap hit on giant grid, finish cleanly with Kruskal-like link
  if (remaining > 0) {
    for (const e of graph.edges) {
      if (e.b >= 0 && vis[e.a] !== vis[e.b]) {
        e.open = true;
        vis[e.a] = 1;
        vis[e.b] = 1;
      }
    }
  }
}

function carveWilson(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const inTree = new Uint8Array(n);
  const first = Math.floor(rng() * n);
  inTree[first] = 1;
  let remaining = n - 1;

  const unvisitedOrder = Array.from({ length: n }, (_, i) => i);
  shuffle(unvisitedOrder, rng);
  let cursor = 0;
  const nextEdge = new Int32Array(n).fill(-1);

  while (remaining > 0 && cursor < n) {
    while (cursor < n && inTree[unvisitedOrder[cursor]]) cursor++;
    if (cursor >= n) break;
    const start = unvisitedOrder[cursor];
    let curr = start;
    let guard = 0;
    while (!inTree[curr] && guard < n * 200) {
      guard++;
      const internal = graph.cells[curr].edgeIds.filter(
        (id) => otherCell(graph.edges[id], curr) >= 0,
      );
      if (internal.length === 0) break;
      const eid = internal[Math.floor(rng() * internal.length)];
      nextEdge[curr] = eid;
      curr = otherCell(graph.edges[eid], curr);
    }
    if (!inTree[curr]) {
      // Fallback for extreme random walk guard
      carveKruskalRemaining(graph, inTree, rng);
      break;
    }
    // Commit loop-erased walk
    curr = start;
    while (!inTree[curr]) {
      inTree[curr] = 1;
      remaining--;
      const eid = nextEdge[curr];
      const e = graph.edges[eid];
      e.open = true;
      curr = otherCell(e, curr);
    }
  }
}

function carveKruskalRemaining(graph: MazeGraph, vis: Uint8Array, rng: () => number) {
  const internal = shuffle(graph.edges.filter((e) => e.b >= 0), rng);
  let changed = true;
  while (changed) {
    changed = false;
    for (const e of internal) {
      if (vis[e.a] !== vis[e.b]) {
        e.open = true;
        vis[e.a] = 1;
        vis[e.b] = 1;
        changed = true;
      }
    }
  }
}

function carveHuntAndKill(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const vis = new Uint8Array(n);
  let curr = Math.floor(rng() * n);
  vis[curr] = 1;

  while (curr !== -1) {
    const cands = graph.cells[curr].edgeIds.filter((id) => {
      const nb = otherCell(graph.edges[id], curr);
      return nb >= 0 && !vis[nb];
    });
    if (cands.length > 0) {
      const eid = cands[Math.floor(rng() * cands.length)];
      graph.edges[eid].open = true;
      curr = otherCell(graph.edges[eid], curr);
      vis[curr] = 1;
    } else {
      curr = -1;
      for (let i = 0; i < n; i++) {
        if (vis[i]) continue;
        const visitedNbs = graph.cells[i].edgeIds.filter((id) => {
          const nb = otherCell(graph.edges[id], i);
          return nb >= 0 && vis[nb];
        });
        if (visitedNbs.length > 0) {
          const eid = visitedNbs[Math.floor(rng() * visitedNbs.length)];
          graph.edges[eid].open = true;
          vis[i] = 1;
          curr = i;
          break;
        }
      }
    }
  }
}

function carveGrowingTree(graph: MazeGraph, rng: () => number, newestBias = 0.5) {
  const n = graph.cells.length;
  const vis = new Uint8Array(n);
  const start = Math.floor(rng() * n);
  vis[start] = 1;
  const active = [start];

  while (active.length > 0) {
    const idx = rng() < newestBias ? active.length - 1 : Math.floor(rng() * active.length);
    const u = active[idx];
    const cands = graph.cells[u].edgeIds.filter((id) => {
      const nb = otherCell(graph.edges[id], u);
      return nb >= 0 && !vis[nb];
    });
    if (cands.length > 0) {
      const eid = cands[Math.floor(rng() * cands.length)];
      graph.edges[eid].open = true;
      const v = otherCell(graph.edges[eid], u);
      vis[v] = 1;
      active.push(v);
    } else {
      active.splice(idx, 1);
    }
  }
}

// ============================================================================
// ORTHOGONAL SPECIALTY ALGORITHMS (Binary Tree, Sidewinder, Eller, Rec. Div, Rooms)
// ============================================================================

function buildOrthoLookup(graph: MazeGraph) {
  const byCoord = new Map<string, number>();
  let maxX = 0;
  let maxY = 0;
  for (const c of graph.cells) {
    if (c.gridX !== undefined && c.gridY !== undefined) {
      byCoord.set(`${c.gridX},${c.gridY}`, c.id);
      if (c.gridX > maxX) maxX = c.gridX;
      if (c.gridY > maxY) maxY = c.gridY;
    }
  }
  const edgeBetween = (a: number, b: number): GraphEdge | undefined => {
    for (const eid of graph.cells[a].edgeIds) {
      const e = graph.edges[eid];
      if ((e.a === a && e.b === b) || (e.a === b && e.b === a)) return e;
    }
    return undefined;
  };
  return { byCoord, maxX, maxY, edgeBetween };
}

function ensureFullyConnected(graph: MazeGraph, rng: () => number) {
  const n = graph.cells.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (const e of graph.edges) {
    if (e.open && e.b >= 0) {
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  const closed = shuffle(graph.edges.filter((e) => !e.open && e.b >= 0), rng);
  for (const e of closed) {
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) {
      e.open = true;
      parent[ra] = rb;
    }
  }
}

function carveBinaryTree(graph: MazeGraph, rng: () => number) {
  const { byCoord, edgeBetween } = buildOrthoLookup(graph);
  for (const c of graph.cells) {
    const x = c.gridX ?? 0;
    const y = c.gridY ?? 0;
    const north = byCoord.get(`${x},${y - 1}`);
    const east = byCoord.get(`${x + 1},${y}`);
    const opts: number[] = [];
    if (north !== undefined) opts.push(north);
    if (east !== undefined) opts.push(east);
    if (opts.length > 0) {
      const pick = opts[Math.floor(rng() * opts.length)];
      const e = edgeBetween(c.id, pick);
      if (e) e.open = true;
    }
  }
  ensureFullyConnected(graph, rng);
}

function carveSidewinder(graph: MazeGraph, rng: () => number) {
  const { byCoord, maxX, maxY, edgeBetween } = buildOrthoLookup(graph);
  for (let y = 0; y <= maxY; y++) {
    let run: number[] = [];
    for (let x = 0; x <= maxX; x++) {
      const id = byCoord.get(`${x},${y}`);
      if (id === undefined) {
        if (run.length > 0) {
          closeRun(run, y, byCoord, graph, edgeBetween, rng);
          run = [];
        }
        continue;
      }
      run.push(id);
      const east = byCoord.get(`${x + 1},${y}`);
      const hasNorth = run.some((rid) => {
        const rc = graph.cells[rid];
        return byCoord.has(`${rc.gridX},${(rc.gridY ?? 0) - 1}`);
      });
      const shouldClose = east === undefined || (hasNorth && rng() < 0.5);
      if (shouldClose) {
        closeRun(run, y, byCoord, graph, edgeBetween, rng);
        run = [];
      } else {
        const e = edgeBetween(id, east);
        if (e) e.open = true;
      }
    }
  }
  ensureFullyConnected(graph, rng);
}

function closeRun(
  run: number[],
  y: number,
  byCoord: Map<string, number>,
  graph: MazeGraph,
  edgeBetween: (a: number, b: number) => GraphEdge | undefined,
  rng: () => number,
) {
  const northCands = run.filter((rid) => byCoord.has(`${graph.cells[rid].gridX},${y - 1}`));
  if (northCands.length > 0) {
    const pick = northCands[Math.floor(rng() * northCands.length)];
    const nb = byCoord.get(`${graph.cells[pick].gridX},${y - 1}`)!;
    const e = edgeBetween(pick, nb);
    if (e) e.open = true;
  }
}

function carveEller(graph: MazeGraph, rng: () => number) {
  const { byCoord, maxX, maxY, edgeBetween } = buildOrthoLookup(graph);
  let nextSet = 1;
  let rowSets = new Map<number, number>(); // cellId -> setId

  for (let y = 0; y <= maxY; y++) {
    const rowCells: number[] = [];
    for (let x = 0; x <= maxX; x++) {
      const id = byCoord.get(`${x},${y}`);
      if (id !== undefined) {
        rowCells.push(id);
        if (!rowSets.has(id)) rowSets.set(id, nextSet++);
      }
    }
    const isLast = y === maxY;

    // Horizontal merges
    for (let i = 0; i < rowCells.length - 1; i++) {
      const a = rowCells[i];
      const b = rowCells[i + 1];
      if ((graph.cells[b].gridX ?? 0) !== (graph.cells[a].gridX ?? 0) + 1) continue;
      const sa = rowSets.get(a)!;
      const sb = rowSets.get(b)!;
      if (sa !== sb && (isLast || rng() < 0.5)) {
        const e = edgeBetween(a, b);
        if (e) e.open = true;
        for (const [cid, sid] of rowSets.entries()) {
          if (sid === sb) rowSets.set(cid, sa);
        }
      }
    }

    if (!isLast) {
      const nextRowSets = new Map<number, number>();
      const groups = new Map<number, number[]>();
      for (const id of rowCells) {
        const sid = rowSets.get(id)!;
        if (!groups.has(sid)) groups.set(sid, []);
        groups.get(sid)!.push(id);
      }
      for (const [sid, members] of groups.entries()) {
        const withSouth = members.filter((id) => byCoord.has(`${graph.cells[id].gridX},${y + 1}`));
        if (withSouth.length === 0) continue;
        shuffle(withSouth, rng);
        const count = 1 + Math.floor(rng() * Math.min(2, withSouth.length));
        for (let k = 0; k < count; k++) {
          const cid = withSouth[k];
          const south = byCoord.get(`${graph.cells[cid].gridX},${y + 1}`)!;
          const e = edgeBetween(cid, south);
          if (e) e.open = true;
          nextRowSets.set(south, sid);
        }
      }
      rowSets = nextRowSets;
    }
  }
  ensureFullyConnected(graph, rng);
}

function carveRecursiveDivision(graph: MazeGraph, rng: () => number, w: number, h: number, isRect: boolean) {
  if (!isRect) {
    // Open all internal edges inside the mask, then recursively divide bounding boxes & reconnect safely
  }
  const { byCoord, edgeBetween } = buildOrthoLookup(graph);
  for (const e of graph.edges) {
    if (e.b >= 0) e.open = true;
  }

  const divide = (x: number, y: number, rw: number, rh: number) => {
    if (rw <= 1 || rh <= 1) return;
    const horizontal = rw < rh ? true : rh < rw ? false : rng() < 0.5;
    if (horizontal) {
      const wy = y + Math.floor(rng() * (rh - 1));
      const passageX = x + Math.floor(rng() * rw);
      for (let cx = x; cx < x + rw; cx++) {
        if (cx === passageX) continue;
        const a = byCoord.get(`${cx},${wy}`);
        const b = byCoord.get(`${cx},${wy + 1}`);
        if (a !== undefined && b !== undefined) {
          const e = edgeBetween(a, b);
          if (e) e.open = false;
        }
      }
      divide(x, y, rw, wy - y + 1);
      divide(x, wy + 1, rw, y + rh - wy - 1);
    } else {
      const wx = x + Math.floor(rng() * (rw - 1));
      const passageY = y + Math.floor(rng() * rh);
      for (let cy = y; cy < y + rh; cy++) {
        if (cy === passageY) continue;
        const a = byCoord.get(`${wx},${cy}`);
        const b = byCoord.get(`${wx + 1},${cy}`);
        if (a !== undefined && b !== undefined) {
          const e = edgeBetween(a, b);
          if (e) e.open = false;
        }
      }
      divide(x, y, wx - x + 1, rh);
      divide(wx + 1, y, x + rw - wx - 1, rh);
    }
  };

  divide(0, 0, w, h);
  if (!isRect) ensureFullyConnected(graph, rng);
}

function carveRoomsAndCorridors(graph: MazeGraph, rng: () => number, w: number, h: number) {
  // Start with recursive backtracker corridors
  carveBacktracker(graph, rng);
  const { byCoord, edgeBetween } = buildOrthoLookup(graph);

  // Carve open rectangular architectural rooms
  const targetRooms = Math.max(2, Math.min(8, Math.floor((w * h) / 48)));
  for (let i = 0; i < targetRooms; i++) {
    const rw = 2 + Math.floor(rng() * Math.min(3, Math.max(1, Math.floor(w / 4))));
    const rh = 2 + Math.floor(rng() * Math.min(3, Math.max(1, Math.floor(h / 4))));
    const rx = 1 + Math.floor(rng() * Math.max(1, w - rw - 2));
    const ry = 1 + Math.floor(rng() * Math.max(1, h - rh - 2));
    for (let y = ry; y < ry + rh; y++) {
      for (let x = rx; x < rx + rw; x++) {
        const a = byCoord.get(`${x},${y}`);
        if (a === undefined) continue;
        if (x + 1 < rx + rw) {
          const b = byCoord.get(`${x + 1},${y}`);
          if (b !== undefined) {
            const e = edgeBetween(a, b);
            if (e) e.open = true;
          }
        }
        if (y + 1 < ry + rh) {
          const b = byCoord.get(`${x},${y + 1}`);
          if (b !== undefined) {
            const e = edgeBetween(a, b);
            if (e) e.open = true;
          }
        }
      }
    }
  }
}

/** Removes a fraction (0..1) of dead ends by opening a random closed internal wall */
function applyBraiding(graph: MazeGraph, fraction: number, rng: () => number) {
  if (fraction <= 0) return;
  const deadEnds: number[] = [];
  for (const c of graph.cells) {
    const openCount = c.edgeIds.reduce((acc, id) => acc + (graph.edges[id].open ? 1 : 0), 0);
    if (openCount === 1) deadEnds.push(c.id);
  }
  shuffle(deadEnds, rng);

  for (const cid of deadEnds) {
    if (rng() > fraction) continue;
    const c = graph.cells[cid];
    const openNow = c.edgeIds.reduce((acc, id) => acc + (graph.edges[id].open ? 1 : 0), 0);
    if (openNow > 1) continue;
    const closedInternal = c.edgeIds.filter((id) => {
      const e = graph.edges[id];
      return !e.open && e.b >= 0;
    });
    if (closedInternal.length === 0) continue;
    // Prefer connecting to another dead-end for cleaner loops
    const deadNeighbor = closedInternal.filter((id) => {
      const nb = otherCell(graph.edges[id], cid);
      const nbOpen = graph.cells[nb].edgeIds.reduce(
        (acc, eid) => acc + (graph.edges[eid].open ? 1 : 0),
        0,
      );
      return nbOpen === 1;
    });
    const pool = deadNeighbor.length > 0 ? deadNeighbor : closedInternal;
    graph.edges[pool[Math.floor(rng() * pool.length)]].open = true;
  }
}

/** BFS shortest paths from source cell */
function bfs(graph: MazeGraph, source: number) {
  const n = graph.cells.length;
  const dist = new Int32Array(n).fill(-1);
  const prevCell = new Int32Array(n).fill(-1);
  const prevEdge = new Int32Array(n).fill(-1);
  const queue = [source];
  dist[source] = 0;
  let head = 0;
  let farthest = source;

  while (head < queue.length) {
    const u = queue[head++];
    if (dist[u] > dist[farthest]) farthest = u;
    for (const eid of graph.cells[u].edgeIds) {
      const e = graph.edges[eid];
      if (!e.open || e.b < 0) continue;
      const v = otherCell(e, u);
      if (dist[v] === -1) {
        dist[v] = dist[u] + 1;
        prevCell[v] = u;
        prevEdge[v] = eid;
        queue.push(v);
      }
    }
  }
  return { dist, prevCell, prevEdge, farthest };
}

/** Special generator: Weave maze with elevated overpass bridges and underpasses */
function generateWeaveMaze(config: MazeConfig): MazeResult {
  const rng = createRng(config.seed);
  const w = Math.max(7, Math.min(30, config.width));
  const h = Math.max(7, Math.min(30, config.height));
  const graph = buildOrthoGraph(w, h, 'rettangolo');

  // Step 1: Identify candidate straight bridge crossings on interior cells
  const bridges: BridgeDeck[] = [];
  const bridgeCells = new Set<number>();
  const { byCoord, edgeBetween } = buildOrthoLookup(graph);

  const candidates: { x: number; y: number; horizontal: boolean }[] = [];
  for (let y = 2; y < h - 2; y += 2) {
    for (let x = 2; x < w - 2; x += 2) {
      candidates.push({ x, y, horizontal: rng() < 0.5 });
    }
  }
  shuffle(candidates, rng);
  const maxBridges = Math.max(2, Math.min(18, Math.floor((w * h) / 26)));

  for (const cand of candidates) {
    if (bridges.length >= maxBridges) break;
    const cid = byCoord.get(`${cand.x},${cand.y}`);
    if (cid === undefined) continue;
    const nId = byCoord.get(`${cand.x},${cand.y - 1}`)!;
    const sId = byCoord.get(`${cand.x},${cand.y + 1}`)!;
    const wId = byCoord.get(`${cand.x - 1},${cand.y}`)!;
    const eId = byCoord.get(`${cand.x + 1},${cand.y}`)!;
    if ([cid, nId, sId, wId, eId].some((id) => bridgeCells.has(id))) continue;

    // Open BOTH perpendicular corridors through this crossing
    edgeBetween(cid, nId)!.open = true;
    edgeBetween(cid, sId)!.open = true;
    edgeBetween(cid, wId)!.open = true;
    edgeBetween(cid, eId)!.open = true;
    bridgeCells.add(cid);
    const ctr = graph.cells[cid].center;
    bridges.push({
      x: ctr.x,
      y: ctr.y,
      width: CELL_SIZE * 0.78,
      length: CELL_SIZE * 1.18,
      horizontal: cand.horizontal,
    });
  }

  // Step 2: Finish spanning connectivity with Randomized DFS / Kruskal hybrid
  const n = graph.cells.length;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x: number): number => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  for (const e of graph.edges) {
    if (e.open && e.b >= 0) {
      const ra = find(e.a);
      const rb = find(e.b);
      if (ra !== rb) parent[ra] = rb;
    }
  }
  const remaining = shuffle(graph.edges.filter((e) => !e.open && e.b >= 0), rng);
  for (const e of remaining) {
    const ra = find(e.a);
    const rb = find(e.b);
    if (ra !== rb) {
      e.open = true;
      parent[ra] = rb;
    }
  }

  if (config.braidPercent > 0) {
    applyBraiding(graph, config.braidPercent / 100, rng);
  }

  const res = finalizeGraphToResult(
    graph,
    config,
    bridges,
    `Intrecciato · ${bridges.length} ponti`,
  );

  // Add subtle elevated bridge guard-rails so crossings read unmistakably in 2D & 3D
  for (const br of bridges) {
    const halfL = br.length * 0.48;
    const halfW = br.width * 0.5;
    if (br.horizontal) {
      res.walls.push(
        { x1: br.x - halfL, y1: br.y - halfW, x2: br.x + halfL, y2: br.y - halfW, kind: 'bridge-rail', elevation: 0.72, heightScale: 0.28 },
        { x1: br.x - halfL, y1: br.y + halfW, x2: br.x + halfL, y2: br.y + halfW, kind: 'bridge-rail', elevation: 0.72, heightScale: 0.28 },
      );
    } else {
      res.walls.push(
        { x1: br.x - halfW, y1: br.y - halfL, x2: br.x - halfW, y2: br.y + halfL, kind: 'bridge-rail', elevation: 0.72, heightScale: 0.28 },
        { x1: br.x + halfW, y1: br.y - halfL, x2: br.x + halfW, y2: br.y + halfL, kind: 'bridge-rail', elevation: 0.72, heightScale: 0.28 },
      );
    }
  }

  return res;
}

function finalizeGraphToResult(
  graph: MazeGraph,
  config: MazeConfig,
  bridges: BridgeDeck[],
  topologyLabel: string,
): MazeResult {
  const perimeterCells = graph.cells.filter((c) => c.isPerimeter);
  const pool = perimeterCells.length >= 2 ? perimeterCells : graph.cells;

  let startCell = pool[0].id;
  let endCell = pool[pool.length - 1].id;

  const useCenterGoal = config.entranceMode === 'centro';

  if (useCenterGoal || config.tessellation === 'polar') {
    // Pick cell closest to (0,0) as end if polar or center mode
    let centerId = 0;
    let bestR = Infinity;
    for (const c of graph.cells) {
      const r = Math.hypot(c.center.x, c.center.y);
      if (r < bestR) {
        bestR = r;
        centerId = c.id;
      }
    }
    const b1 = bfs(graph, centerId);
    // Farthest perimeter cell from center becomes entrance
    let bestStart = pool[0].id;
    let bestD = -1;
    for (const c of pool) {
      if (b1.dist[c.id] > bestD) {
        bestD = b1.dist[c.id];
        bestStart = c.id;
      }
    }
    startCell = bestStart;
    endCell = useCenterGoal ? centerId : bestStart;
    if (!useCenterGoal) {
      // Polar perimeter-to-perimeter longest path
      const b2 = bfs(graph, startCell);
      let farPerim = pool[0].id;
      let farD = -1;
      for (const c of pool) {
        if (b2.dist[c.id] > farD) {
          farD = b2.dist[c.id];
          farPerim = c.id;
        }
      }
      endCell = farPerim;
    }
  } else {
    // Double BFS for longest perimeter-to-perimeter path (diameter)
    const b1 = bfs(graph, pool[0].id);
    let farA = pool[0].id;
    let maxA = -1;
    for (const c of pool) {
      if (b1.dist[c.id] > maxA) {
        maxA = b1.dist[c.id];
        farA = c.id;
      }
    }
    const b2 = bfs(graph, farA);
    let farB = farA;
    let maxB = -1;
    for (const c of pool) {
      if (b2.dist[c.id] > maxB) {
        maxB = b2.dist[c.id];
        farB = c.id;
      }
    }
    startCell = farA;
    endCell = farB;
  }

  // Open one outer perimeter edge at start and (if on perimeter) at end
  const openPerimeterEdge = (cid: number): Point2D | null => {
    const outer = graph.cells[cid].edgeIds.filter((id) => graph.edges[id].b === -1);
    if (outer.length === 0) return null;
    // Choose edge pointing farthest from origin
    let best = outer[0];
    let bestDist = -1;
    for (const eid of outer) {
      const mp = graph.edges[eid].midpoint;
      const d = Math.hypot(mp.x, mp.y);
      if (d > bestDist) {
        bestDist = d;
        best = eid;
      }
    }
    graph.edges[best].open = true;
    return graph.edges[best].midpoint;
  };

  openPerimeterEdge(startCell);
  if (graph.cells[endCell].isPerimeter) {
    openPerimeterEdge(endCell);
  }

  // Compute final BFS from startCell for heatmap & exact solution polyline
  const solved = bfs(graph, startCell);
  let maxDistance = 1;
  for (let i = 0; i < solved.dist.length; i++) {
    if (solved.dist[i] > maxDistance) maxDistance = solved.dist[i];
  }

  const solution: Point2D[] = [];
  if (solved.dist[endCell] >= 0) {
    const rev: Point2D[] = [];
    let curr = endCell;
    while (curr !== -1) {
      rev.push(graph.cells[curr].center);
      const pe = solved.prevEdge[curr];
      if (pe >= 0) rev.push(graph.edges[pe].midpoint);
      curr = solved.prevCell[curr];
    }
    rev.reverse();
    solution.push(...rev);
  } else {
    solution.push(graph.cells[startCell].center, graph.cells[endCell].center);
  }

  // Count dead ends
  let deadEnds = 0;
  for (const c of graph.cells) {
    const deg = c.edgeIds.reduce((acc, id) => {
      const e = graph.edges[id];
      return acc + (e.open && e.b >= 0 ? 1 : 0);
    }, 0);
    if (deg <= 1) deadEnds++;
  }

  // Collect closed walls
  const walls: WallSegment[] = [];
  for (const e of graph.edges) {
    if (e.open) continue;
    const kind = e.b === -1 ? 'outer' : 'inner';
    for (const s of e.segments) {
      walls.push({ x1: s.x1, y1: s.y1, x2: s.x2, y2: s.y2, kind });
    }
  }

  const floors: FloorPolygon[] = graph.cells.map((c) => ({
    points: c.polygon,
    cellId: c.id,
    distance: Math.max(0, solved.dist[c.id]),
    isStart: c.id === startCell,
    isEnd: c.id === endCell,
  }));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const f of floors) {
    for (const p of f.points) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }

  const start = graph.cells[startCell].center;
  const end = graph.cells[endCell].center;
  const lookNext = solution[1] ?? end;
  const startAngle = Math.atan2(lookNext.y - start.y, lookNext.x - start.x);

  return {
    id: `${config.algorithm}-${config.tessellation}-${config.shape}-${config.width}x${config.height}-${config.seed}-${config.braidPercent}-${config.entranceMode}`,
    config,
    walls,
    floors,
    solution,
    start,
    end,
    startAngle,
    bounds: { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY },
    cellSize: graph.cellSize,
    bridges,
    stats: {
      cells: graph.cells.length,
      walls: walls.length,
      deadEnds,
      solutionLength: Math.max(1, solved.dist[endCell] + 1),
      maxDistance,
      topologyLabel,
    },
  };
}

/** Master generator entry point */
export function generateMaze(config: MazeConfig): MazeResult {
  // Classical & procedural unicursal labyrinths
  switch (config.algorithm) {
    case 'cretese':
      return generateCretanLabyrinth(config);
    case 'chartres':
      return generateChartresLabyrinth(config);
    case 'romano':
      return generateRomanLabyrinth(config);
    case 'spirale':
      return generateSpiralLabyrinth(config);
    case 'unicursale-proc':
      return generateProceduralUnicursal(config);
    case 'weave':
      return generateWeaveMaze(config);
  }

  const meta = getAlgorithmMeta(config.algorithm);
  const rng = createRng(config.seed);
  const tess = meta.supportsTessellation ? config.tessellation : 'ortho';
  const shape = meta.supportsShape && tess !== 'polar' ? config.shape : 'rettangolo';

  const w = Math.max(5, Math.min(40, config.width));
  const h = Math.max(5, Math.min(40, config.height));

  let graph: MazeGraph;
  switch (tess) {
    case 'polar':
      graph = buildPolarGraph(w);
      break;
    case 'hex':
      graph = buildHexGraph(w, h, shape);
      break;
    case 'tri':
      graph = buildTriGraph(w, h, shape);
      break;
    default:
      graph = buildOrthoGraph(w, h, shape);
      break;
  }

  switch (config.algorithm) {
    case 'backtracker':
      carveBacktracker(graph, rng);
      break;
    case 'prim':
      carvePrim(graph, rng);
      break;
    case 'kruskal':
      carveKruskal(graph, rng);
      break;
    case 'wilson':
      carveWilson(graph, rng);
      break;
    case 'aldous-broder':
      carveAldousBroder(graph, rng);
      break;
    case 'hunt-kill':
      carveHuntAndKill(graph, rng);
      break;
    case 'growing-tree':
      carveGrowingTree(graph, rng, 0.5);
      break;
    case 'recursive-div':
      carveRecursiveDivision(graph, rng, w, h, shape === 'rettangolo');
      break;
    case 'eller':
      carveEller(graph, rng);
      break;
    case 'sidewinder':
      carveSidewinder(graph, rng);
      break;
    case 'binary-tree':
      carveBinaryTree(graph, rng);
      break;
    case 'braid':
      carveBacktracker(graph, rng);
      applyBraiding(graph, 1.0, rng);
      break;
    case 'caverne':
      carveRoomsAndCorridors(graph, rng, w, h);
      break;
  }

  if (meta.supportsBraid && config.braidPercent > 0) {
    applyBraiding(graph, config.braidPercent / 100, rng);
  }

  const label =
    config.algorithm === 'braid'
      ? 'Pluricursale a treccia (senza vicoli ciechi)'
      : config.algorithm === 'caverne'
        ? 'Pluricursale con sale aperte'
        : config.braidPercent > 0
          ? `Pluricursale con cicli (${config.braidPercent}%)`
          : 'Pluricursale perfetto';

  return finalizeGraphToResult(graph, config, [], label);
}

/** Shared heatmap color helper (subtle refined architectural spectrum: deep indigo-slate -> teal -> warm amber) */
export function heatmapColor(t: number): string {
  const c = Math.max(0, Math.min(1, t));
  if (c < 0.5) {
    const k = c * 2;
    const r = Math.round(24 + (38 - 24) * k);
    const g = Math.round(32 + (92 - 32) * k);
    const b = Math.round(52 + (98 - 52) * k);
    return `rgb(${r},${g},${b})`;
  }
  const k = (c - 0.5) * 2;
  const r = Math.round(38 + (212 - 38) * k);
  const g = Math.round(92 + (161 - 92) * k);
  const b = Math.round(98 + (74 - 98) * k);
  return `rgb(${r},${g},${b})`;
}
