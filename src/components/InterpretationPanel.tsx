import React, { useState } from 'react';
import { ChevronDown, ChevronUp, Copy, Check, Download } from 'lucide-react';
import {
  StructuredInterpretation,
  exportAllInterpretationsMarkdown,
  formatInterpretationPlainText,
} from '../dsp/interpretations';

interface InterpretationPanelProps {
  interpretation: StructuredInterpretation;
}

/**
 * Panneau repliable « 🧠 Interprétation » placé sous les graphiques.
 * Met à jour son contenu en direct à partir des valeurs courantes (fondu 200 ms),
 * avec boutons Copier, Exporter (.md) et interrupteur Mode simple / Mode détaillé.
 */
export const InterpretationPanel: React.FC<InterpretationPanelProps> = ({ interpretation }) => {
  const [isOpen, setIsOpen] = useState(true);
  const [detailed, setDetailed] = useState(true);
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const text = formatInterpretationPlainText(interpretation, detailed);
    await navigator.clipboard.writeText(text);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleExportMd = () => {
    const md = exportAllInterpretationsMarkdown();
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'spectrum_lab_interpretations.md';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <section className="glass-panel rounded-xl p-4 border border-[#00f0ff]/25 transition-all duration-200">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => setIsOpen((v) => !v)}
          className="inline-flex items-center gap-2 text-left font-display text-sm font-semibold text-white hover:text-[#00f0ff] transition-colors cursor-pointer"
        >
          <span>🧠 Interprétation</span>
          {isOpen ? (
            <ChevronUp className="w-4 h-4 text-[#00f0ff]" />
          ) : (
            <ChevronDown className="w-4 h-4 text-[#00f0ff]" />
          )}
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg bg-[#05070f] border border-white/15 p-0.5 text-[11px] font-mono">
            <button
              type="button"
              onClick={() => setDetailed(false)}
              className={`px-2.5 py-1 rounded-md transition-all duration-200 cursor-pointer ${
                !detailed ? 'bg-[#00f0ff] text-[#05070f] font-bold' : 'text-slate-300 hover:text-white'
              }`}
            >
              Mode simple
            </button>
            <button
              type="button"
              onClick={() => setDetailed(true)}
              className={`px-2.5 py-1 rounded-md transition-all duration-200 cursor-pointer ${
                detailed ? 'bg-[#ff2bd6] text-white font-bold' : 'text-slate-300 hover:text-white'
              }`}
            >
              Mode détaillé
            </button>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#080c1c] border border-[#00f0ff]/35 text-[#00f0ff] hover:bg-[#00f0ff]/15 transition-colors cursor-pointer"
          >
            {copied ? <Check className="w-3.5 h-3.5 text-[#39ff88]" /> : <Copy className="w-3.5 h-3.5" />}
            {copied ? 'Copié' : 'Copier'}
          </button>

          <button
            type="button"
            onClick={handleExportMd}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-medium bg-[#ff2bd6]/15 border border-[#ff2bd6]/40 text-[#ff8be8] hover:bg-[#ff2bd6]/25 transition-colors cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Exporter toutes les interprétations (.md)
          </button>
        </div>
      </div>

      {isOpen && (
        <div
          key={`${interpretation.tabId}-${detailed ? 'd' : 's'}`}
          className="mt-3.5 pt-3.5 border-t border-white/10 space-y-3 transition-opacity duration-200"
        >
          {interpretation.scenarioOneLiner && (
            <div className="bg-[#ff2bd6]/10 border border-[#ff2bd6]/35 rounded-lg px-3 py-2 text-xs text-[#ffd6f7]">
              <strong className="font-mono text-[#ff8be8]">Cas actif : </strong>
              {interpretation.scenarioOneLiner}
            </div>
          )}

          {!detailed ? (
            <p className="text-xs sm:text-sm leading-relaxed text-slate-200 bg-[#05070f]/75 border border-white/10 rounded-lg p-3.5">
              {interpretation.simpleText}
            </p>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs leading-relaxed">
              <div className="bg-[#05070f]/80 border border-white/10 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-[#00f0ff]">1) Domaine temporel</div>
                <p className="text-slate-200">{interpretation.temporal}</p>
              </div>

              <div className="bg-[#05070f]/80 border border-white/10 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-[#ff8be8]">2) Domaine fréquentiel</div>
                <p className="text-slate-200">{interpretation.spectral}</p>
              </div>

              <div className="bg-[#05070f]/80 border border-[#39ff88]/25 rounded-lg p-3 space-y-1">
                <div className="font-semibold text-[#39ff88]">3) Conclusion</div>
                <p className="text-slate-200">{interpretation.conclusion}</p>
              </div>
            </div>
          )}
        </div>
      )}
    </section>
  );
};
