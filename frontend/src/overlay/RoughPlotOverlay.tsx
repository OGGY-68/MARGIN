import React, { useEffect, useRef, useState } from 'react';
import rough from 'roughjs';
import * as math from 'mathjs';
import type { PlotData } from '../canvas/types';

interface NotebookOverlayProps {
  plots: PlotData[];
  onRemovePlot: (id: string) => void;
}

export const RoughPlotOverlay: React.FC<NotebookOverlayProps> = ({ plots, onRemovePlot }) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [size, setSize] = useState({ w: 800, h: 600 });

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const sync = () => setSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.width = size.w;
    canvas.height = size.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    const rc = rough.canvas(canvas);

    for (const plot of plots) {
      const { x, y, width, height, expression, xMin, xMax, roots, vertex } = plot;
      const normalizedExpr = expression.replace(/\*\*/g, '^');

      rc.rectangle(x, y, width, height, {
        fill: '#FFFDF9',
        fillStyle: 'solid',
        stroke: '#D5CFC4',
        strokeWidth: 1.2,
        roughness: 1.0,
      });

      const midY = y + height / 2;
      const midX = x + width / 2;

      rc.line(x + 10, midY, x + width - 10, midY, {
        stroke: '#8C827A',
        strokeWidth: 1.5,
        roughness: 0.8,
      });

      rc.line(midX, y + 10, midX, y + height - 10, {
        stroke: '#8C827A',
        strokeWidth: 1.5,
        roughness: 0.8,
      });

      try {
        const expr = math.compile(normalizedExpr);
        const points: [number, number][] = [];
        const steps = 200;
        const dx = (xMax - xMin) / steps;

        const yVals: number[] = [];
        for (let i = 0; i <= steps; i++) {
          const xVal = xMin + i * dx;
          try {
            const yVal = expr.evaluate({ x: xVal });
            if (typeof yVal === 'number' && !isNaN(yVal) && isFinite(yVal)) {
              yVals.push(yVal);
            }
          } catch {}
        }

        const maxAbsY = Math.max(1, ...yVals.map(Math.abs));
        const yScale = (height / 2 - 24) / maxAbsY;
        const xScale = (width - 40) / (xMax - xMin);

        for (let i = 0; i <= steps; i++) {
          const xVal = xMin + i * dx;
          try {
            const yVal = expr.evaluate({ x: xVal });
            if (typeof yVal === 'number' && !isNaN(yVal) && isFinite(yVal)) {
              const canvasX = midX + xVal * xScale;
              const canvasY = midY - yVal * yScale;
              if (canvasX >= x + 6 && canvasX <= x + width - 6 && canvasY >= y + 6 && canvasY <= y + height - 6) {
                points.push([canvasX, canvasY]);
              }
            }
          } catch {}
        }

        if (points.length > 2) {
          rc.curve(points, {
            stroke: '#1A56B2',
            strokeWidth: 2.2,
            roughness: 0.6,
          });
        }

        // Plot & label SymPy roots and vertex
        const parsePair = (label: string): [number, number] | null => {
          const m = label.match(/\(\s*([-0-9.]+)\s*,\s*([-0-9.]+)\s*\)/);
          if (!m) return null;
          return [parseFloat(m[1]), parseFloat(m[2])];
        };

        if (roots && roots.length > 0) {
          for (const r of roots) {
            const pt = parsePair(r);
            if (!pt) continue;
            const cx = midX + pt[0] * xScale;
            const cy = midY - pt[1] * yScale;
            if (cx >= x + 8 && cx <= x + width - 8 && cy >= y + 8 && cy <= y + height - 8) {
              rc.circle(cx, cy, 7, { fill: '#D93829', fillStyle: 'solid', stroke: '#D93829', roughness: 0.5 });
              ctx.fillStyle = '#8C2B22';
              ctx.font = '13px Caveat, cursive';
              ctx.fillText(r, cx + 5, cy - 6);
            }
          }
        }

        if (vertex) {
          const vp = parsePair(vertex);
          if (vp) {
            const vx = midX + vp[0] * xScale;
            const vy = midY - vp[1] * yScale;
            if (vx >= x + 8 && vx <= x + width - 8 && vy >= y + 8 && vy <= y + height - 8) {
              rc.circle(vx, vy, 7, { fill: '#2E7D32', fillStyle: 'solid', stroke: '#2E7D32', roughness: 0.5 });
              ctx.fillStyle = '#1B5E20';
              ctx.font = '13px Caveat, cursive';
              ctx.fillText(`v${vertex}`, vx + 5, vy + 14);
            }
          }
        }
      } catch (err) {
        console.warn('Plot rendering error:', err);
      }

      ctx.fillStyle = '#2A2D34';
      ctx.font = '16px Caveat, cursive';
      ctx.fillText(`y = ${normalizedExpr}`, x + 14, y + 22);
    }
  }, [plots, size]);

  return (
    <div ref={containerRef} className="absolute inset-0 pointer-events-none z-20">
      <canvas ref={canvasRef} className="w-full h-full" />
      {plots.map(p => (
        <button
          key={p.id}
          onClick={() => onRemovePlot(p.id)}
          style={{ left: p.x + p.width - 28, top: p.y + 6 }}
          className="absolute pointer-events-auto w-6 h-6 rounded-full bg-[#EFE9DF] text-[#7A7268] hover:text-[#D93829] flex items-center justify-center text-xs font-mono transition-colors shadow-sm"
          title="Remove plot"
        >
          ✕
        </button>
      ))}
    </div>
  );
};
