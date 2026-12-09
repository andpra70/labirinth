import { MazeShape } from './types';

/**
 * Evaluates whether a normalized point (nx, ny) in [-1, 1] x [-1, 1]
 * falls inside the requested geometric maze shape mask.
 * +ny points downward (standard 2D screen/grid coordinates).
 */
export function isInsideShape(nx: number, ny: number, shape: MazeShape): boolean {
  switch (shape) {
    case 'rettangolo':
      return true;

    case 'cerchio':
      return nx * nx + ny * ny <= 0.96;

    case 'anello': {
      const r2 = nx * nx + ny * ny;
      return r2 <= 0.96 && r2 >= 0.14;
    }

    case 'diamante':
      return Math.abs(nx) + Math.abs(ny) <= 1.02;

    case 'esagono': {
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      return ay <= 0.88 && ax * 0.8660254 + ay * 0.5 <= 0.88;
    }

    case 'croce': {
      const ax = Math.abs(nx);
      const ay = Math.abs(ny);
      return (ax <= 0.42 && ay <= 0.98) || (ay <= 0.42 && ax <= 0.98);
    }

    case 'triangolo': {
      // Equilateral-ish upright triangle pointing up (ny = -0.92 at apex)
      const y = ny + 0.08;
      if (y < -0.92 || y > 0.88) return false;
      const t = (y - -0.92) / 1.8; // 0 at top, 1 at bottom
      return Math.abs(nx) <= t * 1.02 + 0.04;
    }

    case 'stella': {
      // 5-pointed star in polar coords
      const r = Math.hypot(nx, ny);
      if (r < 0.001) return true;
      // Rotate so top point faces -ny
      const theta = Math.atan2(ny, nx) + Math.PI / 2;
      const sector = ((theta % ((2 * Math.PI) / 5)) + (2 * Math.PI) / 5) % ((2 * Math.PI) / 5);
      const half = Math.PI / 5;
      const d = Math.abs(sector - half) / half; // 0 at valley, 1 at tip
      const outerR = 1.02;
      const innerR = 0.46;
      // Linear polygon boundary interpolation
      const a0 = 0;
      const a1 = half;
      const px0 = outerR * Math.cos(a0);
      const py0 = outerR * Math.sin(a0);
      const px1 = innerR * Math.cos(a1);
      const py1 = innerR * Math.sin(a1);
      const phi = (1 - d) * half;
      const denom = (py1 - py0) * Math.cos(phi) - (px1 - px0) * Math.sin(phi);
      const limitR = Math.abs(denom) > 1e-5 ? (px0 * py1 - py0 * px1) / -denom : innerR;
      return r <= Math.abs(limitR);
    }

    case 'cuore': {
      // Classic implicit heart curve (inverted y so top lobes point to -ny)
      const x = nx * 1.22;
      const y = -ny * 1.22 + 0.14;
      const a = x * x + y * y - 1;
      return a * a * a - x * x * y * y * y <= 0.02;
    }

    default:
      return true;
  }
}

/**
 * Given a boolean activity list and adjacency list, returns a boolean mask
 * keeping ONLY the largest connected component so every generated maze is 100% solvable.
 */
export function keepLargestComponent(
  active: boolean[],
  neighbors: (idx: number) => number[],
): boolean[] {
  const n = active.length;
  const visited = new Uint8Array(n);
  let bestComp: number[] = [];

  for (let i = 0; i < n; i++) {
    if (!active[i] || visited[i]) continue;
    const comp: number[] = [];
    const queue = [i];
    visited[i] = 1;
    let head = 0;
    while (head < queue.length) {
      const curr = queue[head++];
      comp.push(curr);
      for (const nb of neighbors(curr)) {
        if (nb >= 0 && nb < n && active[nb] && !visited[nb]) {
          visited[nb] = 1;
          queue.push(nb);
        }
      }
    }
    if (comp.length > bestComp.length) {
      bestComp = comp;
    }
  }

  const out = new Array<boolean>(n).fill(false);
  for (const idx of bestComp) out[idx] = true;
  return out;
}
