import React, { useEffect, useMemo, useState } from 'react';
import {
  Play,
  Pause,
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  BookOpen,
} from 'lucide-react';
import {
  SignalConfig,
  WaveformType,
  aliasFrequency,
  analyzeSampling,
  antiAliasFilter,
  compileFormula,
  evaluateSignal,
  fft,
} from '../dsp/mathEngine';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { SpectrumCanvas } from './SpectrumCanvas';
import { InfoPopover } from './InfoPopover';
import { interpret_sampling } from '../dsp/interpretations';
import { InterpretationPanel } from './InterpretationPanel';

interface Tab4SamplingLabProps {
  signal: SignalConfig;
  onChangeSignal: (next: SignalConfig) => void;
  fe: number;
  onChangeFe: (next: number) => void;
}

type ScenarioId = 'normal' | 'resample' | 'respect' | 'limit' | 'aliasing';

const TP1_MULTITONE_FORMULA = '1*cos(2*pi*1000*t)+2*cos(2*pi*2000*t)+5*cos(2*pi*8000*t)';
const TP1_MULTITONE_TONES = [
  { freq: 1000, amp: 1, phaseDeg: 0 },
  { freq: 2000, amp: 2, phaseDeg: 0 },
  { freq: 8000, amp: 5, phaseDeg: 0 },
];

