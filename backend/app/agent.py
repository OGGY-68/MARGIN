import os
import re
import json
import base64
from io import BytesIO
from PIL import Image
from typing import List, Optional
from google import genai
from google.genai import types
from app.schemas import AgentRequest, AgentResponse, AgentAction
from app.prompts import TUTOR_SYSTEM_PROMPT
from app.verify import verify_step, verify_equality_line, safe_parse, suggest_next_step, analyze_plot_features

def get_client() -> Optional[genai.Client]:
    api_key = (os.getenv("GEMINI_API_KEY") or os.getenv("GOOGLE_API_KEY") or "").strip()
    if not api_key or api_key == "your-ai-studio-key":
        return None
    use_vertex = os.getenv("GOOGLE_GENAI_USE_VERTEXAI", "").strip().lower() == "true"
    return genai.Client(api_key=api_key, vertexai=use_vertex)

def _extract_plot_expression(question: str, lines) -> str:
    q = (question or "").strip()
    m = re.search(r"plot\s+(?:this\s+)?(?:y\s*=\s*)?(.+)", q, flags=re.IGNORECASE)
    if m:
        candidate = m.group(1).strip()
        if candidate.lower() not in ("this", "it", "graph", "that", "function"):
            return candidate.replace("^", "**")
    if lines:
        expr = lines[-1].plain or "x**2 - 4"
        if "=" in expr:
            lhs, rhs = expr.split("=", 1)
            expr = rhs.strip() if lhs.strip() in ("y", "f(x)") else lhs.strip()
        return expr
    return "x**2 - 4"

def _postprocess_actions(actions: List[AgentAction], req: AgentRequest) -> List[AgentAction]:
    """Enforce SymPy safety on complete_step and enrich plot actions with roots/vertex."""
    last_valid_line = None
    for l in reversed(req.lines):
        if l.status != "invalid" and safe_parse(l.plain) is not None:
            last_valid_line = l
            break

    processed: List[AgentAction] = []
    for act in actions:
        if act.type == "complete_step":
            candidate = (act.plain_text or "").strip()
            verified = False
            if last_valid_line and candidate:
                status, _ = verify_step(last_valid_line.plain, candidate)
                verified = (status == "valid")
            elif candidate and safe_parse(candidate) is not None:
                verified = True

            if not verified and last_valid_line:
                sympy_next = suggest_next_step(last_valid_line.plain)
                if sympy_next:
                    act.plain_text = sympy_next
                    verified = True

            if not verified:
                # Never show an unverified/failed Ghost Ink completion
                continue

        elif act.type == "plot":
            expr = act.expression or "x**2 - 4"
            roots, vertex = analyze_plot_features(expr)
            act.roots = roots
            act.vertex = vertex

        processed.append(act)

    # Guarantee roast action when roast mode is enabled and an error is marked/hinted
    if req.roast:
        has_roast = any(a.type == "roast" for a in processed)
        has_error = any(
            (a.type == "mark_line" and a.status == "invalid")
            for a in processed
        ) or any(l.status == "invalid" for l in req.lines)
        if has_error and not has_roast:
            processed.append(
                AgentAction(type="roast", text="Bold arithmetic choice — SymPy respectfully disagrees.")
            )

    return processed or [AgentAction(type="stay_silent", reason="No verified actions.")]

