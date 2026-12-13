import React, { useEffect, useRef, useState } from 'react';
import { MathFormula } from './MathFormula';

export interface InfoPopoverProps {
  title: string;
  text: string;
  tex?: string;
  align?: 'left' | 'right';
}

/**
 * Petit bouton rond « ? » affichant une bulle explicative courte (cours + formule)
 * qui se ferme automatiquement au clic extérieur ou avec la touche Échap.
 */
export const InfoPopover: React.FC<InfoPopoverProps> = ({
  title,
  text,
  tex,
  align = 'left',
}) => {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-flex items-center shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-label={`Explication : ${title}`}
        title={title}
        className={`w-4 h-4 rounded-full inline-flex items-center justify-center text-[10px] font-mono font-bold border transition-colors cursor-pointer ${
          open
            ? 'bg-[#00f0ff] text-[#05070f] border-[#00f0ff]'
            : 'bg-[#080c1c] text-[#00f0ff] border-[#00f0ff]/45 hover:bg-[#00f0ff]/20'
        }`}
      >
        ?
      </button>

      {open && (
        <div
          className={`absolute top-6 z-50 w-72 sm:w-80 rounded-xl bg-[#070b18]/98 border border-[#00f0ff]/45 p-3.5 shadow-[0_12px_36px_rgba(0,0,0,0.75)] backdrop-blur-md text-left space-y-2 ${
            align === 'right' ? 'right-0' : 'left-0'
          }`}
        >
          <div className="font-display text-xs font-semibold text-[#00f0ff]">{title}</div>
          <p className="text-xs text-slate-200 leading-relaxed font-sans font-normal whitespace-normal">
            {text}
          </p>
          {tex && (
            <div className="bg-[#04060e] border border-white/10 rounded-lg px-2.5 py-2 text-[#ffd400] overflow-x-auto">
              <MathFormula tex={tex} />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
