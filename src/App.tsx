import { useMemo, useState } from 'react';
import {
  Activity,
  Layers,
  Filter,
  Radio,
  Mic,
} from 'lucide-react';
import { SignalConfig, SynthesisRow } from './dsp/mathEngine';
import { ParticleBackground } from './components/ParticleBackground';
import { Tab1FftLab } from './components/Tab1FftLab';
import { Tab2SynthesisLab } from './components/Tab2SynthesisLab';
import { Tab3LpfLab } from './components/Tab3LpfLab';
import { Tab4SamplingLab } from './components/Tab4SamplingLab';
import { Tab5VoiceStudio } from './components/Tab5VoiceStudio';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';

const TABS = [
  { id: 1, label: '1. Signaux & FFT', icon: Activity },
  { id: 2, label: '2. Synthèse', icon: Layers },
  { id: 3, label: '3. Filtre LPF', icon: Filter },
  { id: 4, label: '4. Échantillonnage', icon: Radio },
  { id: 5, label: '5. Voix', icon: Mic },
];

export default function App() {
  // Onglet 1 par défaut avec paramètres exacts TP2 : Fe = 1000 Hz, N = 10000, carré f0 = 10 Hz
  const [activeTab, setActiveTab] = useState<number>(1);
  const [fe, setFe] = useState<number>(1000);
  const [sampleCount, setSampleCount] = useState<number>(10000);
  const [importedSynthRows, setImportedSynthRows] = useState<SynthesisRow[] | null>(null);

  const [signal, setSignal] = useState<SignalConfig>({
    waveform: 'square',
    amplitude: 1,
    f0: 10,
    dcOffset: 0,
    phaseDeg: 0,
    customFormula: '1*cos(2*pi*1000*t)+2*cos(2*pi*2000*t)+5*cos(2*pi*8000*t)',
    tones: [
      { freq: 1000, amp: 1, phaseDeg: 0 },
      { freq: 2000, amp: 2, phaseDeg: 0 },
      { freq: 8000, amp: 5, phaseDeg: 0 },
    ],
  });

  const handleNavigateTab = (nextTab: number) => {
    setActiveTab(nextTab);
    // Applique les valeurs par défaut des TP : TP2 (Fe=1 kHz, N=10000) vs TP1 (Fe=20 kHz, N=1000)
    if (nextTab >= 1 && nextTab <= 3 && fe >= 5000) {
      setFe(1000);
      setSampleCount(10000);
      setSignal({
        waveform: 'square',
        amplitude: 1,
        f0: 10,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: '1*cos(2*pi*10*t)',
        tones: [{ freq: 10, amp: 1, phaseDeg: 0 }],
      });
    } else if (nextTab === 4 && fe <= 2000 && signal.f0 < 100) {
      setFe(20000);
      setSampleCount(1000);
      setSignal({
        waveform: 'multitone',
        amplitude: 1,
        f0: 1000,
        dcOffset: 0,
        phaseDeg: 0,
        customFormula: '1*cos(2*pi*1000*t)+2*cos(2*pi*2000*t)+5*cos(2*pi*8000*t)',
        tones: [
          { freq: 1000, amp: 1, phaseDeg: 0 },
          { freq: 2000, amp: 2, phaseDeg: 0 },
          { freq: 8000, amp: 5, phaseDeg: 0 },
        ],
      });
    }
  };

  const df = useMemo(() => fe / Math.max(1, sampleCount), [fe, sampleCount]);
  const durationSec = useMemo(() => sampleCount / Math.max(1, fe), [sampleCount, fe]);
  const nyquist = useMemo(() => fe / 2, [fe]);

  return (
    <div className="min-h-screen cyber-bg-gradient text-slate-100 flex flex-col relative">
      <ParticleBackground />

      {/* En-tête cyber avec 5 onglets numérotés */}
      <header className="sticky top-0 z-30 bg-[#05070f]/88 backdrop-blur-md border-b border-[#00f0ff]/20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2.5 flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => handleNavigateTab(1)}
            className="text-left shrink-0 cursor-pointer"
          >
            <span className="font-display text-base sm:text-lg font-extrabold tracking-wider text-white glow-cyan">
              SPECTRUM LAB
            </span>
            <span className="hidden sm:inline-block ml-3 text-xs font-mono text-[#ff8be8]">
              Traitement Numérique du Signal · ENSA
            </span>
          </button>

          <nav className="flex items-center gap-1.5 overflow-x-auto pb-1 xl:pb-0">
            {TABS.map((t) => {
              const Icon = t.icon;
              const active = activeTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => handleNavigateTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-all duration-300 whitespace-nowrap shrink-0 cursor-pointer border ${
                    active
                      ? 'bg-[#00f0ff]/18 border-[#00f0ff] text-[#00f0ff] shadow-[0_0_12px_rgba(0,240,255,0.28)]'
                      : 'bg-[#0b1022]/70 border-white/10 text-slate-300 hover:text-white hover:border-[#ff2bd6]/50'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              );
            })}
            <PWAInstallButton />
          </nav>
        </div>
      </header>

      {/* Contenu principal */}
      <main className="relative z-10 flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-5 pb-16">
        {activeTab === 1 && (
          <Tab1FftLab
            signal={signal}
            onChangeSignal={setSignal}
            fe={fe}
            onChangeFe={setFe}
            sampleCount={sampleCount}
            onChangeSampleCount={setSampleCount}
            onSendToSynthesis={(rows, wf, f0, amp) => {
              setImportedSynthRows(rows);
              setSignal((prev) => ({ ...prev, waveform: wf, f0, amplitude: amp }));
              setActiveTab(2);
            }}
          />
        )}
        {activeTab === 2 && (
          <Tab2SynthesisLab
            signal={signal}
            onChangeSignal={setSignal}
            fe={fe}
            importedRows={importedSynthRows}
          />
        )}
        {activeTab === 3 && (
          <Tab3LpfLab
            signal={signal}
            onChangeSignal={setSignal}
            fe={fe}
            sampleCount={sampleCount}
          />
        )}
        {activeTab === 4 && (
          <Tab4SamplingLab
            signal={signal}
            onChangeSignal={setSignal}
            fe={fe}
            onChangeFe={setFe}
          />
        )}
        {activeTab === 5 && <Tab5VoiceStudio />}
      </main>

      {/* Barre de statut en bas (Règle n°2 : Fe, N, T, Δf, Nyquist) */}
      <footer className="fixed bottom-0 inset-x-0 z-30 bg-[#05070f]/92 backdrop-blur-md border-t border-[#00f0ff]/20">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono tabular-nums">
          <div className="flex flex-wrap items-center gap-4 text-slate-300">
            <span>
              Fe = <strong className="text-[#00f0ff]">{fe} Hz</strong>
            </span>
            <span>
              N = <strong className="text-white">{sampleCount}</strong>
            </span>
            <span>
              T = N/Fe = <strong className="text-[#39ff88]">{durationSec.toFixed(3)} s</strong>
            </span>
            <span>
              Δf = Fe/N = <strong className="text-[#ffd400]">{df.toFixed(3)} Hz</strong>
            </span>
            <span>
              Nyquist = Fe/2 = <strong className="text-[#ff8be8]">{nyquist.toFixed(1)} Hz</strong>
            </span>
          </div>

          <div className="hidden sm:block text-slate-400">
            SPECTRUM LAB · TP1 &amp; TP2 Traitement Numérique du Signal
          </div>
        </div>
      </footer>
      <OfflineIndicator />
    </div>
  );
}
