export type MazeCategory = 'unicursale' | 'pluricursale' | 'speciale';

export type MazeAlgorithm =
  // Unicursali
  | 'cretese'
  | 'chartres'
  | 'romano'
  | 'spirale'
  | 'unicursale-proc'
  // Pluricursali perfetti
  | 'backtracker'
  | 'prim'
  | 'kruskal'
  | 'wilson'
  | 'aldous-broder'
  | 'hunt-kill'
  | 'growing-tree'
  | 'recursive-div'
  | 'eller'
  | 'sidewinder'
  | 'binary-tree'
  // Speciali
  | 'braid'
  | 'weave'
  | 'caverne';

export type GridTessellation = 'ortho' | 'polar' | 'hex' | 'tri';

export type MazeShape =
  | 'rettangolo'
  | 'cerchio'
  | 'esagono'
  | 'stella'
  | 'cuore'
  | 'croce'
  | 'anello'
  | 'diamante'
  | 'triangolo';

export type MaterialThemeId = 'travertino' | 'siepe' | 'marmo' | 'ardesia';

export type ViewMode = '2d' | 'orbit' | 'fp';

export interface MazeConfig {
  algorithm: MazeAlgorithm;
  tessellation: GridTessellation;
  shape: MazeShape;
  width: number;       // columns / rings / circuits depending on type
  height: number;      // rows (for rectangular/masked grids)
  seed: number;
  braidPercent: number; // 0..100 dead-end removal -> cycles
  wallHeight: number;   // 1.0..4.5 meters in 3D
  wallThickness: number; // 0.08..0.32 ratio of cellSize
  showSolution: boolean;
  showHeatmap: boolean;
  material: MaterialThemeId;
  entranceMode: 'perimetro' | 'centro';
}

export interface Point2D {
  x: number;
  y: number;
}

export interface WallSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  kind?: 'outer' | 'inner' | 'bridge-rail';
  elevation?: number;
  heightScale?: number;
}

export interface FloorPolygon {
  points: Point2D[];
  cellId: number;
  distance: number;
  isStart?: boolean;
  isEnd?: boolean;
  isBridge?: boolean;
  elevation?: number;
}

export interface BridgeDeck {
  x: number;
  y: number;
  width: number;
  length: number;
  horizontal: boolean;
}

export interface MazeStats {
  cells: number;
  walls: number;
  deadEnds: number;
  solutionLength: number;
  maxDistance: number;
  topologyLabel: string;
}

export interface MazeResult {
  id: string;
  config: MazeConfig;
  walls: WallSegment[];
  floors: FloorPolygon[];
  solution: Point2D[];
  start: Point2D;
  end: Point2D;
  startAngle: number;
  bounds: {
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
    width: number;
    height: number;
  };
  cellSize: number;
  stats: MazeStats;
  bridges: BridgeDeck[];
}

export interface AlgorithmMeta {
  id: MazeAlgorithm;
  name: string;
  shortName: string;
  category: MazeCategory;
  description: string;
  supportsTessellation: boolean;
  supportsShape: boolean;
  supportsBraid: boolean;
  supportsSeed: boolean;
  sizeLabel?: string;
}

