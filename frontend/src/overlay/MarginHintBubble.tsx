import React, { useEffect, useRef } from 'react';
import katex from 'katex';
import type { LineGroup } from '../canvas/types';

interface MarginHintBubbleProps {
  line: LineGroup;
  onDismiss: () => void;
  onRequestDeeperHint: () => void;
  onRequestShowMe: () => void;
}

export const MarginHintBubble: React.FC<MarginHintBubbleProps> = ({
  line,
  onDismiss,
  onRequestDeeperHint,
  onRequestShowMe,
}) => {
  const mathRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (mathRef.current && line.latex) {
      try {
        katex.render(line.latex, mathRef.current, {
          throwOnError: false,
          displayMode: false,
        });
      } catch {
        mathRef.current.innerText = line.plain || '';
      }
    }
  }, [line]);

  const level = line.hint?.level || 1;
  const yPos = Math.max(118, line.bbox.minY - 12);
  const hintText =
    line.hint?.text ||
    'Take another look at this step. Does the transformation preserve equality?';

  const renderMathText = (text: string) => {
    const parts = text.split(/(\$[^$]+\$)/g);
    return parts.map((part, idx) => {
      if (part.startsWith('$') && part.endsWith('$') && part.length > 2) {
        const expr = part.slice(1, -1);
        try {
          const html = katex.renderToString(expr, { throwOnError: false, displayMode: false });
          return (
            <span
              key={idx}
              className="inline-block align-baseline mx-0.5"
              dangerouslySetInnerHTML={{ __html: html }}
            />
          );
        } catch {
          return <span key={idx}>{part}</span>;
        }
      }
      return <span key={idx}>{part}</span>;
    });
  };

  return (
    <div
      style={{ top: `${yPos}px`, left: '104px' }}
      className="absolute z-40 max-w-sm right-4 bg-[#FFFDF9] border border-[#E2DDD5] rounded-xl shadow-md p-4 transition-all duration-200"
    >
      <div className="flex items-center justify-between pb-2 border-b border-[#F0EBE1] mb-2">
        <div className="flex items-center gap-1.5">
          <span className="w-2.5 h-2.5 rounded-full bg-[#D93829] animate-pulse" />
          <span className="text-xs font-semibold text-[#8C2B22] uppercase tracking-wider">
            Margin Note • Level {level}
          </span>
        </div>
        <button
          onClick={onDismiss}
          className="text-[#999084] hover:text-[#2A2D34] text-xs px-2 py-1 rounded transition-colors"
        >
          ✕
        </button>
      </div>

      {line.latex && (
        <div className="px-2 py-1 mb-2 text-xs text-[#4A453E] font-mono border-l-2 border-[#D93829] flex items-center gap-2">
          <span className="text-[10px] text-[#A39B8E] uppercase">Read:</span>
          <div ref={mathRef} />
        </div>
      )}

      <p className="text-sm font-serif-editorial text-[#2B2F38] leading-relaxed mb-3">
        {renderMathText(hintText)}
      </p>

      <div className="flex items-center justify-between pt-1 gap-3">
        {level < 2 ? (
          <button
            onClick={onRequestDeeperHint}
            className="text-xs font-medium text-[#8C2B22] hover:underline"
          >
            Pinpoint step (L2)
          </button>
        ) : (
          <span className="text-[11px] text-[#A69E92]">Level {level} of 3</span>
        )}
        <button
          onClick={onRequestShowMe}
          className="text-xs font-medium text-[#1A56B2] hover:text-[#0F3C82] hover:underline flex items-center gap-1"
        >
          Show me next step →
        </button>
      </div>
    </div>
  );
};
