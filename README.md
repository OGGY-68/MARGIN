# Margin — AI Math Tutor in a Handwritten Notebook

> **DevFest Pakistan 2026 Buildathon** | Theme: *Agents of Change*  
> **Core Principle:** *"LLM reads, SymPy judges."*

Margin is an agentic AI math tutor that lives quietly inside a handwritten notebook. It observes student handwriting without screenshot uploads, copy-pasting, or chat boxes, and intervenes **ONLY** when the student is genuinely stuck or has made an algebraic error.

---

## 🎯 Key Capabilities

- **Natural Digital Ink & Palm Rejection:** Two stacked hardware-accelerated HTML5 canvases (`perfect-freehand` for smooth ink strokes, an overlay layer for red pencil marks and lasso loops).
- **Gemini Perception Engine:** Fast multi-line vision transcription returning SymPy-parseable math expressions and confidence scores.
- **Formal SymPy Verifier:** SymPy performs symbolic equivalence checks (`simplify(A - B) == 0`, equation solution set comparison, derivatives `diff()`). If unparseable, marked *unverified* — never a false error.
- **Intervention Ladder:**
  - **L0 Silent (Default):** Zero interruptions when math is progressing well.
  - **L1 Gutter Glow:** A quiet pulsing red pencil dot in the left margin.
  - **L2 Socratic Hint:** Tap the dot to open a concise 1-2 sentence hint bubble formatted with KaTeX.
  - **L3 Ghost Ink:** Shows verified worked steps in faint graphite handwriting preview with 1-click Accept into permanent ink.
- **Circle-to-Ask (Lasso):** Circle any confusing line with the lasso tool and speak or type a question via Web Speech API.
- **Hand-Drawn Margin Plots:** Generates mathematical plots with `rough.js` and `mathjs`.
- **Sarcastic "Roast" Mode:** PG-rated humorous teasing for careless slips (e.g. *"Careful! A minus sign just escaped custody on that line."*).

---

## 🏗️ Architecture & Repo Layout

```
margin/
├── backend/
│   ├── app/
│   │   ├── main.py        # FastAPI endpoints: /perceive, /agent, /health
│   │   ├── perceive.py    # Gemini vision transcription with structured outputs
│   │   ├── verify.py      # SymPy symbolic math verification engine
│   │   ├── agent.py       # Autonomous tutor decision engine & intervention ladder
│   │   ├── schemas.py     # Pydantic models for perception and agent actions
│   │   └── prompts.py     # System instructions for handwriting OCR & Socratic hints
│   ├── Dockerfile         # Production Cloud Run container specification
│   └── requirements.txt
├── frontend/
│   ├── src/
│   │   ├── canvas/        # NotebookCanvas, stroke processing, grouping, PNG rasterization
│   │   ├── agent/         # API clients for /perceive and /agent
│   │   ├── overlay/       # Socratic hint bubble, ghost ink preview, rough.js math plots
│   │   ├── voice/         # Web Speech API recognition & question panel
│   │   └── ui/            # Quiet notebook header toolbar (Pen, Eraser, Lasso, Modes)
├── eval/
│   ├── test_problems.json # 15-problem / step test suite (correct, planted mistakes, messy)
│   └── run_eval.py        # Automated verifier accuracy evaluation runner (100% pass)
├── docs/
│   └── demo-script.md     # 3-minute pitch & demo script
└── README.md
```

---

## 🚀 Quick Start (Local Development)

### 1. Prerequisites
- **Node.js** v20+ and **Python** 3.11+
- A Google Gemini API Key (optional for basic rule-based testing, required for live handwriting OCR)

### 2. Configure Environment
```bash
cp .env.example .env
# Edit .env with your key:
# GEMINI_API_KEY=your_key_here
# GEMINI_MODEL=gemini-2.5-flash
```

### 3. Start Backend
```bash
# Create and activate virtual environment
python -m venv venv
.\venv\Scripts\activate   # On Windows (or source venv/bin/activate on Linux/Mac)

# Install dependencies
pip install -r backend/requirements.txt

# Start FastAPI server
uvicorn backend.app.main:app --host 0.0.0.0 --port 8000 --reload
```
The backend will be live at `http://localhost:8000/health`.

### 4. Start Frontend
```bash
cd frontend
npm install
npm run dev
```
Open `http://localhost:5173` in Google Chrome.

---

## 🧪 Running the Verifier Test Suite
```bash
python eval/run_eval.py
```
Expected output: **100% Evaluation Accuracy** on algebraic verification test steps.

---

## ☁️ Cloud Run Deployment

To deploy the backend to Google Cloud Run:

```bash
# Set GCP Project
gcloud config set project YOUR_GCP_PROJECT_ID

# Build container image
gcloud builds submit --tag gcr.io/YOUR_GCP_PROJECT_ID/margin-backend -f backend/Dockerfile .

# Deploy to Cloud Run
gcloud run deploy margin-backend \
  --image gcr.io/YOUR_GCP_PROJECT_ID/margin-backend \
  --platform managed \
  --region us-central1 \
  --allow-unauthenticated \
  --set-env-vars GEMINI_API_KEY=YOUR_KEY,GEMINI_MODEL=gemini-2.5-flash
```

---

## 👥 DevFest Pakistan Buildathon Team
- **Project:** Margin
- **Track:** Agents of Change
