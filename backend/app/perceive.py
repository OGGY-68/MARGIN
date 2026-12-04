import base64
import os
import json
from io import BytesIO
from PIL import Image
from typing import List
from google import genai
from google.genai import types
from app.schemas import LineImageInput, PerceivedLine, PerceiveResponse
from app.prompts import PERCEIVE_SYSTEM_PROMPT

def get_client() -> genai.Client:
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key:
        return None
    use_vertex = os.getenv("GOOGLE_GENAI_USE_VERTEXAI", "").strip().lower() == "true"
    return genai.Client(api_key=api_key, vertexai=use_vertex)

def mock_fallback_perceive(lines: List[LineImageInput]) -> PerceiveResponse:
    """Fallback when API key is missing or for rapid offline testing."""
    results = []
    for line in lines:
        results.append(
            PerceivedLine(
                id=line.id,
                plain="x**2 - 5*x + 6 = 0",
                latex="x^2 - 5x + 6 = 0",
                confidence=0.88
            )
        )
    return PerceiveResponse(lines=results)

async def perceive_lines(lines: List[LineImageInput]) -> PerceiveResponse:
    client = get_client()
    if not client:
        return mock_fallback_perceive(lines)

    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")
    candidate_models = list(dict.fromkeys([model_name, "gemini-3.5-flash", "gemini-3.6-flash"]))

    contents = [PERCEIVE_SYSTEM_PROMPT]
    for idx, l in enumerate(lines):
        clean_base64 = l.png_base64
        if "," in clean_base64:
            clean_base64 = clean_base64.split(",", 1)[1]
        img_bytes = base64.b64decode(clean_base64)
        image = Image.open(BytesIO(img_bytes))
        
        contents.append(f"Line ID: {l.id} (index {idx})")
        contents.append(image)

    contents.append("Return the JSON structure matching PerceiveResponse schema.")

    last_err = None
    for candidate in candidate_models:
        try:
            response = client.models.generate_content(
                model=candidate,
                contents=contents,
                config=types.GenerateContentConfig(
                    response_mime_type="application/json",
                    response_schema=PerceiveResponse,
                    temperature=0.1,
                ),
            )
            if response.parsed:
                return response.parsed
            if response.text:
                data = json.loads(response.text)
                return PerceiveResponse(**data)
            raise RuntimeError("Gemini returned an empty perception response.")
        except Exception as e:
            last_err = e
            err_str = str(e)
            print(f"[perceive] Error calling Gemini ({candidate}): {e}")
            if "503" in err_str or "UNAVAILABLE" in err_str or "429" in err_str:
                continue
            raise RuntimeError(f"Gemini perception failed ({candidate}): {e}") from e

    raise RuntimeError(f"Gemini perception failed ({model_name}): {last_err}") from last_err