export const ALGORITHM_CATALOG: AlgorithmMeta[] = [
  // Unicursali
  {
    id: 'cretese',
    name: 'Classico Cretese',
    shortName: 'Cretese',
    category: 'unicursale',
    description: 'Labirinto circolare a percorso unico ispirato alle monete di Cnosso.',
    supportsTessellation: false,
    supportsShape: false,
    supportsBraid: false,
    supportsSeed: false,
    sizeLabel: 'Circuiti',
  },
  {
    id: 'chartres',
    name: 'Medievale di Chartres',
    shortName: 'Chartres',
    category: 'unicursale',
    description: 'Labirinto gotico a 4 quadranti con rosette e inversioni radiali.',
    supportsTessellation: false,
    supportsShape: false,
    supportsBraid: false,
    supportsSeed: false,
    sizeLabel: 'Circuiti',
  },
  {
    id: 'romano',
    name: 'Meandro Romano',
    shortName: 'Romano',
    category: 'unicursale',
    description: 'Mosaico quadrangolare suddiviso in quattro settori a greca.',
    supportsTessellation: false,
    supportsShape: false,
    supportsBraid: false,
    supportsSeed: false,
    sizeLabel: 'Ordine',
  },
  {
    id: 'spirale',
    name: 'Doppia Spirale',
    shortName: 'Spirale',
    category: 'unicursale',
    description: 'Spira unicursale di andata e ritorno continuo fino al santuario.',
    supportsTessellation: false,
    supportsShape: false,
    supportsBraid: false,
    supportsSeed: false,
    sizeLabel: 'Anelli',
  },
  {
    id: 'unicursale-proc',
    name: 'Unicursale Procedurale',
    shortName: 'Unicursale CAS',
    category: 'unicursale',
    description: 'Un solo percorso casuale senza bivi, ottenuto raddoppiando uno spanning tree.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: false,
    supportsSeed: true,
  },

  // Pluricursali perfetti
  {
    id: 'backtracker',
    name: 'Backtracker Ricorsivo',
    shortName: 'Backtracker',
    category: 'pluricursale',
    description: 'Corridoi lunghi, tortuosi e profondi con pochi vicoli ciechi brevi.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'prim',
    name: 'Prim Casualizzato',
    shortName: 'Prim',
    category: 'pluricursale',
    description: 'Ramificazioni fitte e corte che si irradiano in ogni direzione.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'kruskal',
    name: 'Kruskal Casualizzato',
    shortName: 'Kruskal',
    category: 'pluricursale',
    description: 'Struttura equilibrata costruita unendo insiemi disgiunti di celle.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'wilson',
    name: 'Wilson (Random Walk)',
    shortName: 'Wilson',
    category: 'pluricursale',
    description: 'Albero ricoprente uniforme: ogni labirinto ha uguale probabilità.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'aldous-broder',
    name: 'Aldous-Broder',
    shortName: 'Aldous-Broder',
    category: 'pluricursale',
    description: 'Passeggiata casuale pura, distribuzione perfettamente uniforme.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'hunt-kill',
    name: 'Hunt and Kill',
    shortName: 'Hunt & Kill',
    category: 'pluricursale',
    description: 'Corridoi estesi interrotti da brusche ripartenze a scansione.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'growing-tree',
    name: 'Growing Tree (Ibrido)',
    shortName: 'Growing Tree',
    category: 'pluricursale',
    description: 'Bilancia 50% profondità (DFS) e 50% ramificazione casuale (Prim).',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'recursive-div',
    name: 'Divisione Ricorsiva',
    shortName: 'Divisione Ric.',
    category: 'pluricursale',
    description: 'Grandi muri dritti con varchi aperti ricorsivamente in stile frattale.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'eller',
    name: 'Algoritmo di Eller',
    shortName: 'Eller',
    category: 'pluricursale',
    description: 'Generazione sequenziale riga per riga con tessitura compatta.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'sidewinder',
    name: 'Sidewinder',
    shortName: 'Sidewinder',
    category: 'pluricursale',
    description: 'Forte orientamento orizzontale con corridoio continuo a nord.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'binary-tree',
    name: 'Albero Binario',
    shortName: 'Binario',
    category: 'pluricursale',
    description: 'Bias diagonale netto lungo due direzioni cardinali.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },

  // Speciali
  {
    id: 'braid',
    name: 'A Treccia (Braid)',
    shortName: 'A Treccia',
    category: 'speciale',
    description: 'Nessun vicolo cieco: ogni corridoio si richiude in cicli multipli.',
    supportsTessellation: true,
    supportsShape: true,
    supportsBraid: false,
    supportsSeed: true,
  },
  {
    id: 'weave',
    name: 'Intrecciato (Ponti)',
    shortName: 'Intrecciato',
    category: 'speciale',
    description: 'Corridoi con sottopassi e ponti sopraelevati in 2D e in 3D.',
    supportsTessellation: false,
    supportsShape: false,
    supportsBraid: true,
    supportsSeed: true,
  },
  {
    id: 'caverne',
    name: 'Sale e Corridoi',
    shortName: 'Sale / Dungeon',
    category: 'speciale',
    description: 'Camere aperte collegate da una rete di corridoi labirintici.',
    supportsTessellation: false,
    supportsShape: true,
    supportsBraid: true,
    supportsSeed: true,
  },
];

export const TESSELLATIONS: { id: GridTessellation; label: string; hint: string }[] = [
  { id: 'ortho', label: 'Quadrata', hint: 'Ortogonale' },
  { id: 'polar', label: 'Circolare', hint: 'Polare / Theta' },
  { id: 'hex', label: 'Esagonale', hint: 'Sigma' },
  { id: 'tri', label: 'Triangolare', hint: 'Delta' },
];

export const SHAPES: { id: MazeShape; label: string }[] = [
  { id: 'rettangolo', label: 'Rettangolo' },
  { id: 'cerchio', label: 'Cerchio' },
  { id: 'esagono', label: 'Esagono' },
  { id: 'stella', label: 'Stella' },
  { id: 'cuore', label: 'Cuore' },
  { id: 'croce', label: 'Croce' },
  { id: 'anello', label: 'Anello' },
  { id: 'diamante', label: 'Rombo' },
  { id: 'triangolo', label: 'Triangolo' },
];

export interface MaterialTheme {
  id: MaterialThemeId;
  label: string;
  swatch: string;
  wallHex: string;
  capHex: string;
  floorHex: string;
  outerFloorHex: string;
  skyHex: string;
  fogHex: string;
  accentHex: string;
  roughness: number;
  metalness: number;
  capRoughness: number;
  capMetalness: number;
  svgBg: string;
  svgWall: string;
  svgFloor: string;
}

export const MATERIAL_THEMES: Record<MaterialThemeId, MaterialTheme> = {
  travertino: {
    id: 'travertino',
    label: 'Travertino',
    swatch: '#D8CEBC',
    wallHex: '#D8CEBC',
    capHex: '#EAE2D3',
    floorHex: '#3A3631',
    outerFloorHex: '#1C1B19',
    skyHex: '#161920',
    fogHex: '#161920',
    accentHex: '#D4A14A',
    roughness: 0.78,
    metalness: 0.04,
    capRoughness: 0.52,
    capMetalness: 0.08,
    svgBg: '#0E1015',
    svgWall: '#E6DEC8',
    svgFloor: '#181B22',
  },
  siepe: {
    id: 'siepe',
    label: 'Siepe Giardino',
    swatch: '#3D6B44',
    wallHex: '#2F5B37',
    capHex: '#437A4B',
    floorHex: '#C7B89B',
    outerFloorHex: '#263827',
    skyHex: '#8FB4C9',
    fogHex: '#9BB9C9',
    accentHex: '#D4A14A',
    roughness: 0.92,
    metalness: 0.0,
    capRoughness: 0.85,
    capMetalness: 0.0,
    svgBg: '#0D140F',
    svgWall: '#4F8A5B',
    svgFloor: '#18241B',
  },
  marmo: {
    id: 'marmo',
    label: 'Marmo Scuro',
    swatch: '#262B34',
    wallHex: '#232830',
    capHex: '#C99B49',
    floorHex: '#D9D4CB',
    outerFloorHex: '#101318',
    skyHex: '#0F1218',
    fogHex: '#0F1218',
    accentHex: '#E2B45C',
    roughness: 0.28,
    metalness: 0.12,
    capRoughness: 0.22,
    capMetalness: 0.88,
    svgBg: '#090B0F',
    svgWall: '#F2EFE9',
    svgFloor: '#141820',
  },
  ardesia: {
    id: 'ardesia',
    label: 'Ardesia & Ottone',
    swatch: '#46515E',
    wallHex: '#44505E',
    capHex: '#B98C3E',
    floorHex: '#232830',
    outerFloorHex: '#14181E',
    skyHex: '#18202B',
    fogHex: '#18202B',
    accentHex: '#E0AF56',
    roughness: 0.68,
    metalness: 0.18,
    capRoughness: 0.25,
    capMetalness: 0.85,
    svgBg: '#0D1117',
    svgWall: '#9CB0C9',
    svgFloor: '#141B24',
  },
};

export const DEFAULT_CONFIG: MazeConfig = {
  algorithm: 'backtracker',
  tessellation: 'ortho',
  shape: 'rettangolo',
  width: 15,
  height: 15,
  seed: 4219,
  braidPercent: 0,
  wallHeight: 2.6,
  wallThickness: 0.16,
  showSolution: false,
  showHeatmap: false,
  material: 'travertino',
  entranceMode: 'perimetro',
};

/** Deterministic Mulberry32 PRNG */
export function createRng(seed: number): () => number {
  let a = (seed >>> 0) || 1;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function getAlgorithmMeta(id: MazeAlgorithm): AlgorithmMeta {
  return ALGORITHM_CATALOG.find((a) => a.id === id) ?? ALGORITHM_CATALOG[0];
}
