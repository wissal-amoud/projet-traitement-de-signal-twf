import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Mic, MicOff, Square, Upload, Play, ShieldCheck } from 'lucide-react';
import { fft } from '../dsp/mathEngine';
import { getAudioContext, playFloat32Buffer, processVoiceAtSampleRate } from '../dsp/audioEngine';
import { OscilloscopeCanvas } from './OscilloscopeCanvas';
import { SpectrumCanvas, SpectrumMarker } from './SpectrumCanvas';
import { InfoPopover } from './InfoPopover';
import { interpret_voice } from '../dsp/interpretations';
import { InterpretationPanel } from './InterpretationPanel';

/**
 * Détecte la fréquence fondamentale f0 par autocorrélation normalisée.
 */
function detectFundamentalAutocorr(samples: Float32Array, sr: number): number | null {
  const N = Math.min(2048, samples.length);
  if (N < 256) return null;
  let rms = 0;
  for (let i = 0; i < N; i++) rms += samples[i] * samples[i];
  rms = Math.sqrt(rms / N);
  if (rms < 0.008) return null;

  const minLag = Math.floor(sr / 450); // max ~450 Hz voix
  const maxLag = Math.min(N >> 1, Math.floor(sr / 70)); // min ~70 Hz voix
  let bestLag = -1;
  let bestCorr = 0;

  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let denA = 0;
    let denB = 0;
    for (let i = 0; i < N - lag; i++) {
      num += samples[i] * samples[i + lag];
      denA += samples[i] * samples[i];
      denB += samples[i + lag] * samples[i + lag];
    }
    const corr = denA * denB > 0 ? num / Math.sqrt(denA * denB) : 0;
    if (corr > bestCorr) {
      bestCorr = corr;
      bestLag = lag;
    }
  }
  return bestCorr > 0.45 && bestLag > 0 ? sr / bestLag : null;
}

