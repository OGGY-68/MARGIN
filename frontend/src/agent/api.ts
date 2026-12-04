const API_BASE =
  import.meta.env.VITE_API_BASE ||
  (import.meta.env.DEV ? 'http://localhost:8000' : '/api');

export interface PerceiveLineResult {
  id: string;
  plain: string;
  latex: string;
  confidence: number;
}

export async function checkBackendHealth() {
  try {
    const res = await fetch(`${API_BASE}/health`);
    return await res.json();
  } catch (e) {
    return { status: 'offline', error: String(e) };
  }
}

export async function callPerceive(pageId: string, lines: { id: string; png_base64: string }[]) {
  const res = await fetch(`${API_BASE}/perceive`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ page_id: pageId, lines }),
  });
  if (!res.ok) {
    let detail = `Perceive failed (HTTP ${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore parse failure
    }
    throw new Error(detail);
  }
  return await res.json();
}

export async function callAgent(payload: {
  event: {
    type: 'line_finished' | 'stuck' | 'thrash' | 'ask' | 'command';
    line_id?: string;
    question?: string;
    selection_ids?: string[];
    cropped_png_base64?: string;
  };
  lines: {
    id: string;
    plain: string;
    latex: string;
    status: string;
    bbox?: any;
  }[];
  history?: { role: string; content: string }[];
  mode?: 'silent' | 'active';
  roast?: boolean;
  lang?: 'en' | 'ur' | 'roman-ur';
}) {
  const res = await fetch(`${API_BASE}/agent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    let detail = `Agent failed (HTTP ${res.status})`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) detail = errBody.detail;
    } catch {
      // ignore parse failure
    }
    throw new Error(detail);
  }
  return await res.json();
}

export async function fetchElevenLabsAudio(text: string, roast: boolean = false): Promise<string | null> {
  try {
    const res = await fetch(`${API_BASE}/tts`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, roast }),
    });
    if (!res.ok) return null;
    const blob = await res.blob();
    return URL.createObjectURL(blob);
  } catch {
    return null;
  }
}
