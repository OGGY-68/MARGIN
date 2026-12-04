export interface Point {
  x: number;
  y: number;
  pressure?: number;
  time?: number;
}

export interface BBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface Stroke {
  id: string;
  points: Point[];
  t: number;
  bbox: BBox;
  color?: string;
  size?: number;
}

export interface LineGroup {
  id: string;
  strokes: Stroke[];
  bbox: BBox;
  hash: string;
  plain?: string;
  latex?: string;
  confidence?: number;
  status: 'valid' | 'invalid' | 'unverified';
  note?: string;
  hint?: {
    level: number;
    text: string;
  };
}

export interface GhostInkProposal {
  afterLineId: string;
  text: string;
  latex: string;
  x: number;
  y: number;
  lineHeight?: number;
}

export interface PlotData {
  id: string;
  expression: string;
  xMin: number;
  xMax: number;
  x: number;
  y: number;
  width: number;
  height: number;
  roots?: string[];
  vertex?: string | null;
}
