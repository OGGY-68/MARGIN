import os
import time
from collections import defaultdict
from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse, Response
from dotenv import load_dotenv

load_dotenv()

from app.schemas import (
    PerceiveRequest,
    PerceiveResponse,
    AgentRequest,
    AgentResponse,
    TTSRequest,
)
from app.perceive import perceive_lines
from app.agent import decide_agent_actions
from app.verify import verify_step
from app.tts import synthesize_speech

app = FastAPI(title="Margin API", description="AI Math Tutor in a Notebook Backend", version="1.0.0")

# Security & CORS: allow frontend URL
frontend_url = os.getenv("FRONTEND_URL", "http://localhost:5173")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[frontend_url, "http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Simple in-memory per-IP rate limiter (120 requests per 60s window)
_rate_buckets: dict[str, list[float]] = defaultdict(list)
RATE_LIMIT_MAX = int(os.getenv("RATE_LIMIT_PER_MIN", "120"))

@app.middleware("http")
async def rate_limit_middleware(request: Request, call_next):
    if request.url.path in ("/perceive", "/agent", "/tts"):
        ip = request.client.host if request.client else "unknown"
        now = time.time()
        window = [t for t in _rate_buckets[ip] if now - t < 60.0]
        if len(window) >= RATE_LIMIT_MAX:
            return JSONResponse(status_code=429, content={"detail": "Rate limit exceeded. Slow down slightly."})
        window.append(now)
        _rate_buckets[ip] = window
    return await call_next(request)

@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "margin-backend",
        "model": os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        "has_api_key": bool(os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY")),
        "has_elevenlabs_key": bool(os.getenv("ELEVENLABS_API_KEY")),
    }

@app.post("/perceive", response_model=PerceiveResponse)
async def perceive(request: PerceiveRequest):
    if not request.lines:
        return PerceiveResponse(lines=[])
    try:
        return await perceive_lines(request.lines)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Perception error: {str(e)}")

@app.post("/agent", response_model=AgentResponse)
async def agent_endpoint(request: AgentRequest):
    try:
        return await decide_agent_actions(request)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Agent error: {str(e)}")

@app.post("/verify-step")
def verify_step_endpoint(prev_line: str, curr_line: str):
    status, note = verify_step(prev_line, curr_line)
    return {"status": status, "note": note}

@app.post("/tts")
async def tts_endpoint(request: TTSRequest):
    if not request.text.strip():
        raise HTTPException(status_code=400, detail="Text must not be empty")
    audio_bytes, err = await synthesize_speech(request.text.strip(), roast=request.roast)
    if audio_bytes is None:
        raise HTTPException(status_code=503, detail=err or "ElevenLabs unavailable")
    return Response(content=audio_bytes, media_type="audio/mpeg")
