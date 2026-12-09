import React, { useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  FileCode2,
  Flame,
  Image as ImageIcon,
  Layers,
  Shuffle,
} from 'lucide-react';
import {
  ALGORITHM_CATALOG,
  getAlgorithmMeta,
  MATERIAL_THEMES,
  MaterialThemeId,
  MazeCategory,
  MazeConfig,
  MazeResult,
  SHAPES,
  TESSELLATIONS,
  ViewMode,
} from '../maze/types';
import {
  downloadJSON,
  downloadOBJ,
  downloadPNG,
  downloadSTL,
  downloadSVG,
} from '../maze/exporters';

export type DockTab = 'tipo' | 'forma' | 'aspetto' | 'esporta';

interface ControlDockProps {
  config: MazeConfig;
  maze: MazeResult;
  viewMode: ViewMode;
  expanded: boolean;
  activeTab: DockTab;
  onToggleExpanded: () => void;
  onChangeTab: (tab: DockTab) => void;
  onUpdateConfig: (patch: Partial<MazeConfig>) => void;
  onRandomizeSeed: () => void;
  onCapture3D?: (() => void) | null;
}

const CATEGORY_LABELS: { id: MazeCategory; label: string }[] = [
  { id: 'unicursale', label: 'Unicursali' },
  { id: 'pluricursale', label: 'Pluricursali' },
  { id: 'speciale', label: 'Speciali' },
];

