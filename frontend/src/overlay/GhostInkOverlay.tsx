import React, { useEffect, useRef, useState } from 'react';
import { getStroke } from 'perfect-freehand';
import type { GhostInkProposal, Stroke } from '../canvas/types';
import { textToHandwrittenStrokes } from '../canvas/fontStrokes';

interface GhostInkOverlayProps {
  proposal: GhostInkProposal | null;
  onAccept: (strokes: Stroke[]) => void;
  onReject: () => void;
}

export const GhostInkOverlay: React.FC<GhostInkOverlayProps> = ({
  proposal,
  onAccept,
  onReject,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [ghostStrokes, setGhostStrokes] = useState<Stroke[]>([]);

  // Generate Caveat strokes and animate 50% opacity left-to-right ghost reveal on paper
  useEffect(() => {
    let cancelled = false;
    let animId = 0;

    if (!proposal) {
      setGhostStrokes([]);
      return;
    }

    const fontSize = Math.max(28, Math.min(44, proposal.lineHeight || 36));
    textToHandwrittenStrokes(
      proposal.text,
      proposal.x,
      proposal.y + fontSize * 0.78,
      fontSize,
      'rgba(74, 85, 104, 0.5)',
      'ghost'
    ).then(strokes => {
      if (cancelled) return;
      setGhostStrokes(strokes);

      const canvas = canvasRef.current;
      if (!canvas) return;
      const parent = canvas.parentElement;
      canvas.width = parent?.clientWidth || window.innerWidth;
      canvas.height = parent?.clientHeight || window.innerHeight;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const startTime = performance.now();
      const duration = 550;

      const drawFrame = (now: number) => {
        if (cancelled) return;
        const progress = Math.min(1, (now - startTime) / duration);
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const maxVisible = Math.ceil(strokes.length * progress);
        ctx.fillStyle = 'rgba(71, 85, 105, 0.5)';
        for (let sIdx = 0; sIdx < maxVisible; sIdx++) {
          const stroke = strokes[sIdx];
          const outline = getStroke(stroke.points, {
            size: stroke.size || 2.2,
            thinning: 0.45,
            smoothing: 0.5,
            streamline: 0.5,
          });
          if (outline.length === 0) continue;
          ctx.beginPath();
          ctx.moveTo(outline[0][0], outline[0][1]);
          for (let i = 1; i < outline.length; i++) {
            ctx.lineTo(outline[i][0], outline[i][1]);
          }
          ctx.closePath();
          ctx.fill();
        }

        if (progress < 1) {
          animId = requestAnimationFrame(drawFrame);
        }
      };

      animId = requestAnimationFrame(drawFrame);
    });

    return () => {
      cancelled = true;
      cancelAnimationFrame(animId);
    };
  }, [proposal]);

  // Keyboard shortcuts: Tab accepts, Escape dismisses
  useEffect(() => {
    if (!proposal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Tab') {
        e.preventDefault();
        onAccept(ghostStrokes);
      } else if (e.key === 'Escape') {
        onReject();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [proposal, ghostStrokes, onAccept, onReject]);

  if (!proposal) return null;

  const pillX = Math.max(120, proposal.x);
  const pillY = proposal.y + (proposal.lineHeight || 36) + 12;

  return (
    <div className="absolute inset-0 pointer-events-none z-25">
      <canvas ref={canvasRef} className="w-full h-full pointer-events-none" />

      <div
        style={{ left: `${pillX}px`, top: `${pillY}px` }}
        className="absolute pointer-events-auto flex items-center gap-2 bg-[#FFFDF9]/95 border border-[#D5CFBA] rounded-full px-3 py-1 shadow-sm"
      >
        <span className="text-[11px] font-mono text-[#7A7268]">Ghost step</span>
        <button
          onClick={() => onAccept(ghostStrokes)}
          className="px-2.5 py-1 text-xs font-semibold bg-[#2E7D32] hover:bg-[#1B5E20] text-white rounded-full transition-colors"
          title="Accept ghost ink (Tab)"
        >
          Accept (Tab) ✓
        </button>
        <button
          onClick={onReject}
          className="px-2 py-1 text-xs text-[#718096] hover:text-[#D93829] rounded-full transition-colors"
          title="Dismiss (Esc)"
        >
          ✕
        </button>
      </div>
    </div>
  );
};
