import React, { useEffect, useRef, useState } from 'react';
import { Maximize2, Minus, Plus } from 'lucide-react';
import { MATERIAL_THEMES, MazeResult } from '../maze/types';
import { heatmapColor } from '../maze/generators';

interface MazeCanvas2DProps {
  maze: MazeResult;
  dockExpanded: boolean;
}

export const MazeCanvas2D: React.FC<MazeCanvas2DProps> = ({ maze, dockExpanded }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const [zoom, setZoom] = useState(1);
  const panRef = useRef({ x: 0, y: 0 });
  const zoomRef = useRef(1);
  const draggingRef = useRef<{ active: boolean; sx: number; sy: number; px: number; py: number }>({
    active: false,
    sx: 0,
    sy: 0,
    px: 0,
    py: 0,
  });

  // Reset view gently whenever maze geometry changes significantly
  useEffect(() => {
    panRef.current = { x: 0, y: 0 };
    zoomRef.current = 1;
    setZoom(1);
  }, [maze.config.algorithm, maze.config.tessellation, maze.config.shape, maze.config.width, maze.config.height]);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;

    const draw = () => {
      const rect = container.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const cw = Math.floor(rect.width * dpr);
      const ch = Math.floor(rect.height * dpr);
      if (canvas.width !== cw || canvas.height !== ch) {
        canvas.width = cw;
        canvas.height = ch;
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const theme = MATERIAL_THEMES[maze.config.material];
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      // Architectural studio background
      ctx.fillStyle = theme.svgBg;
      ctx.fillRect(0, 0, rect.width, rect.height);

      // Subtle drafting dot grid
      ctx.fillStyle = 'rgba(242, 239, 233, 0.05)';
      const gridStep = 28;
      for (let gx = (rect.width * 0.5) % gridStep; gx < rect.width; gx += gridStep) {
        for (let gy = (rect.height * 0.5) % gridStep; gy < rect.height; gy += gridStep) {
          ctx.fillRect(gx - 0.5, gy - 0.5, 1, 1);
        }
      }

      const { bounds, cellSize, floors, walls, solution, start, end, bridges, stats } = maze;
      const bottomReserve = dockExpanded ? 220 : 54;
      const availW = Math.max(120, rect.width - 72);
      const availH = Math.max(120, rect.height - bottomReserve - 48);
      const centerX = rect.width * 0.5 + panRef.current.x;
      const centerY = (rect.height - bottomReserve) * 0.5 + 16 + panRef.current.y;

      const pad = cellSize * 1.1;
      const worldW = Math.max(1, bounds.width + pad * 2);
      const worldH = Math.max(1, bounds.height + pad * 2);
      const fitScale = Math.min(availW / worldW, availH / worldH) * zoomRef.current;

      const midX = (bounds.minX + bounds.maxX) * 0.5;
      const midY = (bounds.minY + bounds.maxY) * 0.5;

      ctx.save();
      ctx.translate(centerX, centerY);
      ctx.scale(fitScale, fitScale);
      ctx.translate(-midX, -midY);

      // Floors / heatmap
      for (const f of floors) {
        if (f.points.length < 3) continue;
        ctx.beginPath();
        ctx.moveTo(f.points[0].x, f.points[0].y);
        for (let i = 1; i < f.points.length; i++) ctx.lineTo(f.points[i].x, f.points[i].y);
        ctx.closePath();
        ctx.fillStyle = maze.config.showHeatmap
          ? heatmapColor(f.distance / Math.max(1, stats.maxDistance))
          : theme.svgFloor;
        ctx.fill();
      }

      // Weave bridge decks
      for (const b of bridges) {
        const bw = b.horizontal ? b.length : b.width;
        const bh = b.horizontal ? b.width : b.length;
        ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
        ctx.fillRect(b.x - bw / 2 + 0.14, b.y - bh / 2 + 0.16, bw, bh);
        ctx.fillStyle = '#2A313E';
        ctx.fillRect(b.x - bw / 2, b.y - bh / 2, bw, bh);
      }

      // Solution path ("Filo di Arianna")
      if (maze.config.showSolution && solution.length > 1) {
        ctx.beginPath();
        ctx.moveTo(solution[0].x, solution[0].y);
        for (let i = 1; i < solution.length; i++) ctx.lineTo(solution[i].x, solution[i].y);
        ctx.strokeStyle = 'rgba(212, 161, 74, 0.25)';
        ctx.lineWidth = cellSize * 0.42;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();

        ctx.beginPath();
        ctx.moveTo(solution[0].x, solution[0].y);
        for (let i = 1; i < solution.length; i++) ctx.lineTo(solution[i].x, solution[i].y);
        ctx.strokeStyle = '#E6B760';
        ctx.lineWidth = cellSize * 0.18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke();
      }

      // Walls (inner + outer slightly heavier for architectural hierarchy)
      const baseStroke = Math.max(0.14, cellSize * maze.config.wallThickness);
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.beginPath();
      for (const w of walls) {
        if (w.kind === 'outer' || w.kind === 'bridge-rail') continue;
        ctx.moveTo(w.x1, w.y1);
        ctx.lineTo(w.x2, w.y2);
      }
      ctx.strokeStyle = theme.svgWall;
      ctx.lineWidth = baseStroke;
      ctx.stroke();

      ctx.beginPath();
      for (const w of walls) {
        if (w.kind !== 'outer') continue;
        ctx.moveTo(w.x1, w.y1);
        ctx.lineTo(w.x2, w.y2);
      }
      ctx.strokeStyle = theme.svgWall;
      ctx.lineWidth = baseStroke * 1.25;
      ctx.stroke();

      if (bridges.length > 0) {
        ctx.beginPath();
        for (const w of walls) {
          if (w.kind !== 'bridge-rail') continue;
          ctx.moveTo(w.x1, w.y1);
          ctx.lineTo(w.x2, w.y2);
        }
        ctx.strokeStyle = '#D4A14A';
        ctx.lineWidth = baseStroke * 0.85;
        ctx.stroke();
      }

      // Start marker (emerald ring)
      const mr = cellSize * 0.27;
      ctx.beginPath();
      ctx.arc(start.x, start.y, mr * 1.45, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(52, 211, 153, 0.18)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(start.x, start.y, mr, 0, Math.PI * 2);
      ctx.fillStyle = '#34D399';
      ctx.fill();

      // End marker (brass gold diamond/circle)
      ctx.beginPath();
      ctx.arc(end.x, end.y, mr * 1.45, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(212, 161, 74, 0.22)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(end.x, end.y, mr, 0, Math.PI * 2);
      ctx.fillStyle = '#D4A14A';
      ctx.fill();

      ctx.restore();
    };

    draw();

    const ro = new ResizeObserver(() => draw());
    ro.observe(container);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      const next = Math.max(0.35, Math.min(8, zoomRef.current * factor));
      zoomRef.current = next;
      setZoom(next);
      draw();
    };

    const onPointerDown = (e: PointerEvent) => {
      draggingRef.current = {
        active: true,
        sx: e.clientX,
        sy: e.clientY,
        px: panRef.current.x,
        py: panRef.current.y,
      };
      canvas.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!draggingRef.current.active) return;
      panRef.current = {
        x: draggingRef.current.px + (e.clientX - draggingRef.current.sx),
        y: draggingRef.current.py + (e.clientY - draggingRef.current.sy),
      };
      draw();
    };

    const onPointerUp = (e: PointerEvent) => {
      draggingRef.current.active = false;
      try {
        canvas.releasePointerCapture(e.pointerId);
      } catch {
        // ignore if not captured
      }
    };

    const onDoubleClick = () => {
      panRef.current = { x: 0, y: 0 };
      zoomRef.current = 1;
      setZoom(1);
      draw();
    };

    canvas.addEventListener('wheel', onWheel, { passive: false });
    canvas.addEventListener('pointerdown', onPointerDown);
    canvas.addEventListener('pointermove', onPointerMove);
    canvas.addEventListener('pointerup', onPointerUp);
    canvas.addEventListener('pointercancel', onPointerUp);
    canvas.addEventListener('dblclick', onDoubleClick);

    return () => {
      ro.disconnect();
      canvas.removeEventListener('wheel', onWheel);
      canvas.removeEventListener('pointerdown', onPointerDown);
      canvas.removeEventListener('pointermove', onPointerMove);
      canvas.removeEventListener('pointerup', onPointerUp);
      canvas.removeEventListener('pointercancel', onPointerUp);
      canvas.removeEventListener('dblclick', onDoubleClick);
    };
  }, [maze, dockExpanded, zoom]);

  const adjustZoom = (factor: number) => {
    const next = Math.max(0.35, Math.min(8, zoomRef.current * factor));
    zoomRef.current = next;
    setZoom(next);
  };

  const resetView = () => {
    panRef.current = { x: 0, y: 0 };
    zoomRef.current = 1;
    setZoom(1);
  };

  return (
    <div ref={containerRef} className="relative w-full h-full select-none overflow-hidden">
      <canvas
        ref={canvasRef}
        className="block w-full h-full cursor-grab active:cursor-grabbing"
        aria-label="Pianta 2D del labirinto"
      />

      {/* Discreet bottom-right zoom & legend */}
      <div className="absolute top-4 right-4 z-10 flex items-center gap-1 rounded-lg bg-[#13161D]/95 border border-[#252A36] p-1">
        <button
          type="button"
          onClick={() => adjustZoom(0.8)}
          className="p-1.5 rounded text-[#B7B2A8] hover:text-[#F2EFE9] hover:bg-[#1E232E] transition-colors"
          title="Riduci zoom"
          aria-label="Riduci zoom"
        >
          <Minus className="w-3.5 h-3.5" />
        </button>
        <span className="px-1.5 text-[11px] font-mono tabular-nums text-[#C9C4BA] min-w-[44px] text-center">
          {Math.round(zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => adjustZoom(1.25)}
          className="p-1.5 rounded text-[#B7B2A8] hover:text-[#F2EFE9] hover:bg-[#1E232E] transition-colors"
          title="Aumenta zoom"
          aria-label="Aumenta zoom"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
        <div className="w-px h-4 bg-[#252A36] mx-0.5" />
        <button
          type="button"
          onClick={resetView}
          className="p-1.5 rounded text-[#B7B2A8] hover:text-[#F2EFE9] hover:bg-[#1E232E] transition-colors"
          title="Centra vista (doppio clic)"
          aria-label="Centra vista"
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Quiet start/end legend */}
      <div className="absolute top-4 left-4 z-10 flex items-center gap-3 text-xs text-[#A5A096] pointer-events-none">
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#34D399]" />
          Ingresso
        </span>
        <span aria-hidden="true">·</span>
        <span className="flex items-center gap-1.5">
          <span className="w-2 h-2 rounded-full bg-[#D4A14A]" />
          Uscita
        </span>
      </div>
    </div>
  );
};
