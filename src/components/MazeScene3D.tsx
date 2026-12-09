import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Compass,
  Map as MapIcon,
  RotateCcw,
  Trophy,
} from 'lucide-react';
import { MATERIAL_THEMES, MazeResult, ViewMode, WallSegment } from '../maze/types';
import { heatmapColor } from '../maze/generators';
import { createMazeTextures, ProceduralTextureSet } from '../maze/textures3d';

interface MazeScene3DProps {
  maze: MazeResult;
  mode: Exclude<ViewMode, '2d'>;
  onExitFirstPerson: () => void;
  onCaptureReady?: (captureFn: (() => void) | null) => void;
}

// Reusable math objects (zero GC inside animation loop)
const _dummy = new THREE.Object3D();
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

/** Smooth circle-vs-line-segment collision resolution in XZ plane */
function resolveWallCollisions(
  x: number,
  z: number,
  radius: number,
  walls: WallSegment[],
  halfThick: number,
): { x: number; z: number } {
  let px = x;
  let pz = z;
  const minDist = radius + halfThick;
  const minDistSq = minDist * minDist;

  // 3 relaxation iterations guarantee clean sliding inside tight corners (hex, tri, circular)
  for (let iter = 0; iter < 3; iter++) {
    for (let i = 0; i < walls.length; i++) {
      const w = walls[i];
      if (w.kind === 'bridge-rail') continue; // walk freely through weave crossings
      const abx = w.x2 - w.x1;
      const abz = w.y2 - w.y1;
      const abLenSq = abx * abx + abz * abz;
      if (abLenSq < 1e-6) continue;
      let t = ((px - w.x1) * abx + (pz - w.y1) * abz) / abLenSq;
      if (t < 0) t = 0;
      else if (t > 1) t = 1;
      const cx = w.x1 + abx * t;
      const cz = w.y1 + abz * t;
      const dx = px - cx;
      const dz = pz - cz;
      const dSq = dx * dx + dz * dz;
      if (dSq < minDistSq) {
        const d = Math.sqrt(dSq);
        if (d > 1e-5) {
          const push = minDist - d;
          px += (dx / d) * push;
          pz += (dz / d) * push;
        } else {
          const len = Math.sqrt(abLenSq);
          px += (-abz / len) * minDist;
          pz += (abx / len) * minDist;
        }
      }
    }
  }
  return { x: px, z: pz };
}

/** Composite architectural Start Portal (7-part THREE.Group) */
function createStartMonument(scale: number): THREE.Group {
  const g = new THREE.Group();
  const stoneMat = new THREE.MeshStandardMaterial({
    color: 0xe6dfd2,
    roughness: 0.62,
    metalness: 0.08,
  });
  const trimMat = new THREE.MeshStandardMaterial({
    color: 0x34d399,
    emissive: 0x10b981,
    emissiveIntensity: 0.55,
    roughness: 0.25,
    metalness: 0.65,
  });

  // Base ring medallion flush on floor
  const baseRing = new THREE.Mesh(new THREE.CylinderGeometry(scale * 0.42, scale * 0.46, 0.06, 24), stoneMat);
  baseRing.position.y = 0.03;
  g.add(baseRing);

  const glowDisc = new THREE.Mesh(new THREE.CylinderGeometry(scale * 0.28, scale * 0.28, 0.075, 24), trimMat);
  glowDisc.position.y = 0.038;
  g.add(glowDisc);

  // Two slender flanking plinths & beacon finials
  for (const side of [-1, 1]) {
    const px = side * scale * 0.34;
    const plinth = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.22, 0.16), stoneMat);
    plinth.position.set(px, 0.11, 0);
    g.add(plinth);

    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, 0.9, 10), stoneMat);
    shaft.position.set(px, 0.65, 0);
    g.add(shaft);

    const orb = new THREE.Mesh(new THREE.OctahedronGeometry(0.08, 1), trimMat);
    orb.position.set(px, 1.18, 0);
    g.add(orb);
  }

  return g;
}

/** Composite architectural Exit Sanctuary Obelisk (6-part THREE.Group with animated floating crown) */
function createExitMonument(scale: number, wallHeight: number): { group: THREE.Group; crown: THREE.Object3D } {
  const g = new THREE.Group();
  const darkMat = new THREE.MeshStandardMaterial({
    color: 0x1e232c,
    roughness: 0.36,
    metalness: 0.28,
  });
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xe2b45c,
    emissive: 0xb87e22,
    emissiveIntensity: 0.5,
    roughness: 0.22,
    metalness: 0.88,
  });

  const step1 = new THREE.Mesh(new THREE.CylinderGeometry(scale * 0.48, scale * 0.54, 0.08, 8), darkMat);
  step1.position.y = 0.04;
  g.add(step1);

  const step2 = new THREE.Mesh(new THREE.CylinderGeometry(scale * 0.34, scale * 0.4, 0.12, 8), darkMat);
  step2.position.y = 0.14;
  g.add(step2);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(scale * 0.38, 0.032, 10, 32), brassMat);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.21;
  g.add(ring);

  const shaftH = Math.max(1.3, wallHeight * 0.65);
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.2, shaftH, 4), darkMat);
  shaft.position.y = 0.2 + shaftH * 0.5;
  shaft.rotation.y = Math.PI / 4;
  g.add(shaft);

  const crown = new THREE.Group();
  crown.position.y = 0.2 + shaftH + 0.32;
  const pyramidion = new THREE.Mesh(new THREE.OctahedronGeometry(0.2, 0), brassMat);
  crown.add(pyramidion);
  const halo = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.022, 8, 28), brassMat);
  halo.rotation.x = Math.PI * 0.35;
  crown.add(halo);
  g.add(crown);

  return { group: g, crown };
}