def rule_based_fallback(req: AgentRequest) -> AgentResponse:
    event = req.event
    lines = req.lines

    if req.mode == "silent" and event.type not in ("ask", "command"):
        return AgentResponse(actions=[
            AgentAction(type="stay_silent", reason="Silent mode active")
        ])

    if event.type == "command" or (event.type == "ask" and event.question and any(k in event.question.lower() for k in ("plot", "graph", "complete", "finish", "show me"))):
        q = (event.question or "").lower()
        # Pick last non-invalid line as anchor for completion/plot if available
        anchor = next((l for l in reversed(lines) if l.status != "invalid" and l.plain), lines[-1] if lines else None)
        last_id = anchor.id if anchor else "l1"

        if "plot" in q or "graph" in q:
            expr = _extract_plot_expression(event.question or "", lines)
            roots, vertex = analyze_plot_features(expr)
            return AgentResponse(actions=[
                AgentAction(
                    type="plot",
                    expression=expr,
                    x_min=-5.0,
                    x_max=5.0,
                    roots=roots,
                    vertex=vertex,
                )
            ])

        if "complete" in q or "finish" in q or "show me" in q:
            next_expr = suggest_next_step(anchor.plain) if anchor else None
            if not next_expr:
                next_expr = "x = 3"
            actions = _postprocess_actions([
                AgentAction(
                    type="complete_step",
                    after_line_id=last_id,
                    plain_text=next_expr,
                )
            ], req)
            return AgentResponse(actions=actions)

    if event.type == "ask":
        q = (event.question or "").lower()
        target = next((l for l in reversed(lines) if l.id == event.line_id), lines[-1] if lines else None)
        target_id = target.id if target else "l1"
        hint_text = "Look at how the terms balance across the equals sign. Try isolating the variable term on one side."
        if target and target.status == "invalid":
            hint_text = f"In '{target.plain}', check the arithmetic or sign flip from the previous step before simplifying."
        elif "factor" in q:
            hint_text = "Look for two numbers whose product equals the constant term and whose sum matches the middle coefficient."
        actions = [
            AgentAction(type="give_hint", line_id=target_id, level=2, text=hint_text),
            AgentAction(type="speak", text=hint_text),
        ]
        if req.roast and target and target.status == "invalid":
            actions.append(AgentAction(type="roast", text="Looks like a sign packed its bags and left the equation."))
        return AgentResponse(actions=actions)

    if len(lines) == 1:
        single_status, single_tag = verify_equality_line(lines[0].plain)
        if single_status == "invalid":
            msg = "Check the arithmetic on both sides of the equals sign."
            actions = [
                AgentAction(type="mark_line", line_id=lines[0].id, status="invalid", note=single_tag or "arithmetic_error"),
                AgentAction(type="give_hint", line_id=lines[0].id, level=1, text=msg),
            ]
            if req.roast:
                actions.append(AgentAction(type="roast", text="Even calculators are squinting at that arithmetic."))
            return AgentResponse(actions=actions)

    if len(lines) >= 2:
        last_line = lines[-1]
        prev_line = lines[-2]
        status, error_tag = verify_step(prev_line.plain, last_line.plain)

        if status == "invalid":
            msg = "Check the signs and arithmetic when transforming this step."
            if error_tag == "sign_error":
                msg = "Watch that minus sign — did you flip the sign on every term?"
            elif error_tag == "arithmetic_or_power_rule_error":
                msg = "Double-check the coefficient and exponent rule on this expression."
            elif error_tag == "algebraic_or_sign_error":
                msg = "Check both sides of the equation — did you apply the same operation to both sides?"

            actions = [
                AgentAction(type="mark_line", line_id=last_line.id, status="invalid", note=error_tag or "calculation error"),
                AgentAction(type="give_hint", line_id=last_line.id, level=1, text=msg),
            ]
            if req.roast:
                actions.append(AgentAction(type="roast", text="Bold arithmetic choice — SymPy respectfully disagrees."))
            return AgentResponse(actions=actions)

    if event.type in ("stuck", "thrash"):
        target_id = event.line_id or (lines[-1].id if lines else "l1")
        text = (
            "Taking a few tries on this line? Step back and verify one operation at a time."
            if event.type == "thrash"
            else "Stuck? Try isolating the variable or applying one inverse operation to both sides."
        )
        return AgentResponse(actions=[
            AgentAction(type="give_hint", line_id=target_id, level=1, text=text)
        ])

    return AgentResponse(actions=[
        AgentAction(type="stay_silent", reason="Math is progressing correctly.")
    ])

# Gemini Function Calling Declarations matching Phase 2 tools
AGENT_TOOLS = [
    types.Tool(function_declarations=[
        types.FunctionDeclaration(
            name="stay_silent",
            description="Do nothing and stay silent when math is valid or student is actively writing.",
            parameters={
                "type": "OBJECT",
                "properties": {"reason": {"type": "STRING"}},
                "required": ["reason"],
            },
        ),
        types.FunctionDeclaration(
            name="mark_line",
            description="Mark a line's verification status on the notebook overlay.",
            parameters={
                "type": "OBJECT",
                "properties": {
                    "line_id": {"type": "STRING"},
                    "status": {"type": "STRING", "enum": ["valid", "invalid", "unverified"]},
                    "note": {"type": "STRING"},
                },
                "required": ["line_id", "status"],
            },
        ),
        types.FunctionDeclaration(
            name="give_hint",
            description="Show a Socratic hint in the notebook margin.",
            parameters={
                "type": "OBJECT",
                "properties": {
                    "line_id": {"type": "STRING"},
                    "level": {"type": "INTEGER"},
                    "text": {"type": "STRING"},
                },
                "required": ["line_id", "level", "text"],
            },
        ),
        types.FunctionDeclaration(
            name="complete_step",
            description="Propose the next algebraic step as Ghost Ink in SymPy plain syntax.",
            parameters={
                "type": "OBJECT",
                "properties": {
                    "after_line_id": {"type": "STRING"},
                    "plain_text": {"type": "STRING"},
                },
                "required": ["after_line_id", "plain_text"],
            },
        ),
        types.FunctionDeclaration(
            name="plot",
            description="Draw a hand-drawn Cartesian plot of an expression in the margin.",
            parameters={
                "type": "OBJECT",
                "properties": {
                    "expression": {"type": "STRING"},
                    "x_min": {"type": "NUMBER"},
                    "x_max": {"type": "NUMBER"},
                },
                "required": ["expression", "x_min", "x_max"],
            },
        ),
        types.FunctionDeclaration(
            name="speak",
            description="Speak a short helpful reply aloud via browser speech synthesis.",
            parameters={
                "type": "OBJECT",
                "properties": {"text": {"type": "STRING"}},
                "required": ["text"],
            },
        ),
        types.FunctionDeclaration(
            name="roast",
            description="Give a short PG teasing remark about the math mistake when roast mode is enabled.",
            parameters={
                "type": "OBJECT",
                "properties": {"text": {"type": "STRING"}},
                "required": ["text"],
            },
        ),
    ])
]

