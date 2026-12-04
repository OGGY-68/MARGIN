import asyncio
import os
from typing import Optional, Tuple
import requests

DEFAULT_VOICE_ID = "EXAVITQu4vr4xnSDxMaL"  # Sarah - clear, calm Socratic tutor voice (premade free tier)
DEFAULT_MODEL_ID = "eleven_turbo_v2_5"

def _get_elevenlabs_config() -> Tuple[Optional[str], str, str]:
    api_key = (os.getenv("ELEVENLABS_API_KEY") or "").strip()
    if not api_key or api_key == "your_elevenlabs_api_key_here":
        return None, DEFAULT_VOICE_ID, DEFAULT_MODEL_ID
    voice_id = (os.getenv("ELEVENLABS_VOICE_ID") or DEFAULT_VOICE_ID).strip()
    model_id = (os.getenv("ELEVENLABS_MODEL_ID") or DEFAULT_MODEL_ID).strip()
    return api_key, voice_id, model_id

def _call_elevenlabs(api_key: str, voice_id: str, model_id: str, text: str, roast: bool) -> requests.Response:
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{voice_id}"
    headers = {
        "xi-api-key": api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text[:600],
        "model_id": model_id,
        "voice_settings": {
            "stability": 0.45 if roast else 0.6,
            "similarity_boost": 0.78,
            "style": 0.35 if roast else 0.1,
            "use_speaker_boost": True,
        },
    }
    return requests.post(url, json=payload, headers=headers, timeout=15)

def _synthesize_sync(text: str, roast: bool = False) -> Tuple[Optional[bytes], Optional[str]]:
    api_key, voice_id, model_id = _get_elevenlabs_config()
    if not api_key:
        return None, "ELEVENLABS_API_KEY is not configured"

    try:
        resp = _call_elevenlabs(api_key, voice_id, model_id, text, roast)
        if resp.status_code == 402 and voice_id != DEFAULT_VOICE_ID:
            resp = _call_elevenlabs(api_key, DEFAULT_VOICE_ID, model_id, text, roast)
        if resp.status_code == 200:
            return resp.content, None
        return None, f"ElevenLabs HTTP {resp.status_code}: {resp.text[:200]}"
    except Exception as e:
        return None, f"ElevenLabs request failed: {str(e)}"

async def synthesize_speech(text: str, roast: bool = False) -> Tuple[Optional[bytes], Optional[str]]:
    return await asyncio.to_thread(_synthesize_sync, text, roast)