export const MazeScene3D: React.FC<MazeScene3DProps> = ({
  maze,
  mode,
  onExitFirstPerson,
  onCaptureReady,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const minimapRef = useRef<HTMLCanvasElement>(null);

  const [webglLost, setWebglLost] = useState(false);
  const [pointerLocked, setPointerLocked] = useState(false);
  const [showMinimap, setShowMinimap] = useState(true);
  const [reachedExit, setReachedExit] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);

  // Refs synced with React props so WebGL initializes ONCE without tearing down
  const modeRef = useRef<Exclude<ViewMode, '2d'>>(mode);
  const mazeRef = useRef<MazeResult>(maze);
  const showMinimapRef = useRef(showMinimap);
  const reachedExitRef = useRef(false);
  const fpStartTimeRef = useRef(0);

  modeRef.current = mode;
  mazeRef.current = maze;
  showMinimapRef.current = showMinimap;

  // First-person player state
  const playerRef = useRef({
    x: 0,
    z: 0,
    yaw: 0,
    pitch: 0,
    bobPhase: 0,
  });

  // Keyboard & virtual button state
  const keysRef = useRef<Record<string, boolean>>({});
  const dragLookRef = useRef({ active: false, lastX: 0, lastY: 0 });

  // Refs to internal Three.js scene handlers
  const sceneApiRef = useRef<{
    rebuildMaze: (m: MazeResult) => void;
    applyMode: (m: Exclude<ViewMode, '2d'>, mData: MazeResult) => void;
    resetCamera: () => void;
    requestRender: () => void;
    capturePng: () => void;
  } | null>(null);

  // One-time WebGL lifecycle
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const rect = container.getBoundingClientRect();
    renderer.setSize(Math.max(1, rect.width), Math.max(1, rect.height));
    container.appendChild(renderer.domElement);

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglLost(true);
    };
    const onContextRestored = () => {
      setWebglLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', onContextRestored);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(
      48,
      Math.max(1, rect.width) / Math.max(1, rect.height),
      0.1,
      450,
    );
    camera.rotation.order = 'YXZ';

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.07;
    controls.maxPolarAngle = Math.PI * 0.475;
    controls.minDistance = 4;
    controls.maxDistance = 240;

    // Balanced 3-point warm/cool studio lighting rig
    const hemiLight = new THREE.HemisphereLight(0xcfe0f5, 0x2b2620, 0.78);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1dc, 1.85);
    keyLight.position.set(28, 46, 24);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.025;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x8bb6e8, 0.58);
    rimLight.position.set(-32, 24, -28);
    scene.add(rimLight);

    // Subtle player lantern in first-person mode
    const fpLight = new THREE.PointLight(0xffdfb0, 0, 12, 1.8);
    scene.add(fpLight);

    // Horizon ground plane
    const horizonGeo = new THREE.PlaneGeometry(600, 600);
    const horizonMat = new THREE.MeshStandardMaterial({
      color: 0x161920,
      roughness: 0.94,
      metalness: 0.04,
    });
    const horizonPlane = new THREE.Mesh(horizonGeo, horizonMat);
    horizonPlane.rotation.x = -Math.PI / 2;
    horizonPlane.position.y = -0.06;
    horizonPlane.receiveShadow = !isSoftwareGl;
    scene.add(horizonPlane);

    // Container for current maze meshes
    const mazeGroup = new THREE.Group();
    scene.add(mazeGroup);

    let activeTextures: ProceduralTextureSet | null = null;
    let activeCrown: THREE.Object3D | null = null;
    let disposables: { dispose: () => void }[] = [];

    const clearMazeGroup = () => {
      while (mazeGroup.children.length > 0) {
        mazeGroup.remove(mazeGroup.children[0]);
      }
      for (const d of disposables) d.dispose();
      disposables = [];
      if (activeTextures) {
        activeTextures.dispose();
        activeTextures = null;
      }
      activeCrown = null;
    };

    const rebuildMaze = (m: MazeResult) => {
      clearMazeGroup();
      const theme = MATERIAL_THEMES[m.config.material];
      scene.background = new THREE.Color(theme.skyHex);
      const maxSpan = Math.max(m.bounds.width, m.bounds.height, 14);
      scene.fog = new THREE.FogExp2(theme.fogHex, modeRef.current === 'fp' ? 0.022 : Math.min(0.009, 0.24 / maxSpan));
      horizonMat.color.set(theme.outerFloorHex);

      // Tighten shadow bounds around the actual maze
      const sd = maxSpan * 0.72 + 8;
      keyLight.shadow.camera.left = -sd;
      keyLight.shadow.camera.right = sd;
      keyLight.shadow.camera.top = sd;
      keyLight.shadow.camera.bottom = -sd;
      keyLight.shadow.camera.near = 2;
      keyLight.shadow.camera.far = sd * 4.5;
      keyLight.shadow.camera.updateProjectionMatrix();

      // Adjust hemisphere brightness for outdoor garden hedge
      if (m.config.material === 'siepe') {
        hemiLight.color.set(0xe4f1fa);
        hemiLight.groundColor.set(0x3a4a32);
        hemiLight.intensity = 1.05;
        keyLight.intensity = 2.05;
      } else {
        hemiLight.color.set(0xcfe0f5);
        hemiLight.groundColor.set(0x2b2620);
        hemiLight.intensity = 0.78;
        keyLight.intensity = 1.85;
      }

      const maxAniso = renderer.capabilities.getMaxAnisotropy();
      activeTextures = createMazeTextures(m.config.material, maxAniso);

      const wallH = m.config.wallHeight;
      const thick = Math.max(0.18, m.cellSize * m.config.wallThickness);
      const capH = Math.min(0.16, wallH * 0.08);

      // 1. Maze base slab (offset below floor tiles to avoid any Z-fighting)
      const pad = m.cellSize * 0.9;
      const midX = (m.bounds.minX + m.bounds.maxX) * 0.5;
      const midZ = (m.bounds.minY + m.bounds.maxY) * 0.5;
      const slabGeo = new THREE.BoxGeometry(m.bounds.width + pad * 2, 0.24, m.bounds.height + pad * 2);
      const slabMat = new THREE.MeshStandardMaterial({
        map: activeTextures.floorMap,
        bumpMap: activeTextures.floorBump,
        bumpScale: 0.035,
        roughness: m.config.material === 'marmo' ? 0.34 : 0.86,
        metalness: 0.05,
      });
      const tileRepeat = Math.max(4, Math.round(maxSpan / 4.2));
      activeTextures.floorMap.repeat.set(tileRepeat, tileRepeat);
      activeTextures.floorBump.repeat.set(tileRepeat, tileRepeat);

      const slab = new THREE.Mesh(slabGeo, slabMat);
      slab.position.set(midX, -0.12, midZ);
      slab.receiveShadow = !isSoftwareGl;
      mazeGroup.add(slab);
      disposables.push(slabGeo, slabMat);

      // Optional heatmap floor overlay polygons
      if (m.config.showHeatmap && m.floors.length > 0) {
        const positions: number[] = [];
        const colors: number[] = [];
        const tmpColor = new THREE.Color();
        const maxD = Math.max(1, m.stats.maxDistance);
        for (const f of m.floors) {
          if (f.points.length < 3) continue;
          tmpColor.set(heatmapColor(f.distance / maxD));
          const p0 = f.points[0];
          for (let i = 1; i < f.points.length - 1; i++) {
            const p1 = f.points[i];
            const p2 = f.points[i + 1];
            // Winding order for +Y upward normal
            positions.push(p0.x, 0.02, p0.y, p2.x, 0.02, p2.y, p1.x, 0.02, p1.y);
            colors.push(
              tmpColor.r, tmpColor.g, tmpColor.b,
              tmpColor.r, tmpColor.g, tmpColor.b,
              tmpColor.r, tmpColor.g, tmpColor.b,
            );
          }
        }
        const hmGeo = new THREE.BufferGeometry();
        hmGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
        hmGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
        hmGeo.computeVertexNormals();
        const hmMat = new THREE.MeshStandardMaterial({
          vertexColors: true,
          roughness: 0.72,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetFactor: -1,
          polygonOffsetUnits: -1,
        });
        const hmMesh = new THREE.Mesh(hmGeo, hmMat);
        hmMesh.receiveShadow = !isSoftwareGl;
        mazeGroup.add(hmMesh);
        disposables.push(hmGeo, hmMat);
      }

      // 2. InstancedMesh for ALL wall segments + coping caps (ultra-fast single draw call!)
      const validWalls = m.walls.filter((w) => Math.hypot(w.x2 - w.x1, w.y2 - w.y1) > 0.01);
      if (validWalls.length > 0) {
        const unitBox = new THREE.BoxGeometry(1, 1, 1);
        const wallMat = new THREE.MeshStandardMaterial({
          map: activeTextures.wallMap,
          bumpMap: activeTextures.wallBump,
          bumpScale: m.config.material === 'siepe' ? 0.14 : 0.05,
          roughness: theme.roughness,
          metalness: theme.metalness,
        });
        const wallInst = new THREE.InstancedMesh(unitBox, wallMat, validWalls.length);
        wallInst.castShadow = !isSoftwareGl;
        wallInst.receiveShadow = !isSoftwareGl;

        const capGeo = new THREE.BoxGeometry(1, 1, 1);
        const capMat = new THREE.MeshStandardMaterial({
          color: theme.capHex,
          roughness: theme.capRoughness,
          metalness: theme.capMetalness,
        });
        const capInst = new THREE.InstancedMesh(capGeo, capMat, validWalls.length);
        capInst.castShadow = !isSoftwareGl;
        capInst.receiveShadow = !isSoftwareGl;

        // Collect unique corner vertices for crisp architectural corner posts
        const cornerMap = new Map<string, [number, number]>();
        const addCorner = (cx: number, cy: number) => {
          const k = `${Math.round(cx * 20)},${Math.round(cy * 20)}`;
          if (!cornerMap.has(k)) cornerMap.set(k, [cx, cy]);
        };

        for (let i = 0; i < validWalls.length; i++) {
          const w = validWalls[i];
          const dx = w.x2 - w.x1;
          const dz = w.y2 - w.y1;
          const len = Math.hypot(dx, dz);
          const angle = -Math.atan2(dz, dx);
          const hScale = w.heightScale ?? 1;
          const elev = (w.elevation ?? 0) * wallH;
          const segH = wallH * hScale;
          const segThick = w.kind === 'outer' ? thick * 1.18 : w.kind === 'bridge-rail' ? thick * 0.72 : thick;

          _dummy.position.set((w.x1 + w.x2) * 0.5, elev + segH * 0.5, (w.y1 + w.y2) * 0.5);
          _dummy.rotation.set(0, angle, 0);
          _dummy.scale.set(len + segThick * 0.25, segH, segThick);
          _dummy.updateMatrix();
          wallInst.setMatrixAt(i, _dummy.matrix);

          // Coping cap slightly wider on top
          _dummy.position.set((w.x1 + w.x2) * 0.5, elev + segH + capH * 0.42, (w.y1 + w.y2) * 0.5);
          _dummy.scale.set(len + segThick * 0.4, capH, segThick * 1.18);
          _dummy.updateMatrix();
          capInst.setMatrixAt(i, _dummy.matrix);

          if (w.kind !== 'bridge-rail') {
            addCorner(w.x1, w.y1);
            addCorner(w.x2, w.y2);
          }
        }

        wallInst.instanceMatrix.needsUpdate = true;
        capInst.instanceMatrix.needsUpdate = true;
        wallInst.computeBoundingSphere();
        capInst.computeBoundingSphere();
        mazeGroup.add(wallInst, capInst);
        disposables.push(unitBox, wallMat, capGeo, capMat);

        // Corner cylindrical/chamfered pillars eliminate every seam on polar/hex/tri corners
        const corners = Array.from(cornerMap.values());
        if (corners.length > 0 && corners.length < 4000) {
          const postGeo = new THREE.CylinderGeometry(thick * 0.56, thick * 0.6, wallH + capH * 0.92, 8);
          const postInst = new THREE.InstancedMesh(postGeo, wallMat, corners.length);
          postInst.castShadow = !isSoftwareGl;
          postInst.receiveShadow = !isSoftwareGl;
          for (let i = 0; i < corners.length; i++) {
            const [cx, cz] = corners[i];
            _dummy.position.set(cx, (wallH + capH * 0.92) * 0.5, cz);
            _dummy.rotation.set(0, 0, 0);
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            postInst.setMatrixAt(i, _dummy.matrix);
          }
          postInst.instanceMatrix.needsUpdate = true;
          postInst.computeBoundingSphere();
          mazeGroup.add(postInst);
          disposables.push(postGeo);
        }
      }

      // 3. Weave bridge overpass decks
      if (m.bridges.length > 0) {
        const deckMat = new THREE.MeshStandardMaterial({
          color: theme.capHex,
          roughness: 0.42,
          metalness: 0.32,
        });
        const deckGeo = new THREE.BoxGeometry(1, 0.22, 1);
        const deckInst = new THREE.InstancedMesh(deckGeo, deckMat, m.bridges.length);
        deckInst.castShadow = !isSoftwareGl;
        deckInst.receiveShadow = !isSoftwareGl;
        for (let i = 0; i < m.bridges.length; i++) {
          const b = m.bridges[i];
          _dummy.position.set(b.x, wallH * 0.72, b.y);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(b.horizontal ? b.length : b.width, 1, b.horizontal ? b.width : b.length);
          _dummy.updateMatrix();
          deckInst.setMatrixAt(i, _dummy.matrix);
        }
        deckInst.instanceMatrix.needsUpdate = true;
        deckInst.computeBoundingSphere();
        mazeGroup.add(deckInst);
        disposables.push(deckGeo, deckMat);
      }

      // 4. Golden "Filo di Arianna" 3D Solution Tube
      if (m.config.showSolution && m.solution.length > 1) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i < m.solution.length; i++) {
          const p = m.solution[i];
          if (i > 0 && Math.hypot(p.x - m.solution[i - 1].x, p.y - m.solution[i - 1].y) < 0.02) continue;
          pts.push(new THREE.Vector3(p.x, 0.24, p.y));
        }
        if (pts.length > 1) {
          const curve = new THREE.CatmullRomCurve3(pts, false, 'centripetal', 0.2);
          const segs = Math.min(1800, Math.max(32, pts.length * 4));
          const tubeGeo = new THREE.TubeGeometry(curve, segs, Math.max(0.08, m.cellSize * 0.055), 6, false);
          const tubeMat = new THREE.MeshStandardMaterial({
            color: 0xf4c76b,
            emissive: 0xd49630,
            emissiveIntensity: 0.7,
            roughness: 0.25,
            metalness: 0.75,
          });
          const tube = new THREE.Mesh(tubeGeo, tubeMat);
          mazeGroup.add(tube);
          disposables.push(tubeGeo, tubeMat);
        }
      }

      // 5. Composite Start & Exit architectural monuments
      const startMon = createStartMonument(m.cellSize * 0.85);
      startMon.position.set(m.start.x, 0, m.start.y);
      mazeGroup.add(startMon);

      const exitBuilt = createExitMonument(m.cellSize * 0.85, wallH);
      exitBuilt.group.position.set(m.end.x, 0, m.end.y);
      mazeGroup.add(exitBuilt.group);
      activeCrown = exitBuilt.crown;
    };

    const setOrbitCameraForMaze = (m: MazeResult) => {
      const span = Math.max(m.bounds.width, m.bounds.height, 14);
      const midX = (m.bounds.minX + m.bounds.maxX) * 0.5;
      const midZ = (m.bounds.minY + m.bounds.maxY) * 0.5;
      controls.target.set(midX, 0, midZ);
      camera.position.set(midX + span * 0.62, span * 0.82 + m.config.wallHeight, midZ + span * 0.72);
      camera.fov = 45;
      camera.updateProjectionMatrix();
      controls.update();
    };

    const resetPlayerToStart = (m: MazeResult) => {
      const dx = Math.cos(m.startAngle);
      const dz = Math.sin(m.startAngle);
      playerRef.current = {
        x: m.start.x,
        z: m.start.y,
        yaw: Math.atan2(-dx, -dz),
        pitch: -0.04,
        bobPhase: 0,
      };
      reachedExitRef.current = false;
      setReachedExit(false);
      fpStartTimeRef.current = performance.now();
      setElapsedSec(0);
    };

    const applyMode = (nextMode: Exclude<ViewMode, '2d'>, m: MazeResult) => {
      const theme = MATERIAL_THEMES[m.config.material];
      const maxSpan = Math.max(m.bounds.width, m.bounds.height, 14);
      if (nextMode === 'fp') {
        controls.enabled = false;
        resetPlayerToStart(m);
        camera.fov = 72;
        camera.updateProjectionMatrix();
        scene.fog = new THREE.FogExp2(theme.fogHex, 0.024);
        fpLight.intensity = m.config.material === 'siepe' ? 0.3 : 1.45;
        const eyeY = Math.min(1.62, m.config.wallHeight * 0.64);
        camera.position.set(playerRef.current.x, eyeY, playerRef.current.z);
        camera.rotation.set(playerRef.current.pitch, playerRef.current.yaw, 0, 'YXZ');
      } else {
        if (document.pointerLockElement === renderer.domElement) {
          document.exitPointerLock?.();
        }
        setPointerLocked(false);
        controls.enabled = true;
        fpLight.intensity = 0;
        scene.fog = new THREE.FogExp2(theme.fogHex, Math.min(0.0085, 0.22 / maxSpan));
        setOrbitCameraForMaze(m);
      }
      requestRender();
    };

    // Draw compact live 2D minimap in first-person mode
    const drawMinimap = () => {
      const mm = minimapRef.current;
      if (!mm || modeRef.current !== 'fp' || !showMinimapRef.current) return;
      const ctx = mm.getContext('2d');
      if (!ctx) return;
      const m = mazeRef.current;
      const w = mm.width;
      const h = mm.height;
      ctx.clearRect(0, 0, w, h);
      ctx.fillStyle = '#0D1016';
      ctx.fillRect(0, 0, w, h);

      const pad = m.cellSize * 0.8;
      const bw = Math.max(1, m.bounds.width + pad * 2);
      const bh = Math.max(1, m.bounds.height + pad * 2);
      const scale = Math.min((w - 14) / bw, (h - 14) / bh);
      const midX = (m.bounds.minX + m.bounds.maxX) * 0.5;
      const midY = (m.bounds.minY + m.bounds.maxY) * 0.5;

      ctx.save();
      ctx.translate(w * 0.5, h * 0.5);
      ctx.scale(scale, scale);
      ctx.translate(-midX, -midY);

      if (m.config.showSolution && m.solution.length > 1) {
        ctx.beginPath();
        ctx.moveTo(m.solution[0].x, m.solution[0].y);
        for (let i = 1; i < m.solution.length; i++) ctx.lineTo(m.solution[i].x, m.solution[i].y);
        ctx.strokeStyle = 'rgba(212, 161, 74, 0.55)';
        ctx.lineWidth = m.cellSize * 0.24;
        ctx.stroke();
      }

      ctx.beginPath();
      for (const wall of m.walls) {
        ctx.moveTo(wall.x1, wall.y1);
        ctx.lineTo(wall.x2, wall.y2);
      }
      ctx.strokeStyle = '#C9C4BA';
      ctx.lineWidth = Math.max(0.22, m.cellSize * 0.16);
      ctx.lineCap = 'round';
      ctx.stroke();

      // Exit dot
      ctx.fillStyle = '#D4A14A';
      ctx.beginPath();
      ctx.arc(m.end.x, m.end.y, m.cellSize * 0.34, 0, Math.PI * 2);
      ctx.fill();

      // Player heading cone + dot
      const p = playerRef.current;
      const fx = -Math.sin(p.yaw);
      const fz = -Math.cos(p.yaw);
      const ang = Math.atan2(fz, fx);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.28)';
      ctx.beginPath();
      ctx.moveTo(p.x, p.z);
      ctx.arc(p.x, p.z, m.cellSize * 1.4, ang - 0.52, ang + 0.52);
      ctx.closePath();
      ctx.fill();

      ctx.fillStyle = '#34D399';
      ctx.beginPath();
      ctx.arc(p.x, p.z, m.cellSize * 0.36, 0, Math.PI * 2);
      ctx.fill();

      ctx.restore();
    };

    // Rendering scheduler (software-WebGL safe with fenceSync + 80ms pause!)
    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let lastTimerUpdate = 0;

    function afterDraw(cb: () => void) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      if (!sync) {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      gl.flush();
      const poll = () => {
        if (disposed) {
          gl.deleteSync(sync);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    let renderBusy = false;
    let renderDirty = false;
    function requestRender() {
      if (disposed || modeRef.current === 'fp') return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        if (disposed) return;
        renderDirty = false;
        controls.update();
        if (activeCrown) {
          activeCrown.rotation.y += 0.015;
        }
        renderer.render(scene, camera);
        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    // Continuous loop active during First-Person exploration (or smooth GPU orbit damping)
    let fpLoopActive = false;
    function stepFirstPerson(now: number) {
      if (disposed || modeRef.current !== 'fp') {
        fpLoopActive = false;
        return;
      }
      fpLoopActive = true;
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const m = mazeRef.current;
      const keys = keysRef.current;
      const p = playerRef.current;

      // Turn with Q/E or Left/Right arrow keys
      const turnSpeed = 2.15;
      if (keys['ArrowLeft'] || keys['KeyQ']) p.yaw += turnSpeed * dt;
      if (keys['ArrowRight'] || keys['KeyE']) p.yaw -= turnSpeed * dt;

      let fwd = 0;
      let strafe = 0;
      if (keys['KeyW'] || keys['ArrowUp'] || keys['__fwd']) fwd += 1;
      if (keys['KeyS'] || keys['ArrowDown'] || keys['__back']) fwd -= 1;
      if (keys['KeyD']) strafe += 1;
      if (keys['KeyA']) strafe -= 1;
      if (keys['__left']) p.yaw += turnSpeed * dt;
      if (keys['__right']) p.yaw -= turnSpeed * dt;

      const isMoving = fwd !== 0 || strafe !== 0;
      if (isMoving) {
        const len = Math.hypot(fwd, strafe) || 1;
        fwd /= len;
        strafe /= len;
        const speed = (keys['ShiftLeft'] || keys['ShiftRight'] ? 6.2 : 3.9) * (m.cellSize / 2.4);
        _vec3A.set(-Math.sin(p.yaw), 0, -Math.cos(p.yaw)); // forward
        _vec3B.set(Math.cos(p.yaw), 0, -Math.sin(p.yaw));  // right
        const nx = p.x + (_vec3A.x * fwd + _vec3B.x * strafe) * speed * dt;
        const nz = p.z + (_vec3A.z * fwd + _vec3B.z * strafe) * speed * dt;

        const halfThick = Math.max(0.18, m.cellSize * m.config.wallThickness) * 0.5;
        const playerRadius = Math.max(0.24, Math.min(0.46, m.cellSize * 0.22));
        const resolved = resolveWallCollisions(nx, nz, playerRadius, m.walls, halfThick);
        p.x = resolved.x;
        p.z = resolved.z;
        p.bobPhase += dt * (keys['ShiftLeft'] ? 13 : 9.2);
      }

      const baseEye = Math.min(1.62, m.config.wallHeight * 0.64);
      const bob = isMoving ? Math.sin(p.bobPhase) * 0.045 : 0;
      camera.position.set(p.x, baseEye + bob, p.z);
      camera.rotation.set(p.pitch, p.yaw, 0, 'YXZ');
      fpLight.position.set(p.x, baseEye + 0.15, p.z);

      if (activeCrown) {
        activeCrown.rotation.y += dt * 1.4;
      }

      // Check exit arrival
      if (!reachedExitRef.current) {
        const dExit = Math.hypot(p.x - m.end.x, p.z - m.end.y);
        if (dExit < m.cellSize * 0.58) {
          reachedExitRef.current = true;
          setReachedExit(true);
        } else if (now - lastTimerUpdate > 500) {
          lastTimerUpdate = now;
          setElapsedSec(Math.floor((now - fpStartTimeRef.current) / 1000));
        }
      }

      renderer.render(scene, camera);
      drawMinimap();

      if (isSoftwareGl) {
        afterDraw(() => stepFirstPerson(performance.now()));
      } else {
        frameId = requestAnimationFrame(stepFirstPerson);
      }
    }

    const startFpLoopIfNeeded = () => {
      if (modeRef.current === 'fp' && !fpLoopActive) {
        lastTime = performance.now();
        frameId = requestAnimationFrame(stepFirstPerson);
      }
    };

    controls.addEventListener('change', requestRender);

    // Initial build
    rebuildMaze(mazeRef.current);
    setOrbitCameraForMaze(mazeRef.current);
    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    applyMode(modeRef.current, mazeRef.current);
    startFpLoopIfNeeded();

    const capturePng = () => {
      renderer.render(scene, camera);
      renderer.domElement.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `dedalo-3d-${mazeRef.current.config.algorithm}-s${mazeRef.current.config.seed}.png`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      }, 'image/png');
    };

    sceneApiRef.current = {
      rebuildMaze: (m) => {
        rebuildMaze(m);
        if (modeRef.current === 'fp') {
          resetPlayerToStart(m);
          startFpLoopIfNeeded();
        } else {
          requestRender();
        }
      },
      applyMode: (nextMode, m) => {
        cancelAnimationFrame(frameId);
        clearTimeout(frameId);
        fpLoopActive = false;
        renderBusy = false;
        applyMode(nextMode, m);
        startFpLoopIfNeeded();
      },
      resetCamera: () => {
        if (modeRef.current === 'fp') resetPlayerToStart(mazeRef.current);
        else setOrbitCameraForMaze(mazeRef.current);
        requestRender();
      },
      requestRender,
      capturePng,
    };
    onCaptureReady?.(capturePng);

    // ResizeObserver
    const ro = new ResizeObserver((entries) => {
      const cr = entries[0]?.contentRect;
      if (!cr || cr.width <= 0 || cr.height <= 0) return;
      camera.aspect = cr.width / cr.height;
      camera.updateProjectionMatrix();
      renderer.setSize(cr.width, cr.height);
      requestRender();
    });
    ro.observe(container);

    // Mouse / Pointer-lock look in First Person (with drag fallback for sandboxed iframes)
    const canvas = renderer.domElement;
    const onPointerDown = (e: PointerEvent) => {
      if (modeRef.current !== 'fp') return;
      dragLookRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      if (document.pointerLockElement !== canvas && e.button === 0) {
        try {
          const promise = canvas.requestPointerLock?.() as unknown as Promise<void> | undefined;
          promise?.catch?.(() => {
            // Pointer lock may be blocked in iframe; drag-to-look remains active seamlessly
          });
        } catch {
          // ignore
        }
      }
    };
    const onPointerMove = (e: PointerEvent) => {
      if (modeRef.current !== 'fp') return;
      const sens = 0.0028;
      if (document.pointerLockElement === canvas) {
        playerRef.current.yaw -= e.movementX * sens;
        playerRef.current.pitch = Math.max(
          -0.95,
          Math.min(0.95, playerRef.current.pitch - e.movementY * sens),
        );
      } else if (dragLookRef.current.active) {
        const dx = e.clientX - dragLookRef.current.lastX;
        const dy = e.clientY - dragLookRef.current.lastY;
        dragLookRef.current.lastX = e.clientX;
        dragLookRef.current.lastY = e.clientY;
        playerRef.current.yaw -= dx * sens * 1.4;
        playerRef.current.pitch = Math.max(
          -0.95,
          Math.min(0.95, playerRef.current.pitch - dy * sens * 1.4),
        );
      }
    };
    const onPointerUp = () => {
      dragLookRef.current.active = false;
    };
    const onPointerLockChange = () => {
      setPointerLocked(document.pointerLockElement === canvas);
    };

    canvas.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    document.addEventListener('pointerlockchange', onPointerLockChange);

    // Keyboard controls for First Person
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      keysRef.current[e.code] = true;
      if (modeRef.current === 'fp') {
        if (e.code === 'KeyM') {
          setShowMinimap((prev) => !prev);
        } else if (e.code === 'KeyR') {
          resetPlayerToStart(mazeRef.current);
        } else if (
          ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)
        ) {
          e.preventDefault();
        }
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current[e.code] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      controls.dispose();
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('webglcontextlost', onContextLost);
      canvas.removeEventListener('webglcontextrestored', onContextRestored);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      document.removeEventListener('pointerlockchange', onPointerLockChange);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      if (document.pointerLockElement === canvas) {
        document.exitPointerLock?.();
      }
      clearMazeGroup();
      horizonGeo.dispose();
      horizonMat.dispose();
      envTex.dispose();
      renderer.dispose();
      if (canvas.parentNode === container) container.removeChild(canvas);
      sceneApiRef.current = null;
      onCaptureReady?.(null);
    };
  }, []);

  // React to maze geometry / material / solution / heatmap updates
  const prevSizeKeyRef = useRef('');
  useEffect(() => {
    const api = sceneApiRef.current;
    if (!api) return;
    api.rebuildMaze(maze);
    const sizeKey = `${maze.config.algorithm}-${maze.config.tessellation}-${maze.config.width}-${maze.config.height}`;
    if (prevSizeKeyRef.current && prevSizeKeyRef.current !== sizeKey && mode === 'orbit') {
      api.resetCamera();
    }
    prevSizeKeyRef.current = sizeKey;
  }, [maze]);

  // React to camera mode switch (orbit <-> first person)
  const prevModeRef = useRef<Exclude<ViewMode, '2d'>>(mode);
  useEffect(() => {
    if (prevModeRef.current === mode) return;
    prevModeRef.current = mode;
    sceneApiRef.current?.applyMode(mode, mazeRef.current);
  }, [mode]);

  const setVirtualKey = (key: string, down: boolean) => {
    keysRef.current[key] = down;
  };

  const formatTime = (s: number) => {
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
  };

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0B0D11]">
      {/* Dedicated empty mount node for WebGL canvas */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Graceful WebGL context-loss fallback */}
      {webglLost && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0B0D11] text-center p-6">
          <div className="max-w-sm space-y-2">
            <p className="font-display text-lg font-medium text-[#F2EFE9]">
              Contesto 3D temporaneamente sospeso
            </p>
            <p className="text-sm text-[#A5A096]">
              Puoi tornare alla vista Pianta 2D oppure attendere il ripristino automatico.
            </p>
          </div>
        </div>
      )}

      {/* Orbit mode subtle corner action */}
      {mode === 'orbit' && (
        <div className="absolute top-4 right-4 z-10 flex items-center gap-2">
          <button
            type="button"
            onClick={() => sceneApiRef.current?.resetCamera()}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-[#13161D] border border-[#252A36] text-[#D8D3C9] hover:text-[#F2EFE9] hover:border-[#3A4254] transition-colors whitespace-nowrap shrink-0"
            title="Ripristina inquadratura"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Centra 3D
          </button>
        </div>
      )}

      {/* First-Person HUD (zero backdrop-filter over WebGL!) */}
      {mode === 'fp' && (
        <>
          {/* Center reticle */}
          <div
            className="pointer-events-none absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10"
            aria-hidden="true"
          >
            <div className="w-1.5 h-1.5 rounded-full bg-[#F2EFE9]/75 ring-1 ring-[#0B0D11]/80" />
          </div>

          {/* Top-left timer & minimap toggle */}
          <div className="absolute top-4 left-4 z-10 flex items-center gap-2">
            <div className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#13161D]/95 border border-[#252A36] text-xs font-mono tabular-nums text-[#F2EFE9]">
              <Compass className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>{formatTime(elapsedSec)}</span>
            </div>
            <button
              type="button"
              onClick={() => setShowMinimap((v) => !v)}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border transition-colors whitespace-nowrap shrink-0 ${
                showMinimap
                  ? 'bg-[#1D222D] border-[#D4A14A]/60 text-[#F2EFE9]'
                  : 'bg-[#13161D]/95 border-[#252A36] text-[#A5A096] hover:text-[#F2EFE9]'
              }`}
              title="Mostra/nascondi minimappa (M)"
            >
              <MapIcon className="w-3.5 h-3.5" />
              Mappa
            </button>
            <button
              type="button"
              onClick={() => sceneApiRef.current?.resetCamera()}
              className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs bg-[#13161D]/95 border border-[#252A36] text-[#A5A096] hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0"
              title="Torna all'ingresso (R)"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Riparti
            </button>
          </div>

          {/* Top-right live minimap */}
          {showMinimap && (
            <div className="absolute top-4 right-4 z-10 rounded-lg overflow-hidden border border-[#2B313F] bg-[#0D1016] shadow-lg">
              <canvas
                ref={minimapRef}
                width={156}
                height={156}
                className="block w-[140px] h-[140px] sm:w-[156px] sm:h-[156px]"
              />
            </div>
          )}

          {/* Discreet keyboard hint & touch D-pad for effortless navigation */}
          <div className="absolute bottom-5 left-4 z-10 hidden sm:flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#13161D]/92 border border-[#252A36] text-[11px] text-[#B7B2A8] pointer-events-none">
            <span>WASD / Frecce: muovi</span>
            <span aria-hidden="true">·</span>
            <span>{pointerLocked ? 'Mouse: guarda (Esc libera)' : 'Trascina o clicca: guarda'}</span>
            <span aria-hidden="true">·</span>
            <span>Shift: corri</span>
          </div>

          {/* Compact pointer/touch D-pad (bottom-right) */}
          <div className="absolute bottom-5 right-4 z-10 grid grid-cols-3 gap-1 w-[112px] select-none">
            <div />
            <button
              type="button"
              onPointerDown={() => setVirtualKey('__fwd', true)}
              onPointerUp={() => setVirtualKey('__fwd', false)}
              onPointerLeave={() => setVirtualKey('__fwd', false)}
              onPointerCancel={() => setVirtualKey('__fwd', false)}
              className="h-9 rounded-md bg-[#13161D]/95 border border-[#2B313F] text-[#F2EFE9] flex items-center justify-center active:bg-[#D4A14A] active:text-[#0B0D11]"
              aria-label="Avanti"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <div />
            <button
              type="button"
              onPointerDown={() => setVirtualKey('__left', true)}
              onPointerUp={() => setVirtualKey('__left', false)}
              onPointerLeave={() => setVirtualKey('__left', false)}
              onPointerCancel={() => setVirtualKey('__left', false)}
              className="h-9 rounded-md bg-[#13161D]/95 border border-[#2B313F] text-[#F2EFE9] flex items-center justify-center active:bg-[#D4A14A] active:text-[#0B0D11]"
              aria-label="Ruota a sinistra"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onPointerDown={() => setVirtualKey('__back', true)}
              onPointerUp={() => setVirtualKey('__back', false)}
              onPointerLeave={() => setVirtualKey('__back', false)}
              onPointerCancel={() => setVirtualKey('__back', false)}
              className="h-9 rounded-md bg-[#13161D]/95 border border-[#2B313F] text-[#F2EFE9] flex items-center justify-center active:bg-[#D4A14A] active:text-[#0B0D11]"
              aria-label="Indietro"
            >
              <ArrowDown className="w-4 h-4" />
            </button>
            <button
              type="button"
              onPointerDown={() => setVirtualKey('__right', true)}
              onPointerUp={() => setVirtualKey('__right', false)}
              onPointerLeave={() => setVirtualKey('__right', false)}
              onPointerCancel={() => setVirtualKey('__right', false)}
              className="h-9 rounded-md bg-[#13161D]/95 border border-[#2B313F] text-[#F2EFE9] flex items-center justify-center active:bg-[#D4A14A] active:text-[#0B0D11]"
              aria-label="Ruota a destra"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>

          {/* Victory banner upon reaching the golden exit obelisk */}
          {reachedExit && (
            <div className="absolute top-16 left-1/2 -translate-x-1/2 z-20 flex items-center gap-4 px-5 py-3 rounded-xl bg-[#13161D] border border-[#D4A14A] shadow-2xl">
              <Trophy className="w-5 h-5 text-[#D4A14A] shrink-0" />
              <div className="text-left">
                <p className="font-display text-sm font-semibold text-[#F2EFE9]">
                  Labirinto completato
                </p>
                <p className="text-xs text-[#A5A096] font-mono tabular-nums">
                  Tempo {formatTime(elapsedSec)} · Percorso {maze.stats.solutionLength} celle
                </p>
              </div>
              <div className="flex items-center gap-2 ml-2">
                <button
                  type="button"
                  onClick={() => sceneApiRef.current?.resetCamera()}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#1E232E] text-[#F2EFE9] hover:bg-[#2A303F] transition-colors whitespace-nowrap"
                >
                  Riprova
                </button>
                <button
                  type="button"
                  onClick={onExitFirstPerson}
                  className="px-3 py-1.5 rounded-lg text-xs font-medium bg-[#D4A14A] text-[#0B0D11] hover:bg-[#E0B15E] transition-colors whitespace-nowrap"
                >
                  Vista Orbita
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