export const Tab4SamplingLab: React.FC<Tab4SamplingLabProps> = ({
  signal,
  onChangeSignal,
  fe,
  onChangeFe,
}) => {
  const [scenario, setScenario] = useState<ScenarioId>('respect');
  const [antiAliasing, setAntiAliasing] = useState(false);
  const [isSweepingFe, setIsSweepingFe] = useState(false);
  const [showSolution, setShowSolution] = useState(false);
  const [showTp1Questions, setShowTp1Questions] = useState(true);

  const compiled = useMemo(
    () => (signal.waveform === 'custom' ? compileFormula(signal.customFormula) : { fn: null, error: null }),
    [signal.waveform, signal.customFormula]
  );

  const samplingInfo = useMemo(
    () => analyzeSampling(signal, fe, antiAliasing, compiled.fn),
    [signal, fe, antiAliasing, compiled.fn]
  );

  const liveInterpretation = useMemo(
    () =>
      interpret_sampling({
        signal,
        fe,
        antiAliasing,
        analysis: samplingInfo,
        scenarioId: scenario,
      }),
    [signal, fe, antiAliasing, samplingInfo, scenario]
  );

  // Animation ▶ « Balayage de Fe » de 20 kHz à 1 kHz (pas de 1 kHz)
  useEffect(() => {
    if (!isSweepingFe) return;
    const timer = window.setInterval(() => {
      onChangeFe(fe <= 1000 ? 20000 : Math.max(1000, fe - 1000));
    }, 650);
    return () => window.clearInterval(timer);
  }, [isSweepingFe, fe, onChangeFe]);

  const applyScenario = (id: ScenarioId) => {
    setIsSweepingFe(false);
    setScenario(id);
    if (id === 'normal') {
      setAntiAliasing(false);
      onChangeSignal({
        waveform: 'sine',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: '1*cos(2*pi*1000*t)',
        tones: [{ freq: 1000, amp: 1, phaseDeg: 0 }],
      });
      onChangeFe(20000);
    } else if (id === 'resample') {
      setAntiAliasing(false);
      onChangeSignal({
        waveform: 'custom',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: TP1_MULTITONE_FORMULA,
        tones: TP1_MULTITONE_TONES,
      });
      onChangeFe(8000);
    } else if (id === 'respect') {
      setAntiAliasing(false);
      onChangeSignal({
        waveform: 'custom',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: TP1_MULTITONE_FORMULA,
        tones: TP1_MULTITONE_TONES,
      });
      onChangeFe(20000);
    } else if (id === 'limit') {
      setAntiAliasing(false);
      onChangeSignal({
        waveform: 'custom',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: TP1_MULTITONE_FORMULA,
        tones: TP1_MULTITONE_TONES,
      });
      onChangeFe(16000);
    } else if (id === 'aliasing') {
      setAntiAliasing(false);
      onChangeSignal({
        waveform: 'custom',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: TP1_MULTITONE_FORMULA,
        tones: TP1_MULTITONE_TONES,
      });
      onChangeFe(12000);
    }
  };

  // Calcul (a) temps : signal continu gris + échantillons stems (sans reconstruction sinc)
  // (b) spectre original X(f) sans fenêtre, (c) spectre après échantillonnage Xe(f)
  const sim = useMemo(() => {
    const tMax = signal.f0 < 200 ? 0.05 : 0.004;
    const ptsCont = 700;
    const tCont = new Float64Array(ptsCont);
    const yCont = new Float64Array(ptsCont);

    for (let i = 0; i < ptsCont; i++) {
      const t = (i / (ptsCont - 1)) * tMax;
      tCont[i] = t;
      yCont[i] = evaluateSignal(signal, t, compiled.fn);
    }

    const highFe = Math.max(80000, fe * 8);
    const highN = 2048;
    const highBuf = new Float64Array(highN);
    for (let i = 0; i < highN; i++) {
      highBuf[i] = evaluateSignal(signal, i / highFe, compiled.fn);
    }
    const conditionedHigh = antiAliasing
      ? antiAliasFilter(highBuf, highFe, Math.max(50, fe * 0.48))
      : highBuf;

    const ts = 1 / fe;
    const stemCount = Math.min(180, Math.floor(tMax * fe) + 1);
    const tStems = new Float64Array(stemCount);
    const yStems = new Float64Array(stemCount);
    for (let n = 0; n < stemCount; n++) {
      const t = n * ts;
      tStems[n] = t;
      if (antiAliasing) {
        const hiIdx = Math.min(highN - 1, Math.round(t * highFe));
        yStems[n] = conditionedHigh[hiIdx];
      } else {
        yStems[n] = evaluateSignal(signal, t, compiled.fn);
      }
    }

    // (b) Spectre du signal d'origine X(f) avant échantillonnage (FFT sans fenêtre)
    const origFe = Math.max(60000, samplingInfo.fMax * 6);
    const origN = 4096;
    const origBuf = new Float64Array(origN);
    for (let i = 0; i < origN; i++) {
      origBuf[i] = evaluateSignal(signal, i / origFe, compiled.fn);
    }
    const specOrig = fft(origBuf, origFe, 4096);

    return { tCont, yCont, tStems, yStems, tMax, specOrig, origFe };
  }, [signal, fe, antiAliasing, compiled.fn, samplingInfo.fMax]);

  const fSpanBilateral = Math.max(fe * 2.6, samplingInfo.fMax * 1.4, 2000);
  const samplesPerPeriodFmax = fe / Math.max(1, samplingInfo.fMax);

  return (
    <div className="space-y-4">
      {/* Indicateur d'état Shannon + Grandeurs visibles en direct */}
      <div
        className={`rounded-xl p-4 border transition-all duration-300 flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          samplingInfo.status === 'shannon_ok'
            ? 'bg-[#39ff88]/10 border-[#39ff88]/45'
            : samplingInfo.status === 'shannon_limit'
            ? 'bg-[#ffd400]/10 border-[#ffd400]/45'
            : 'bg-[#ff3b3b]/12 border-[#ff3b3b]/55'
        }`}
      >
        <div className="flex items-start sm:items-center gap-3">
          {samplingInfo.status === 'shannon_ok' && (
            <CheckCircle2 className="w-7 h-7 text-[#39ff88] shrink-0" />
          )}
          {samplingInfo.status === 'shannon_limit' && (
            <AlertTriangle className="w-7 h-7 text-[#ffd400] shrink-0" />
          )}
          {samplingInfo.status === 'aliasing' && (
            <XCircle className="w-7 h-7 text-[#ff3b3b] shrink-0" />
          )}
          <div>
            <div
              className={`font-display text-sm sm:text-base font-bold tracking-wide flex items-center gap-2 ${
                samplingInfo.status === 'shannon_ok'
                  ? 'text-[#39ff88]'
                  : samplingInfo.status === 'shannon_limit'
                  ? 'text-[#ffd400]'
                  : 'text-[#ff3b3b]'
              }`}
            >
              <span>{samplingInfo.statusLabel}</span>
              <InfoPopover
                title="Critère de Shannon–Nyquist"
                text="Pour échantillonner sans perte ni repliement spectral, la fréquence d’échantillonnage Fe doit être strictement supérieure au double de la fréquence maximale fmax du signal."
                tex="F_e > 2 f_{\\max}, \\quad f_{\\text{Nyquist}} = \\frac{F_e}{2}"
              />
            </div>
            <p className="text-xs text-slate-200 mt-0.5">{samplingInfo.explanation}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3 font-mono tabular-nums text-xs shrink-0">
          <div className="bg-[#05070f]/80 border border-white/10 rounded-lg px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Fe</div>
            <div className="font-bold text-white">{fe} Hz</div>
          </div>
          <div className="bg-[#05070f]/80 border border-white/10 rounded-lg px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">fmax / 2·fmax</div>
            <div className="font-bold text-[#00f0ff]">
              {Math.round(samplingInfo.fMax)} / {Math.round(samplingInfo.nyquistRate)} Hz
            </div>
          </div>
          <div className="bg-[#05070f]/80 border border-white/10 rounded-lg px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Nyquist Fe/2</div>
            <div className="font-bold text-[#ffd400]">{Math.round(samplingInfo.nyquistLimit)} Hz</div>
          </div>
          <div className="bg-[#05070f]/80 border border-white/10 rounded-lg px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Marge Fe/(2fmax)</div>
            <div className="font-bold text-white">{samplingInfo.marginRatio.toFixed(2)}×</div>
          </div>
          <div className="bg-[#05070f]/80 border border-white/10 rounded-lg px-2.5 py-1.5">
            <div className="text-[10px] text-slate-400">Éch. / période</div>
            <div className="font-bold text-[#39ff88]">{samplesPerPeriodFmax.toFixed(2)}</div>
          </div>
        </div>
      </div>

      {/* Les 5 cas demandés par le professeur + bouton Solution */}
      <div className="glass-panel rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="inline-flex items-center gap-2 font-display text-xs font-semibold text-white uppercase tracking-wider">
            Les 5 cas d’étude du cours
            <InfoPopover
              title="Cas du professeur (TP1)"
              text="Permet de charger instantanément chaque cas demandé : spectre normal, rééchantillonnage avec anti-repliement, respect de Shannon, limite de Shannon et non-respect."
            />
          </span>

          <button
            type="button"
            onClick={() => setShowSolution((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg text-xs font-semibold bg-[#39ff88] text-[#05070f] hover:bg-[#6dffaa] transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Solution anti-aliasing
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 lg:grid-cols-5 gap-2">
          {(
            [
              ['normal', '1) Spectre normal'],
              ['resample', '2) Rééchantillonnage'],
              ['respect', '3) Respect Shannon'],
              ['limit', '4) Limite Shannon'],
              ['aliasing', '5) Non-respect'],
            ] as Array<[ScenarioId, string]>
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => applyScenario(id)}
              className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition-all cursor-pointer ${
                scenario === id
                  ? 'bg-[#ff2bd6]/20 border-[#ff2bd6] text-white'
                  : 'bg-[#080c1c] border-white/10 text-slate-300 hover:border-[#00f0ff]/40'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {showSolution && (
          <div className="rounded-lg bg-[#05070f]/90 border border-[#39ff88]/45 p-3.5 grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="space-y-2">
              <div className="font-semibold text-[#39ff88]">
                Solution 1 — Augmenter Fe (&gt; 2·fmax)
              </div>
              <p className="text-slate-300">
                Écarter les répliques k·Fe en choisissant Fe &gt; {Math.round(samplingInfo.nyquistRate)} Hz.
              </p>
              <button
                type="button"
                onClick={() => {
                  const recFe = Math.max(20000, Math.ceil((samplingInfo.nyquistRate * 1.25) / 1000) * 1000);
                  onChangeFe(recFe);
                }}
                className="px-3 py-1.5 rounded bg-[#39ff88]/20 border border-[#39ff88]/50 text-[#39ff88] font-medium cursor-pointer"
              >
                Appliquer Fe = {Math.max(20000, Math.ceil((samplingInfo.nyquistRate * 1.25) / 1000) * 1000)} Hz
              </button>
            </div>
            <div className="space-y-2">
              <div className="font-semibold text-[#00f0ff]">
                Solution 2 — Filtre passe-bas anti-repliement avant échantillonnage
              </div>
              <p className="text-slate-300">
                Couper les fréquences supérieures à Fe/2 = {Math.round(fe / 2)} Hz avant l’échantillonneur.
              </p>
              <button
                type="button"
                onClick={() => setAntiAliasing(true)}
                className="px-3 py-1.5 rounded bg-[#00f0ff]/20 border border-[#00f0ff]/50 text-[#00f0ff] font-medium cursor-pointer"
              >
                Activer filtre anti-repliement (ON)
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Colonne contrôles */}
        <aside className="lg:col-span-4 space-y-4 glass-panel rounded-xl p-4">
          {/* Signal d'entrée */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-white">Signal d’entrée x(t)</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['custom', 'Formule'],
                  ['sine', 'Sinus'],
                  ['triangle', 'Triangle'],
                  ['square', 'Carré'],
                  ['sawtooth', 'Dent scie'],
                ] as Array<[WaveformType, string]>
              ).map(([wf, label]) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => onChangeSignal({ ...signal, waveform: wf })}
                  className={`px-2 py-1.5 text-xs rounded-md cursor-pointer ${
                    signal.waveform === wf
                      ? 'bg-[#00f0ff] text-[#05070f] font-semibold'
                      : 'bg-[#080c1c] text-slate-300 border border-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            {signal.waveform === 'custom' ? (
              <div className="space-y-1">
                <input
                  type="text"
                  value={signal.customFormula}
                  onChange={(e) => onChangeSignal({ ...signal, customFormula: e.target.value })}
                  className="w-full bg-[#05070f] border border-[#00f0ff]/35 rounded-lg px-2.5 py-1.5 text-xs font-mono text-white"
                />
                {compiled.error && <p className="text-[11px] text-[#ff3b3b]">{compiled.error}</p>}
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="flex justify-between text-xs">
                  <span className="text-slate-300">Fréquence f₀</span>
                  <span className="font-mono text-[#00f0ff]">{signal.f0} Hz</span>
                </div>
                <input
                  type="range"
                  className="neon-slider w-full"
                  min={100}
                  max={8000}
                  step={100}
                  value={signal.f0}
                  onChange={(e) => onChangeSignal({ ...signal, f0: Number(e.target.value) })}
                />
              </div>
            )}
          </div>

          {/* Fe de 20 kHz à 1 kHz par pas de 1 kHz */}
          <div className="space-y-2.5 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#00f0ff]">
                Fréquence d’échantillonnage Fe
                <InfoPopover
                  title="Fréquence d’échantillonnage Fe"
                  text="Règle l’espacement entre les répliques k·Fe. En diminuant Fe de 20 kHz à 1 kHz par pas de 1 kHz, les répliques se rapprochent puis envahissent [0 ; Fe/2]."
                  tex="X_e(f) = F_e \\sum_{k=-\\infty}^{+\\infty} X(f - k F_e)"
                />
              </span>
              <span className="font-mono text-sm font-bold text-white">{fe} Hz</span>
            </div>

            <input
              type="range"
              className="neon-slider w-full"
              min={1000}
              max={20000}
              step={1000}
              value={Math.min(20000, Math.max(1000, fe))}
              onChange={(e) => onChangeFe(Number(e.target.value))}
            />

            {/* Paliers exacts du TP1 : 20, 16, 12, 8, 6, 3, 2, 1 kHz */}
            <div className="grid grid-cols-4 gap-1.5">
              {[20000, 16000, 12000, 8000, 6000, 3000, 2000, 1000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => onChangeFe(val)}
                  className={`py-1 text-[11px] font-mono rounded border cursor-pointer ${
                    fe === val
                      ? 'bg-[#00f0ff] text-[#05070f] font-bold border-[#00f0ff]'
                      : 'bg-[#080c1c] border-white/10 text-slate-300 hover:border-[#00f0ff]/40'
                  }`}
                >
                  {val / 1000}k
                </button>
              ))}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setIsSweepingFe(false);
                  onChangeSignal({
                    waveform: 'sine',
                    amplitude: 1,
                    f0: 1000,
                    dcOffset: 0,
                    phaseDeg: 0,
                    customFormula: '1*cos(2*pi*1000*t)',
                    tones: [],
                  });
                  onChangeFe(2000);
                }}
                className="py-1.5 px-2 text-[11px] font-mono rounded bg-[#080c1c] border border-[#ffd400]/35 text-[#ffd400] cursor-pointer"
              >
                Sinus 1k @ Fe=2k (limite)
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsSweepingFe(false);
                  onChangeSignal({
                    waveform: 'sine',
                    amplitude: 1,
                    f0: 1000,
                    dcOffset: 0,
                    phaseDeg: 0,
                    customFormula: '1*cos(2*pi*1000*t)',
                    tones: [],
                  });
                  onChangeFe(1000);
                }}
                className="py-1.5 px-2 text-[11px] font-mono rounded bg-[#080c1c] border border-[#ff3b3b]/40 text-[#ff8a8a] cursor-pointer"
              >
                Sinus 1k @ Fe=1k (const.)
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsSweepingFe((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg bg-[#ff2bd6] text-white hover:bg-[#ff54e0] cursor-pointer"
            >
              {isSweepingFe ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isSweepingFe ? 'Pause balayage Fe' : 'Balayage de Fe (20 → 1 kHz)'}
            </button>

            <label className="flex items-center justify-between pt-1 text-xs text-slate-200 cursor-pointer">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#39ff88]" />
                Filtre anti-repliement (ON / OFF)
              </span>
              <input
                type="checkbox"
                checked={antiAliasing}
                onChange={(e) => setAntiAliasing(e.target.checked)}
                className="accent-[#39ff88] w-4 h-4 cursor-pointer"
              />
            </label>
          </div>

          {/* Tableau visible : composante | f réelle | f apparente | calcul fa = |f − k·Fe| développé */}
          <div className="border-t border-white/10 pt-3 space-y-2">
            <div className="flex items-center gap-1.5">
              <h3 className="text-xs font-semibold text-white">Calcul du repliement fa = |f − k·Fe|</h3>
              <InfoPopover
                title="Fréquence apparente (repliée)"
                text="Toute composante au-delà de Fe/2 se replie dans [0 ; Fe/2] à la fréquence apparente fa = |f − k·Fe|, où k est l’entier le plus proche de f/Fe."
                tex="f_a = |f - k\\cdot F_e|, \\quad k = \\operatorname{round}(f/F_e)"
              />
            </div>
            <div className="overflow-x-auto rounded-lg border border-white/10 bg-[#05070f]">
              <table className="w-full text-[11px] font-mono tabular-nums">
                <thead className="bg-[#0d142b] text-slate-300">
                  <tr>
                    <th className="py-1.5 px-2 text-left">Comp.</th>
                    <th className="py-1.5 px-2 text-right">f réelle</th>
                    <th className="py-1.5 px-2 text-right">f app.</th>
                    <th className="py-1.5 px-2 text-left">Calcul développé</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5">
                  {samplingInfo.components.slice(0, 6).map((c) => {
                    const { fa, k } = aliasFrequency(c.freq, fe);
                    const isAliased = c.freq > fe / 2 + 1e-3 && !antiAliasing;
                    return (
                      <tr key={`${c.index}-${c.freq}`}>
                        <td className="py-1.5 px-2 text-slate-300">f{c.index}</td>
                        <td className="py-1.5 px-2 text-right text-[#00f0ff]">{c.freq.toFixed(0)}</td>
                        <td
                          className={`py-1.5 px-2 text-right ${
                            isAliased ? 'text-[#ff3b3b] font-bold' : 'text-[#39ff88]'
                          }`}
                        >
                          {antiAliasing && c.freq > fe / 2 ? 'Coupée' : `${Math.round(fa)} Hz`}
                        </td>
                        <td className="py-1.5 px-2 text-[10px] text-slate-300">
                          {antiAliasing && c.freq > fe / 2
                            ? `> Fe/2 (${Math.round(fe / 2)} Hz)`
                            : `|${c.freq.toFixed(0)} − ${k}×${fe}| = ${Math.round(fa)}`}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </aside>

        {/* 3 Graphes : (a) Temps continu + stems (SANS sinc), (b) Spectre origine X(f), (c) Spectre Xe(f) avec répliques */}
        <div className="lg:col-span-8 space-y-4">
          <OscilloscopeCanvas
            title="(a) Domaine temporel : signal continu x(t) (gris) et échantillons x[n]"
            subtitle={`Fe = ${fe} Hz · Te = ${(1000 / fe).toFixed(3)} ms · ${samplesPerPeriodFmax.toFixed(2)} éch./période`}
            help={{
              title: 'Signal continu et échantillons discrets',
              text: 'Montre le signal analogique d’origine (gris) et les points prélevés toutes les Te = 1/Fe secondes (stems). Quand Fe diminue, on prélève moins de points par période.',
              tex: 'x[n] = x(n T_e), \\quad T_e = \\frac{1}{F_e}',
            }}
            series={[
              {
                id: 'cont',
                label: 'Signal continu x(t)',
                color: '#94a3b8',
                t: sim.tCont,
                y: sim.yCont,
                lineWidth: 1.7,
                glow: false,
              },
            ]}
            samples={{
              label: 'Échantillons x[n]',
              color: '#00f0ff',
              t: sim.tStems,
              y: sim.yStems,
              showStems: true,
            }}
            tMin={0}
            tMax={sim.tMax}
            height={220}
          />

          <SpectrumCanvas
            title="(b) Spectre du signal d’origine X(f) (avant échantillonnage)"
            subtitle={`fmax = ${Math.round(samplingInfo.fMax)} Hz`}
            help={{
              title: 'Spectre d’origine X(f)',
              text: 'Représente les fréquences réelles contenues dans le signal analogique avant son passage dans l’échantillonneur.',
            }}
            mode="unilateral"
            freqs={sim.specOrig.freqs}
            amps={sim.specOrig.amps}
            primaryColor="#00f0ff"
            fs={sim.origFe}
            fSpan={Math.max(10000, samplingInfo.fMax * 1.3)}
            height={190}
          />

          <SpectrumCanvas
            title="(c) Spectre après échantillonnage Xe(f) — Répliques en k·Fe (k = −3…+3)"
            subtitle={`Bande [0 ; Fe/2 = ${Math.round(fe / 2)} Hz] ombrée · Chevauchement en rouge`}
            help={{
              title: 'Périodisation du spectre après échantillonnage',
              text: 'Échantillonner à Fe répète le spectre d’origine autour de tous les multiples k·Fe (magenta). Si une réplique entre dans [−Fe/2 ; +Fe/2], elle crée une fausse fréquence rouge (aliasing).',
              tex: 'X_e(f) = F_e \\sum_{k=-\\infty}^{+\\infty} X(f - k F_e)',
            }}
            mode="bilateral-replicas"
            components={samplingInfo.components}
            fs={fe}
            fSpan={fSpanBilateral}
            antiAliasing={antiAliasing}
            maxReplicaOrder={3}
            height={255}
          />
        </div>
      </div>

      {/* Questions du TP1 reproduites dans l'application */}
      <section className="glass-panel rounded-xl p-4 space-y-3">
        <div className="flex items-center justify-between">
          <button
            type="button"
            onClick={() => setShowTp1Questions((v) => !v)}
            className="inline-flex items-center gap-2 font-display text-xs sm:text-sm font-semibold text-white cursor-pointer"
          >
            <BookOpen className="w-4 h-4 text-[#00f0ff]" />
            <span>Questions du TP1 — Signal Input (Formule) &amp; Analyse Spectrale</span>
          </button>
          <span className="text-[11px] font-mono text-slate-400">
            Instructions : Fixer fs = 20 kHz ; Nbre Échantill = 1000
          </span>
        </div>

        {showTp1Questions && (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
            {[
              {
                q: 'Q1–Q2. Tracer X(f) de x₁(t) = 1·cos(2π·f₁·t) ; f₁ = 1 kHz (Fe = 20 kHz)',
                formula: '1*cos(2*pi*1000*t)',
                targetFe: 20000,
              },
              {
                q: 'Q3. x₂(t) = x₁(t) + 2·cos(2π·f₂·t) ; f₂ = 2 kHz (Fe = 20 kHz)',
                formula: '1*cos(2*pi*1000*t)+2*cos(2*pi*2000*t)',
                targetFe: 20000,
              },
              {
                q: 'Q4. x(t) = x₂(t) + 5·cos(2π·f₃·t) ; f₃ = 8 kHz (Fe = 20 kHz)',
                formula: TP1_MULTITONE_FORMULA,
                targetFe: 20000,
              },
              {
                q: 'Q5. Fixer fs = 8 kHz ; N = 1000 → Tracer X(f) de x(t) et conclure',
                formula: TP1_MULTITONE_FORMULA,
                targetFe: 8000,
              },
              {
                q: 'Q6. Diminuer fs de 20 kHz à 1 kHz (pas de 1 kHz) → Tracer X(f) et conclure',
                formula: TP1_MULTITONE_FORMULA,
                targetFe: 12000,
                sweep: true,
              },
            ].map((item) => (
              <div
                key={item.q}
                className="bg-[#05070f]/80 border border-white/10 rounded-lg p-3 flex flex-col justify-between gap-2"
              >
                <p className="text-slate-200 leading-relaxed">{item.q}</p>
                <button
                  type="button"
                  onClick={() => {
                    setAntiAliasing(false);
                    onChangeSignal({
                      ...signal,
                      waveform: 'custom',
                      customFormula: item.formula,
                    });
                    onChangeFe(item.targetFe);
                    if (item.sweep) setIsSweepingFe(true);
                    else setIsSweepingFe(false);
                  }}
                  className="self-start px-2.5 py-1 rounded bg-[#00f0ff]/15 border border-[#00f0ff]/40 text-[#00f0ff] font-mono text-[11px] hover:bg-[#00f0ff]/25 cursor-pointer"
                >
                  {item.sweep ? 'Lancer balayage' : 'Charger cette question'}
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      <InterpretationPanel interpretation={liveInterpretation} />
    </div>
  );
};
