import opentype from 'opentype.js';
import type { Point, Stroke } from './types';
import { computeBBox } from './strokeUtils';

let cachedFont: opentype.Font | null = null;
let fontLoadPromise: Promise<opentype.Font | null> | null = null;

export async function loadCaveatFont(): Promise<opentype.Font | null> {
  if (cachedFont) return cachedFont;
  if (!fontLoadPromise) {
    fontLoadPromise = fetch('/fonts/caveat-latin-400.woff')
      .then(res => {
        if (!res.ok) throw new Error('Font fetch failed');
        return res.arrayBuffer();
      })
      .then(buf => {
        cachedFont = opentype.parse(buf);
        return cachedFont;
      })
      .catch(err => {
        console.warn('Could not load Caveat opentype font:', err);
        return null;
      });
  }
  return fontLoadPromise;
}

interface GlyphToken {
  text: string;
  scale: number;
  dy: number;
}

/**
 * Tokenize math plain text so `^`/`**` render as raised superscripts and `*` cleans up.
 */
function tokenizeMathForHandwriting(plain: string): GlyphToken[] {
  const normalized = plain.replace(/\*\*/g, '^').replace(/\*/g, '');
  const tokens: GlyphToken[] = [];
  let i = 0;
  while (i < normalized.length) {
    if (normalized[i] === '^' && i + 1 < normalized.length) {
      i++;
      let sup = '';
      if (normalized[i] === '(') {
        i++;
        while (i < normalized.length && normalized[i] !== ')') {
          sup += normalized[i++];
        }
        if (normalized[i] === ')') i++;
      } else {
        while (i < normalized.length && /[0-9a-zA-Z\-+]/.test(normalized[i])) {
          sup += normalized[i++];
        }
      }
      if (sup) tokens.push({ text: sup, scale: 0.65, dy: -0.38 });
    } else {
      let run = '';
      while (i < normalized.length && normalized[i] !== '^') {
        run += normalized[i++];
      }
      if (run) tokens.push({ text: run, scale: 1.0, dy: 0 });
    }
  }
  return tokens;
}

/**
 * Sample an opentype Path into arrays of Point[] contours with slight handwritten jitter.
 */
function pathToPointContours(path: opentype.Path, jitterAmp = 0.45): Point[][] {
  const contours: Point[][] = [];
  let current: Point[] = [];
  let cx = 0;
  let cy = 0;

  const pushPt = (x: number, y: number, idx: number) => {
    // Subtle deterministic organic jitter + slight natural handwriting slant
    const jx = Math.sin(idx * 1.7 + x * 0.1) * jitterAmp;
    const jy = Math.cos(idx * 1.3 + y * 0.1) * jitterAmp;
    current.push({ x: x + jx, y: y + jy, pressure: 0.5, time: Date.now() });
  };

  let stepIdx = 0;
  for (const cmd of path.commands) {
    if (cmd.type === 'M') {
      if (current.length > 1) contours.push(current);
      current = [];
      cx = cmd.x;
      cy = cmd.y;
      pushPt(cx, cy, stepIdx++);
    } else if (cmd.type === 'L') {
      const dist = Math.hypot(cmd.x - cx, cmd.y - cy);
      const steps = Math.max(1, Math.min(8, Math.ceil(dist / 4)));
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        pushPt(cx + (cmd.x - cx) * t, cy + (cmd.y - cy) * t, stepIdx++);
      }
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'Q') {
      const steps = 6;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const x = mt * mt * cx + 2 * mt * t * cmd.x1 + t * t * cmd.x;
        const y = mt * mt * cy + 2 * mt * t * cmd.y1 + t * t * cmd.y;
        pushPt(x, y, stepIdx++);
      }
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'C') {
      const steps = 8;
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const mt = 1 - t;
        const x =
          mt * mt * mt * cx +
          3 * mt * mt * t * cmd.x1 +
          3 * mt * t * t * cmd.x2 +
          t * t * t * cmd.x;
        const y =
          mt * mt * mt * cy +
          3 * mt * mt * t * cmd.y1 +
          3 * mt * t * t * cmd.y2 +
          t * t * t * cmd.y;
        pushPt(x, y, stepIdx++);
      }
      cx = cmd.x;
      cy = cmd.y;
    } else if (cmd.type === 'Z') {
      if (current.length > 1) {
        current.push({ ...current[0] });
        contours.push(current);
      }
      current = [];
    }
  }
  if (current.length > 1) contours.push(current);
  return contours;
}

/**
 * Convert plain math text into handwritten Caveat Stroke[] anchored at (startX, baselineY).
 */
export async function textToHandwrittenStrokes(
  plain: string,
  startX: number,
  baselineY: number,
  fontSize: number = 34,
  color: string = '#1A1F2C',
  idPrefix: string = 'glyph'
): Promise<Stroke[]> {
  const font = await loadCaveatFont();
  const strokes: Stroke[] = [];

  if (!font) {
    // Graceful polyline fallback if font couldn't load
    const pts: Point[] = [];
    const len = Math.max(80, plain.length * 14);
    for (let i = 0; i <= len; i += 4) {
      pts.push({ x: startX + i, y: baselineY - 10 + Math.sin(i / 8) * 3, pressure: 0.5 });
    }
    return [
      {
        id: `${idPrefix}_${Date.now()}`,
        points: pts,
        t: Date.now(),
        bbox: computeBBox(pts),
        size: 3.2,
        color,
      },
    ];
  }

  const tokens = tokenizeMathForHandwriting(plain);
  let cursorX = startX;

  for (const tok of tokens) {
    const size = fontSize * tok.scale;
    const yOffset = baselineY + fontSize * tok.dy;
    const path = font.getPath(tok.text, cursorX, yOffset, size);
    const contours = pathToPointContours(path, 0.35);

    contours.forEach((pts, idx) => {
      if (pts.length > 1) {
        strokes.push({
          id: `${idPrefix}_${Date.now()}_${strokes.length}_${idx}`,
          points: pts,
          t: Date.now(),
          bbox: computeBBox(pts),
          size: 2.0,
          color,
        });
      }
    });

    cursorX += font.getAdvanceWidth(tok.text, size) + 2;
  }

  return strokes;
}
