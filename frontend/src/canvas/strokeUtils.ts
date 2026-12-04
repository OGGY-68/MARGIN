import type { Stroke, LineGroup, BBox } from './types';

export function computeBBox(points: { x: number; y: number }[]): BBox {
  if (points.length === 0) {
    return { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  }
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.x > maxX) maxX = p.x;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, minY, maxX, maxY };
}

export function mergeBBox(b1: BBox, b2: BBox): BBox {
  return {
    minX: Math.min(b1.minX, b2.minX),
    minY: Math.min(b1.minY, b2.minY),
    maxX: Math.max(b1.maxX, b2.maxX),
    maxY: Math.max(b1.maxY, b2.maxY),
  };
}

export function hashString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return hash.toString(36);
}

/**
 * Group strokes into horizontal math lines based on vertical overlap / proximity.
 */
export function groupStrokesIntoLines(strokes: Stroke[]): LineGroup[] {
  if (strokes.length === 0) return [];

  // Sort strokes by their vertical midpoint
  const sorted = [...strokes].sort((a, b) => {
    const midA = (a.bbox.minY + a.bbox.maxY) / 2;
    const midB = (b.bbox.minY + b.bbox.maxY) / 2;
    return midA - midB;
  });

  const lines: LineGroup[] = [];
  const LINE_THRESHOLD = 32; // pixels vertical overlap tolerance for notebook ruling

  for (const stroke of sorted) {
    const strokeMidY = (stroke.bbox.minY + stroke.bbox.maxY) / 2;
    let matchedLine: LineGroup | null = null;

    for (const line of lines) {
      const lineMidY = (line.bbox.minY + line.bbox.maxY) / 2;
      const lineHeight = Math.max(24, line.bbox.maxY - line.bbox.minY);

      if (Math.abs(strokeMidY - lineMidY) < Math.max(LINE_THRESHOLD, lineHeight * 0.75)) {
        matchedLine = line;
        break;
      }
    }

    if (matchedLine) {
      matchedLine.strokes.push(stroke);
      matchedLine.bbox = mergeBBox(matchedLine.bbox, stroke.bbox);
    } else {
      lines.push({
        id: `line_${lines.length + 1}`,
        strokes: [stroke],
        bbox: { ...stroke.bbox },
        hash: '',
        status: 'unverified',
      });
    }
  }

  // Finalize IDs, sort lines top-to-bottom, strokes left-to-right
  lines.sort((a, b) => a.bbox.minY - b.bbox.minY);

  lines.forEach((line, index) => {
    line.id = `l${index + 1}`;
    line.strokes.sort((a, b) => a.bbox.minX - b.bbox.minX);
    // Hash based on stroke count and point bounds
    const rawDesc = line.strokes.map(s => `${s.id}-${s.points.length}-${Math.round(s.bbox.minX)}-${Math.round(s.bbox.minY)}`).join(';');
    line.hash = hashString(rawDesc);
  });

  return lines;
}

/**
 * Render a LineGroup to ~512px-wide PNG (black ink on white bg).
 */
export function renderLineToPNG(line: LineGroup, padding: number = 20): string {
  return renderStrokesToPNG(line.strokes, line.bbox, padding);
}

export function renderStrokesToPNG(strokes: Stroke[], customBBox?: BBox, padding: number = 20): string {
  if (strokes.length === 0) return '';
  let bbox = customBBox;
  if (!bbox) {
    bbox = strokes[0].bbox;
    for (let i = 1; i < strokes.length; i++) {
      bbox = mergeBBox(bbox, strokes[i].bbox);
    }
  }
  const width = Math.max(100, bbox.maxX - bbox.minX + padding * 2);
  const height = Math.max(60, bbox.maxY - bbox.minY + padding * 2);

  const canvas = document.createElement('canvas');
  const targetWidth = 512;
  const scale = targetWidth / width;
  canvas.width = targetWidth;
  canvas.height = Math.round(height * scale);

  const ctx = canvas.getContext('2d');
  if (!ctx) return '';

  // White background
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Scale and translate
  ctx.save();
  ctx.scale(scale, scale);
  ctx.translate(-bbox.minX + padding, -bbox.minY + padding);

  // Draw strokes with black ink
  ctx.strokeStyle = '#000000';
  ctx.fillStyle = '#000000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const stroke of strokes) {
    if (stroke.points.length < 2) continue;
    ctx.lineWidth = stroke.size || 3.5;
    ctx.beginPath();
    ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
    for (let i = 1; i < stroke.points.length; i++) {
      ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
    }
    ctx.stroke();
  }

  ctx.restore();
  return canvas.toDataURL('image/png');
}

/**
 * Scan line bboxes to find an unoccupied margin/paper spot for a plot.
 */
export function findEmptyPlotPosition(
  lines: LineGroup[],
  plotW: number,
  plotH: number,
  viewportW: number,
  viewportH: number
): { x: number; y: number } {
  const candidates: { x: number; y: number }[] = [
    { x: Math.max(120, viewportW - plotW - 48), y: 110 },
    { x: Math.max(120, viewportW - plotW - 48), y: 360 },
    { x: 120, y: (lines.length > 0 ? lines[lines.length - 1].bbox.maxY + 36 : 160) },
  ];

  const overlaps = (x: number, y: number) =>
    lines.some(
      l =>
        x < l.bbox.maxX + 24 &&
        x + plotW > l.bbox.minX - 24 &&
        y < l.bbox.maxY + 24 &&
        y + plotH > l.bbox.minY - 24
    );

  for (const c of candidates) {
    if (c.x + plotW <= viewportW - 16 && c.y + plotH <= viewportH - 80 && !overlaps(c.x, c.y)) {
      return c;
    }
  }
  const lastY = lines.length > 0 ? lines[lines.length - 1].bbox.maxY + 32 : 160;
  return {
    x: Math.max(120, Math.min(viewportW - plotW - 24, 140)),
    y: Math.min(viewportH - plotH - 90, lastY),
  };
}

/**
 * Point in polygon check for Circle-to-ask lasso tool.
 */
export function pointInPolygon(p: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const xi = poly[i].x, yi = poly[i].y;
    const xj = poly[j].x, yj = poly[j].y;
    const intersect = ((yi > p.y) !== (yj > p.y)) && (p.x < (xj - xi) * (p.y - yi) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}
