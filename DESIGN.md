# Margin Design System

## Product Truth
Margin is an AI math tutor inside a student's handwritten notebook.
Audience: Students doing math homework and working through multi-step algebra, calculus, and equations.
Voice: Calm, patient, Socratic. Speaks ONLY when the student is stuck or makes an algebraic error.
Setting: Chrome laptop and projector display. High contrast, warm paper texture, clear tactile feedback.

## Design Rules
1. The ink is the absolute hero. UI chrome (controls, chips, badges) must be quiet, minimal, and never compete with handwritten math.
2. Palette:
   - Paper base: #FDFBF7 (warm creamy notebook paper)
   - Margin rule: #E85A4F (subtle red-orange rule at x=72px/96px)
   - Ruled horizontal lines: #E2DDD5 (warm faint lines every 32px)
   - Student ink: #1E232A (deep graphite black-blue)
   - Margin dot / Red pencil: #D93829 (authoritative yet gentle correction red)
   - Accent & selection: #2D68C4 (deep blue for lasso / active ask)
   - Ghost ink: #8C939E (pencil graphite preview, 50% opacity)
3. Typography:
   - Handwritten text & ghost ink: 'Caveat', cursive, handwritten
   - Math expressions: KaTeX Computer Modern
   - UI Labels & Controls: 'Newsreader' / 'Plus Jakarta Sans' (clean, editorial, calm)
4. Layout:
   - Left gutter: ~88px margin space where tutor dots, gutter pulse, and hint pins live.
   - Right work area: infinite/paged canvas with ruled notebook lines.
   - Top chrome: discreet floating island for status ("Listening", "Active", "Roast mode", "Clear", "Undo", "Pen/Eraser").
