import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause } from 'lucide-react';
import {
  FilterMode,
  SignalConfig,
  WaveformType,
  evaluateSignal,
  fft,
  lpf1Transfer,
  lpfIdeal,
  lpfReal,
} from '../dsp/mathEngine';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { SpectrumCanvas } from './SpectrumCanvas';
import { InfoPopover } from './InfoPopover';
import { interpret_lpf } from '../dsp/interpretations';
import { InterpretationPanel } from './InterpretationPanel';

interface Tab3LpfLabProps {
  signal: SignalConfig;
  onChangeSignal: (next: SignalConfig) => void;
  fe: number;
  sampleCount: number;
}

export const Tab3LpfLab: React.FC<Tab3LpfLabProps> = ({
  signal,
  onChangeSignal,
  fe,
  sampleCount,
}) => {
  const [fc, setFc] = useState(10);
  const [filterMode, setFilterMode] = useState<FilterMode>('both');
  const [isSweeping, setIsSweeping] = useState(false);
  const responseCanvasRef = useRef<HTMLCanvasElement>(null);

  const maxFc = Math.min(500, Math.max(50, Math.round(fe / 2)));

  useEffect(() => {
    if (!isSweeping) return;
    const timer = window.setInterval(() => {
      setFc((prev) => {
        const step = prev < 20 ? 1 : 10;
        const next = prev + step;
        return next > 200 ? 1 : next;
      });
    }, 180);
    return () => window.clearInterval(timer);
  }, [isSweeping]);

  const lpfData = useMemo(() => {
    const simFe = Math.max(fe, 1000);
    const N = Math.min(16384, Math.max(2048, sampleCount));
    const ts = 1 / simFe;
    const xin = new Float64Array(N);
    for (let i = 0; i < N; i++) {
      xin[i] = evaluateSignal(signal, i * ts);
    }

    const xoutReal = lpfReal(xin, simFe, fc);
    const xoutIdeal = lpfIdeal(xin, simFe, fc);

    // Fenêtre temporelle stationnaire (3.5 périodes)
    const tWindow = Math.min(0.4, 3.5 / Math.max(1, signal.f0));
    const startIdx = Math.floor(N * 0.25);
    const count = Math.min(N - startIdx, Math.max(120, Math.floor(tWindow * simFe)));
    const tDisp = new Float64Array(count);
    const xinDisp = new Float64Array(count);
    const xoutRealDisp = new Float64Array(count);
    const xoutIdealDisp = new Float64Array(count);

    let maxReal = 0;
    let maxIdeal = 0;
    for (let i = 0; i < count; i++) {
      tDisp[i] = i * ts;
      xinDisp[i] = xin[startIdx + i];
      xoutRealDisp[i] = xoutReal[startIdx + i];
      xoutIdealDisp[i] = xoutIdeal[startIdx + i];
      if (Math.abs(xoutRealDisp[i]) > maxReal) maxReal = Math.abs(xoutRealDisp[i]);
      if (Math.abs(xoutIdealDisp[i]) > maxIdeal) maxIdeal = Math.abs(xoutIdealDisp[i]);
    }

    const specIn = fft(xin, simFe);
    const specOutReal = fft(xoutReal, simFe);
    const specOutIdeal = fft(xoutIdeal, simFe);

    const { gain, phaseRad } = lpf1Transfer(signal.f0, fc);
    const phaseDeg = (phaseRad * 180) / Math.PI;
    const gainDb = gain > 1e-6 ? 20 * Math.log10(gain) : -80;

    // Liste des harmoniques conservées (<= fc) et supprimées (> fc)
    const ranks =
      signal.waveform === 'triangle' || signal.waveform === 'square'
        ? [1, 3, 5, 7, 9, 11]
        : signal.waveform === 'sawtooth'
        ? [1, 2, 3, 4, 5, 6, 7]
        : [1];
    const keptHarmonics: string[] = [];
    const removedHarmonics: string[] = [];
    for (const r of ranks) {
      const f = r * signal.f0;
      if (f <= fc) keptHarmonics.push(`H${r} (${f} Hz)`);
      else removedHarmonics.push(`H${r} (${f} Hz)`);
    }

    return {
      tDisp,
      xinDisp,
      xoutRealDisp,
      xoutIdealDisp,
      tWindow,
      specIn,
      specOutReal,
      specOutIdeal,
      gain,
      gainDb,
      phaseDeg,
      maxReal,
      maxIdeal,
      keptHarmonics,
      removedHarmonics,
      simFe,
    };
  }, [signal, fe, sampleCount, fc]);

  const liveInterpretation = useMemo(
    () =>
      interpret_lpf({
        signal,
        fc,
        filterMode,
        gainReal: lpfData.gain,
        gainDbReal: lpfData.gainDb,
        phaseDegReal: lpfData.phaseDeg,
        outAmpReal: lpfData.maxReal,
        outAmpIdeal: lpfData.maxIdeal,
        keptHarmonics: lpfData.keptHarmonics,
        removedHarmonics: lpfData.removedHarmonics,
      }),
    [
      signal,
      fc,
      filterMode,
      lpfData.gain,
      lpfData.gainDb,
      lpfData.phaseDeg,
      lpfData.maxReal,
      lpfData.maxIdeal,
      lpfData.keptHarmonics,
      lpfData.removedHarmonics,
    ]
  );

  // Petit graphe de la réponse du filtre |H(f)| : Réel (courbe jaune) vs Idéal (rectangle vert) + point f0
  useEffect(() => {
    const canvas = responseCanvasRef.current;
    if (!canvas) return;
    const parent = canvas.parentElement;
    const w = parent ? Math.max(260, Math.floor(parent.clientWidth)) : 500;
    const h = 170;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = w * dpr;
    canvas.height = h * dpr;
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(dpr, dpr);

    ctx.fillStyle = '#04060e';
    ctx.fillRect(0, 0, w, h);

    const pad = { left: 40, right: 16, top: 16, bottom: 26 };
    const pw = w - pad.left - pad.right;
    const ph = h - pad.top - pad.bottom;

    const fMaxDisp = Math.max(100, Math.min(500, Math.max(fc * 2.5, signal.f0 * 5)));
    const mapX = (f: number) => pad.left + (Math.min(fMaxDisp, Math.max(0, f)) / fMaxDisp) * pw;
    const mapY = (g: number) => pad.top + (1 - Math.min(1.1, Math.max(0, g)) / 1.1) * ph;

    // Grille
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    for (const g of [0, 0.5, 0.707, 1.0]) {
      const y = mapY(g);
      ctx.beginPath();
      ctx.moveTo(pad.left, y);
      ctx.lineTo(pad.left + pw, y);
      ctx.stroke();
      ctx.fillStyle = '#8b9dc3';
      ctx.font = '9px "JetBrains Mono", monospace';
      ctx.textAlign = 'right';
      ctx.fillText(g.toFixed(2), pad.left - 5, y + 3);
    }

    // Réponse IDÉALE (rectangle vert)
    if (filterMode === 'ideal' || filterMode === 'both') {
      const xFc = mapX(fc);
      ctx.strokeStyle = '#39ff88';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(mapX(0), mapY(1));
      ctx.lineTo(xFc, mapY(1));
      ctx.lineTo(xFc, mapY(0));
      ctx.lineTo(mapX(fMaxDisp), mapY(0));
      ctx.stroke();
    }

    // Réponse RÉELLE 1er ordre (courbe jaune)
    if (filterMode === 'real' || filterMode === 'both') {
      ctx.strokeStyle = '#ffd400';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let i = 0; i <= 150; i++) {
        const f = (i / 150) * fMaxDisp;
        const { gain } = lpf1Transfer(f, fc);
        const px = mapX(f);
        const py = mapY(gain);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.stroke();
    }

    // Ligne verticale fc
    const xFc = mapX(fc);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(xFc, pad.top);
    ctx.lineTo(xFc, pad.top + ph);
    ctx.stroke();
    ctx.setLineDash([]);

    // Point f0 marqué sur la courbe
    const px0 = mapX(signal.f0);
    const gAtF0 = filterMode === 'ideal' ? (signal.f0 <= fc ? 1 : 0) : lpfData.gain;
    const py0 = mapY(gAtF0);
    ctx.fillStyle = '#00f0ff';
    ctx.beginPath();
    ctx.arc(px0, py0, 4.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#00f0ff';
    ctx.font = '10px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText(`f₀=${signal.f0}Hz`, Math.min(w - 80, px0 + 6), Math.max(pad.top + 10, py0 - 4));

    ctx.fillStyle = '#8b9dc3';
    ctx.textAlign = 'right';
    ctx.fillText(`fc=${fc} Hz · 0 → ${Math.round(fMaxDisp)} Hz`, pad.left + pw, h - 5);
  }, [fc, signal.f0, filterMode, lpfData.gain]);

  const fSpan = Math.min(250, Math.round(fe / 2));

  // Séries temporelles selon le mode choisi
  const timeSeries = useMemo(() => {
    const list = [
      {
        id: 'xin',
        label: 'Xin(t)',
        color: '#ff3b3b',
        t: lpfData.tDisp,
        y: lpfData.xinDisp,
        lineWidth: 1.8,
      },
    ];
    if (filterMode === 'real' || filterMode === 'both') {
      list.push({
        id: 'xout-real',
        label: 'Xout réel(t)',
        color: '#ffd400',
        t: lpfData.tDisp,
        y: lpfData.xoutRealDisp,
        lineWidth: 2.1,
      });
    }
    if (filterMode === 'ideal' || filterMode === 'both') {
      list.push({
        id: 'xout-ideal',
        label: 'Xout idéal(t)',
        color: '#39ff88',
        t: lpfData.tDisp,
        y: lpfData.xoutIdealDisp,
        lineWidth: 2.0,
      });
    }
    return list;
  }, [filterMode, lpfData]);

  return (
    <div className="space-y-4">
      {/* Barre de grandeurs en direct */}
      <div className="glass-panel rounded-xl px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs font-mono tabular-nums">
        <div className="flex flex-wrap items-center gap-4">
          <span>
            fc = <strong className="text-[#ffd400]">{fc} Hz</strong>
          </span>
          <span>
            f₀ = <strong className="text-[#00f0ff]">{signal.f0} Hz</strong>
          </span>
          <span>
            Gain réel à f₀ = <strong className="text-white">{lpfData.gain.toFixed(3)}</strong> ({lpfData.gainDb.toFixed(1)} dB)
          </span>
          <span>
            Phase à f₀ = <strong className="text-[#ff8be8]">{lpfData.phaseDeg.toFixed(1)}°</strong>
          </span>
          <span>
            Sortie crête ={' '}
            <strong className="text-[#39ff88]">
              {filterMode === 'ideal' ? lpfData.maxIdeal.toFixed(3) : lpfData.maxReal.toFixed(3)} V
            </strong>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 glass-panel rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <h2 className="font-display text-sm font-semibold text-white">TP2 · Partie 3 : Filtre LPF</h2>
            <span className="text-xs font-mono text-[#ffd400]">fc = {fc} Hz</span>
          </div>

          {/* Sélecteur de type de filtre */}
          <div className="space-y-1.5">
            <div className="flex items-center gap-1.5 text-xs text-slate-300">
              <span>Modèle de filtre passe-bas</span>
              <InfoPopover
                title="Filtre réel vs Filtre IDÉAL"
                text="Le filtre réel du 1er ordre atténue dès fc (−3 dB = 0,707) et déphase (−45° à fc). Le filtre idéal garde un gain exact de 1 pour f ≤ fc et 0 pour f > fc sans déphasage."
                tex="H_{\\text{réel}}(f) = \\frac{1}{1 + j f/f_c}"
              />
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {(
                [
                  ['real', 'Réel (1er ordre)'],
                  ['ideal', 'IDÉAL'],
                  ['both', 'Les deux'],
                ] as Array<[FilterMode, string]>
              ).map(([m, label]) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setFilterMode(m)}
                  className={`px-2 py-1.5 text-[11px] font-medium rounded-md cursor-pointer ${
                    filterMode === m
                      ? 'bg-[#00f0ff] text-[#05070f] font-semibold'
                      : 'bg-[#080c1c] text-slate-300 border border-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Signal d'entrée */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="grid grid-cols-2 gap-1.5">
              {(
                [
                  ['sine', 'Sinus'],
                  ['triangle', 'Triangle'],
                  ['square', 'Carré'],
                  ['sawtooth', 'Dent de scie'],
                ] as Array<[WaveformType, string]>
              ).map(([wf, label]) => (
                <button
                  key={wf}
                  type="button"
                  onClick={() => onChangeSignal({ ...signal, waveform: wf, f0: 10, amplitude: 1 })}
                  className={`px-2.5 py-1.5 text-xs rounded-md cursor-pointer ${
                    signal.waveform === wf
                      ? 'bg-[#ffd400] text-[#05070f] font-semibold'
                      : 'bg-[#080c1c] text-slate-300 border border-white/10'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Curseur fc + pas 1 Hz et 10 Hz + balayage */}
          <div className="space-y-2.5 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                Fréquence de coupure fc
                <InfoPopover
                  title="Fréquence de coupure fc"
                  text="Diminuer fc de f₀ à 1 Hz (pas 1 Hz) atténue la fondamentale ; augmenter fc jusqu’à 200 Hz (pas 10 Hz) laisse passer davantage d’harmoniques."
                  tex="|H(f_c)| = \\frac{1}{\\sqrt{2}} \\approx 0{,}707"
                />
              </span>
              <span className="font-mono font-bold text-[#ffd400]">{fc} Hz</span>
            </div>

            <input
              type="range"
              className="neon-slider w-full"
              min={1}
              max={maxFc}
              step={1}
              value={Math.min(fc, maxFc)}
              onChange={(e) => setFc(Number(e.target.value))}
            />

            {/* Boutons - / + de pas 1 Hz et 10 Hz */}
            <div className="grid grid-cols-4 gap-1.5 text-xs font-mono">
              <button
                type="button"
                onClick={() => setFc((v) => Math.max(1, v - 10))}
                className="py-1 rounded bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#ffd400] cursor-pointer"
              >
                −10 Hz
              </button>
              <button
                type="button"
                onClick={() => setFc((v) => Math.max(1, v - 1))}
                className="py-1 rounded bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#ffd400] cursor-pointer"
              >
                −1 Hz
              </button>
              <button
                type="button"
                onClick={() => setFc((v) => Math.min(maxFc, v + 1))}
                className="py-1 rounded bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#ffd400] cursor-pointer"
              >
                +1 Hz
              </button>
              <button
                type="button"
                onClick={() => setFc((v) => Math.min(maxFc, v + 10))}
                className="py-1 rounded bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#ffd400] cursor-pointer"
              >
                +10 Hz
              </button>
            </div>

            <button
              type="button"
              onClick={() => setIsSweeping((v) => !v)}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg bg-[#ffd400] text-[#05070f] hover:bg-[#ffe34d] cursor-pointer"
            >
              {isSweeping ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              {isSweeping ? 'Pause balayage fc' : 'Animation balayage fc (1 → 200 Hz)'}
            </button>
          </div>

          {/* Fréquence signal f0 */}
          <div className="space-y-1.5 border-t border-white/10 pt-3">
            <div className="flex justify-between text-xs">
              <span className="text-slate-300">Fréquence signal f₀</span>
              <span className="font-mono text-[#00f0ff]">{signal.f0} Hz</span>
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={5}
              max={100}
              step={5}
              value={Math.min(100, signal.f0)}
              onChange={(e) => onChangeSignal({ ...signal, f0: Number(e.target.value) })}
            />
          </div>

          {/* Harmoniques conservées et supprimées */}
          <div className="border-t border-white/10 pt-3 space-y-2 text-[11px]">
            <div className="flex items-center gap-1.5 font-semibold text-white">
              <span>Harmoniques conservées vs supprimées</span>
              <InfoPopover
                title="Filtrage fréquentiel des harmoniques"
                text="Les harmoniques de fréquence ≤ fc traversent le filtre ; celles > fc sont supprimées (idéal) ou fortement atténuées (réel)."
              />
            </div>
            <div className="bg-[#05070f] border border-white/10 rounded-lg p-2.5 space-y-1.5 font-mono">
              <div className="text-[#39ff88]">
                Conservées (≤ {fc} Hz) :{' '}
                {lpfData.keptHarmonics.length > 0 ? lpfData.keptHarmonics.join(', ') : 'aucune'}
              </div>
              <div className="text-[#ff3b3b]">
                Supprimées (&gt; {fc} Hz) :{' '}
                {lpfData.removedHarmonics.length > 0 ? lpfData.removedHarmonics.join(', ') : 'aucune'}
              </div>
            </div>
          </div>

          {/* Petit graphe de la réponse du filtre |H(f)| : Réel vs Idéal */}
          <div className="space-y-1.5 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                Réponse du filtre |H(f)|
                <InfoPopover
                  title="Courbe de réponse |H(f)|"
                  text="Compare le gabarit rectangulaire du filtre idéal (vert) à la courbe progressive du filtre réel 1er ordre (jaune), avec le point f₀ marqué."
                  tex="|H_{\\text{réel}}(f)| = \\frac{1}{\\sqrt{1 + (f/f_c)^2}}"
                />
              </span>
              <span className="text-[10px] font-mono text-slate-400">Jaune=Réel · Vert=Idéal</span>
            </div>
            <div className="rounded-lg overflow-hidden border border-white/10">
              <canvas ref={responseCanvasRef} className="block w-full" />
            </div>
          </div>
        </aside>

        {/* Zone Graphes : Temporel superposé + Spectres Xin / Xout */}
        <div className="lg:col-span-8 space-y-4">
          <OscilloscopeCanvas
            title="Domaine temporel : Xin(t) (rouge) et Xout(t) superposés"
            subtitle={`fc = ${fc} Hz · Gain réel ${lpfData.gain.toFixed(3)} · Phase ${lpfData.phaseDeg.toFixed(1)}°`}
            help={{
              title: 'Comparaison temporelle Xin(t) vs Xout(t)',
              text: 'Permet d’observer directement l’atténuation d’amplitude, le déphasage du filtre réel (jaune) et l’absence de déphasage (ou effet de Gibbs) du filtre idéal (vert).',
            }}
            series={timeSeries}
            tMin={0}
            tMax={lpfData.tWindow}
            yRange={Math.max(1.2, signal.amplitude * 1.35)}
            height={250}
          />

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <SpectrumCanvas
              title="Spectre d’entrée |Xin(f)|"
              subtitle={`f₀ = ${signal.f0} Hz`}
              help={{
                title: 'Spectre avant filtrage |Xin(f)|',
                text: 'Montre l’ensemble des raies d’entrée avant le passage dans le filtre passe-bas.',
              }}
              mode="unilateral"
              freqs={lpfData.specIn.freqs}
              amps={lpfData.specIn.amps}
              primaryColor="#ff3b3b"
              fs={lpfData.simFe}
              fSpan={fSpan}
              height={240}
            />

            <SpectrumCanvas
              title="Spectre de sortie |Xout(f)|"
              subtitle={
                filterMode === 'both'
                  ? 'Jaune = Réel · Vert = Idéal'
                  : filterMode === 'ideal'
                  ? 'Filtre IDÉAL (vert)'
                  : 'Filtre réel 1er ordre (jaune)'
              }
              help={{
                title: 'Spectre après filtrage |Xout(f)|',
                text: 'Montre les raies restantes après coupure à fc. Le filtre réel laisse décroître les hautes fréquences progressivement ; le filtre idéal les annule net au-delà de fc.',
              }}
              mode="unilateral"
              freqs={filterMode === 'ideal' ? lpfData.specOutIdeal.freqs : lpfData.specOutReal.freqs}
              amps={filterMode === 'ideal' ? lpfData.specOutIdeal.amps : lpfData.specOutReal.amps}
              primaryColor={filterMode === 'ideal' ? '#39ff88' : '#ffd400'}
              secondarySeries={
                filterMode === 'both'
                  ? {
                      label: '|Xout idéal|',
                      color: '#39ff88',
                      freqs: lpfData.specOutIdeal.freqs,
                      amps: lpfData.specOutIdeal.amps,
                      dashed: true,
                    }
                  : undefined
              }
              fs={lpfData.simFe}
              fSpan={fSpan}
              height={240}
            />
          </div>
        </div>
      </div>

      <InterpretationPanel interpretation={liveInterpretation} />
    </div>
  );
};
