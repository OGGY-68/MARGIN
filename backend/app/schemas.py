from pydantic import BaseModel, Field
from typing import List, Optional, Literal, Dict, Any

class LineImageInput(BaseModel):
    id: str
    png_base64: str

class PerceiveRequest(BaseModel):
    page_id: str
    lines: List[LineImageInput]

class PerceivedLine(BaseModel):
    id: str
    plain: str
    latex: str
    confidence: float

class PerceiveResponse(BaseModel):
    lines: List[PerceivedLine]

class LineState(BaseModel):
    id: str
    plain: str
    latex: str
    status: Literal["valid", "invalid", "unverified"] = "unverified"
    bbox: Optional[Dict[str, float]] = None

class AgentEvent(BaseModel):
    type: Literal["line_finished", "stuck", "thrash", "ask", "command"]
    line_id: Optional[str] = None
    question: Optional[str] = None
    selection_ids: Optional[List[str]] = None
    cropped_png_base64: Optional[str] = None

class AgentAction(BaseModel):
    type: Literal["stay_silent", "mark_line", "give_hint", "complete_step", "plot", "speak", "roast"]
    line_id: Optional[str] = None
    status: Optional[str] = None
    note: Optional[str] = None
    level: Optional[int] = None
    text: Optional[str] = None
    after_line_id: Optional[str] = None
    plain_text: Optional[str] = None
    expression: Optional[str] = None
    x_min: Optional[float] = None
    x_max: Optional[float] = None
    roots: Optional[List[str]] = None
    vertex: Optional[str] = None
    reason: Optional[str] = None

class AgentTurn(BaseModel):
    role: str
    content: str

class AgentRequest(BaseModel):
    event: AgentEvent
    lines: List[LineState]
    history: List[AgentTurn] = Field(default_factory=list)
    mode: Literal["silent", "active"] = "active"
    roast: bool = False
    lang: Literal["en", "ur", "roman-ur"] = "en"

class AgentResponse(BaseModel):
    actions: List[AgentAction]

class TTSRequest(BaseModel):
    text: str
    roast: bool = False