async def decide_agent_actions(req: AgentRequest) -> AgentResponse:
    # First apply SymPy verifier pass to standalone / consecutive lines
    if len(req.lines) >= 1 and req.lines[0].status == "unverified":
        s0, _ = verify_equality_line(req.lines[0].plain)
        req.lines[0].status = s0
    for i in range(1, len(req.lines)):
        if req.lines[i].status == "unverified":
            status, _ = verify_step(req.lines[i - 1].plain, req.lines[i].plain)
            req.lines[i].status = status

    if req.mode == "silent" and req.event.type not in ("ask", "command"):
        return AgentResponse(actions=[
            AgentAction(type="stay_silent", reason="Silent mode active")
        ])

    client = get_client()
    if not client:
        return rule_based_fallback(req)

    model_name = os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite")

    lines_summary = [
        f"- Line '{l.id}': plain='{l.plain}', latex='{l.latex}', verifier_status='{l.status}'"
        for l in req.lines
    ]

    lines_block = chr(10).join(lines_summary) if lines_summary else "(none yet — student may be asking about a circled homework PDF problem)"

    user_prompt = f"""
Event: {req.event.model_dump_json(exclude={'cropped_png_base64'})}
Notebook Lines So Far:
{lines_block}
Tutor Mode: {req.mode}
Roast Mode Enabled: {req.roast}
Language: {req.lang}

Recent conversation history:
{json.dumps([t.model_dump() for t in req.history[-6:]])}

Call the appropriate tool functions to respond. Default to stay_silent if math is valid and no question/command was asked.
When the student asks a question about a circled image (from the homework PDF or canvas), always respond with give_hint (use line_id='{req.event.line_id or "pdf_selection"}', level=1) and speak, reading the attached circled image carefully. Never reveal the final answer unless level is 3 or they asked to be shown.
If Roast Mode Enabled is True and any step is invalid (or the student asks about a mistake), ALSO call roast(text=...) with a short, witty, PG one-sentence remark teasing the mistake before/alongside give_hint.
"""

    contents: list = [TUTOR_SYSTEM_PROMPT, user_prompt]
    if req.event.cropped_png_base64:
        try:
            clean_b64 = req.event.cropped_png_base64
            if "," in clean_b64:
                clean_b64 = clean_b64.split(",", 1)[1]
            crop_img = Image.open(BytesIO(base64.b64decode(clean_b64)))
            contents.append("Circled region image from the student's homework PDF or notebook:")
            contents.append(crop_img)
        except Exception as img_err:
            print(f"[agent] Could not decode cropped image: {img_err}")

    last_err = None
    for candidate in dict.fromkeys([model_name, "gemini-3.5-flash", "gemini-3.6-flash"]):
        try:
            response = client.models.generate_content(
                model=candidate,
                contents=contents,
                config=types.GenerateContentConfig(
                    tools=AGENT_TOOLS,
                    temperature=0.2,
                ),
            )
            tool_actions: List[AgentAction] = []
            if getattr(response, "function_calls", None):
                for fc in response.function_calls:
                    args = dict(fc.args or {})
                    tool_actions.append(AgentAction(type=fc.name, **args))

            if tool_actions:
                return AgentResponse(actions=_postprocess_actions(tool_actions, req))
            return AgentResponse(actions=[AgentAction(type="stay_silent", reason="No tool action returned.")])
        except Exception as e:
            last_err = e
            err_str = str(e)
            print(f"[agent] Gemini call error ({candidate}): {e}")
            if "503" in err_str or "UNAVAILABLE" in err_str or "429" in err_str:
                continue
            raise RuntimeError(f"Gemini agent failed ({candidate}): {e}") from e

    raise RuntimeError(f"Gemini agent failed ({model_name}): {last_err}") from last_err
