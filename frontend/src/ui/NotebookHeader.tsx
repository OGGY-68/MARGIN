import React, { useRef } from 'react';
import { Pen, Eraser, RotateCcw, Flame, Volume2, Trash2, Lasso, FileUp, PanelLeft } from 'lucide-react';

interface NotebookHeaderProps {
  tool: 'pen' | 'eraser' | 'lasso';
  setTool: (t: 'pen' | 'eraser' | 'lasso') => void;
  mode: 'silent' | 'active';
  setMode: (m: 'silent' | 'active') => void;
  roast: boolean;
  setRoast: (r: boolean) => void;
  isChecking: boolean;
  onUndo: () => void;
  onClear: () => void;
  onSampleMistake: () => void;
  onSampleCorrect: () => void;
  hasPdf: boolean;
  pdfVisible: boolean;
  onUploadPdf: (file: File) => void;
  onTogglePdf: () => void;
}

export const NotebookHeader: React.FC<NotebookHeaderProps> = ({
  tool,
  setTool,
  mode,
  setMode,
  roast,
  setRoast,
  isChecking,
  onUndo,
  onClear,
  onSampleMistake,
  onSampleCorrect,
  hasPdf,
  pdfVisible,
  onUploadPdf,
  onTogglePdf,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const statusLabel = isChecking
    ? 'Checking...'
    : mode === 'active'
    ? 'Observing'
    : 'Silent';

  return (
    <>
    <header className="fixed top-3 left-4 right-4 z-40 flex items-center justify-between pointer-events-none">
      {/* Brand & status */}
      <div className="flex items-center gap-3 bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD5] rounded-full px-4 py-1.5 shadow-sm pointer-events-auto">
        <span className="font-serif-editorial font-bold text-lg tracking-tight text-[#1E232A]">
          Margin
        </span>
        <span className="text-[11px] text-[#8C8375] font-mono border-l border-[#E2DDD5] pl-2.5">
          notebook v1.0
        </span>

        {/* Listening / Checking indicator */}
        <div className="flex items-center gap-1.5 ml-1 px-2 py-0.5 rounded-full bg-[#F4EFE6] text-[#5C554B] text-xs">
          <span
            className={`w-2 h-2 rounded-full ${
              isChecking
                ? 'bg-[#E8A838] animate-ping'
                : mode === 'active'
                ? 'bg-[#2E7D32] animate-pulse'
                : 'bg-[#8C8375]'
            }`}
          />
          <span className="text-[11px] font-medium">{statusLabel}</span>
        </div>
      </div>

      {/* Main Tools toolbar */}
      <div className="flex items-center gap-1.5 bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD5] rounded-full p-1 shadow-sm pointer-events-auto">
        <button
          onClick={() => setTool('pen')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            tool === 'pen'
              ? 'bg-[#1E232A] text-white shadow-sm'
              : 'text-[#5C554B] hover:bg-[#F4EFE6]'
          }`}
          title="Ink Pen"
        >
          <Pen className="w-3.5 h-3.5" />
          <span>Pen</span>
        </button>

        <button
          onClick={() => setTool('eraser')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            tool === 'eraser'
              ? 'bg-[#1E232A] text-white shadow-sm'
              : 'text-[#5C554B] hover:bg-[#F4EFE6]'
          }`}
          title="Eraser"
        >
          <Eraser className="w-3.5 h-3.5" />
          <span>Eraser</span>
        </button>

        <button
          onClick={() => setTool('lasso')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all ${
            tool === 'lasso'
              ? 'bg-[#2D68C4] text-white shadow-sm'
              : 'text-[#5C554B] hover:bg-[#F4EFE6]'
          }`}
          title="Circle to Ask (Lasso)"
        >
          <Lasso className="w-3.5 h-3.5" />
          <span>Circle to Ask</span>
        </button>

        <div className="w-[1px] h-5 bg-[#E2DDD5] mx-1" />

        <button
          onClick={onUndo}
          className="p-1.5 text-[#5C554B] hover:text-[#1E232A] hover:bg-[#F4EFE6] rounded-full transition-colors"
          title="Undo stroke"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          onClick={onClear}
          className="p-1.5 text-[#5C554B] hover:text-[#D93829] hover:bg-[#F4EFE6] rounded-full transition-colors"
          title="Clear notebook"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Mode & Demo presets */}
      <div className="flex items-center gap-2 pointer-events-auto">
        {/* Homework PDF upload / toggle */}
        <input
          ref={fileInputRef}
          type="file"
          accept="application/pdf,.pdf"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) onUploadPdf(f);
            e.target.value = '';
          }}
        />
        <div className="flex items-center gap-1 bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD5] rounded-full p-1 shadow-sm">
          <button
            onClick={() => fileInputRef.current?.click()}
            className="flex items-center gap-1.5 text-[11px] px-2.5 py-1 rounded-full text-[#1E232A] hover:bg-[#F4EFE6] font-medium transition-colors"
            title="Upload homework or question PDF"
          >
            <FileUp className="w-3.5 h-3.5 text-[#2D68C4]" />
            <span>{hasPdf ? 'New PDF' : 'Import PDF'}</span>
          </button>
          {hasPdf && (
            <button
              onClick={onTogglePdf}
              className={`flex items-center gap-1 text-[11px] px-2.5 py-1 rounded-full font-medium transition-colors ${
                pdfVisible
                  ? 'bg-[#2D68C4] text-white'
                  : 'text-[#5C554B] hover:bg-[#F4EFE6]'
              }`}
              title={pdfVisible ? 'Hide PDF pane' : 'Show PDF pane'}
            >
              <PanelLeft className="w-3.5 h-3.5" />
              <span>{pdfVisible ? 'Hide PDF' : 'Show PDF'}</span>
            </button>
          )}
        </div>

        {/* Preset demos */}
        <div className="flex items-center gap-1 bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD5] rounded-full px-2 py-1 shadow-sm">
          <button
            onClick={onSampleCorrect}
            className="text-[11px] px-2 py-0.5 rounded-full text-[#2E7D32] hover:bg-[#E8F5E9] font-medium"
            title="Load correct quadratic problem demo"
          >
            ✓ Correct Demo
          </button>
          <button
            onClick={onSampleMistake}
            className="text-[11px] px-2 py-0.5 rounded-full text-[#D93829] hover:bg-[#FFEBEE] font-medium"
            title="Load planted sign-mistake demo"
          >
            ⚠ Mistake Demo
          </button>
        </div>

        {/* Roast & Silent controls */}
        <div className="flex items-center gap-1 bg-[#FFFDF9]/90 backdrop-blur-md border border-[#E2DDD5] rounded-full p-1 shadow-sm">
          <button
            onClick={() => setRoast(!roast)}
            className={`p-1.5 rounded-full transition-all text-xs flex items-center gap-1 px-2.5 ${
              roast
                ? 'bg-[#E65100] text-white shadow-sm font-semibold'
                : 'text-[#7A7268] hover:bg-[#F4EFE6]'
            }`}
            title="Toggle Sarcastic / Roast Mode"
          >
            <Flame className="w-3.5 h-3.5" />
            <span className="text-[11px]">Roast</span>
          </button>

          <button
            onClick={() => setMode(mode === 'active' ? 'silent' : 'active')}
            className={`p-1.5 rounded-full transition-all text-xs flex items-center gap-1 px-2.5 ${
              mode === 'active'
                ? 'bg-[#2E7D32] text-white shadow-sm font-semibold'
                : 'text-[#7A7268] hover:bg-[#F4EFE6]'
            }`}
            title="Toggle Active Observation vs Silent"
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span className="text-[11px]">{mode === 'active' ? 'Active' : 'Silent'}</span>
          </button>
        </div>
      </div>
    </header>
    </>
  );
};
