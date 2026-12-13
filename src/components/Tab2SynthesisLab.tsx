import React, { useEffect, useMemo, useState } from 'react';
import { Play, Pause, Plus, RotateCcw, Download, Trash2 } from 'lucide-react';
import {
  SignalConfig,
  SynthesisRow,
  WaveformType,
  evaluateSignal,
  fft,
  generateSignal,
  synthesizeFromTable,
} from '../dsp/mathEngine';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { SpectrumCanvas } from './SpectrumCanvas';
import { InfoPopover } from './InfoPopover';
import { interpret_synthesis } from '../dsp/interpretations';
import { InterpretationPanel } from './InterpretationPanel';

interface Tab2SynthesisLabProps {
  signal: SignalConfig;
  onChangeSignal: (next: SignalConfig) => void;
  fe: number;
  importedRows: SynthesisRow[] | null;
}

function buildInitialRows(waveform: WaveformType, f0: number, amplitude: number): SynthesisRow[] {
  const rows: SynthesisRow[] = [];
  for (let idx = 1; idx <= 6; idx++) {
    const rank = waveform === 'triangle' || waveform === 'square' ? 2 * idx - 1 : idx;
    let amp = 0;
    if (waveform === 'sine') amp = idx === 1 ? amplitude : 0;
    else if (waveform === 'triangle') amp = (8 * amplitude) / (Math.PI * Math.PI * rank * rank);
    else if (waveform === 'square') amp = (4 * amplitude) / (Math.PI * rank);
    else if (waveform === 'sawtooth') amp = (2 * amplitude) / (Math.PI * rank);
    else amp = idx === 1 ? amplitude : 0;

    rows.push({
      id: idx,
      freq: Number((rank * f0).toFixed(2)),
      amp: Number(amp.toFixed(3)),
      active: waveform === 'sine' ? idx === 1 : true,
    });
  }
  return rows;
}