export const Tab5VoiceStudio: React.FC = () => {
  const [micActive, setMicActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(5);
  const [micError, setMicError] = useState<string | null>(null);
  const [nativeSr, setNativeSr] = useState(44100);

  const [voiceBuffer, setVoiceBuffer] = useState<Float32Array | null>(null);
  const [simFe, setSimFe] = useState(8000);
  const [antiAliasing, setAntiAliasing] = useState(false);

  const [liveWave, setLiveWave] = useState<{ t: Float64Array; y: Float64Array }>({
    t: new Float64Array(512),
    y: new Float64Array(512),
  });
  const [liveF0, setLiveF0] = useState<number | null>(null);

  const spectroCanvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const procRef = useRef<ScriptProcessorNode | null>(null);
  const chunksRef = useRef<Float32Array[]>([]);
  const recordingRef = useRef(false);

  const stopMic = () => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    if (procRef.current) {
      procRef.current.disconnect();
      procRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((tr) => tr.stop());
      streamRef.current = null;
    }
    recordingRef.current = false;
    setIsRecording(false);
    setMicActive(false);
  };

  useEffect(() => () => stopMic(), []);

  // Dessine une colonne du spectrogramme défilant pendant l'enregistrement micro
  const pushSpectrogramColumn = (freqDb: Float32Array) => {
    const canvas = spectroCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const img = ctx.getImageData(2, 0, w - 2, h);
    ctx.putImageData(img, 0, 0);

    const maxBins = Math.min(freqDb.length, Math.floor(freqDb.length * 0.36)); // 0 .. ~8 kHz
    for (let y = 0; y < h; y++) {
      const bin = Math.floor(((h - 1 - y) / h) * maxBins);
      const db = freqDb[bin];
      const norm = Math.max(0, Math.min(1, (db + 90) / 70));
      const r = Math.floor(norm > 0.55 ? (norm - 0.55) * 2.2 * 255 : norm * 90);
      const g = Math.floor(norm * 230);
      const b = Math.floor(40 + norm * 215);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(w - 2, y, 2, 1);
    }
  };

  const finishRecording = () => {
    recordingRef.current = false;
    setIsRecording(false);
    const total = chunksRef.current.reduce((s, c) => s + c.length, 0);
    if (total > 0) {
      const merged = new Float32Array(total);
      let off = 0;
      for (const c of chunksRef.current) {
        merged.set(c, off);
        off += c.length;
      }
      setVoiceBuffer(merged);
    }
    stopMic();
  };

  const startMicAndRecord = async () => {
    setMicError(null);
    try {
      const ctx = getAudioContext();
      setNativeSr(ctx.sampleRate);
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;

      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.65;
      src.connect(analyser);
      analyserRef.current = analyser;

      const proc = ctx.createScriptProcessor(2048, 1, 1);
      chunksRef.current = [];
      recordingRef.current = true;
      setIsRecording(true);
      setMicActive(true);

      const maxSamplesToRecord = Math.floor(ctx.sampleRate * recordSeconds);
      let collected = 0;

      proc.onaudioprocess = (ev) => {
        if (!recordingRef.current) return;
        const input = ev.inputBuffer.getChannelData(0);
        chunksRef.current.push(new Float32Array(input));
        collected += input.length;
        if (collected >= maxSamplesToRecord) {
          finishRecording();
        }
      };
      src.connect(proc);
      proc.connect(ctx.destination);
      procRef.current = proc;

      const timeBuf = new Float32Array(analyser.fftSize);
      const freqBuf = new Float32Array(analyser.frequencyBinCount);

      const loop = () => {
        if (!analyserRef.current) return;
        analyserRef.current.getFloatTimeDomainData(timeBuf);
        analyserRef.current.getFloatFrequencyData(freqBuf);

        const tArr = new Float64Array(512);
        const yArr = new Float64Array(512);
        for (let i = 0; i < 512; i++) {
          tArr[i] = i / ctx.sampleRate;
          yArr[i] = timeBuf[i];
        }
        setLiveWave({ t: tArr, y: yArr });

        const detected = detectFundamentalAutocorr(timeBuf, ctx.sampleRate);
        if (detected) setLiveF0(Math.round(detected));

        pushSpectrogramColumn(freqBuf);
        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch {
      setMicError(
        'Permission micro refusée ou micro absent. Chargez un fichier WAV/MP3 ou utilisez la voix synthétique de démonstration.'
      );
    }
  };

  const handleUploadAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setMicError(null);
    try {
      const ctx = getAudioContext();
      const arrBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrBuf);
      setNativeSr(decoded.sampleRate);
      const maxLen = Math.min(decoded.length, decoded.sampleRate * 10);
      setVoiceBuffer(decoded.getChannelData(0).slice(0, maxLen));
    } catch {
      setMicError('Impossible de décoder ce fichier audio (utilisez WAV ou MP3).');
    }
  };

  const loadTestVowel = () => {
    setMicError(null);
    const sr = 44100;
    setNativeSr(sr);
    const len = Math.floor(sr * 2.0);
    const buf = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / sr;
      const env = Math.sin(Math.PI * (t / 2.0));
      const f0 = 140 + 12 * Math.sin(2 * Math.PI * 2.0 * t);
      buf[i] =
        env *
        0.4 *
        (0.45 * Math.sin(2 * Math.PI * f0 * t) +
          0.5 * Math.sin(2 * Math.PI * 730 * t) +
          0.4 * Math.sin(2 * Math.PI * 1150 * t) +
          0.25 * Math.sin(2 * Math.PI * 2600 * t) +
          0.22 * Math.sin(2 * Math.PI * 5200 * t));
    }
    setVoiceBuffer(buf);
  };

  // Analyse complète du buffer vocal enregistré/chargé (FFT sans fenêtre)
  const analysis = useMemo(() => {
    if (!voiceBuffer || voiceBuffer.length < 512) return null;

    const winLen = Math.min(4096, voiceBuffer.length);
    const start = Math.max(0, Math.floor((voiceBuffer.length - winLen) / 2));
    const sliceOrig = voiceBuffer.slice(start, start + winLen);

    const detectedF0 = detectFundamentalAutocorr(sliceOrig, nativeSr);

    const noFilter = processVoiceAtSampleRate(voiceBuffer, nativeSr, simFe, false);
    const withFilter = processVoiceAtSampleRate(voiceBuffer, nativeSr, simFe, true);
    const activeProc = antiAliasing ? withFilter : noFilter;

    const orig64 = new Float64Array(winLen);
    const proc64 = new Float64Array(winLen);
    for (let i = 0; i < winLen; i++) {
      orig64[i] = sliceOrig[i];
      proc64[i] = activeProc.processed[start + i];
    }

    const specOrig = fft(orig64, nativeSr, 4096);
    const specProc = fft(proc64, nativeSr, 4096);

    // Détection bande dominante (formants F1/F2)
    let peakBin = 1;
    for (let k = 2; k < specOrig.amps.length; k++) {
      if (specOrig.freqs[k] > 4000) break;
      if (specOrig.amps[k] > specOrig.amps[peakBin]) peakBin = k;
    }
    const dominantFreq = Math.round(specOrig.freqs[peakBin]);

    // Marqueurs f0, 2f0, 3f0...
    const harmonicMarkers: SpectrumMarker[] = [];
    if (detectedF0) {
      for (let m = 1; m <= 5; m++) {
        const mf = m * detectedF0;
        const bin = Math.round(mf / specOrig.df);
        if (bin < specOrig.amps.length) {
          harmonicMarkers.push({
            freq: mf,
            amp: specOrig.amps[bin],
            label: m === 1 ? `f₀=${Math.round(mf)}Hz` : `${m}f₀`,
            color: '#39ff88',
          });
        }
      }
    }

    // Fenêtre temporelle 25 ms
    const slicePts = Math.min(winLen, Math.floor(0.025 * nativeSr));
    const tSlice = new Float64Array(slicePts);
    const yOrigSlice = new Float64Array(slicePts);
    const yProcSlice = new Float64Array(slicePts);
    for (let i = 0; i < slicePts; i++) {
      tSlice[i] = i / nativeSr;
      yOrigSlice[i] = orig64[i];
      yProcSlice[i] = proc64[i];
    }

    return {
      detectedF0: detectedF0 ? Math.round(detectedF0) : null,
      dominantFreq,
      harmonicMarkers,
      specOrig,
      specProc,
      tSlice,
      yOrigSlice,
      yProcSlice,
      activeProcessed: activeProc.processed,
      noFilterAudio: noFilter.processed,
      withFilterAudio: withFilter.processed,
      durationSec: voiceBuffer.length / nativeSr,
    };
  }, [voiceBuffer, nativeSr, simFe, antiAliasing]);

  // Tracé du spectrogramme complet dès qu'un audio est enregistré ou importé
  useEffect(() => {
    if (micActive || !analysis) return;
    const canvas = spectroCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    ctx.fillStyle = '#04060e';
    ctx.fillRect(0, 0, w, h);

    const signalSrc = analysis.activeProcessed;
    const fftWin = 512;
    const cols = 120;
    const colW = w / cols;
    const fMaxDisp = 8000;
    const sr = nativeSr;

    for (let c = 0; c < cols; c++) {
      const center = Math.floor((c / cols) * Math.max(1, signalSrc.length - fftWin));
      const seg = new Float64Array(fftWin);
      for (let i = 0; i < fftWin; i++) {
        seg[i] = signalSrc[center + i] ?? 0;
      }
      const sp = fft(seg, sr, fftWin);
      const maxBin = Math.min(sp.amps.length - 1, Math.floor(fMaxDisp / sp.df));

      for (let y = 0; y < h; y++) {
        const bin = Math.max(1, Math.floor(((h - 1 - y) / h) * maxBin));
        const db = 20 * Math.log10(Math.max(sp.amps[bin], 1e-5));
        const norm = Math.max(0, Math.min(1, (db + 75) / 65));
        const r = Math.floor(norm > 0.55 ? (norm - 0.55) * 2.2 * 255 : norm * 85);
        const g = Math.floor(norm * 235);
        const b = Math.floor(38 + norm * 215);
        ctx.fillStyle = `rgb(${r},${g},${b})`;
        ctx.fillRect(c * colW, y, Math.ceil(colW), 1);
      }
    }

    // Ligne horizontale Nyquist simulée (Fe/2) si <= 8 kHz
    const nyqSim = simFe / 2;
    if (nyqSim <= fMaxDisp) {
      const yNyq = h - (nyqSim / fMaxDisp) * h;
      ctx.save();
      ctx.setLineDash([5, 4]);
      ctx.strokeStyle = antiAliasing ? '#39ff88' : '#ff3b3b';
      ctx.lineWidth = 1.3;
      ctx.beginPath();
      ctx.moveTo(0, yNyq);
      ctx.lineTo(w, yNyq);
      ctx.stroke();
      ctx.fillStyle = antiAliasing ? '#39ff88' : '#ff3b3b';
      ctx.font = '10px "JetBrains Mono", monospace';
      ctx.fillText(`Fe/2 = ${(nyqSim / 1000).toFixed(1)} kHz`, 8, Math.max(12, yNyq - 4));
      ctx.restore();
    }
  }, [micActive, analysis, nativeSr, simFe, antiAliasing]);

  const liveInterpretation = useMemo(
    () =>
      interpret_voice({
        hasVoice: Boolean(voiceBuffer && voiceBuffer.length >= 512),
        nativeSr,
        simFe,
        antiAliasing,
        detectedF0: analysis?.detectedF0 ?? liveF0,
        dominantFreq: analysis?.dominantFreq ?? null,
      }),
    [voiceBuffer, nativeSr, simFe, antiAliasing, analysis?.detectedF0, analysis?.dominantFreq, liveF0]
  );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        <aside className="lg:col-span-4 glass-panel rounded-xl p-4 space-y-4">
          <div className="flex items-center justify-between border-b border-white/10 pb-3">
            <div className="flex items-center gap-1.5">
              <h2 className="font-display text-sm font-semibold text-white">Onglet 5 — Studio Voix</h2>
              <InfoPopover
                title="Analyse fréquentielle de la voix"
                text="La voix humaine combine une fondamentale f₀ (80–300 Hz) et des harmoniques façonnées par des résonances appelées formants (300–3500 Hz), plus les sifflantes aiguës jusqu'à ~6–8 kHz."
                tex="f_i = i \cdot f_0 \quad (F_e\text{ téléphone} = 8\text{ kHz})"
              />
            </div>
            <span className="text-xs font-mono text-[#00f0ff] tabular-nums">Fe micro = {nativeSr} Hz</span>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-300">Durée d’enregistrement</span>
              <span className="font-mono text-[#00f0ff] tabular-nums">{recordSeconds} s</span>
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={3}
              max={10}
              step={1}
              value={recordSeconds}
              onChange={(e) => setRecordSeconds(Number(e.target.value))}
            />

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={isRecording ? finishRecording : startMicAndRecord}
                className={`inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-semibold cursor-pointer ${
                  isRecording
                    ? 'bg-[#ff3b3b] text-white'
                    : 'bg-[#00f0ff] text-[#05070f] hover:bg-[#66f6ff]'
                }`}
              >
                {isRecording ? <Square className="w-3.5 h-3.5" /> : <Mic className="w-3.5 h-3.5" />}
                {isRecording ? 'Arrêter' : '● Enregistrer'}
              </button>

              <label className="inline-flex items-center justify-center gap-1.5 py-2 px-3 rounded-lg text-xs font-medium bg-[#080c1c] border border-white/15 text-slate-200 hover:border-[#00f0ff]/50 cursor-pointer">
                <Upload className="w-3.5 h-3.5 text-[#ff2bd6]" />
                WAV / MP3
                <input type="file" accept="audio/*" onChange={handleUploadAudio} className="hidden" />
              </label>
            </div>

            <button
              type="button"
              onClick={loadTestVowel}
              className="w-full py-1.5 text-xs rounded-lg bg-[#080c1c] border border-white/10 text-slate-300 hover:text-white cursor-pointer"
            >
              Charger voix synthétique de démonstration
            </button>

            {micActive && (
              <button
                type="button"
                onClick={stopMic}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 text-xs rounded-lg bg-rose-500/20 text-rose-200 border border-rose-500/40 cursor-pointer"
              >
                <MicOff className="w-3.5 h-3.5" />
                Couper le micro
              </button>
            )}

            {micError && <p className="text-[11px] text-[#ff3b3b]">{micError}</p>}
          </div>

          {/* Fe simulée + Anti-aliasing */}
          <div className="space-y-3 border-t border-white/10 pt-3">
            <div className="flex justify-between items-center text-xs">
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#ff2bd6]">
                Fe simulée
                <InfoPopover
                  title="Sous-échantillonnage vocal"
                  text="Réduire Fe simulée abaisse la fréquence de Nyquist Fe/2. Sans filtre anti-repliement, les aigus > Fe/2 se replient dans la bande audible et créent une voix métallique."
                  tex="f_a = |f - k \cdot F_e|"
                />
              </span>
              <span className="font-mono font-bold text-white tabular-nums">
                {(simFe / 1000).toFixed(1)} kHz
              </span>
            </div>
            <input
              type="range"
              className="neon-slider w-full"
              min={2000}
              max={44100}
              step={500}
              value={simFe}
              onChange={(e) => setSimFe(Number(e.target.value))}
            />
            <div className="grid grid-cols-5 gap-1">
              {[44100, 16000, 8000, 4000, 2000].map((val) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setSimFe(val)}
                  className={`py-1 text-[10px] font-mono rounded border cursor-pointer tabular-nums ${
                    simFe === val
                      ? 'bg-[#ff2bd6] text-white border-[#ff2bd6]'
                      : 'bg-[#080c1c] border-white/10 text-slate-300'
                  }`}
                >
                  {(val / 1000).toFixed(val === 44100 ? 1 : 0)}k
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between text-xs text-slate-200">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-[#39ff88]" />
                Filtre anti-repliement
                <InfoPopover
                  title="Filtre anti-repliement avant décimation"
                  text="Coupe les fréquences au-dessus de Fe/2 avant de sous-échantillonner. La voix devient plus sourde (sans aigus) mais totalement dépourvue de distorsion métallique."
                  tex="f_c \le \frac{F_e}{2}"
                />
              </span>
              <input
                type="checkbox"
                checked={antiAliasing}
                onChange={(e) => setAntiAliasing(e.target.checked)}
                className="accent-[#39ff88] w-4 h-4 cursor-pointer"
              />
            </div>
          </div>

          {/* Valeurs en temps réel */}
          <div className="grid grid-cols-2 gap-2 border-t border-white/10 pt-3">
            <div className="bg-[#080c1c] border border-white/10 rounded-lg p-2.5">
              <div className="text-[10px] font-mono text-slate-400">f₀ détectée</div>
              <div className="text-sm font-mono font-bold text-[#39ff88] tabular-nums">
                {analysis?.detectedF0 ? `${analysis.detectedF0} Hz` : liveF0 ? `${liveF0} Hz` : '—'}
              </div>
            </div>
            <div className="bg-[#080c1c] border border-white/10 rounded-lg p-2.5">
              <div className="text-[10px] font-mono text-slate-400">Nyquist simulée</div>
              <div className="text-sm font-mono font-bold text-[#ffd400] tabular-nums">
                {(simFe / 2000).toFixed(2)} kHz
              </div>
            </div>
            <div className="bg-[#080c1c] border border-white/10 rounded-lg p-2.5">
              <div className="text-[10px] font-mono text-slate-400">Bande dominante</div>
              <div className="text-sm font-mono font-bold text-[#00f0ff] tabular-nums">
                {analysis ? `${analysis.dominantFreq} Hz` : '—'}
              </div>
            </div>
            <div className="bg-[#080c1c] border border-white/10 rounded-lg p-2.5">
              <div className="text-[10px] font-mono text-slate-400">Durée audio</div>
              <div className="text-sm font-mono font-bold text-white tabular-nums">
                {analysis ? `${analysis.durationSec.toFixed(2)} s` : '—'}
              </div>
            </div>
          </div>

          {/* Boutons d'écoute */}
          {analysis && (
            <div className="space-y-1.5 border-t border-white/10 pt-3">
              <button
                type="button"
                onClick={() => voiceBuffer && playFloat32Buffer(voiceBuffer, nativeSr)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg bg-[#080c1c] border border-[#00f0ff]/40 text-[#00f0ff] hover:bg-[#00f0ff]/10 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Écouter originale ({(nativeSr / 1000).toFixed(1)} kHz)
              </button>
              <button
                type="button"
                onClick={() => playFloat32Buffer(analysis.noFilterAudio, nativeSr)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg bg-[#ff3b3b]/20 border border-[#ff3b3b]/50 text-[#ff9999] hover:bg-[#ff3b3b]/30 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Écouter {(simFe / 1000).toFixed(1)} kHz SANS filtre (Aliasing)
              </button>
              <button
                type="button"
                onClick={() => playFloat32Buffer(analysis.withFilterAudio, nativeSr)}
                className="w-full inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-lg bg-[#39ff88]/20 border border-[#39ff88]/50 text-[#39ff88] hover:bg-[#39ff88]/30 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5" />
                Écouter {(simFe / 1000).toFixed(1)} kHz AVEC filtre
              </button>
            </div>
          )}
        </aside>

        {/* 3 Graphiques Voix */}
        <div className="lg:col-span-8 space-y-4">
          {/* 1) Forme d'onde */}
          {analysis ? (
            <OscilloscopeCanvas
              title="1) Forme d’onde vocale : Originale vs Rééchantillonnée"
              subtitle={`Fenêtre 25 ms · Fe simulée = ${(simFe / 1000).toFixed(1)} kHz · ${
                antiAliasing ? 'Filtre ON' : 'Filtre OFF'
              }`}
              help={{
                title: 'Forme d’onde temporelle de la voix',
                text: 'Compare le signal vocal original (gris) avec le signal sous-échantillonné (vert si filtré, rouge si non filtré). Les marches d’escalier correspondent au maintien des échantillons à Fe simulée.',
                tex: 'T_e = \\frac{1}{F_e}',
              }}
              series={[
                {
                  id: 'v-orig',
                  label: 'Originale',
                  color: '#94a3b8',
                  t: analysis.tSlice,
                  y: analysis.yOrigSlice,
                  lineWidth: 1.5,
                  glow: false,
                },
                {
                  id: 'v-proc',
                  label: `Rééchantillonnée (${(simFe / 1000).toFixed(1)} kHz)`,
                  color: antiAliasing ? '#39ff88' : '#ff3b3b',
                  t: analysis.tSlice,
                  y: analysis.yProcSlice,
                  lineWidth: 2,
                },
              ]}
              tMin={0}
              tMax={0.025}
              height={190}
            />
          ) : (
            <OscilloscopeCanvas
              title="1) Forme d’onde du microphone"
              subtitle={liveF0 ? `f₀ ≈ ${liveF0} Hz` : micActive ? 'Parlez dans le micro' : 'En attente d’un signal'}
              help={{
                title: 'Forme d’onde temporelle',
                text: 'Affiche l’amplitude instantanée de la voix au cours du temps. Lancez un enregistrement, importez un fichier WAV/MP3 ou chargez la voix de démonstration.',
              }}
              series={[
                {
                  id: 'live-mic',
                  label: 'Signal micro',
                  color: '#00f0ff',
                  t: liveWave.t,
                  y: liveWave.y,
                  lineWidth: 1.8,
                },
              ]}
              tMin={0}
              tMax={512 / nativeSr}
              yRange={0.6}
              height={190}
            />
          )}

          {/* 2) Spectre FFT */}
          {analysis ? (
            <SpectrumCanvas
              title="2) Spectre vocal FFT : Originale (cyan) vs Rééchantillonnée"
              subtitle={
                antiAliasing
                  ? `Filtre anti-repliement ON · Coupure à ${(simFe / 2000).toFixed(2)} kHz`
                  : `Rouge = composantes repliées dans [0 ; ${(simFe / 2000).toFixed(2)} kHz]`
              }
              help={{
                title: 'Spectre FFT de la voix (sans fenêtre)',
                text: 'Trace la distribution des fréquences de la voix. En rouge apparaissent les fausses fréquences créées par repliement lorsque des harmoniques dépassent Fe/2 sans filtrage préalable.',
                tex: 'f_a = |f - k \\cdot F_e|',
              }}
              mode="unilateral"
              freqs={analysis.specOrig.freqs}
              amps={analysis.specOrig.amps}
              primaryColor="#00f0ff"
              secondarySeries={{
                label: `Rééchantillonnée (${(simFe / 1000).toFixed(1)}k)`,
                color: antiAliasing ? '#39ff88' : '#ff3b3b',
                freqs: analysis.specProc.freqs,
                amps: analysis.specProc.amps,
                dashed: false,
              }}
              markers={analysis.harmonicMarkers}
              fs={simFe}
              fSpan={8000}
              dbScale={false}
              height={220}
            />
          ) : (
            <div className="glass-panel rounded-xl p-6 text-center space-y-2">
              <p className="text-sm font-display text-white">
                Enregistrez votre voix, chargez un WAV/MP3 ou cliquez sur la voix de démonstration
              </p>
              <p className="text-xs text-slate-300 max-w-lg mx-auto">
                Comparez ensuite le spectre original et le spectre rééchantillonné (44,1 → 16 → 8 → 4 → 2 kHz) puis écoutez l’effet du filtre anti-repliement.
              </p>
            </div>
          )}

          {/* 3) Spectrogramme avec ? en 3 phrases */}
          <div className="glass-panel rounded-xl p-3.5">
            <div className="flex items-center justify-between mb-2">
              <div className="flex items-center gap-1.5">
                <h3 className="font-display text-xs sm:text-sm font-semibold text-white">
                  3) Spectrogramme (Temps × Fréquence)
                </h3>
                <InfoPopover
                  title="Qu’est-ce qu’un spectrogramme ?"
                  text="L’axe horizontal représente le temps (en secondes) et l’axe vertical représente la fréquence (de 0 à 8 kHz). La couleur indique l’intensité de chaque fréquence (du bleu foncé faible au cyan/jaune intense). Il montre comment le spectre de la voix (fondamentale et formants) évolue au fil du temps."
                />
              </div>
              <span className="text-[11px] font-mono text-slate-400">0 – 8 kHz</span>
            </div>
            <canvas
              ref={spectroCanvasRef}
              width={720}
              height={185}
              className="w-full h-[185px] rounded-lg bg-[#04060e] border border-[#00f0ff]/20 block"
            />
            <div className="flex justify-between text-[10px] font-mono text-slate-400 mt-1.5">
              <span>t = 0 s</span>
              <span>Intensité : bleu (faible) → cyan → jaune (forte)</span>
              <span>{analysis ? `t = ${analysis.durationSec.toFixed(2)} s` : 'Temps →'}</span>
            </div>
          </div>
        </div>
      </div>

      <InterpretationPanel interpretation={liveInterpretation} />
    </div>
  );
};