export const ControlDock: React.FC<ControlDockProps> = ({
  config,
  maze,
  viewMode,
  expanded,
  activeTab,
  onToggleExpanded,
  onChangeTab,
  onUpdateConfig,
  onRandomizeSeed,
  onCapture3D,
}) => {
  const meta = getAlgorithmMeta(config.algorithm);
  const [selectedCategory, setSelectedCategory] = useState<MazeCategory>(meta.category);
  const [printLight, setPrintLight] = useState(true);
  const [exportSolution, setExportSolution] = useState(config.showSolution);

  const isPolar = meta.supportsTessellation && config.tessellation === 'polar';
  const isSingleSize =
    !meta.supportsShape && !meta.supportsTessellation && config.algorithm !== 'weave';

  const filteredAlgos = ALGORITHM_CATALOG.filter((a) => a.category === selectedCategory);

  const selectAlgorithm = (id: MazeConfig['algorithm']) => {
    const nextMeta = getAlgorithmMeta(id);
    const patch: Partial<MazeConfig> = { algorithm: id };
    if (!nextMeta.supportsTessellation) patch.tessellation = 'ortho';
    if (!nextMeta.supportsShape) patch.shape = 'rettangolo';
    if (id === 'cretese' && config.width > 18) patch.width = 11;
    if (id === 'chartres') patch.width = Math.max(7, Math.min(15, config.width));
    if (id === 'braid') patch.braidPercent = 100;
    else if (config.algorithm === 'braid') patch.braidPercent = 0;
    onUpdateConfig(patch);
  };

  return (
    <div className="fixed inset-x-0 bottom-3 z-30 flex justify-center px-3 pointer-events-none">
      <div
        className="w-full max-w-[980px] pointer-events-none flex flex-col items-center transition-transform duration-200 ease-out"
        style={{
          transform: expanded ? 'translateY(0)' : 'translateY(calc(100% - 28px))',
        }}
      >
        {/* Collapse / expand handle tab */}
        <button
          type="button"
          onClick={onToggleExpanded}
          className="pointer-events-auto flex items-center gap-1.5 px-3.5 py-1.5 rounded-t-lg bg-[#13161D] border border-b-0 border-[#282E3B] text-[11px] font-medium text-[#C9C4BA] hover:text-[#F2EFE9] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          title="Mostra o nascondi controlli (tasto H)"
        >
          {expanded ? (
            <>
              <ChevronDown className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>Nascondi controlli</span>
            </>
          ) : (
            <>
              <ChevronUp className="w-3.5 h-3.5 text-[#D4A14A]" />
              <span>Controlli labirinto</span>
            </>
          )}
        </button>

        {/* Main solid architectural dock (no backdrop-blur over WebGL) */}
        <div className="pointer-events-auto w-full rounded-xl bg-[#13161D] border border-[#282E3B] shadow-[0_18px_48px_rgba(0,0,0,0.58)] overflow-hidden">
          {/* Dock header row: tabs + quick actions */}
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2 border-b border-[#222733]">
            <div className="flex flex-wrap items-center gap-1">
            {(
              [
                { id: 'tipo', label: 'Tipo' },
                { id: 'forma', label: 'Forma e misura' },
                { id: 'aspetto', label: 'Aspetto' },
                { id: 'esporta', label: 'Esporta' },
              ] as { id: DockTab; label: string }[]
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === t.id
                    ? 'bg-[#222836] text-[#F2EFE9]'
                    : 'text-[#9B968D] hover:text-[#F2EFE9]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => onUpdateConfig({ showSolution: !config.showSolution })}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                config.showSolution
                  ? 'bg-[#D4A14A]/20 text-[#E9BE6E] border border-[#D4A14A]/50'
                  : 'text-[#A5A096] hover:text-[#F2EFE9] border border-transparent hover:bg-[#1D222D]'
              }`}
              title="Mostra o nascondi la soluzione"
            >
              <Eye className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Soluzione</span>
            </button>

            {meta.supportsSeed && (
              <button
                type="button"
                onClick={onRandomizeSeed}
                className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium bg-[#1E2430] text-[#F2EFE9] hover:bg-[#2A3142] border border-[#2F3646] transition-colors whitespace-nowrap shrink-0"
                title="Genera un nuovo labirinto casuale"
              >
                <Shuffle className="w-3.5 h-3.5 text-[#D4A14A]" />
                <span>Rigenera</span>
              </button>
            )}
          </div>
        </div>

        {/* Dock body */}
        <div className="px-4 py-3 max-h-[42vh] overflow-y-auto dedalo-scroll">
          {/* TAB 1: TIPO / ALGORITMI */}
          {activeTab === 'tipo' && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1 p-0.5 rounded-lg bg-[#0D1016] border border-[#222733]">
                  {CATEGORY_LABELS.map((cat) => (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => setSelectedCategory(cat.id)}
                      className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        selectedCategory === cat.id
                          ? 'bg-[#D4A14A] text-[#0B0D11]'
                          : 'text-[#A5A096] hover:text-[#F2EFE9]'
                      }`}
                    >
                      {cat.label}
                    </button>
                  ))}
                </div>
                <p className="text-xs text-[#9B968D]">
                  <span className="text-[#E5E1D8] font-medium">{meta.name}:</span> {meta.description}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {filteredAlgos.map((algo) => {
                  const active = config.algorithm === algo.id;
                  return (
                    <button
                      key={algo.id}
                      type="button"
                      onClick={() => selectAlgorithm(algo.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#202634] border-[#D4A14A] text-[#F2EFE9]'
                          : 'bg-[#0F1218] border-[#222733] text-[#B7B2A8] hover:border-[#394152] hover:text-[#F2EFE9]'
                      }`}
                    >
                      {algo.shortName}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TAB 2: FORMA E MISURA */}
          {activeTab === 'forma' && (
            <div className="space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Dimension sliders */}
                <div className="space-y-2.5">
                  <div className="flex items-center gap-4">
                    <div className="flex-1">
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-[#A5A096]">
                          {isPolar
                            ? 'Anelli concentrici'
                            : meta.sizeLabel ?? 'Larghezza'}
                        </span>
                        <span className="font-mono tabular-nums text-[#F2EFE9]">
                          {config.algorithm === 'cretese'
                            ? `${maze.stats.maxDistance - 1} circuiti`
                            : config.width}
                        </span>
                      </div>
                      <input
                        type="range"
                        className="dedalo-slider w-full"
                        min={config.algorithm === 'chartres' ? 7 : config.algorithm === 'weave' ? 7 : 5}
                        max={
                          config.algorithm === 'chartres'
                            ? 15
                            : config.algorithm === 'cretese'
                              ? 18
                              : config.algorithm === 'romano'
                                ? 18
                                : config.algorithm === 'spirale'
                                  ? 22
                                  : isPolar
                                    ? 24
                                    : 34
                        }
                        step={config.algorithm === 'chartres' ? 2 : 1}
                        value={config.width}
                        onChange={(e) => onUpdateConfig({ width: Number(e.target.value) })}
                      />
                    </div>

                    {!isPolar && !isSingleSize && (
                      <div className="flex-1">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[#A5A096]">Altezza</span>
                          <span className="font-mono tabular-nums text-[#F2EFE9]">{config.height}</span>
                        </div>
                        <input
                          type="range"
                          className="dedalo-slider w-full"
                          min={config.algorithm === 'weave' ? 7 : 5}
                          max={34}
                          step={1}
                          value={config.height}
                          onChange={(e) => onUpdateConfig({ height: Number(e.target.value) })}
                        />
                      </div>
                    )}
                  </div>

                  {/* Braid loops & Seed */}
                  <div className="flex flex-wrap items-center gap-3">
                    {meta.supportsBraid && (
                      <div className="flex-1 min-w-[130px]">
                        <div className="flex justify-between text-xs mb-1">
                          <span className="text-[#A5A096]">Anelli / Cicli</span>
                          <span className="font-mono tabular-nums text-[#F2EFE9]">
                            {config.braidPercent}%
                          </span>
                        </div>
                        <input
                          type="range"
                          className="dedalo-slider w-full"
                          min={0}
                          max={100}
                          step={5}
                          value={config.braidPercent}
                          onChange={(e) => onUpdateConfig({ braidPercent: Number(e.target.value) })}
                        />
                      </div>
                    )}

                    {meta.supportsSeed && (
                      <div className="flex items-center gap-2 shrink-0">
                        <label htmlFor="dedalo-seed" className="text-xs text-[#A5A096]">
                          Seme
                        </label>
                        <input
                          id="dedalo-seed"
                          type="number"
                          value={config.seed}
                          onChange={(e) =>
                            onUpdateConfig({ seed: Math.max(1, Math.floor(Number(e.target.value) || 1)) })
                          }
                          className="w-20 px-2 py-1 rounded-md bg-[#0D1016] border border-[#252A36] text-xs font-mono tabular-nums text-[#F2EFE9] focus:outline-none focus:border-[#D4A14A]"
                        />
                      </div>
                    )}

                    {meta.category !== 'unicursale' && (
                      <div className="flex items-center gap-1 p-0.5 rounded-md bg-[#0D1016] border border-[#222733] shrink-0">
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ entranceMode: 'perimetro' })}
                          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                            config.entranceMode === 'perimetro'
                              ? 'bg-[#222836] text-[#F2EFE9]'
                              : 'text-[#8F8A82] hover:text-[#F2EFE9]'
                          }`}
                        >
                          Bordo → Bordo
                        </button>
                        <button
                          type="button"
                          onClick={() => onUpdateConfig({ entranceMode: 'centro' })}
                          className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap ${
                            config.entranceMode === 'centro'
                              ? 'bg-[#222836] text-[#F2EFE9]'
                              : 'text-[#8F8A82] hover:text-[#F2EFE9]'
                          }`}
                        >
                          Bordo → Centro
                        </button>
                      </div>
                    )}
                  </div>
                </div>

                {/* Tessellation & Shape */}
                <div className="space-y-2">
                  {meta.supportsTessellation ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#8F8A82] mr-1 shrink-0">Griglia</span>
                      {TESSELLATIONS.map((t) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => onUpdateConfig({ tessellation: t.id })}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            config.tessellation === t.id
                              ? 'bg-[#202634] border-[#D4A14A] text-[#F2EFE9]'
                              : 'bg-[#0F1218] border-[#222733] text-[#A5A096] hover:text-[#F2EFE9]'
                          }`}
                        >
                          {t.label}
                        </button>
                      ))}
                    </div>
                  ) : (
                    <p className="text-xs text-[#8F8A82]">
                      Geometria fissa definita dal modello {meta.name}.
                    </p>
                  )}

                  {meta.supportsShape && !isPolar && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-[11px] text-[#8F8A82] mr-1 shrink-0">Forma</span>
                      {SHAPES.map((s) => (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => onUpdateConfig({ shape: s.id })}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                            config.shape === s.id
                              ? 'bg-[#202634] border-[#D4A14A] text-[#F2EFE9]'
                              : 'bg-[#0F1218] border-[#222733] text-[#A5A096] hover:text-[#F2EFE9]'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 3: ASPETTO / MATERIALI */}
          {activeTab === 'aspetto' && (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-2">
                {(Object.keys(MATERIAL_THEMES) as MaterialThemeId[]).map((id) => {
                  const th = MATERIAL_THEMES[id];
                  const active = config.material === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => onUpdateConfig({ material: id })}
                      className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-[#202634] border-[#D4A14A] text-[#F2EFE9]'
                          : 'bg-[#0F1218] border-[#222733] text-[#A5A096] hover:text-[#F2EFE9]'
                      }`}
                    >
                      <span
                        className="w-3.5 h-3.5 rounded-full border border-white/20 shrink-0"
                        style={{ backgroundColor: th.swatch }}
                      />
                      <span>{th.label}</span>
                    </button>
                  );
                })}
              </div>

              <div className="flex items-center gap-4 flex-1 min-w-[240px] max-w-[340px]">
                <div className="flex-1">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#A5A096]">Altezza muri</span>
                    <span className="font-mono tabular-nums text-[#F2EFE9]">
                      {config.wallHeight.toFixed(1)}m
                    </span>
                  </div>
                  <input
                    type="range"
                    className="dedalo-slider w-full"
                    min={0.8}
                    max={4.5}
                    step={0.1}
                    value={config.wallHeight}
                    onChange={(e) => onUpdateConfig({ wallHeight: Number(e.target.value) })}
                  />
                </div>
                <div className="flex-1">
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-[#A5A096]">Spessore</span>
                    <span className="font-mono tabular-nums text-[#F2EFE9]">
                      {Math.round(config.wallThickness * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    className="dedalo-slider w-full"
                    min={0.08}
                    max={0.3}
                    step={0.01}
                    value={config.wallThickness}
                    onChange={(e) => onUpdateConfig({ wallThickness: Number(e.target.value) })}
                  />
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onUpdateConfig({ showHeatmap: !config.showHeatmap })}
                  className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    config.showHeatmap
                      ? 'bg-[#202634] border-[#D4A14A] text-[#F2EFE9]'
                      : 'bg-[#0F1218] border-[#222733] text-[#A5A096] hover:text-[#F2EFE9]'
                  }`}
                >
                  <Flame className="w-3.5 h-3.5 text-[#D4A14A]" />
                  <span>Mappa distanze</span>
                </button>
              </div>
            </div>
          )}

          {/* TAB 4: ESPORTA */}
          {activeTab === 'esporta' && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    downloadSVG(maze, {
                      includeSolution: exportSolution,
                      printLight,
                      includeHeatmap: config.showHeatmap,
                    })
                  }
                  className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-medium bg-[#D4A14A] text-[#0B0D11] hover:bg-[#E2B25E] transition-colors whitespace-nowrap shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  SVG vettoriale
                </button>

                <button
                  type="button"
                  onClick={() =>
                    downloadPNG(maze, {
                      includeSolution: exportSolution,
                      printLight,
                      includeHeatmap: config.showHeatmap,
                    })
                  }
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1E2430] border border-[#2F3646] text-[#F2EFE9] hover:bg-[#2A3142] transition-colors whitespace-nowrap shrink-0"
                >
                  <ImageIcon className="w-3.5 h-3.5 text-[#D4A14A]" />
                  PNG HD
                </button>

                {viewMode !== '2d' && onCapture3D && (
                  <button
                    type="button"
                    onClick={onCapture3D}
                    className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1E2430] border border-[#2F3646] text-[#F2EFE9] hover:bg-[#2A3142] transition-colors whitespace-nowrap shrink-0"
                  >
                    <Camera className="w-3.5 h-3.5 text-[#D4A14A]" />
                    Foto 3D
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => downloadSTL(maze)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1E2430] border border-[#2F3646] text-[#F2EFE9] hover:bg-[#2A3142] transition-colors whitespace-nowrap shrink-0"
                  title="Modello 3D pronto per stampa (140mm)"
                >
                  <Layers className="w-3.5 h-3.5 text-[#D4A14A]" />
                  STL (Stampa 3D)
                </button>

                <button
                  type="button"
                  onClick={() => downloadOBJ(maze)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1E2430] border border-[#2F3646] text-[#F2EFE9] hover:bg-[#2A3142] transition-colors whitespace-nowrap shrink-0"
                >
                  <Layers className="w-3.5 h-3.5" />
                  OBJ 3D
                </button>

                <button
                  type="button"
                  onClick={() => downloadJSON(maze)}
                  className="flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium bg-[#1E2430] border border-[#2F3646] text-[#F2EFE9] hover:bg-[#2A3142] transition-colors whitespace-nowrap shrink-0"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  JSON
                </button>
              </div>

              <div className="flex items-center gap-4 text-xs text-[#B7B2A8] shrink-0">
                <label className="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={printLight}
                    onChange={(e) => setPrintLight(e.target.checked)}
                    className="accent-[#D4A14A] rounded"
                  />
                  Sfondo bianco
                </label>
                <label className="flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={exportSolution}
                    onChange={(e) => setExportSolution(e.target.checked)}
                    className="accent-[#D4A14A] rounded"
                  />
                  Includi soluzione
                </label>
              </div>
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
};