export const Tab2SynthesisLab: React.FC<Tab2SynthesisLabProps> = ({
  signal,
  onChangeSignal,
  fe,
  importedRows,
}) => {
  const [rows, setRows] = useState<SynthesisRow[]>(() =>
    importedRows && importedRows.length > 0
      ? importedRows
      : buildInitialRows(signal.waveform, signal.f0, signal.amplitude)
  );
  const [dcOffset, setDcOffset] = useState<number>(0);
  const [stepAnimating, setStepAnimating] = useState(false);

  // Met à jour le tableau quand un relevé est envoyé depuis l'Onglet 1
  useEffect(() => {
    if (importedRows && importedRows.length > 0) {
      const padded = [...importedRows];
      while (padded.length < 6) {
        const nextIdx = padded.length + 1;
        padded.push({ id: nextIdx, freq: nextIdx * signal.f0, amp: 0, active: false });
      }
      setRows(padded.slice(0, 12));
    }
  }, [importedRows, signal.f0]);

  const activeRows = useMemo(() => rows.filter((r) => r.active && r.amp > 0), [rows]);

  // Animation ▶ « Composer pas à pas » : active les lignes une par une
  useEffect(() => {
    if (!stepAnimating) return;
    const timer = window.setInterval(() => {
      setRows((prev) => {
        const firstInactive = prev.findIndex((r) => !r.active);
        if (firstInactive === -1) {
          setStepAnimating(false);
          return prev;
        }
        return prev.map((r, i) => (i === firstInactive ? { ...r, active: true } : r));
      });
    }, 550);
    return () => window.clearInterval(timer);
  }, [stepAnimating]);

  const startStepByStep = () => {
    setRows((prev) => prev.map((r, i) => ({ ...r, active: i === 0 })));
    setStepAnimating(true);
  };

  // Importer depuis le relevé FFT du signal courant de la partie 1
  const importFromFft = () => {
    const N = 10000;
    const { y } = generateSignal(signal, fe, N);
    const spec = fft(y, fe);
    const maxRanks = signal.waveform === 'sine' ? 1 : 6;
    const nextRows: SynthesisRow[] = [];

    for (let idx = 1; idx <= 6; idx++) {
      const rank =
        signal.waveform === 'triangle' || signal.waveform === 'square' ? 2 * idx - 1 : idx;
      const targetFreq = rank * signal.f0;
      let measured = 0;
      if (idx <= maxRanks && targetFreq <= fe / 2) {
        const binCenter = Math.round(targetFreq / spec.df);
        for (
          let b = Math.max(0, binCenter - 3);
          b <= Math.min(spec.amps.length - 1, binCenter + 3);
          b++
        ) {
          if (spec.amps[b] > measured) measured = spec.amps[b];
        }
      }
      nextRows.push({
        id: idx,
        freq: Number(targetFreq.toFixed(2)),
        amp: Number(measured.toFixed(3)),
        active: idx <= maxRanks && measured > 0.001,
      });
    }
    setRows(nextRows);
  };

  const addRow = () => {
    if (rows.length >= 12) return;
    const nextIdx = rows.length + 1;
    const rank =
      signal.waveform === 'triangle' || signal.waveform === 'square' ? 2 * nextIdx - 1 : nextIdx;
    let defaultAmp = 0;
    if (signal.waveform === 'triangle')
      defaultAmp = (8 * signal.amplitude) / (Math.PI * Math.PI * rank * rank);
    else if (signal.waveform === 'square') defaultAmp = (4 * signal.amplitude) / (Math.PI * rank);
    else if (signal.waveform === 'sawtooth') defaultAmp = (2 * signal.amplitude) / (Math.PI * rank);

    setRows((prev) => [
      ...prev,
      {
        id: nextIdx,
        freq: Number((rank * signal.f0).toFixed(2)),
        amp: Number(defaultAmp.toFixed(3)),
        active: true,
      },
    ]);
  };

  // Calcul du signal original, du signal synthétisé par tableau, de l'erreur ε(t) et de son spectre
  const synthData = useMemo(() => {
    const tMax = 2.5 / Math.max(1, signal.f0);
    const pts = 1000;
    const tArr = new Float64Array(pts);
    const yOrig = new Float64Array(pts);
    for (let i = 0; i < pts; i++) {
      const t = (i / (pts - 1)) * tMax;
      tArr[i] = t;
      yOrig[i] = evaluateSignal(signal, t);
    }

    const ySynth = synthesizeFromTable(rows, dcOffset, tArr);
    const yErr = new Float64Array(pts);
    let sqSum = 0;
    for (let i = 0; i < pts; i++) {
      const e = yOrig[i] - ySynth[i];
      yErr[i] = e;
      sqSum += e * e;
    }
    const rmsError = Math.sqrt(sqSum / pts);

    // Spectre de la synthèse (à Fe = 1000 Hz, N = 2048 pour Δf fin)
    const specN = 2048;
    const tSpec = new Float64Array(specN);
    for (let i = 0; i < specN; i++) tSpec[i] = i / fe;
    const ySynthForSpec = synthesizeFromTable(rows, dcOffset, tSpec);
    const specSynth = fft(ySynthForSpec, fe);

    const maxActiveFreq = activeRows.reduce((m, r) => Math.max(m, r.freq), signal.f0);
    const fSpan = Math.min(Math.round(fe / 2), Math.max(150, Math.ceil(maxActiveFreq * 1.4)));

    return { tArr, yOrig, ySynth, yErr, tMax, rmsError, specSynth, fSpan };
  }, [signal, rows, dcOffset, fe, activeRows]);

  const liveFormulaText = useMemo(() => {
    const terms: string[] = [];
    if (Math.abs(dcOffset) > 1e-4) {
      terms.push(dcOffset.toFixed(2).replace('.', ','));
    }
    activeRows.forEach((r) => {
      terms.push(`${r.amp.toFixed(2).replace('.', ',')}·cos(2π·${r.freq.toFixed(0)}·t)`);
    });
    return terms.length > 0 ? `x(t) = ${terms.join(' + ')}` : 'x(t) = 0';
  }, [activeRows, dcOffset]);

  const liveInterpretation = useMemo(
    () =>
      interpret_synthesis({
        waveform: signal.waveform,
        f0: signal.f0,
        amplitude: signal.amplitude,
        activeRows,
        dcOffset,
        rmsError: synthData.rmsError,
      }),
    [signal.waveform, signal.f0, signal.amplitude, activeRows, dcOffset, synthData.rmsError]
  );

  return (
    <div className="space-y-4">
      {/* Grandeurs visibles en temps réel */}
      <div className="glass-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            Référence : <strong className="text-[#00f0ff]">{signal.waveform}</strong>
          </span>
          <span>
            f₀ = <strong className="text-white">{signal.f0} Hz</strong>
          </span>
          <span>
            A = <strong className="text-white">{signal.amplitude.toFixed(1)} V</strong>
          </span>
          <span>
            Lignes actives K = <strong className="text-[#ffd400]">{activeRows.length}</strong>
          </span>
          <span>
            A₀ = <strong className="text-[#ff8be8]">{dcOffset.toFixed(2)} V</strong>
          </span>
          <span className="inline-flex items-center gap-1.5">
            ε_RMS = <strong className="text-[#39ff88]">{synthData.rmsError.toFixed(4)} V</strong>
            <InfoPopover
              title="Erreur efficace ε(t)"
              text="Mesure l’écart quadratique moyen entre le signal original de la partie 1 et le signal synthétisé par le tableau de composition."
              tex="\\varepsilon_{\\text{RMS}} = \\sqrt{\\frac{1}{N}\\sum (x_{\\text{orig}} - x_{\\text{synth}})^2}"
              align="right"
            />
          </span>
        </div>
      </div>

      {/* Formule remplie en direct */}
      <div className="glass-panel rounded-xl px-4 py-2.5 border border-[#ffd400]/30">
        <div className="text-[11px] font-mono text-slate-400 mb-1">
          Expression synthétisée en direct :
        </div>
        <div className="font-mono text-xs sm:text-sm text-[#ffd400] break-words">{liveFormulaText}</div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Colonne Tableau de composition (comme VI LabVIEW) */}
        <aside className="lg:col-span-5 glass-panel rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-2">
              <h2 className="font-display text-sm font-semibold text-white">
                Tableau de composition (TP2 · Partie 2)
              </h2>
              <InfoPopover
                title="Synthèse par addition de cosinus"
                text="Reconstruit le signal à partir des couples (fᵢ ; Aᵢ) relevés sur le spectre d’amplitude : x(t) = A₀ + Σ Aᵢ·cos(2π·fᵢ·t)."
                tex="x(t) = A_0 + \\sum_{i=1}^{K} A_i \\cos(2\\pi f_i t)"
              />
            </div>
            <span className="text-xs font-mono text-[#ffd400]">K = {activeRows.length}</span>
          </div>

          {/* Choix du signal de référence à comparer */}
          <div className="space-y-2">
            <div className="grid grid-cols-4 gap-1.5">
              {(
                [
                  ['sine', 'Sinus'],
                  ['triangle', 'Triangle'],
                  ['square', 'Carré'],
                  ['sawtooth', 'Dent scie'],
                ] as Array<[WaveformType, string]>
              ).map(([wf, label]) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => {
                    onChangeSignal({ ...signal, waveform: wf });
                    setRows(buildInitialRows(wf, signal.f0, signal.amplitude));
                  }}
                  className={`px-2 py-1.5 text-xs rounded-md cursor-pointer ${
                    signal.waveform === wf
                      ? 'bg-[#ffd400] text-[#05070f] font-semibold'
                      : 'bg-[#080c1c] text-slate-300 border border-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-4 gap-1.5">
              {[10, 20, 40, 60].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    onChangeSignal({ ...signal, f0: val });
                    setRows(buildInitialRows(signal.waveform, val, signal.amplitude));
                  }}
                  className={`py-1 text-xs font-mono rounded border cursor-pointer ${
                    signal.f0 === val
                      ? 'bg-[#00f0ff]/20 border-[#00f0ff] text-[#00f0ff]'
                      : 'bg-[#080c1c] border-white/10 text-slate-300'
                  }`}
                >
                  {val} Hz
                </button>
              ))}
            </div>
          </div>

          {/* Actions : Importer depuis FFT / Composer pas à pas / + ligne */}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={importFromFft}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg bg-[#00f0ff]/15 text-[#00f0ff] border border-[#00f0ff]/40 hover:bg-[#00f0ff]/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Importer du relevé FFT
            </button>

            <button
              type="button"
              onClick={() => {
                if (stepAnimating) setStepAnimating(false);
                else startStepByStep();
              }}
              className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold rounded-lg bg-[#ffd400] text-[#05070f] hover:bg-[#ffe34d] cursor-pointer"
            >
              {stepAnimating ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {stepAnimating ? 'Pause' : 'Composer pas à pas'}
            </button>
          </div>

          {/* Case A0 (composante continue) */}
          <div className="flex items-center justify-between gap-3 bg-[#080c1c] border border-white/10 rounded-lg px-3 py-2">
            <span className="inline-flex items-center gap-1.5 text-xs font-mono text-slate-200">
              A₀ (composante continue)
              <InfoPopover
                title="Composante continue A₀"
                text="Valeur moyenne du signal ajoutée à la somme des cosinus. Décale verticalement la courbe temporelle."
                tex="A_0 = \\frac{|X[0]|}{N}"
              />
            </span>
            <input
              type="number"
              step={0.1}
              value={dcOffset}
              onChange={(e) => setDcOffset(Number(e.target.value) || 0)}
              className="w-24 bg-[#05070f] border border-white/15 rounded px-2 py-1 text-xs font-mono text-right text-[#ff8be8]"
            />
          </div>

          {/* Tableau éditable i | f_i (Hz) | A_i | actif */}
          <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#05070f]">
            <table className="w-full text-xs font-mono tabular-nums">
              <thead className="bg-[#0d142b] text-slate-300 text-[11px]">
                <tr>
                  <th className="py-1.5 px-2 text-left">i</th>
                  <th className="py-1.5 px-2 text-right">fᵢ (Hz)</th>
                  <th className="py-1.5 px-2 text-right">Aᵢ (V)</th>
                  <th className="py-1.5 px-2 text-center">Actif</th>
                  <th className="py-1.5 px-1" />
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {rows.map((row, idx) => (
                  <tr key={row.id} className={row.active ? '' : 'opacity-45'}>
                    <td className="py-1.5 px-2 text-slate-300">{idx + 1}</td>
                    <td className="py-1 px-1.5 text-right">
                      <input
                        type="number"
                        step={1}
                        min={0}
                        value={row.freq}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, freq: v } : r))
                          );
                        }}
                        className="w-20 bg-[#0b1022] border border-white/15 rounded px-1.5 py-1 text-right text-white"
                      />
                    </td>
                    <td className="py-1 px-1.5 text-right">
                      <input
                        type="number"
                        step={0.01}
                        min={0}
                        value={row.amp}
                        onChange={(e) => {
                          const v = Math.max(0, Number(e.target.value) || 0);
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, amp: v } : r))
                          );
                        }}
                        className="w-20 bg-[#0b1022] border border-white/15 rounded px-1.5 py-1 text-right text-[#ffd400]"
                      />
                    </td>
                    <td className="py-1 px-2 text-center">
                      <input
                        type="checkbox"
                        checked={row.active}
                        onChange={(e) => {
                          const chk = e.target.checked;
                          setRows((prev) =>
                            prev.map((r, i) => (i === idx ? { ...r, active: chk } : r))
                          );
                        }}
                        className="accent-[#ffd400] w-4 h-4 cursor-pointer"
                      />
                    </td>
                    <td className="py-1 px-1 text-center">
                      {rows.length > 6 && (
                        <button
                          type="button"
                          onClick={() => setRows((prev) => prev.filter((_, i) => i !== idx))}
                          className="text-slate-500 hover:text-[#ff3b3b] cursor-pointer"
                          title="Supprimer cette ligne"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={addRow}
              disabled={rows.length >= 12}
              className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 text-xs font-medium rounded-lg bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#ffd400]/50 disabled:opacity-40 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              + ligne ({rows.length}/12)
            </button>
            <button
              type="button"
              onClick={() => {
                setStepAnimating(false);
                setRows(buildInitialRows(signal.waveform, signal.f0, signal.amplitude));
                setDcOffset(0);
              }}
              className="px-3 py-1.5 text-xs rounded-lg bg-[#080c1c] border border-white/15 text-slate-300 hover:text-white cursor-pointer"
              title="Réinitialiser le tableau"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </aside>

        {/* Colonne Graphes : Original vs Synthétisé + Spectre synthèse + Erreur ε(t) */}
        <div className="lg:col-span-7 space-y-4">
          <OscilloscopeCanvas
            title="Signal original (gris) vs Signal synthétisé (jaune)"
            subtitle={`K = ${activeRows.length} terme(s) actif(s) · f₀ = ${signal.f0} Hz`}
            help={{
              title: 'Comparaison Original vs Synthèse',
              text: 'Superpose le signal de la partie 1 (gris) à la somme des cosinus du tableau (jaune). Sur un carré ou une dent de scie, des oscillations apparaissent aux fronts (effet de Gibbs).',
              tex: 'x(t) = A_0 + \\sum A_i \\cos(2\\pi f_i t)',
            }}
            series={[
              {
                id: 'orig',
                label: 'Original (Partie 1)',
                color: '#94a3b8',
                t: synthData.tArr,
                y: synthData.yOrig,
                lineWidth: 1.8,
                glow: false,
              },
              {
                id: 'synth',
                label: `Synthèse (K=${activeRows.length})`,
                color: '#ffd400',
                t: synthData.tArr,
                y: synthData.ySynth,
                lineWidth: 2.2,
              },
            ]}
            tMin={0}
            tMax={synthData.tMax}
            height={230}
          />

          <SpectrumCanvas
            title="Spectre de la synthèse |X_synth(f)|"
            subtitle={`Raies actives jusqu’à ${synthData.fSpan} Hz`}
            help={{
              title: 'Spectre du signal synthétisé',
              text: 'Montre uniquement les raies cochées dans le tableau de composition. Chaque ligne activée ou modifiée apparaît ici en temps réel.',
            }}
            mode="unilateral"
            freqs={synthData.specSynth.freqs}
            amps={synthData.specSynth.amps}
            primaryColor="#ffd400"
            fs={fe}
            fSpan={synthData.fSpan}
            height={195}
          />

          <OscilloscopeCanvas
            title="Erreur instantanée ε(t) = Original − Synthèse"
            subtitle={`Valeur efficace ε_RMS = ${synthData.rmsError.toFixed(4)} V`}
            help={{
              title: 'Signal d’erreur ε(t)',
              text: 'Différence point par point entre le signal original et le signal synthétisé. Elle s’annule pour un sinus avec 1 terme, mais reste élevée sur un carré/dent de scie sans phases exactes.',
              tex: '\\varepsilon(t) = x_{\\text{orig}}(t) - x_{\\text{synth}}(t)',
            }}
            series={[
              {
                id: 'err',
                label: 'ε(t)',
                color: '#00f0ff',
                t: synthData.tArr,
                y: synthData.yErr,
                lineWidth: 1.6,
              },
            ]}
            tMin={0}
            tMax={synthData.tMax}
            height={150}
          />
        </div>
      </div>

      <InterpretationPanel interpretation={liveInterpretation} />
    </div>
  );
};
