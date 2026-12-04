import React, { useEffect, useRef, useState } from 'react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { ChevronLeft, ChevronRight, ZoomIn, ZoomOut, Sparkles, X, FileText } from 'lucide-react';
import type { Point } from '../canvas/types';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export interface PdfSelection {
  pngBase64: string;
  pageNum: number;
  fileName: string;
}

interface HomeworkPdfPaneProps {
  file: File;
  selection: PdfSelection | null;
  onSelectRegion: (sel: PdfSelection | null) => void;
  onAskSelected: () => void;
  onClose: () => void;
}

export const HomeworkPdfPane: React.FC<HomeworkPdfPaneProps> = ({
  file,
  selection,
  onSelectRegion,
  onAskSelected,
  onClose,
}) => {
  const pdfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const lassoCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pdfDocRef = useRef<pdfjsLib.PDFDocumentProxy | null>(null);
  const renderTaskRef = useRef<pdfjsLib.RenderTask | null>(null);

  const [numPages, setNumPages] = useState(1);
  const [pageNum, setPageNum] = useState(1);
  const [zoom, setZoom] = useState(1.1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const isDrawingRef = useRef(false);
  const lassoPointsRef = useRef<Point[]>([]);
  const [selectedBox, setSelectedBox] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);

  // Load PDF document when file changes
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    setSelectedBox(null);
    onSelectRegion(null);

    file.arrayBuffer().then(async (buf) => {
      try {
        const doc = await pdfjsLib.getDocument({ data: new Uint8Array(buf) }).promise;
        if (cancelled) {
          void doc.cleanup();
          return;
        }
        if (pdfDocRef.current) {
          void pdfDocRef.current.cleanup();
        }
        pdfDocRef.current = doc;
        setNumPages(doc.numPages);
        setPageNum(1);
        setLoading(false);
      } catch (err) {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to load PDF');
          setLoading(false);
        }
      }
    });

    return () => {
      cancelled = true;
    };
  }, [file]);

  // Render active page onto pdfCanvasRef
  useEffect(() => {
    const doc = pdfDocRef.current;
    const pdfCanvas = pdfCanvasRef.current;
    const lassoCanvas = lassoCanvasRef.current;
    if (!doc || !pdfCanvas || !lassoCanvas || loading) return;

    let cancelled = false;
    setSelectedBox(null);

    (async () => {
      try {
        if (renderTaskRef.current) {
          renderTaskRef.current.cancel();
        }
        const page = await doc.getPage(pageNum);
        if (cancelled) return;

        const viewport = page.getViewport({ scale: zoom });
        const dpr = window.devicePixelRatio || 1;
        const cssW = Math.floor(viewport.width);
        const cssH = Math.floor(viewport.height);

        pdfCanvas.width = Math.floor(cssW * dpr);
        pdfCanvas.height = Math.floor(cssH * dpr);
        pdfCanvas.style.width = `${cssW}px`;
        pdfCanvas.style.height = `${cssH}px`;

        lassoCanvas.width = cssW;
        lassoCanvas.height = cssH;
        lassoCanvas.style.width = `${cssW}px`;
        lassoCanvas.style.height = `${cssH}px`;

        const ctx = pdfCanvas.getContext('2d');
        if (!ctx) return;

        ctx.save();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);
        ctx.restore();

        const task = page.render({
          canvas: pdfCanvas,
          canvasContext: ctx,
          viewport,
          transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : undefined,
        });
        renderTaskRef.current = task;
        await task.promise;
      } catch (err: any) {
        if (err?.name !== 'RenderingCancelledException' && !cancelled) {
          setError(err instanceof Error ? err.message : 'Failed to render PDF page');
        }
      }
    })();

    return () => {
      cancelled = true;
      if (renderTaskRef.current) {
        renderTaskRef.current.cancel();
      }
    };
  }, [pageNum, zoom, loading, file]);

  // Draw live lasso or confirmed selection box onto lassoCanvasRef
  const redrawLasso = (pts: Point[], box: { x: number; y: number; w: number; h: number } | null) => {
    const canvas = lassoCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    if (pts.length > 1) {
      ctx.strokeStyle = '#2D68C4';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (box) {
      ctx.fillStyle = 'rgba(45, 104, 196, 0.10)';
      ctx.fillRect(box.x, box.y, box.w, box.h);
      ctx.strokeStyle = '#2D68C4';
      ctx.lineWidth = 2;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(box.x, box.y, box.w, box.h);
      ctx.setLineDash([]);
    }
  };

  // Clear lasso highlight if parent cleared selection
  useEffect(() => {
    if (!selection) {
      setSelectedBox(null);
      redrawLasso([], null);
    }
  }, [selection]);

  const toLocalPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(rect.width, e.clientX - rect.left)),
      y: Math.max(0, Math.min(rect.height, e.clientY - rect.top)),
      pressure: e.pressure || 0.5,
      time: Date.now(),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    isDrawingRef.current = true;
    const pt = toLocalPoint(e);
    lassoPointsRef.current = [pt];
    setSelectedBox(null);
    redrawLasso([pt], null);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    const pt = toLocalPoint(e);
    lassoPointsRef.current.push(pt);
    redrawLasso(lassoPointsRef.current, null);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isDrawingRef.current) return;
    isDrawingRef.current = false;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }

    const pts = lassoPointsRef.current;
    lassoPointsRef.current = [];
    const pdfCanvas = pdfCanvasRef.current;
    const lassoCanvas = lassoCanvasRef.current;
    if (!pdfCanvas || !lassoCanvas || pts.length < 3) {
      redrawLasso([], null);
      onSelectRegion(null);
      return;
    }

    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.x > maxX) maxX = p.x;
      if (p.y > maxY) maxY = p.y;
    }

    if (maxX - minX < 14 && maxY - minY < 14) {
      redrawLasso([], null);
      onSelectRegion(null);
      return;
    }

    const pad = 12;
    const x = Math.max(0, Math.floor(minX - pad));
    const y = Math.max(0, Math.floor(minY - pad));
    const right = Math.min(lassoCanvas.width, Math.ceil(maxX + pad));
    const bottom = Math.min(lassoCanvas.height, Math.ceil(maxY + pad));
    const w = Math.max(20, right - x);
    const h = Math.max(20, bottom - y);

    const box = { x, y, w, h };
    setSelectedBox(box);
    redrawLasso([], box);

    // Crop from high-DPI PDF canvas
    const scaleX = pdfCanvas.width / lassoCanvas.width;
    const scaleY = pdfCanvas.height / lassoCanvas.height;
    const srcX = Math.floor(x * scaleX);
    const srcY = Math.floor(y * scaleY);
    const srcW = Math.max(1, Math.floor(w * scaleX));
    const srcH = Math.max(1, Math.floor(h * scaleY));

    const maxOutW = 1024;
    const outScale = srcW > maxOutW ? maxOutW / srcW : 1;
    const outCanvas = document.createElement('canvas');
    outCanvas.width = Math.max(1, Math.round(srcW * outScale));
    outCanvas.height = Math.max(1, Math.round(srcH * outScale));
    const outCtx = outCanvas.getContext('2d');
    if (outCtx) {
      outCtx.fillStyle = '#FFFFFF';
      outCtx.fillRect(0, 0, outCanvas.width, outCanvas.height);
      outCtx.drawImage(pdfCanvas, srcX, srcY, srcW, srcH, 0, 0, outCanvas.width, outCanvas.height);
      onSelectRegion({
        pngBase64: outCanvas.toDataURL('image/png'),
        pageNum,
        fileName: file.name,
      });
    }
  };

  return (
    <aside className="relative flex h-full w-[44%] min-w-[340px] max-w-[700px] flex-col border-r border-[#E2DDD5] bg-[#F4EFE6]">
      {/* Top PDF controls bar (pt-16 clears the floating header) */}
      <div className="flex items-center justify-between gap-2 border-b border-[#E2DDD5] bg-[#FFFDF9]/95 px-3 pb-2.5 pt-16">
        <div className="flex min-w-0 items-center gap-2">
          <FileText className="h-4 w-4 shrink-0 text-[#2D68C4]" />
          <span className="truncate text-xs font-medium text-[#1E232A]" title={file.name}>
            {file.name}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setPageNum((p) => Math.max(1, p - 1))}
            disabled={pageNum <= 1}
            className="rounded p-1 text-[#5C554B] hover:bg-[#F4EFE6] disabled:opacity-30"
            title="Previous page"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>
          <span className="px-1 font-mono text-[11px] text-[#5C554B]">
            {pageNum}/{numPages}
          </span>
          <button
            type="button"
            onClick={() => setPageNum((p) => Math.min(numPages, p + 1))}
            disabled={pageNum >= numPages}
            className="rounded p-1 text-[#5C554B] hover:bg-[#F4EFE6] disabled:opacity-30"
            title="Next page"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <div className="mx-1 h-4 w-px bg-[#E2DDD5]" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.6, +(z - 0.15).toFixed(2)))}
            className="rounded p-1 text-[#5C554B] hover:bg-[#F4EFE6]"
            title="Zoom out"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="w-10 text-center font-mono text-[11px] text-[#5C554B]">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.2, +(z + 0.15).toFixed(2)))}
            className="rounded p-1 text-[#5C554B] hover:bg-[#F4EFE6]"
            title="Zoom in"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="ml-1 rounded p-1 text-[#8C8375] hover:bg-[#F4EFE6] hover:text-[#D93829]"
            title="Hide homework PDF"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Instruction strip */}
      <div className="border-b border-[#E8E2D6] bg-[#FAF6EE] px-3 py-1.5 text-[11px] text-[#5C554B]">
        Circle any question on the PDF to ask Margin, then solve it on the notebook canvas →
      </div>

      {/* Scrollable PDF canvas + lasso overlay */}
      <div className="flex-1 overflow-auto p-4">
        {loading && (
          <div className="py-12 text-center text-xs text-[#7A7268]">Loading PDF...</div>
        )}
        {error && (
          <div className="rounded-lg border border-[#D93829] bg-[#FFF5F5] p-3 text-xs text-[#7F1D1D]">
            {error}
          </div>
        )}

        <div className="relative mx-auto w-fit rounded shadow-md ring-1 ring-[#DDD6C7]">
          <canvas ref={pdfCanvasRef} className="block bg-white" />
          <canvas
            ref={lassoCanvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="absolute inset-0 block cursor-crosshair touch-none"
          />
        </div>
      </div>

      {/* Floating selection action pill */}
      {selectedBox && selection && (
        <div className="absolute bottom-5 left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 rounded-full border border-[#2D68C4]/40 bg-[#FFFDF9]/95 px-3.5 py-1.5 shadow-lg backdrop-blur">
          <span className="h-2 w-2 rounded-full bg-[#2D68C4] animate-pulse" />
          <span className="text-xs font-medium text-[#1E232A] whitespace-nowrap">
            Question circled (p.{selection.pageNum})
          </span>
          <button
            type="button"
            onClick={onAskSelected}
            className="flex items-center gap-1 rounded-full bg-[#2D68C4] px-3 py-1 text-xs font-semibold text-white hover:bg-[#22529C] transition-colors whitespace-nowrap"
          >
            <Sparkles className="h-3 w-3" />
            <span>Ask Margin</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectRegion(null)}
            className="rounded-full px-1.5 py-1 text-xs text-[#8C8375] hover:text-[#D93829]"
            title="Clear circled region"
          >
            ✕
          </button>
        </div>
      )}
    </aside>
  );
};
