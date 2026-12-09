import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download } from 'lucide-react';
import { DEFAULT_CONFIG, getAlgorithmMeta, MazeConfig, ViewMode } from './maze/types';
import { generateMaze } from './maze/generators';
import { MazeCanvas2D } from './components/MazeCanvas2D';
import { MazeScene3D } from './components/MazeScene3D';
import { ControlDock, DockTab } from './components/ControlDock';

export default function App() {
  const [config, setConfig] = useState<MazeConfig>(DEFAULT_CONFIG);
  const [viewMode, setViewMode] = useState<ViewMode>('2d');
  const [dockExpanded, setDockExpanded] = useState(true);
  const [activeTab, setActiveTab] = useState<DockTab>('tipo');
  const capture3DRef = useRef<(() => void) | null>(null);

  const maze = useMemo(() => generateMaze(config), [config]);
  const meta = getAlgorithmMeta(config.algorithm);

  const updateConfig = useCallback((patch: Partial<MazeConfig>) => {
    setConfig((prev) => ({ ...prev, ...patch }));
  }, []);

  const randomizeSeed = useCallback(() => {
    setConfig((prev) => ({
      ...prev,
      seed: Math.floor(1000 + Math.random() * 900000),
    }));
  }, []);

  const handleViewChange = useCallback((next: ViewMode) => {
    setViewMode(next);
    if (next === 'fp') {
      // Auto-collapse controls for unobstructed first-person immersion
      setDockExpanded(false);
    }
  }, []);

  const handleOpenExport = useCallback(() => {
    setActiveTab('esporta');
    setDockExpanded(true);
  }, []);

  const handleCaptureReady = useCallback((fn: (() => void) | null) => {
    capture3DRef.current = fn;
  }, []);

  const triggerCapture3D = useCallback(() => {
    capture3DRef.current?.();
  }, []);

  // Global shortcut: H toggles bottom control dock (Zen / Cinema mode)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.key === 'h' || e.key === 'H') {
        setDockExpanded((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-[#0B0D11] text-[#F2EFE9]">
      {/* Clean 3-zone Top Bar Contract */}
      <header className="h-14 shrink-0 flex items-center justify-between gap-8 px-6 border-b border-[#1E232E] bg-[#0B0D11] z-20">
        {/* Zone 1: Single-element display wordmark */}
        <span className="font-display text-lg font-semibold tracking-tight text-[#F2EFE9] whitespace-nowrap shrink-0">
          Dedalo
        </span>

        {/* Zone 2: Clean single-line view navigation links */}
        <nav className="flex items-center gap-6 text-sm font-medium" aria-label="Modalità di visualizzazione">
          {(
            [
              { id: '2d', label: 'Pianta 2D' },
              { id: 'orbit', label: 'Orbita 3D' },
              { id: 'fp', label: 'Cammina 3D' },
            ] as { id: ViewMode; label: string }[]
          ).map((item) => {
            const active = viewMode === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleViewChange(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-[#F2EFE9]' : 'text-[#8F8A82] hover:text-[#D8D3C9]'
                }`}
              >
                {item.label}
                {active && (
                  <span
                    className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-[#D4A14A]"
                    aria-hidden="true"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary CTA */}
        <div className="flex items-center shrink-0">
          <button
            type="button"
            onClick={handleOpenExport}
            className="flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold bg-[#D4A14A] text-[#0B0D11] hover:bg-[#E2B25E] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Scarica</span>
          </button>
        </div>
      </header>

      {/* Main unobstructed spatial viewport */}
      <main className="relative flex-1 min-h-0 w-full overflow-hidden">
        {viewMode === '2d' ? (
          <MazeCanvas2D maze={maze} dockExpanded={dockExpanded} />
        ) : (
          <MazeScene3D
            maze={maze}
            mode={viewMode}
            onExitFirstPerson={() => setViewMode('orbit')}
            onCaptureReady={handleCaptureReady}
          />
        )}

        {/* Quiet unboxed inline metadata strip (top-center, hidden in FP to keep immersion) */}
        {viewMode !== 'fp' && (
          <div className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-10 hidden md:flex items-center gap-2.5 text-xs text-[#B7B2A8] whitespace-nowrap">
            <span className="font-medium text-[#F2EFE9]">{meta.name}</span>
            <span aria-hidden="true" className="text-[#565C6B]">·</span>
            <span>{maze.stats.topologyLabel}</span>
            <span aria-hidden="true" className="text-[#565C6B]">·</span>
            <span className="font-mono tabular-nums">{maze.stats.cells} celle</span>
            <span aria-hidden="true" className="text-[#565C6B]">·</span>
            <span className="font-mono tabular-nums">{maze.stats.deadEnds} vicoli ciechi</span>
            <span aria-hidden="true" className="text-[#565C6B]">·</span>
            <span className="font-mono tabular-nums">soluzione {maze.stats.solutionLength}</span>
          </div>
        )}

        {/* Unified Collapsible Bottom Control Dock */}
        <ControlDock
          config={config}
          maze={maze}
          viewMode={viewMode}
          expanded={dockExpanded}
          activeTab={activeTab}
          onToggleExpanded={() => setDockExpanded((v) => !v)}
          onChangeTab={setActiveTab}
          onUpdateConfig={updateConfig}
          onRandomizeSeed={randomizeSeed}
          onCapture3D={triggerCapture3D}
        />
      </main>
    </div>
  );
}
