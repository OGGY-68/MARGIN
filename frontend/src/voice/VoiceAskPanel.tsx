import React, { useState, useEffect } from 'react';
import { Mic, MicOff, Send } from 'lucide-react';

interface VoiceAskPanelProps {
  hasSelection: boolean;
  selectionLabel?: string;
  onSendAsk: (question: string) => void;
  onClearSelection: () => void;
}

export const VoiceAskPanel: React.FC<VoiceAskPanelProps> = ({
  hasSelection,
  selectionLabel,
  onSendAsk,
  onClearSelection,
}) => {
  const [isListening, setIsListening] = useState(false);
  const [text, setText] = useState('');
  const [recognition, setRecognition] = useState<any>(null);

  useEffect(() => {
    const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRecognition) {
      const rec = new SpeechRecognition();
      rec.continuous = false;
      rec.interimResults = true;
      rec.lang = 'en-US';

      rec.onresult = (event: any) => {
        const transcript = Array.from(event.results)
          .map((r: any) => r[0].transcript)
          .join('');
        setText(transcript);
      };

      rec.onerror = () => setIsListening(false);
      rec.onend = () => setIsListening(false);

      setRecognition(rec);
    }
  }, []);

  const toggleListening = () => {
    if (!recognition) return;
    if (isListening) {
      recognition.stop();
      setIsListening(false);
    } else {
      setText('');
      recognition.start();
      setIsListening(true);
    }
  };

  const handleSubmit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!text.trim()) return;
    onSendAsk(text);
    setText('');
    if (isListening && recognition) {
      recognition.stop();
      setIsListening(false);
    }
  };

  return (
    <div className="absolute bottom-5 left-1/2 -translate-x-1/2 z-40 max-w-[92%] bg-[#FFFDF9]/95 backdrop-blur-md border border-[#E2DDD5] rounded-full shadow-lg px-4 py-2 flex items-center gap-3">
      {hasSelection && (
        <div className="flex items-center gap-1.5 text-xs text-[#2D68C4] font-medium pr-2 border-r border-[#E2DDD5] shrink-0">
          <span className="w-2 h-2 rounded-full bg-[#2D68C4] animate-pulse" />
          <span>{selectionLabel || 'Region Selected'}</span>
          <button
            onClick={onClearSelection}
            className="text-[#999084] hover:text-[#D93829] ml-1"
          >
            ✕
          </button>
        </div>
      )}

      {recognition && (
        <button
          onClick={toggleListening}
          className={`p-2 rounded-full transition-all ${
            isListening
              ? 'bg-[#D93829] text-white shadow-md animate-pulse'
              : 'bg-[#F4EFE6] text-[#4A453E] hover:bg-[#EAE4D8]'
          }`}
          title={isListening ? 'Stop listening' : 'Push to talk with Margin'}
        >
          {isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
        </button>
      )}

      <form onSubmit={handleSubmit} className="flex items-center gap-2">
        <input
          type="text"
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={
            hasSelection
              ? 'Ask about circled question...'
              : 'Ask Margin, or e.g. "Plot this"'
          }
          className="bg-transparent text-sm text-[#1E232A] placeholder-[#A39B8E] focus:outline-none w-52 md:w-72 font-serif-editorial"
        />
        <button
          type="submit"
          disabled={!text.trim()}
          className="p-1.5 rounded-full bg-[#1E232A] text-white disabled:opacity-30 hover:bg-[#343B47] transition-all"
        >
          <Send className="w-3.5 h-3.5" />
        </button>
      </form>
    </div>
  );
};
