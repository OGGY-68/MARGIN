import React, { useRef, useEffect, useState, useCallback } from 'react';
import { getStroke } from 'perfect-freehand';
import type { Stroke, Point, LineGroup, GhostInkProposal, PlotData } from './types';
import {
  computeBBox,
  groupStrokesIntoLines,
  renderLineToPNG,
  renderStrokesToPNG,
  findEmptyPlotPosition,
  pointInPolygon,
} from './strokeUtils';
import { textToHandwrittenStrokes } from './fontStrokes';
import { NotebookHeader } from '../ui/NotebookHeader';
import { MarginHintBubble } from '../overlay/MarginHintBubble';
import { GhostInkOverlay } from '../overlay/GhostInkOverlay';
import { RoughPlotOverlay } from '../overlay/RoughPlotOverlay';
import { VoiceAskPanel } from '../voice/VoiceAskPanel';
import { HomeworkPdfPane, type PdfSelection } from '../pdf/HomeworkPdfPane';
import { callPerceive, callAgent, fetchElevenLabsAudio, type PerceiveLineResult } from '../agent/api';

const PROACTIVE_COOLDOWN_MS = 60_000;
const STUCK_IDLE_MS = 25_000;
const THRASH_WINDOW_MS = 20_000;

export const NotebookCanvas: React.FC = () => {
  const notebookPaneRef = useRef<HTMLDivElement | null>(null);
  const inkCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Homework PDF side-by-side state
  const [pdfFile, setPdfFile] = useState<File | null>(null);
  const [pdfVisible, setPdfVisible] = useState<boolean>(false);
  const [pdfSelection, setPdfSelection] = useState<PdfSelection | null>(null);

  // State
  const [tool, setTool] = useState<'pen' | 'eraser' | 'lasso'>('pen');
  const [mode, setMode] = useState<'silent' | 'active'>('active');
  const [roast, setRoast] = useState<boolean>(false);
  const [isChecking, setIsChecking] = useState<boolean>(false);
  const [voiceReplies, setVoiceReplies] = useState<boolean>(true);

  const [strokes, setStrokes] = useState<Stroke[]>([]);
  const [currentPoints, setCurrentPoints] = useState<Point[]>([]);
  const [lines, setLines] = useState<LineGroup[]>([]);

  // Selection lasso
  const [lassoPoints, setLassoPoints] = useState<Point[]>([]);
  const [selectedStrokeIds, setSelectedStrokeIds] = useState<string[]>([]);

  // Agent Interventions
  const [activeHintLine, setActiveHintLine] = useState<LineGroup | null>(null);
  const [ghostProposal, setGhostProposal] = useState<GhostInkProposal | null>(null);
  const [plots, setPlots] = useState<PlotData[]>([]);
  const [roastBanner, setRoastBanner] = useState<string | null>(null);
  const [apiError, setApiError] = useState<string | null>(null);
  const [lowConfLine, setLowConfLine] = useState<LineGroup | null>(null);
  const [lowConfDraft, setLowConfDraft] = useState<string>('');
  const [history, setHistory] = useState<{ role: string; content: string }[]>([]);

  // Refs for timers, palm rejection, caching, and cooldowns
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stuckTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isPenDownRef = useRef<boolean>(false);
  const lastPenTimeRef = useRef<number>(0);
  const perceivedCacheRef = useRef<Map<string, PerceiveLineResult>>(new Map());
  const lastProactiveNudgeRef = useRef<number>(0);
  const nudgedLineIdsRef = useRef<Set<string>>(new Set());
  const eraseTimestampsRef = useRef<number[]>([]);
  const activeAudioRef = useRef<{ audio: HTMLAudioElement; url: string } | null>(null);

  // Redraw ink canvas (strokes)
  const redrawInk = useCallback(() => {
    const canvas = inkCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    for (const stroke of strokes) {
      const outlinePoints = getStroke(stroke.points, {
        size: stroke.size || 3.5,
        thinning: 0.5,
        smoothing: 0.5,
        streamline: 0.5,
      });

      if (outlinePoints.length === 0) continue;

      ctx.fillStyle = stroke.color || '#1A1F2C';
      ctx.beginPath();
      ctx.moveTo(outlinePoints[0][0], outlinePoints[0][1]);
      for (let i = 1; i < outlinePoints.length; i++) {
        ctx.lineTo(outlinePoints[i][0], outlinePoints[i][1]);
      }
      ctx.closePath();
      ctx.fill();
    }
  }, [strokes]);

  // Redraw overlay canvas (gutter line, dots, wavy red underlines, lasso)
  const redrawOverlay = useCallback(() => {
    const canvas = overlayCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const gutterX = 88;
    ctx.strokeStyle = '#E85A4F';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(gutterX, 0);
    ctx.lineTo(gutterX, canvas.height);
    ctx.stroke();

    for (const line of lines) {
      const midY = (line.bbox.minY + line.bbox.maxY) / 2;

      if (line.status === 'invalid' || line.hint) {
        ctx.fillStyle = '#D93829';
        ctx.beginPath();
        ctx.arc(gutterX - 18, midY, 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(217, 56, 41, 0.38)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(gutterX - 18, midY, 11, 0, Math.PI * 2);
        ctx.stroke();
      } else if (line.status === 'valid') {
        ctx.fillStyle = '#2E7D32';
        ctx.beginPath();
        ctx.arc(gutterX - 18, midY, 3.5, 0, Math.PI * 2);
        ctx.fill();
      }

      if (line.status === 'invalid') {
        const startX = Math.max(gutterX + 10, line.bbox.minX);
        const endX = line.bbox.maxX;
        const waveY = line.bbox.maxY + 4;

        ctx.strokeStyle = '#D93829';
        ctx.lineWidth = 2;
        ctx.beginPath();
        let x = startX;
        let up = true;
        while (x < endX) {
          ctx.quadraticCurveTo(x + 3, up ? waveY - 3 : waveY + 3, x + 6, waveY);
          x += 6;
          up = !up;
        }
        ctx.stroke();
      }
    }

    if (lassoPoints.length > 1) {
      ctx.strokeStyle = '#2D68C4';
      ctx.lineWidth = 2;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      ctx.moveTo(lassoPoints[0].x, lassoPoints[0].y);
      for (let i = 1; i < lassoPoints.length; i++) {
        ctx.lineTo(lassoPoints[i].x, lassoPoints[i].y);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }

    if (selectedStrokeIds.length > 0) {
      const selected = strokes.filter(s => selectedStrokeIds.includes(s.id));
      for (const s of selected) {
        ctx.strokeStyle = 'rgba(45, 104, 196, 0.25)';
        ctx.lineWidth = 8;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        if (s.points.length > 0) {
          ctx.moveTo(s.points[0].x, s.points[0].y);
          for (let i = 1; i < s.points.length; i++) {
            ctx.lineTo(s.points[i].x, s.points[i].y);
          }
          ctx.stroke();
        }
      }
    }
  }, [lines, lassoPoints, selectedStrokeIds, strokes]);

  // Resize canvases cleanly to match the notebook pane container
  useEffect(() => {
    const pane = notebookPaneRef.current;
    if (!pane) return;

    const handleResize = () => {
      const rect = pane.getBoundingClientRect();
      const w = Math.max(1, Math.floor(rect.width));
      const h = Math.max(1, Math.floor(rect.height));
      [inkCanvasRef.current, overlayCanvasRef.current].forEach(canvas => {
        if (canvas && (canvas.width !== w || canvas.height !== h)) {
          canvas.width = w;
          canvas.height = h;
        }
      });
      redrawInk();
      redrawOverlay();
    };

    handleResize();
    const observer = new ResizeObserver(handleResize);
    observer.observe(pane);
    return () => observer.disconnect();
  }, [redrawInk, redrawOverlay]);

  useEffect(() => {
    redrawInk();
  }, [redrawInk]);

  useEffect(() => {
    redrawOverlay();
  }, [redrawOverlay]);

  const speakText = useCallback(async (text: string) => {
    if (typeof window === 'undefined' || !text) return;

    // Stop any previous audio or speech
    if (activeAudioRef.current) {
      activeAudioRef.current.audio.pause();
      URL.revokeObjectURL(activeAudioRef.current.url);
      activeAudioRef.current = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }

    // Try ElevenLabs backend TTS first
    const audioUrl = await fetchElevenLabsAudio(text, roast);
    if (audioUrl) {
      try {
        const audio = new Audio(audioUrl);
        activeAudioRef.current = { audio, url: audioUrl };
        audio.onended = () => {
          URL.revokeObjectURL(audioUrl);
          if (activeAudioRef.current?.url === audioUrl) {
            activeAudioRef.current = null;
          }
        };
        await audio.play();
        return;
      } catch {
        URL.revokeObjectURL(audioUrl);
        activeAudioRef.current = null;
      }
    }

    // Fallback to browser SpeechSynthesis if ElevenLabs key missing or blocked
    if ('speechSynthesis' in window) {
      try {
        const utter = new SpeechSynthesisUtterance(text);
        utter.rate = 1.0;
        window.speechSynthesis.speak(utter);
      } catch {
        // Ignore if autoplay rules block playback
      }
    }
  }, [roast]);

  const handleAgentActions = useCallback(
    (actions: any[], currentLines: LineGroup[], isProactive = false) => {
      const spokenParts: string[] = [];

      for (const action of actions) {
        if (action.type === 'stay_silent') continue;

        if (action.type === 'mark_line') {
          setLines(prev =>
            prev.map(l =>
              l.id === action.line_id
                ? { ...l, status: action.status || 'invalid', note: action.note }
                : l
            )
          );
        }

        if (action.type === 'give_hint') {
          const target =
            currentLines.find(l => l.id === action.line_id) ||
            currentLines[currentLines.length - 1];
          const hintObj = { level: action.level || 1, text: action.text };

          if (target) {
            // Proactive nudge cooldown & per-line limit
            if (isProactive) {
              const now = Date.now();
              if (
                nudgedLineIdsRef.current.has(target.id) ||
                now - lastProactiveNudgeRef.current < PROACTIVE_COOLDOWN_MS
              ) {
                continue;
              }
              lastProactiveNudgeRef.current = now;
              nudgedLineIdsRef.current.add(target.id);
            }

            setActiveHintLine({ ...target, status: target.status, hint: hintObj });
            setLines(prev => prev.map(l => (l.id === target.id ? { ...l, hint: hintObj } : l)));
            setHistory(prev => [...prev.slice(-5), { role: 'assistant', content: action.text || '' }]);
          } else {
            // Anchor hint in notebook margin when asking about a circled PDF problem before writing ink
            const virtualAnchor: LineGroup = {
              id: action.line_id || 'pdf_selection',
              strokes: [],
              bbox: { minX: 110, minY: 120, maxX: 360, maxY: 160 },
              hash: 'pdf_selection',
              plain: pdfSelection ? `PDF p.${pdfSelection.pageNum}` : '',
              latex: '',
              status: 'unverified',
              hint: hintObj,
            };
            setActiveHintLine(virtualAnchor);
            setHistory(prev => [...prev.slice(-5), { role: 'assistant', content: action.text || '' }]);
          }
        }

        if (action.type === 'complete_step') {
          const afterLine =
            currentLines.find(l => l.id === action.after_line_id) ||
            currentLines[currentLines.length - 1];
          const avgLineH =
            currentLines.length > 0
              ? currentLines.reduce((acc, l) => acc + Math.max(28, l.bbox.maxY - l.bbox.minY), 0) /
                currentLines.length
              : 36;
          const x = afterLine ? Math.max(115, afterLine.bbox.minX) : 120;
          const y = afterLine ? afterLine.bbox.maxY + 18 : 160;
          setGhostProposal({
            afterLineId: afterLine?.id || 'l1',
            text: action.plain_text || 'x = 3',
            latex: (action.plain_text || 'x = 3').replace(/\*\*/g, '^').replace(/\*/g, ''),
            x,
            y,
            lineHeight: avgLineH,
          });
        }

        if (action.type === 'plot') {
          const plotW = 320;
          const plotH = 220;
          const paneW = notebookPaneRef.current?.clientWidth || window.innerWidth;
          const paneH = notebookPaneRef.current?.clientHeight || window.innerHeight;
          const pos = findEmptyPlotPosition(
            currentLines,
            plotW,
            plotH,
            paneW,
            paneH
          );
          setPlots(prev => [
            ...prev,
            {
              id: `plot_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`,
              expression: action.expression || 'x^2 - 4',
              xMin: action.x_min ?? -5,
              xMax: action.x_max ?? 5,
              x: pos.x,
              y: pos.y,
              width: plotW,
              height: plotH,
              roots: action.roots || [],
              vertex: action.vertex || null,
            },
          ]);
        }

        if (action.type === 'roast' && action.text) {
          setRoastBanner(action.text);
          spokenParts.push(action.text);
        }

        if (action.type === 'speak' && action.text) {
          spokenParts.push(action.text);
        }
      }

      if (spokenParts.length > 0 && voiceReplies) {
        void speakText(spokenParts.join(' '));
      }
    },
    [speakText, voiceReplies, pdfSelection]
  );

  const runAgentEvent = useCallback(
    async (
      event: {
        type: 'line_finished' | 'stuck' | 'thrash' | 'ask' | 'command';
        line_id?: string;
        question?: string;
        selection_ids?: string[];
        cropped_png_base64?: string;
      },
      targetLines: LineGroup[],
      isProactive = false
    ) => {
      if (targetLines.length === 0 && event.type !== 'command' && event.type !== 'ask') return;
      if (isProactive && mode === 'silent') return;

      setIsChecking(true);
      try {
        const res = await callAgent({
          event,
          lines: targetLines.map(l => ({
            id: l.id,
            plain: l.plain || '',
            latex: l.latex || '',
            status: l.status,
            bbox: l.bbox,
          })),
          history: history.slice(-6),
          mode,
          roast,
          lang: 'en',
        });
        setApiError(null);
        if (res && res.actions) {
          handleAgentActions(res.actions, targetLines, isProactive);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        console.warn('Agent call error:', msg);
        setApiError(msg);
      } finally {
        setIsChecking(false);
      }
    },
    [mode, roast, history, handleAgentActions]
  );

  // Schedule 25s stuck observer when lines exist in active mode
  const resetStuckTimer = useCallback(
    (currentLines: LineGroup[]) => {
      if (stuckTimerRef.current) clearTimeout(stuckTimerRef.current);
      if (mode !== 'active' || currentLines.length === 0) return;
      stuckTimerRef.current = setTimeout(() => {
        const last = currentLines[currentLines.length - 1];
        if (last && !nudgedLineIdsRef.current.has(last.id)) {
          runAgentEvent({ type: 'stuck', line_id: last.id }, currentLines, true);
        }
      }, STUCK_IDLE_MS);
    },
    [mode, runAgentEvent]
  );

  // Perceive changed lines (using hash cache) & trigger line_finished check
  const triggerPerceptionAndAgent = async (currentStrokes: Stroke[]) => {
    if (currentStrokes.length === 0) return;

    const grouped = groupStrokesIntoLines(currentStrokes);
    setLines(grouped);

    const uncachedLines = grouped.filter(l => !perceivedCacheRef.current.has(l.hash));

    setIsChecking(true);
    try {
      if (uncachedLines.length > 0) {
        const linePayload = uncachedLines.map(l => ({
          id: l.id,
          png_base64: renderLineToPNG(l),
        }));
        const perceiveRes = await callPerceive('notebook_1', linePayload);
        if (perceiveRes && perceiveRes.lines) {
          perceiveRes.lines.forEach((pl: PerceiveLineResult) => {
            const matched = uncachedLines.find(u => u.id === pl.id);
            if (matched) {
              perceivedCacheRef.current.set(matched.hash, pl);
            }
          });
        }
      }

      const updatedLines = grouped.map(l => {
        const p = perceivedCacheRef.current.get(l.hash);
        return {
          ...l,
          plain: p?.plain || l.plain || '',
          latex: p?.latex || l.latex || '',
          confidence: p?.confidence ?? 0.9,
        };
      });
      setLines(updatedLines);

      // Low-confidence check chip (< 0.5)
      const doubtful = updatedLines.find(l => (l.confidence ?? 1) < 0.5);
      if (doubtful) {
        setLowConfLine(doubtful);
        setLowConfDraft(doubtful.plain || '');
      } else {
        setLowConfLine(null);
      }

      setApiError(null);
      await runAgentEvent(
        {
          type: 'line_finished',
          line_id: updatedLines[updatedLines.length - 1]?.id,
        },
        updatedLines,
        true
      );
      resetStuckTimer(updatedLines);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.warn('Perception / Agent loop error:', msg);
      setApiError(msg);
    } finally {
      setIsChecking(false);
    }
  };

  const toCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point => {
    const rect = e.currentTarget.getBoundingClientRect();
    return {
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
      pressure: e.pressure || 0.5,
      time: Date.now(),
    };
  };

  // Pointer handlers with active-pen palm rejection & gutter dot tap detection
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'pen') {
      lastPenTimeRef.current = Date.now();
    } else if (e.pointerType === 'touch') {
      // Palm rejection: ignore touch within 500ms of active stylus or large contact
      if (Date.now() - lastPenTimeRef.current < 500 || e.pressure > 0.8) return;
    }

    const pt = toCanvasPoint(e);

    // Allow tapping red/green margin gutter dots directly
    const gutterX = 88;
    if (Math.abs(pt.x - (gutterX - 18)) < 24) {
      for (const line of lines) {
        const midY = (line.bbox.minY + line.bbox.maxY) / 2;
        if (Math.abs(pt.y - midY) < 26) {
          setActiveHintLine(line);
          return;
        }
      }
    }

    isPenDownRef.current = true;
    if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
    if (stuckTimerRef.current) clearTimeout(stuckTimerRef.current);

    if (tool === 'lasso') {
      setLassoPoints([pt]);
      setSelectedStrokeIds([]);
      return;
    }

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    setCurrentPoints([pt]);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!isPenDownRef.current) return;
    if (e.pointerType === 'touch' && Date.now() - lastPenTimeRef.current < 500) return;

    const pt = toCanvasPoint(e);

    if (tool === 'lasso') {
      setLassoPoints(prev => [...prev, pt]);
      return;
    }

    if (tool === 'eraser') {
      eraseAtPoint(pt);
      return;
    }

    const updatedPts = [...currentPoints, pt];
    setCurrentPoints(updatedPts);

    // Live stroke feedback
    const canvas = inkCanvasRef.current;
    if (canvas && updatedPts.length > 1) {
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#1A1F2C';
        const outline = getStroke(updatedPts, { size: 3.5 });
        if (outline.length > 0) {
          ctx.beginPath();
          ctx.moveTo(outline[0][0], outline[0][1]);
          for (let i = 1; i < outline.length; i++) {
            ctx.lineTo(outline[i][0], outline[i][1]);
          }
          ctx.closePath();
          ctx.fill();
        }
      }
    }
  };

  const handlePointerUp = () => {
    if (!isPenDownRef.current) return;
    isPenDownRef.current = false;

    if (tool === 'lasso') {
      if (lassoPoints.length > 4) {
        const selected = strokes.filter(s => {
          const mid = { x: (s.bbox.minX + s.bbox.maxX) / 2, y: (s.bbox.minY + s.bbox.maxY) / 2 };
          return pointInPolygon(mid, lassoPoints);
        });
        setSelectedStrokeIds(selected.map(s => s.id));
      }
      setLassoPoints([]);
      return;
    }

    if (tool === 'eraser') {
      if (strokes.length > 0) {
        if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
        idleTimerRef.current = setTimeout(() => {
          triggerPerceptionAndAgent(strokes);
        }, 1200);
      }
      return;
    }

    if (currentPoints.length > 1) {
      const newStroke: Stroke = {
        id: `s_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        points: currentPoints,
        t: Date.now(),
        bbox: computeBBox(currentPoints),
        size: 3.5,
        color: '#1A1F2C',
      };

      const nextStrokes = [...strokes, newStroke];
      setStrokes(nextStrokes);
      setCurrentPoints([]);

      if (idleTimerRef.current) clearTimeout(idleTimerRef.current);
      idleTimerRef.current = setTimeout(() => {
        triggerPerceptionAndAgent(nextStrokes);
      }, 1200);
    }
  };

  const eraseAtPoint = (pt: Point) => {
    const ERASE_RADIUS = 20;
    let erasedAny = false;
    setStrokes(prev => {
      const next = prev.filter(stroke => {
        for (const p of stroke.points) {
          if (Math.hypot(p.x - pt.x, p.y - pt.y) < ERASE_RADIUS) {
            erasedAny = true;
            return false;
          }
        }
        return true;
      });
      return next;
    });

    if (erasedAny) {
      const now = Date.now();
      eraseTimestampsRef.current = [
        ...eraseTimestampsRef.current.filter(t => now - t < THRASH_WINDOW_MS),
        now,
      ];
      if (eraseTimestampsRef.current.length >= 3 && mode === 'active') {
        eraseTimestampsRef.current = [];
        const target = lines[lines.length - 1];
        if (target && !nudgedLineIdsRef.current.has(target.id)) {
          runAgentEvent({ type: 'thrash', line_id: target.id }, lines, true);
        }
      }
    }
  };

  // Circle-to-Ask (canvas or homework PDF) & bottom command handler
  const handleVoiceAsk = async (question: string) => {
    const selectedStrokes = strokes.filter(s => selectedStrokeIds.includes(s.id));
    const canvasCrop = selectedStrokes.length > 0 ? renderStrokesToPNG(selectedStrokes) : undefined;
    const croppedPng = canvasCrop || pdfSelection?.pngBase64;
    const isCommand = /^(plot|graph|complete|finish|show me)/i.test(question.trim());

    setHistory(prev => [...prev.slice(-5), { role: 'user', content: question }]);

    await runAgentEvent(
      {
        type: isCommand ? 'command' : 'ask',
        question,
        selection_ids: selectedStrokeIds,
        line_id: lines[lines.length - 1]?.id || (pdfSelection ? 'pdf_selection' : undefined),
        cropped_png_base64: croppedPng,
      },
      lines,
      false
    );
    if (selectedStrokeIds.length > 0) {
      setSelectedStrokeIds([]);
    }
  };

  // Confirm / edit low-confidence line perception (< 0.5)
  const handleConfirmLowConf = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!lowConfLine || !lowConfDraft.trim()) return;
    const fixed = lowConfDraft.trim();
    perceivedCacheRef.current.set(lowConfLine.hash, {
      id: lowConfLine.id,
      plain: fixed,
      latex: fixed.replace(/\*\*/g, '^').replace(/\*/g, ''),
      confidence: 1.0,
    });
    const updated = lines.map(l =>
      l.id === lowConfLine.id
        ? { ...l, plain: fixed, latex: fixed.replace(/\*\*/g, '^').replace(/\*/g, ''), confidence: 1.0 }
        : l
    );
    setLines(updated);
    setLowConfLine(null);
    await runAgentEvent({ type: 'line_finished', line_id: lowConfLine.id }, updated, false);
  };

  // Demo problem presets rendered with real Caveat handwriting strokes
  const loadDemoProblem = async (type: 'correct' | 'mistake') => {
    setActiveHintLine(null);
    setGhostProposal(null);
    setPlots([]);
    setRoastBanner(null);
    setLowConfLine(null);
    nudgedLineIdsRef.current.clear();

    const startY = 148;
    const spacing = 68;
    const line3Text = type === 'mistake' ? 'x = 4' : 'x = 3';

    const [s1, s2, s3] = await Promise.all([
      textToHandwrittenStrokes('2x + 4 = 10', 120, startY, 36, '#1A1F2C', 'demo1'),
      textToHandwrittenStrokes('2x = 6', 120, startY + spacing, 36, '#1A1F2C', 'demo2'),
      textToHandwrittenStrokes(line3Text, 120, startY + spacing * 2, 36, '#1A1F2C', 'demo3'),
    ]);

    const demoStrokes = [...s1, ...s2, ...s3];
    setStrokes(demoStrokes);

    const bboxOf = (arr: Stroke[]) => {
      let b = arr[0].bbox;
      for (let i = 1; i < arr.length; i++) {
        b = {
          minX: Math.min(b.minX, arr[i].bbox.minX),
          minY: Math.min(b.minY, arr[i].bbox.minY),
          maxX: Math.max(b.maxX, arr[i].bbox.maxX),
          maxY: Math.max(b.maxY, arr[i].bbox.maxY),
        };
      }
      return b;
    };

    const l1: LineGroup = {
      id: 'l1',
      strokes: s1,
      bbox: bboxOf(s1),
      hash: 'demo_h1',
      plain: '2*x + 4 = 10',
      latex: '2x + 4 = 10',
      confidence: 0.99,
      status: 'valid',
    };
    const l2: LineGroup = {
      id: 'l2',
      strokes: s2,
      bbox: bboxOf(s2),
      hash: 'demo_h2',
      plain: '2*x = 6',
      latex: '2x = 6',
      confidence: 0.99,
      status: 'valid',
    };
    const l3: LineGroup = {
      id: 'l3',
      strokes: s3,
      bbox: bboxOf(s3),
      hash: 'demo_h3',
      plain: line3Text,
      latex: line3Text,
      confidence: 0.99,
      status: type === 'mistake' ? 'invalid' : 'valid',
      note: type === 'mistake' ? 'algebraic_or_sign_error' : undefined,
      hint:
        type === 'mistake'
          ? {
              level: 1,
              text: 'Check both sides when solving 2x = 6. What is 6 divided by 2?',
            }
          : undefined,
    };

    const nextLines = [l1, l2, l3];
    nextLines.forEach(l =>
      perceivedCacheRef.current.set(l.hash, {
        id: l.id,
        plain: l.plain || '',
        latex: l.latex || '',
        confidence: 0.99,
      })
    );
    setLines(nextLines);

    if (type === 'mistake') {
      setActiveHintLine(l3);
      if (roast) {
        const roastLine = 'Bold division choice — SymPy respectfully disagrees.';
        setRoastBanner(roastLine);
        if (voiceReplies) void speakText(roastLine);
      }
    }
  };

  const handleToggleRoast = async (nextRoast: boolean) => {
    setRoast(nextRoast);
    if (!nextRoast) {
      setRoastBanner(null);
      return;
    }
    const invalidLine = [...lines].reverse().find(l => l.status === 'invalid');
    if (invalidLine) {
      try {
        const res = await callAgent({
          event: { type: 'ask', question: 'Give a short PG roast for my mistake here.', line_id: invalidLine.id },
          lines: lines.map(l => ({
            id: l.id,
            plain: l.plain || '',
            latex: l.latex || '',
            status: l.status,
            bbox: l.bbox,
          })),
          history: history.slice(-6),
          mode,
          roast: true,
          lang: 'en',
        });
        if (res && res.actions) {
          const roastAct = res.actions.find((a: any) => a.type === 'roast' && a.text);
          const speakAct = res.actions.find((a: any) => a.type === 'speak' && a.text);
          const textToSpeak = roastAct?.text || speakAct?.text || 'Bold arithmetic choice — SymPy respectfully disagrees.';
          setRoastBanner(textToSpeak);
          // Speak directly via ElevenLabs with roast=true
          const audioUrl = await fetchElevenLabsAudio(textToSpeak, true);
          if (audioUrl) {
            if (activeAudioRef.current) {
              activeAudioRef.current.audio.pause();
              URL.revokeObjectURL(activeAudioRef.current.url);
            }
            const audio = new Audio(audioUrl);
            activeAudioRef.current = { audio, url: audioUrl };
            audio.onended = () => {
              URL.revokeObjectURL(audioUrl);
              if (activeAudioRef.current?.url === audioUrl) activeAudioRef.current = null;
            };
            await audio.play();
          } else {
            void speakText(textToSpeak);
          }
        }
      } catch {
        const fallback = 'Bold arithmetic choice — SymPy respectfully disagrees.';
        setRoastBanner(fallback);
        void speakText(fallback);
      }
    }
  };

  return (
    <div className="relative flex w-screen h-screen overflow-hidden bg-[#FBF9F2] select-none">
      {/* Floating Header Toolbar */}
      <NotebookHeader
        tool={tool}
        setTool={setTool}
        mode={mode}
        setMode={setMode}
        roast={roast}
        setRoast={handleToggleRoast}
        isChecking={isChecking}
        onUndo={() => setStrokes(prev => prev.slice(0, -1))}
        onClear={() => {
          setStrokes([]);
          setLines([]);
          setActiveHintLine(null);
          setGhostProposal(null);
          setPlots([]);
          setRoastBanner(null);
          setLowConfLine(null);
          perceivedCacheRef.current.clear();
          nudgedLineIdsRef.current.clear();
        }}
        onSampleCorrect={() => loadDemoProblem('correct')}
        onSampleMistake={() => loadDemoProblem('mistake')}
        hasPdf={Boolean(pdfFile)}
        pdfVisible={pdfVisible}
        onUploadPdf={(file) => {
          setPdfFile(file);
          setPdfVisible(true);
          setPdfSelection(null);
        }}
        onTogglePdf={() => setPdfVisible(v => !v)}
      />

      {/* Side-by-side Homework PDF Pane */}
      {pdfFile && pdfVisible && (
        <HomeworkPdfPane
          file={pdfFile}
          selection={pdfSelection}
          onSelectRegion={setPdfSelection}
          onAskSelected={() => {
            void handleVoiceAsk('Help me understand and get started on this circled homework problem.');
          }}
          onClose={() => setPdfVisible(false)}
        />
      )}

      {/* Right / Full Notebook Canvas Pane */}
      <div
        ref={notebookPaneRef}
        className="relative flex-1 h-full min-w-0 overflow-hidden bg-[#FBF9F2] notebook-ruled-pattern touch-none"
      >
        {/* Voice replies toggle inside notebook pane */}
        <div className="absolute top-16 left-4 z-30 flex items-center gap-3 bg-[#FFFDF9]/95 border border-[#E2DDD5] rounded-full px-3 shadow-sm">
          <label className="flex items-center gap-2 min-h-[36px] cursor-pointer text-xs text-[#5C554B] select-none">
            <input
              type="checkbox"
              checked={voiceReplies}
              onChange={(e) => setVoiceReplies(e.target.checked)}
              className="w-3.5 h-3.5 accent-[#1E232A] cursor-pointer"
            />
            <span>Voice replies</span>
          </label>
        </div>

        {/* API error banner */}
        {apiError && (
          <div className="absolute top-16 right-6 z-40 max-w-md bg-[#FFF5F5] border border-[#D93829] rounded-lg px-3.5 py-2.5 shadow-md flex items-start justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#D93829]">API Error</span>
              <p className="text-xs text-[#7F1D1D] break-words">{apiError}</p>
            </div>
            <button
              onClick={() => setApiError(null)}
              className="text-xs text-[#999084] hover:text-[#1E232A]"
            >
              ✕
            </button>
          </div>
        )}

        {/* Roast margin callout */}
        {roastBanner && (
          <div className="absolute top-28 right-6 z-40 max-w-xs bg-[#FFF8F6] border border-[#D93829]/40 rounded-lg px-3.5 py-2.5 shadow-sm flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#D93829] pt-0.5">Roast</span>
              <p className="text-xs font-serif-editorial italic text-[#8C2B22]">{roastBanner}</p>
            </div>
            <button
              onClick={() => setRoastBanner(null)}
              className="text-xs text-[#999084] hover:text-[#1E232A]"
            >
              ✕
            </button>
          </div>
        )}

        {/* Low-confidence perception confirm chip (< 0.5) */}
        {lowConfLine && (
          <form
            onSubmit={handleConfirmLowConf}
            style={{ top: `${Math.max(70, lowConfLine.bbox.minY - 44)}px`, left: '110px' }}
            className="absolute z-40 flex items-center gap-2 bg-[#FFFDF9] border border-[#E8A838] rounded-full px-3 py-1 shadow-sm"
          >
            <span className="text-xs text-[#8C6D1F] font-medium">Did you write:</span>
            <input
              type="text"
              value={lowConfDraft}
              onChange={e => setLowConfDraft(e.target.value)}
              className="text-xs font-mono bg-[#FBF9F2] border border-[#E2DDD5] rounded px-2 py-0.5 w-32 text-[#1E232A] focus:outline-none"
            />
            <button
              type="submit"
              className="text-xs font-semibold text-[#2E7D32] hover:underline"
            >
              Confirm
            </button>
            <button
              type="button"
              onClick={() => setLowConfLine(null)}
              className="text-xs text-[#999084] hover:text-[#D93829]"
            >
              ✕
            </button>
          </form>
        )}

        {/* Ink Canvas Layer (Bottom Canvas — receives all pen/touch/mouse input) */}
        <canvas
          ref={inkCanvasRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="absolute inset-0 z-10 cursor-crosshair"
        />

        {/* Overlay Canvas Layer (Top Canvas — non-blocking pointer-events-none) */}
        <canvas
          ref={overlayCanvasRef}
          className="absolute inset-0 z-15 pointer-events-none"
        />

        {/* Socratic Hint Bubble in the Margin */}
        {activeHintLine && (
          <MarginHintBubble
            line={activeHintLine}
            onDismiss={() => setActiveHintLine(null)}
            onRequestDeeperHint={async () => {
              const target = activeHintLine;
              await runAgentEvent(
                {
                  type: 'ask',
                  question: 'Give me a level 2 hint pointing specifically at the exact step or mistake without giving the final answer.',
                  line_id: target.id,
                  cropped_png_base64: target.id === 'pdf_selection' ? pdfSelection?.pngBase64 : undefined,
                },
                lines,
                false
              );
            }}
            onRequestShowMe={async () => {
              const target = activeHintLine;
              await runAgentEvent(
                {
                  type: 'command',
                  question: 'complete this step',
                  line_id: target.id,
                  cropped_png_base64: target.id === 'pdf_selection' ? pdfSelection?.pngBase64 : undefined,
                },
                lines,
                false
              );
            }}
          />
        )}

        {/* Ghost Ink Completion Reveal (Caveat via opentype.js) */}
        <GhostInkOverlay
          proposal={ghostProposal}
          onAccept={acceptedStrokes => {
            if (!ghostProposal) return;
            const darkStrokes = acceptedStrokes.map(s => ({ ...s, color: '#1A1F2C' }));
            const nextStrokes = [...strokes, ...darkStrokes];
            setStrokes(nextStrokes);
            setGhostProposal(null);
            const grouped = groupStrokesIntoLines(nextStrokes);
            setLines(grouped);
          }}
          onReject={() => setGhostProposal(null)}
        />

        {/* Rough.js Mathematical Plots in the Margin */}
        <RoughPlotOverlay
          plots={plots}
          onRemovePlot={id => setPlots(prev => prev.filter(p => p.id !== id))}
        />

        {/* Push-to-Talk / Ask Margin input bottom bar */}
        <VoiceAskPanel
          hasSelection={selectedStrokeIds.length > 0 || Boolean(pdfSelection)}
          selectionLabel={
            selectedStrokeIds.length > 0
              ? 'Canvas Region'
              : pdfSelection
              ? `PDF p.${pdfSelection.pageNum} Circled`
              : undefined
          }
          onSendAsk={handleVoiceAsk}
          onClearSelection={() => {
            setSelectedStrokeIds([]);
            setPdfSelection(null);
          }}
        />
      </div>
    </div>
  );
};
