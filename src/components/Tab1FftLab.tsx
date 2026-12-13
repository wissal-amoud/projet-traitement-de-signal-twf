import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowRight, Download } from 'lucide-react';
import {
  SignalConfig,
  SynthesisRow,
  WaveformType,
  aliasFrequency,
  compileFormula,
  evaluateSignal,
  fft,
  generateSignal,
} from '../dsp/mathEngine';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { SpectrumCanvas, SpectrumMarker } from './SpectrumCanvas';
import { InfoPopover } from './InfoPopover';
import { interpret_signal } from '../dsp/interpretations';
import { InterpretationPanel } from './InterpretationPanel';

interface Tab1FftLabProps {
  signal: SignalConfig;
  onChangeSignal: (next: SignalConfig) => void;
  fe: number;
  onChangeFe: (next: number) => void;
  sampleCount: number;
  onChangeSampleCount: (n: number) => void;
  onSendToSynthesis: (rows: SynthesisRow[], waveform: WaveformType, f0: number, amplitude: number) => void;
}

export const Tab1FftLab: React.FC<Tab1FftLabProps> = ({
  signal,
  onChangeSignal,
  fe,
  onChangeFe,
  sampleCount,
  onChangeSampleCount,
  onSendToSynthesis,
}) => {
  const [fSpanHz, setFSpanHz] = useState(500);
  const [timeSpanMs, setTimeSpanMs] = useState(300);

  const compiled = useMemo(
    () => (signal.waveform === 'custom' ? compileFormula(signal.customFormula) : { fn: null, error: null }),
    [signal.waveform, signal.customFormula]
  );

  // Calcul temporel haute résolution (courbe continue) + échantillons à Fe + FFT sans fenêtre (« None »)
  const data = useMemo(() => {
    const tMax = timeSpanMs / 1000;
    const contRes = Math.min(2000, Math.max(400, Math.floor(tMax * 20000)));
    const tCont = new Float64Array(contRes);
    const yCont = new Float64Array(contRes);
    for (let i = 0; i < contRes; i++) {
      const t = (i / (contRes - 1)) * tMax;
      tCont[i] = t;
      yCont[i] = evaluateSignal(signal, t, compiled.fn);
    }

    const ts = 1 / fe;
    const stemCount = Math.min(200, Math.floor(tMax * fe) + 1);
    const tStems = new Float64Array(stemCount);
    const yStems = new Float64Array(stemCount);
    for (let n = 0; n < stemCount; n++) {
      const t = n * ts;
      tStems[n] = t;
      yStems[n] = evaluateSignal(signal, t, compiled.fn);
    }

    const { y: samples } = generateSignal(signal, fe, sampleCount, compiled.fn);
    const spec = fft(samples, fe);

    return { tCont, yCont, tStems, yStems, spec, samples };
  }, [signal, fe, sampleCount, timeSpanMs, compiled.fn]);

  // Tableau Relevé : i | f_i | A_i mesurée | A_i théorique | écart %
  const comparisonRows = useMemo(() => {
    const rows: Array<{
      rank: number;
      freq: number;
      measured: number;
      theory: number | null;
      errorPct: number | null;
    }> = [];

    const maxRanks = signal.waveform === 'sine' ? 1 : 8;
    const { amps, df } = data.spec;

    for (let idx = 1; idx <= maxRanks; idx++) {
      const rank =
        signal.waveform === 'triangle' || signal.waveform === 'square' ? 2 * idx - 1 : idx;
      const targetFreq = rank * signal.f0;
      if (targetFreq > fe / 2) break;

      const binCenter = Math.round(targetFreq / df);
      let bestAmp = 0;
      for (let b = Math.max(0, binCenter - 3); b <= Math.min(amps.length - 1, binCenter + 3); b++) {
        if (amps[b] > bestAmp) bestAmp = amps[b];
      }

      let theory: number | null = null;
      if (signal.waveform === 'sine') theory = signal.amplitude;
      else if (signal.waveform === 'triangle')
        theory = (8 * signal.amplitude) / (Math.PI * Math.PI * rank * rank);
      else if (signal.waveform === 'square') theory = (4 * signal.amplitude) / (Math.PI * rank);
      else if (signal.waveform === 'sawtooth') theory = (2 * signal.amplitude) / (Math.PI * rank);

      const errorPct = theory && theory > 1e-6 ? ((bestAmp - theory) / theory) * 100 : null;
      rows.push({ rank, freq: targetFreq, measured: bestAmp, theory, errorPct });
    }
    return rows;
  }, [data.spec, signal.waveform, signal.f0, signal.amplitude, fe]);

  // Alerte Nyquist si une harmonique dépasse Fe/2 (ex : carré f0=60 Hz à Fe=1000 Hz -> H9=540 Hz -> 460 Hz)
  const aliasedHarmonicWarning = useMemo(() => {
    const nyq = fe / 2;
    const ranks =
      signal.waveform === 'triangle' || signal.waveform === 'square'
        ? [1, 3, 5, 7, 9, 11, 13]
        : signal.waveform === 'sawtooth'
        ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]
        : [1];
    for (const r of ranks) {
      const fHarm = r * signal.f0;
      if (fHarm > nyq) {
        const { fa, k } = aliasFrequency(fHarm, fe);
        return { rank: r, fHarm, nyq, fa, k };
      }
    }
    return null;
  }, [signal.waveform, signal.f0, fe]);

  const markers: SpectrumMarker[] = useMemo(
    () =>
      comparisonRows.map((r) => ({
        freq: r.freq,
        amp: r.measured,
        label: `(${r.freq} Hz ; ${r.measured.toFixed(2)})`,
        color: '#ffd400',
      })),
    [comparisonRows]
  );

  const liveInterpretation = useMemo(
    () =>
      interpret_signal({
        signal,
        fe,
        N: sampleCount,
        fftSize: data.spec.fftSize,
        rows: comparisonRows,
      }),
    [signal, fe, sampleCount, data.spec.fftSize, comparisonRows]
  );

  const handleSendToSynthesis = () => {
    const rows: SynthesisRow[] = comparisonRows.slice(0, 12).map((r, idx) => ({
      id: idx + 1,
      freq: Number(r.freq.toFixed(2)),
      amp: Number(r.measured.toFixed(3)),
      active: true,
    }));
    onSendToSynthesis(rows, signal.waveform, signal.f0, signal.amplitude);
  };

  const exportCsv = () => {
    const lines = ['Frequence_Hz,Amplitude_Lineaire'];
    const { freqs, amps } = data.spec;
    for (let i = 0; i < freqs.length; i++) {
      if (freqs[i] > Math.min(fSpanHz, fe / 2)) break;
      lines.push(`${freqs[i].toFixed(4)},${amps[i].toFixed(6)}`);
    }
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tp2_fft_${signal.waveform}_${signal.f0}Hz.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const Tsec = sampleCount / Math.max(1, fe);
  const dfExact = fe / Math.max(1, sampleCount);
  const nyquist = fe / 2;

  return (
    <div className="space-y-4">
      {/* Règle N°2 : toutes les grandeurs visibles en temps réel */}
      <div className="glass-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            f₀ = <strong className="text-[#00f0ff]">{signal.f0} Hz</strong>
          </span>
          <span>
            A = <strong className="text-[#ffd400]">{signal.amplitude.toFixed(2)} V</strong>
          </span>
          <span>
            Fe = <strong className="text-white">{fe} Hz</strong>
          </span>
          <span>
            N = <strong className="text-white">{sampleCount}</strong>
          </span>
          <span>
            T = N/Fe = <strong className="text-[#39ff88]">{Tsec.toFixed(2)} s</strong>
          </span>
          <span>
            Δf = Fe/N = <strong className="text-[#ff8be8]">{dfExact.toFixed(3)} Hz</strong>
          </span>
          <span>
            Nyquist = Fe/2 = <strong className="text-[#ffd400]">{nyquist.toFixed(0)} Hz</strong>
          </span>
        </div>
        <span className="text-[11px] text-slate-400">Fenêtre FFT : Aucune (TP2 Partie 1)</span>
      </div>

      {/* Alerte visible si une harmonique dépasse Fe/2 */}
      {aliasedHarmonicWarning && (
        <div className="rounded-xl px-4 py-3 bg-[#ff3b3b]/15 border border-[#ff3b3b]/55 flex items-center gap-3 text-xs text-red-100">
          <AlertTriangle className="w-5 h-5 text-[#ff3b3b] shrink-0" />
          <div>
            <strong className="text-[#ff3b3b]">Dépassement de Nyquist (Fe/2 = {aliasedHarmonicWarning.nyq} Hz) : </strong>
            l’harmonique {aliasedHarmonicWarning.rank} située à{' '}
            <span className="font-mono font-bold">{aliasedHarmonicWarning.fHarm} Hz</span> dépasse Fe/2 et se
            replie sur{' '}
            <span className="font-mono font-bold text-[#ffd400]">
              fa = |{aliasedHarmonicWarning.fHarm} − {aliasedHarmonicWarning.k}×{fe}| = {aliasedHarmonicWarning.fa} Hz
            </span>
            .
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Contrôles TP2 Partie 1 */}
        <aside className="lg:col-span-4 glass-panel rounded-xl p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-3">
            <h2 className="font-display text-sm font-semibold text-white">TP2 · Partie 1 : FFT</h2>
            <button
              type="button"
              onClick={exportCsv}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs rounded-md bg-[#ff2bd6]/15 text-[#ff8be8] border border-[#ff2bd6]/35 hover:bg-[#ff2bd6]/25 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Exporter CSV
            </button>
          </div>

          {/* Type de signal */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-xs text-slate-300">
              <span>Type de signal</span>
              <InfoPopover
                title="Forme d’onde (TP2 Partie 1)"
                text="Chaque forme périodique possède une décomposition spectrale propre : le sinus a 1 raie ; triangle et carré ont des harmoniques impaires ; la dent de scie a toutes les harmoniques."
                tex="A_{\\text{tri}}=\\frac{8A}{\\pi^2 i^2},\\; A_{\\text{car}}=\\frac{4A}{\\pi i},\\; A_{\\text{scie}}=\\frac{2A}{\\pi i}"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['sine', 'Sinus'],
                  ['triangle', 'Triangle'],
                  ['square', 'Carré'],
                  ['sawtooth', 'Dent de scie'],
                  ['custom', 'Formule'],
                ] as Array<[WaveformType, string]>
              ).map(([wf, label]) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => onChangeSignal({ ...signal, waveform: wf })}
                  className={`px-2 py-1.5 text-xs rounded-md transition-all cursor-pointer ${
                    signal.waveform === wf
                      ? 'bg-[#00f0ff] text-[#05070f] font-semibold'
                      : 'bg-[#080c1c] text-slate-300 border border-white/10 hover:border-[#00f0ff]/40'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {signal.waveform === 'custom' && (
            <div className="space-y-1">
              <label className="block text-xs text-slate-300">Formule personnalisée x(t)</label>
              <input
                type="text"
                value={signal.customFormula}
                onChange={(e) => onChangeSignal({ ...signal, customFormula: e.target.value })}
                className="w-full bg-[#05070f] border border-[#00f0ff]/30 rounded-lg px-3 py-2 text-xs font-mono text-white focus:outline-none focus:border-[#00f0ff]"
              />
              {compiled.error && <p className="text-[11px] text-[#ff3b3b]">{compiled.error}</p>}
            </div>
          )}

          {/* f0 : boutons rapides 10 / 20 / 40 / 60 + curseur */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                Fréquence fondamentale f₀
                <InfoPopover
                  title="Fréquence fondamentale f₀"
                  text="Détermine l’espacement des harmoniques (f_i = i·f₀). Augmenter f₀ décale le spectre vers la droite sans modifier l’amplitude théorique des raies."
                  tex="f_i = i \\cdot f_0"
                />
              </span>
              <span className="font-mono tabular-nums text-[#00f0ff] font-semibold">{signal.f0} Hz</span>
            </div>
            <div className="grid grid-cols-4 gap-1.5">
              {[10, 20, 40, 60].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => {
                    onChangeSignal({ ...signal, f0: val });
                    setTimeSpanMs(Math.min(400, Math.round((4 / val) * 1000)));
                  }}
                  className={`py-1 text-xs font-mono rounded border cursor-pointer ${
                    signal.f0 === val
                      ? 'bg-[#00f0ff]/20 border-[#00f0ff] text-[#00f0ff] font-bold'
                      : 'bg-[#080c1c] border-white/10 text-slate-300'
                  }`}
                >
                  {val} Hz
                </button>
              ))}
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={5}
              max={200}
              step={5}
              value={Math.min(200, signal.f0)}
              onChange={(e) => onChangeSignal({ ...signal, f0: Number(e.target.value) })}
            />
          </div>

          {/* Amplitude A */}
          <div className="space-y-1.5 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                Amplitude A
                <InfoPopover
                  title="Amplitude A du signal"
                  text="Multiplie directement l’amplitude de la fondamentale et de toutes les harmoniques proportionnellement à A."
                  tex="A_i \\propto A"
                />
              </span>
              <span className="font-mono tabular-nums text-[#ffd400] font-semibold">
                {signal.amplitude.toFixed(1)} V
              </span>
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={0.5}
              max={5}
              step={0.5}
              value={signal.amplitude}
              onChange={(e) => onChangeSignal({ ...signal, amplitude: Number(e.target.value) })}
            />
          </div>

          {/* Fe et N */}
          <div className="grid grid-cols-2 gap-3 border-t border-white/10 pt-3">
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-300 mb-1">
                <span>Fe (Hz)</span>
                <InfoPopover
                  title="Fréquence d’échantillonnage Fe"
                  text="Fixe la bande spectrale observable [0 ; Fe/2]. Dans le TP2, Fe = 1000 Hz donc Nyquist = 500 Hz."
                  tex="f_{\\text{Nyquist}} = \\frac{F_e}{2}"
                />
              </div>
              <input
                type="number"
                min={100}
                max={50000}
                step={100}
                value={fe}
                onChange={(e) => onChangeFe(Math.max(100, Number(e.target.value) || 1000))}
                className="w-full bg-[#05070f] border border-white/15 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-white"
              />
            </div>
            <div>
              <div className="flex items-center gap-1.5 text-[11px] text-slate-300 mb-1">
                <span>Échantillons N</span>
                <InfoPopover
                  title="Nombre d’échantillons N"
                  text="Détermine la durée d’observation T = N/Fe et la résolution fréquentielle Δf = Fe/N. Dans le TP2, N = 10000 donne Δf = 0,1 Hz."
                  tex="\\Delta f = \\frac{F_e}{N}, \\quad T = \\frac{N}{F_e}"
                  align="right"
                />
              </div>
              <input
                type="number"
                min={128}
                max={65536}
                step={256}
                value={sampleCount}
                onChange={(e) =>
                  onChangeSampleCount(Math.min(65536, Math.max(128, Number(e.target.value) || 10000)))
                }
                className="w-full bg-[#05070f] border border-white/15 rounded px-2.5 py-1.5 text-xs font-mono tabular-nums text-white"
              />
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onChangeFe(1000);
              onChangeSampleCount(10000);
              onChangeSignal({ ...signal, amplitude: 1, f0: 10 });
              setFSpanHz(500);
              setTimeSpanMs(300);
            }}
            className="w-full py-1.5 text-[11px] font-mono rounded bg-[#080c1c] border border-[#00f0ff]/30 text-[#00f0ff] hover:bg-[#00f0ff]/10 cursor-pointer"
          >
            Valeurs TP2 par défaut (Fe=1 kHz · N=10000 · A=1)
          </button>

          <div>
            <div className="flex justify-between text-[11px] mb-1">
              <span className="text-slate-400">Zoom fréquentiel affiché</span>
              <span className="font-mono text-white">0 – {Math.min(fSpanHz, Math.round(fe / 2))} Hz</span>
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={50}
              max={Math.max(500, Math.round(fe / 2))}
              step={25}
              value={Math.min(fSpanHz, Math.round(fe / 2))}
              onChange={(e) => setFSpanHz(Number(e.target.value))}
            />
          </div>

          {/* Tableau Relevé FFT vs Théorie */}
          <div className="border-t border-white/10 pt-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <h3 className="text-xs font-semibold text-white">Relevé (fᵢ ; Aᵢ) vs Théorie</h3>
                <InfoPopover
                  title="Tableau de relevé FFT"
                  text="Compare chaque raie mesurée sur le spectre linéaire unilatéral avec sa valeur théorique de série de Fourier."
                  tex="A_i = \\frac{2|X[i]|}{N}"
                />
              </div>
              <span className="text-[10px] font-mono text-slate-400">{comparisonRows.length} raie(s)</span>
            </div>

            <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#05070f]">
              <table className="w-full text-[11px] font-mono tabular-nums">
                <thead className="bg-[#0d142b] text-slate-300">
                  <tr>
                    <th className="py-1.5 px-2 text-left">i</th>
                    <th className="py-1.5 px-2 text-right">fᵢ (Hz)</th>
                    <th className="py-1.5 px-2 text-right text-[#00f0ff]">Aᵢ mes.</th>
                    <th className="py-1.5 px-2 text-right text-[#ffd400]">Aᵢ théo.</th>
                    <th className="py-1.5 px-2 text-right">Écart</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {comparisonRows.map((r) => (
                    <tr key={r.rank}>
                      <td className="py-1.5 px-2 text-slate-300">{r.rank}</td>
                      <td className="py-1.5 px-2 text-right text-white">{r.freq.toFixed(0)}</td>
                      <td className="py-1.5 px-2 text-right text-[#00f0ff]">{r.measured.toFixed(3)}</td>
                      <td className="py-1.5 px-2 text-right text-[#ffd400]">
                        {r.theory !== null ? r.theory.toFixed(3) : '—'}
                      </td>
                      <td className="py-1.5 px-2 text-right text-[#39ff88]">
                        {r.errorPct !== null ? `${r.errorPct >= 0 ? '+' : ''}${r.errorPct.toFixed(1)}%` : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <button
              type="button"
              onClick={handleSendToSynthesis}
              className="w-full inline-flex items-center justify-center gap-2 py-2 px-3 rounded-lg text-xs font-semibold bg-[#ffd400] text-[#05070f] hover:bg-[#ffe14d] transition-colors cursor-pointer"
            >
              <span>Envoyer ce relevé vers la Synthèse</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
        </aside>

        {/* Graphes x(t) et |X(f)| */}
        <div className="lg:col-span-8 space-y-4">
          <OscilloscopeCanvas
            title="Domaine temporel : signal x(t)"
            subtitle={`T = ${Tsec.toFixed(2)} s · f₀ = ${signal.f0} Hz · A = ${signal.amplitude.toFixed(1)} V`}
            help={{
              title: 'Signal temporel x(t)',
              text: 'Représentation du signal dans le temps (courbe continue de référence et échantillons prélevés toutes les Te = 1/Fe secondes).',
              tex: 'T_0 = \\frac{1}{f_0}, \\quad T_e = \\frac{1}{F_e}',
            }}
            series={[
              {
                id: 'quasi-cont',
                label: 'Signal x(t)',
                color: '#00f0ff',
                t: data.tCont,
                y: data.yCont,
                lineWidth: 1.9,
              },
            ]}
            samples={{
              label: `Échantillons (Fe=${fe} Hz)`,
              color: '#ffd400',
              t: data.tStems,
              y: data.yStems,
              showStems: false,
            }}
            tMin={0}
            tMax={timeSpanMs / 1000}
            height={235}
          />

          <SpectrumCanvas
            title="Spectre d’amplitude unilatéral linéaire |X(f)|"
            subtitle={`0 à ${Math.min(fSpanHz, Math.round(nyquist))} Hz · Δf = ${dfExact.toFixed(3)} Hz`}
            help={{
              title: 'Spectre d’amplitude unilatéral (FFT sans fenêtre)',
              text: 'Affiche l’amplitude réelle de chaque composante fréquentielle entre 0 et Fe/2. Les étiquettes jaunes indiquent les couples relevés (fᵢ ; Aᵢ).',
              tex: 'A_i = \\frac{2|X[i]|}{N},\\; A_0 = \\frac{|X[0]|}{N},\\; \\Delta f = \\frac{F_e}{N}',
            }}
            mode="unilateral"
            freqs={data.spec.freqs}
            amps={data.spec.amps}
            primaryColor="#00f0ff"
            markers={markers}
            fs={fe}
            fSpan={Math.min(fSpanHz, Math.round(nyquist))}
            height={280}
          />
        </div>
      </div>

      <InterpretationPanel interpretation={liveInterpretation} />
    </div>
  );
};
