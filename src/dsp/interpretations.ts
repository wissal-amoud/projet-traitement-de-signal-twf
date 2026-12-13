// ============================================================================
// MODULE D'INTERPRÉTATIONS AUTOMATIQUES ET DYNAMIQUES — SPECTRUM LAB
// Génère en direct les interprétations à partir des valeurs numériques réelles :
//   - interpret_signal (Onglet 1 — FFT TP2 partie 1)
//   - interpret_synthesis (Onglet 2 — Synthèse TP2 partie 2)
//   - interpret_lpf (Onglet 3 — Filtre Passe-Bas TP2 partie 3)
//   - interpret_sampling (Onglet 4 — Échantillonnage & Shannon TP1)
//   - interpret_voice (Onglet 5 — Voix)
// Format strict : 1) Domaine temporel, 2) Domaine fréquentiel, 3) Conclusion.
// ============================================================================

import {
  FilterMode,
  SamplingAnalysis,
  SignalConfig,
  SynthesisRow,
  aliasFrequency,
} from './mathEngine';

export interface StructuredInterpretation {
  tabId: string;
  tabTitle: string;
  simpleText: string; // 3 phrases pour le Mode simple
  temporal: string; // 1) Domaine temporel
  spectral: string; // 2) Domaine fréquentiel
  conclusion: string; // 3) Conclusion
  scenarioOneLiner?: string;
}

/** Formate un nombre avec 2 à 3 chiffres significatifs */
function fmt(val: number, decimals = 2): string {
  if (!Number.isFinite(val)) return '0';
  if (Math.abs(val) >= 1000) return Math.round(val).toString();
  if (Math.abs(val) >= 100) return val.toFixed(1);
  if (Math.abs(val) >= 10) return val.toFixed(Math.min(2, decimals));
  return val.toFixed(decimals);
}

const interpretationRegistry = new Map<string, StructuredInterpretation>();

export function registerInterpretation(entry: StructuredInterpretation): void {
  interpretationRegistry.set(entry.tabId, entry);
}

export function exportAllInterpretationsMarkdown(): string {
  const orderedIds = ['tab1', 'tab2', 'tab3', 'tab4', 'tab5'];
  const sections: string[] = [
    '# SPECTRUM LAB — Interprétations automatiques (TP TNS)\n',
    `Généré le ${new Date().toLocaleString('fr-FR')}\n`,
  ];

  for (const id of orderedIds) {
    const item = interpretationRegistry.get(id);
    if (!item) continue;
    sections.push(`## ${item.tabTitle}\n`);
    if (item.scenarioOneLiner) {
      sections.push(`> **Cas actif :** ${item.scenarioOneLiner}\n`);
    }
    sections.push(`1. **Domaine temporel :** ${item.temporal}`);
    sections.push(`2. **Domaine fréquentiel :** ${item.spectral}`);
    sections.push(`3. **Conclusion :** ${item.conclusion}\n`);
  }

  return sections.join('\n');
}

export function formatInterpretationPlainText(
  interp: StructuredInterpretation,
  detailed: boolean
): string {
  if (!detailed) {
    return interp.simpleText;
  }
  const lines = [
    `[${interp.tabTitle}]`,
    ...(interp.scenarioOneLiner ? [`Cas actif : ${interp.scenarioOneLiner}`] : []),
    `1) Domaine temporel : ${interp.temporal}`,
    `2) Domaine fréquentiel : ${interp.spectral}`,
    `3) Conclusion : ${interp.conclusion}`,
  ];
  return lines.join('\n');
}

// ============================================================================
// 1) ONGLET 1 — FFT (TP2 PARTIE 1)
// ============================================================================
export interface SignalInterpretInput {
  signal: SignalConfig;
  fe: number;
  N: number;
  fftSize: number;
  rows: Array<{
    rank: number;
    freq: number;
    measured: number;
    theory: number | null;
    errorPct: number | null;
  }>;
}

export function interpret_signal(input: SignalInterpretInput): StructuredInterpretation {
  const { signal, fe, N, rows } = input;
  const f0 = signal.f0;
  const A = signal.amplitude;
  const periodMs = 1000 / Math.max(0.1, f0);
  const Tsec = N / Math.max(1, fe);
  const df = fe / Math.max(1, N);
  const nyquist = fe / 2;

  const wfNames: Record<string, string> = {
    sine: 'sinusoïdal',
    triangle: 'triangulaire',
    square: 'carré',
    sawtooth: 'en dent de scie',
    multitone: 'multi-tons',
    custom: 'personnalisé',
  };
  const wfLabel = wfNames[signal.waveform] ?? signal.waveform;

  const theoreticalRanks =
    signal.waveform === 'triangle' || signal.waveform === 'square'
      ? [1, 3, 5, 7, 9, 11]
      : signal.waveform === 'sawtooth'
      ? [1, 2, 3, 4, 5, 6, 7, 8, 9]
      : [1];

  let aliasingAlert = '';
  for (const r of theoreticalRanks) {
    const fHarm = r * f0;
    if (fHarm > nyquist) {
      const { fa, k } = aliasFrequency(fHarm, fe);
      aliasingAlert = ` Alerte Nyquist : l’harmonique ${r} à ${fmt(fHarm, 0)} Hz dépasse Fe/2 = ${fmt(
        nyquist,
        0
      )} Hz et se replie sur fa = |${fmt(fHarm, 0)} − ${k}×${fe}| = ${fmt(fa, 0)} Hz.`;
      break;
    }
  }

  const rowsText = rows
    .slice(0, 4)
    .map((r) => {
      const th = r.theory !== null ? ` (théorie ${fmt(r.theory, 3)} V, écart ${fmt(r.errorPct ?? 0, 1)}%)` : '';
      return `H${r.rank} (${fmt(r.freq, 0)} Hz) = ${fmt(r.measured, 3)} V${th}`;
    })
    .join(' ; ');

  let temporal = '';
  let spectral = '';
  let conclusion = '';

  if (signal.waveform === 'sine') {
    temporal = `Le signal ${wfLabel} x(t) oscille périodiquement entre +${fmt(A, 2)} V et −${fmt(
      A,
      2
    )} V avec une période T₀ = 1/f₀ = ${fmt(periodMs, 2)} ms à f₀ = ${fmt(f0, 0)} Hz (durée d’acquisition T = N/Fe = ${fmt(
      Tsec,
      2
    )} s).`;
    spectral = `Avec une résolution Δf = Fe/N = ${fe}/${N} = ${fmt(
      df,
      3
    )} Hz et sans fenêtre, le spectre unilatéral montre une seule raie à f₀ = ${fmt(
      f0,
      0
    )} Hz d’amplitude mesurée ${fmt(rows[0]?.measured ?? A, 3)} V (théorie A = ${fmt(
      A,
      2
    )} V, écart ${fmt(rows[0]?.errorPct ?? 0, 1)}%), sans harmoniques.${aliasingAlert}`;
    conclusion = `Le sinus est monochromatique (1 seule raie). Quand f₀ change, la raie se décale en fréquence mais son amplitude reste égale à ${fmt(
      A,
      2
    )} V car elle dépend de la forme et non de f₀.`;
  } else if (signal.waveform === 'triangle') {
    const a1Th = (8 * A) / (Math.PI * Math.PI);
    temporal = `Le signal ${wfLabel} alterne des pentes linéaires d’amplitude A = ${fmt(
      A,
      2
    )} V et de période T₀ = ${fmt(periodMs, 2)} ms sur T = ${fmt(Tsec, 2)} s ; sa forme reste douce, proche d’un sinus.`;
    spectral = `Le spectre (Δf = ${fmt(df, 3)} Hz) relève la fondamentale A₁ = 8A/π² ≈ ${fmt(
      a1Th,
      3
    )} V à ${fmt(f0, 0)} Hz et uniquement des harmoniques impaires en 1/i² (${rowsText}). Les harmoniques paires sont absentes.${aliasingAlert}`;
    conclusion = `La décroissance rapide en 1/i² explique pourquoi le triangle ressemble à un sinus. Décaler f₀ déplace les raies sans modifier leurs amplitudes théoriques.`;
  } else if (signal.waveform === 'square') {
    const a1Th = (4 * A) / Math.PI;
    temporal = `Le signal ${wfLabel} commute entre +${fmt(A, 2)} V et −${fmt(
      A,
      2
    )} V toutes les T₀/2 = ${fmt(periodMs / 2, 2)} ms sur T = ${fmt(Tsec, 2)} s, avec des fronts verticaux raides.`;
    spectral = `Le spectre (Δf = ${fmt(df, 3)} Hz) révèle la fondamentale A₁ = 4A/π ≈ ${fmt(
      a1Th,
      3
    )} V à ${fmt(f0, 0)} Hz et des harmoniques impaires décroissant lentement en 1/i (${rowsText}), sans harmoniques paires.${aliasingAlert}`;
    conclusion = `La décroissance lente en 1/i maintient des harmoniques élevées nécessaires aux fronts raides du carré. Changer f₀ décale le spectre sans changer les amplitudes.`;
  } else if (signal.waveform === 'sawtooth') {
    const a1Th = (2 * A) / Math.PI;
    temporal = `La dent de scie monte linéairement de −${fmt(A, 2)} V à +${fmt(
      A,
      2
    )} V puis retombe brutalement à chaque période T₀ = ${fmt(periodMs, 2)} ms (T = ${fmt(Tsec, 2)} s).`;
    spectral = `Contrairement au carré et au triangle, la dent de scie possède toutes les harmoniques (paires et impaires) en 2A/(π·i), avec A₁ ≈ ${fmt(
      a1Th,
      3
    )} V (${rowsText}), pour Δf = ${fmt(df, 3)} Hz.${aliasingAlert}`;
    conclusion = `Le spectre de la dent de scie est le plus dense car il contient à la fois les harmoniques paires et impaires. Modifier f₀ décale uniquement l’axe des fréquences.`;
  } else {
    temporal = `Le signal ${wfLabel} évolue sur une fenêtre d’observation T = N/Fe = ${fmt(Tsec, 3)} s (N = ${N} échantillons à Fe = ${fe} Hz).`;
    spectral = `Le spectre unilatéral de résolution Δf = ${fmt(df, 3)} Hz isole les raies présentes dans [0 ; ${fmt(
      nyquist,
      0
    )} Hz].${aliasingAlert}`;
    conclusion = `La FFT sans fenêtre restitue fidèlement les amplitudes et fréquences des composantes situées sous Nyquist (${fmt(
      nyquist,
      0
    )} Hz).`;
  }

  const simpleText = `Pour le signal ${wfLabel} (f₀ = ${fmt(f0, 0)} Hz, A = ${fmt(
    A,
    2
  )} V, Fe = ${fe} Hz, N = ${N}), la FFT de résolution Δf = ${fmt(df, 3)} Hz donne A₁ = ${fmt(
    rows[0]?.measured ?? A,
    3
  )} V. ${
    signal.waveform === 'sine'
      ? 'Aucune harmonique n’apparaît.'
      : `Les harmoniques suivent la loi théorique jusqu’à Fe/2 = ${fmt(nyquist, 0)} Hz.`
  }${aliasingAlert || ' Les amplitudes dépendent uniquement de la forme du signal, pas de f₀.'}`;

  const entry: StructuredInterpretation = {
    tabId: 'tab1',
    tabTitle: 'Onglet 1 — FFT (TP2 Partie 1)',
    simpleText,
    temporal,
    spectral,
    conclusion,
  };
  registerInterpretation(entry);
  return entry;
}

// ============================================================================
// 2) ONGLET 2 — SYNTHÈSE = COMPOSITION DU SIGNAL (TP2 PARTIE 2)
// ============================================================================
export interface SynthesisInterpretInput {
  waveform: SignalConfig['waveform'];
  f0: number;
  amplitude: number;
  activeRows: SynthesisRow[];
  dcOffset: number;
  rmsError: number;
}

export function interpret_synthesis(input: SynthesisInterpretInput): StructuredInterpretation {
  const { waveform, f0, amplitude, activeRows, dcOffset, rmsError } = input;
  const K = activeRows.length;
  const last = activeRows[activeRows.length - 1];
  const fLast = last ? fmt(last.freq, 0) : fmt(f0, 0);
  const aLast = last ? fmt(last.amp, 3) : fmt(amplitude, 3);
  const termsFormula = activeRows
    .slice(0, 4)
    .map((r) => `${fmt(r.amp, 2)}·cos(2π·${fmt(r.freq, 0)}·t)`)
    .join(' + ');

  const isDiscontinuous = waveform === 'square' || waveform === 'sawtooth';

  const temporal =
    K === 0
      ? `Aucune harmonique n’est cochée : le signal synthétisé se limite à la composante continue A₀ = ${fmt(
          dcOffset,
          2
        )} V (erreur efficace ε_RMS = ${fmt(rmsError, 3)} V).`
      : waveform === 'sine'
      ? `Avec K = ${K} terme(s) (${termsFormula}${K > 4 ? ' + …' : ''}), le signal synthétisé se superpose au sinus de référence à f₀ = ${fmt(
          f0,
          0
        )} Hz (ε_RMS = ${fmt(rmsError, 4)} V).`
      : isDiscontinuous
      ? `La composition à K = ${K} ligne(s) actives (dernier terme à ${fLast} Hz, A = ${aLast} V) donne une approximation du signal de référence avec ε_RMS = ${fmt(
          rmsError,
          3
        )} V. On observe des oscillations près des fronts (effet de Gibbs), car on utilise peu d’harmoniques et la somme en cosinus seuls ne reproduit pas les phases exactes.`
      : `Avec K = ${K} ligne(s) actives (jusqu’à ${fLast} Hz, A = ${aLast} V), la courbe synthétisée épouse la forme triangulaire avec une erreur efficace ε_RMS = ${fmt(
          rmsError,
          3
        )} V.`;

  const spectral = `Le spectre de la synthèse affiche exactement les ${K} raie(s) actives du tableau de composition (x(t) = ${
    dcOffset !== 0 ? `${fmt(dcOffset, 2)} + ` : ''
  }${termsFormula || '0'}${K > 4 ? ' + …' : ''}). Chaque case cochée ajoute ou retire instantanément sa raie dans |X_synth(f)|.`;

  const conclusion =
    waveform === 'sine'
      ? `Pour le sinus, un seul terme (f₀ = ${fmt(f0, 0)} Hz, A = ${fmt(
          amplitude,
          2
        )} V) suffit pour retrouver le signal d’origine.`
      : isDiscontinuous
      ? `Pour le carré ou la dent de scie, la synthèse avec K = ${K} termes reste une approximation marquée par l’effet de Gibbs aux discontinuités, faute d’un grand nombre d’harmoniques et des phases d’origine.`
      : `Pour le triangle, quelques harmoniques impaires suffisent à obtenir une bonne approximation car leurs amplitudes décroissent en 1/i².`;

  const simpleText = `La composition additionne K = ${K} cosinus (jusqu’à ${fLast} Hz), donnant une erreur efficace ε_RMS = ${fmt(
    rmsError,
    3
  )} V. ${
    waveform === 'sine'
      ? 'Pour un sinus, 1 seul terme suffit à reconstituer le signal.'
      : isDiscontinuous
      ? 'Les oscillations aux fronts correspondent à l’effet de Gibbs dû au nombre limité d’harmoniques.'
      : 'La décroissance rapide en 1/i² assure une bonne convergence dès quelques termes.'
  } Chaque ligne activée modifie en direct le signal et son spectre.`;

  const entry: StructuredInterpretation = {
    tabId: 'tab2',
    tabTitle: 'Onglet 2 — Synthèse (TP2 Partie 2)',
    simpleText,
    temporal,
    spectral,
    conclusion,
  };
  registerInterpretation(entry);
  return entry;
}

// ============================================================================
// 3) ONGLET 3 — FILTRE PASSE-BAS (TP2 PARTIE 3)
// ============================================================================
export interface LpfInterpretInput {
  signal: SignalConfig;
  fc: number;
  filterMode: FilterMode;
  gainReal: number;
  gainDbReal: number;
  phaseDegReal: number;
  outAmpReal: number;
  outAmpIdeal: number;
  keptHarmonics: string[];
  removedHarmonics: string[];
}

export function interpret_lpf(input: LpfInterpretInput): StructuredInterpretation {
  const {
    signal,
    fc,
    filterMode,
    gainReal,
    gainDbReal,
    phaseDegReal,
    outAmpReal,
    outAmpIdeal,
    keptHarmonics,
    removedHarmonics,
  } = input;
  const f0 = signal.f0;

  let regime = '';
  if (fc < f0 * 0.95) {
    regime = `fc (${fc} Hz) < f₀ (${f0} Hz)`;
  } else if (Math.abs(fc - f0) <= Math.max(0.8, f0 * 0.05)) {
    regime = `fc = f₀ (${fc} Hz, coupure à −3 dB)`;
  } else if (fc < f0 * 5) {
    regime = `fc (${fc} Hz) > f₀ (${f0} Hz) en zone intermédiaire`;
  } else {
    regime = `fc (${fc} Hz) >> f₀ (${f0} Hz) dans la bande passante`;
  }

  const realBehavior = `Le filtre réel 1er ordre H(f) = 1/(1 + j·f/${fc}) atténue à |H(f₀)| = ${fmt(
    gainReal,
    3
  )} (${fmt(gainDbReal, 1)} dB) et déphase de φ = ${fmt(
    phaseDegReal,
    1
  )}° (amplitude de sortie ≈ ${fmt(outAmpReal, 3)} V).`;

  const idealBehavior = `Le filtre IDÉAL applique un gain exact de ${
    f0 <= fc ? '1 (passage intégral sans déphasage)' : '0 (coupure totale)'
  } avec amplitude crête ≈ ${fmt(outAmpIdeal, 3)} V${
    signal.waveform === 'square' || signal.waveform === 'sawtooth'
      ? ' ; la coupure brutale des harmoniques > fc crée des oscillations de Gibbs aux fronts'
      : ''
  }.`;

  const temporal =
    filterMode === 'real'
      ? `Pour ${regime}, ${realBehavior} Augmenter fc rapproche Xout(t) de Xin(t), tandis que baisser fc sous f₀ lisse et retarde la sortie.`
      : filterMode === 'ideal'
      ? `Pour ${regime}, ${idealBehavior}`
      : `Pour ${regime}, comparaison directe : ${realBehavior} En parallèle, ${idealBehavior}`;

  const spectral = `En sortie |Xout(f)|, les harmoniques conservées (≤ ${fc} Hz) sont : ${
    keptHarmonics.length > 0 ? keptHarmonics.join(', ') : 'aucune'
  } ; les harmoniques supprimées ou atténuées (> ${fc} Hz) sont : ${
    removedHarmonics.length > 0 ? removedHarmonics.join(', ') : 'aucune'
  }. Un filtre réel offre une pente progressive (−20 dB/décade) là où l’idéal coupe verticalement à fc = ${fc} Hz.`;

  const conclusion = `Plus fc diminue, plus les hautes fréquences responsables des fronts raides sont éliminées et le signal s’arrondit en sinus ; le filtre réel ajoute en plus un déphasage (−45° à fc = f₀) absent du filtre idéal.`;

  const simpleText = `À fc = ${fc} Hz pour f₀ = ${f0} Hz, le filtre réel donne un gain de ${fmt(
    gainReal,
    3
  )} (${fmt(gainDbReal, 1)} dB) et un déphasage de ${fmt(
    phaseDegReal,
    1
  )}°, alors que l’idéal coupe net à fc sans déphaser. ${
    keptHarmonics.length > 0
      ? `Harmoniques conservées : ${keptHarmonics.slice(0, 3).join(', ')}.`
      : `Même f₀ est au-dessus de fc.`
  } Diminuer fc arrondit le signal vers une sinusoïde.`;

  const entry: StructuredInterpretation = {
    tabId: 'tab3',
    tabTitle: 'Onglet 3 — Filtre Passe-Bas (TP2 Partie 3)',
    simpleText,
    temporal,
    spectral,
    conclusion,
  };
  registerInterpretation(entry);
  return entry;
}

// ============================================================================
// 4) ONGLET 4 — ÉCHANTILLONNAGE & SHANNON (TP1)
// ============================================================================
export interface SamplingInterpretInput {
  signal: SignalConfig;
  fe: number;
  antiAliasing: boolean;
  analysis: SamplingAnalysis;
  scenarioId: string;
}

const SCENARIO_ONE_LINER: Record<string, string> = {
  normal: 'Cas 1 — Spectre normal : une raie à 1 kHz très en dessous de Nyquist (Fe/2 = 10 kHz).',
  resample:
    'Cas 2 — Rééchantillonnage : réduction de Fe vers 8 kHz avec comparaison filtre anti-repliement ON/OFF.',
  respect:
    'Cas 3 — Respect de Shannon : fmax = 8 kHz et Fe = 20 kHz > 16 kHz, les 3 raies (1, 2, 8 kHz) restent intactes.',
  limit:
    'Cas 4 — Limite de Shannon : Fe = 2·fmax, la composante maximale coïncide avec Fe/2 et dépend de la phase.',
  aliasing:
    'Cas 5 — Non-respect de Shannon : Fe < 2·fmax provoque l’entrée des répliques dans [0 ; Fe/2] (et signal constant quand Fe = f0).',
};

export function interpret_sampling(input: SamplingInterpretInput): StructuredInterpretation {
  const { signal, fe, antiAliasing, analysis, scenarioId } = input;
  const fMax = analysis.fMax;
  const nyqRate = analysis.nyquistRate;
  const nyqLimit = analysis.nyquistLimit;
  const margin = analysis.marginRatio;
  const samplesPerPeriodFmax = fe / Math.max(1, fMax);
  const samplesPerPeriodF0 = fe / Math.max(1, signal.f0);

  const replicaCenters = `0, ±${fe} Hz, ±${2 * fe} Hz, ±${3 * fe} Hz`;
  const mappingDetails: string[] = [];
  const collisions: string[] = [];
  const constantCases: string[] = [];

  const trueBaseFreqs = analysis.components
    .filter((c) => c.freq <= nyqLimit + 1e-3)
    .map((c) => Math.round(c.freq));

  for (const c of analysis.components.slice(0, 6)) {
    const { fa, k } = aliasFrequency(c.freq, fe);
    const faRound = Math.round(fa * 10) / 10;
    if (antiAliasing && c.freq > nyqLimit + 1e-3) {
      mappingDetails.push(`${fmt(c.freq, 0)} Hz → coupée (anti-repliement ON)`);
    } else {
      mappingDetails.push(
        `${fmt(c.freq, 0)} Hz → |${fmt(c.freq, 0)} − ${k}×${fe}| = ${fmt(faRound, 0)} Hz`
      );
      if (c.freq > nyqLimit + 1e-3) {
        if (Math.abs(faRound) < 1) {
          constantCases.push(
            `${fmt(c.freq, 0)} Hz se replie sur 0 Hz (1 seul échantillon par période ⇒ signal constant !)`
          );
        } else if (trueBaseFreqs.some((tf) => Math.abs(tf - faRound) < 2)) {
          collisions.push(
            `collision : ${fmt(c.freq, 0)} Hz se replie sur ${fmt(faRound, 0)} Hz et se confond avec une raie existante`
          );
        }
      }
    }
  }

  const temporal =
    analysis.status === 'aliasing'
      ? `On prélève ${fmt(samplesPerPeriodFmax, 2)} échantillon(s) par période de fmax = ${fmt(
          fMax,
          0
        )} Hz (${fmt(
          samplesPerPeriodF0,
          2
        )} éch./période à f₀). Avec moins de 2 points par cycle rapide, les échantillons dessinent une oscillation apparente plus lente${
          constantCases.length > 0 ? ' (ou un niveau constant si f = Fe)' : ''
        }.`
      : analysis.status === 'shannon_limit'
      ? `À la limite Fe = 2·fmax (${fmt(
          samplesPerPeriodFmax,
          2
        )} éch./période à fmax), seuls 2 échantillons sont prélevés par période : l’amplitude échantillonnée vaut ±A à φ₀ = 0° mais s’annule à φ₀ = 90°.`
      : `On prélève ${fmt(samplesPerPeriodFmax, 2)} échantillons par période de fmax (≥ 2, soit ${fmt(
          samplesPerPeriodF0,
          2
        )} à f₀), ce qui suffit à capturer fidèlement l’évolution de x(t).`;

  const extras = [...constantCases, ...collisions].join(' ; ');
  const spectral = `${analysis.statusLabel} (Fe = ${fe} Hz, fmax = ${fmt(fMax, 0)} Hz, 2·fmax = ${fmt(
    nyqRate,
    0
  )} Hz, Nyquist = ${fmt(nyqLimit, 0)} Hz, marge = ${fmt(
    margin,
    2
  )}×). L’échantillonnage périodise X(f) autour de ${replicaCenters}. Correspondances fa = |f − k·Fe| : ${mappingDetails.join(
    ' ; '
  )}.${extras ? ` Cas remarquable : ${extras}.` : ''}`;

  const minFeRec = Math.ceil((nyqRate * 1.1) / 1000) * 1000;
  const conclusion =
    analysis.status === 'aliasing'
      ? `Pour supprimer le repliement, il faut augmenter Fe au-delà de 2·fmax (ex. ≥ ${minFeRec} Hz) ou placer un filtre passe-bas anti-repliement à fc ≤ ${fmt(
          nyqLimit,
          0
        )} Hz avant d’échantillonner.`
      : antiAliasing && fe < nyqRate
      ? `Le filtre anti-repliement protège la bande [0 ; ${fmt(
          nyqLimit,
          0
        )} Hz] de tout aliasing, en supprimant les composantes > Fe/2 avant numérisation.`
      : `Le critère de Shannon (Fe > 2·fmax) est respecté : les répliques k·Fe restent disjointes et aucune fausse fréquence n’apparaît.`;

  const firstAliased = analysis.aliasedComponents[0];
  const simpleText = `${analysis.statusLabel} : avec fmax = ${fmt(fMax, 0)} Hz et Fe = ${fe} Hz (marge ${fmt(
    margin,
    2
  )}×), les répliques sont centrées sur 0, ±${fe}, ±${2 * fe} Hz. ${
    firstAliased && !antiAliasing
      ? `La composante ${firstAliased.originalFreq} Hz se replie sur ${firstAliased.apparentFreq} Hz.`
      : `Aucune raie ne se replie dans [0 ; ${fmt(nyqLimit, 0)} Hz].`
  } ${conclusion}`;

  const entry: StructuredInterpretation = {
    tabId: 'tab4',
    tabTitle: 'Onglet 4 — Échantillonnage & Shannon (TP1)',
    simpleText,
    temporal,
    spectral,
    conclusion,
    scenarioOneLiner: SCENARIO_ONE_LINER[scenarioId],
  };
  registerInterpretation(entry);
  return entry;
}

// ============================================================================
// 5) ONGLET 5 — VOIX (BONUS)
// ============================================================================
export interface VoiceInterpretInput {
  hasVoice: boolean;
  nativeSr: number;
  simFe: number;
  antiAliasing: boolean;
  detectedF0: number | null;
  dominantFreq: number | null;
}

export function interpret_voice(input: VoiceInterpretInput): StructuredInterpretation {
  const { hasVoice, nativeSr, simFe, antiAliasing, detectedF0, dominantFreq } = input;

  if (!hasVoice) {
    const emptyMsg =
      'Enregistrez votre voix (3 à 10 s) ou importez un fichier WAV/MP3 pour analyser sa fréquence fondamentale, son spectrogramme et l’effet de Fe simulée.';
    const entry: StructuredInterpretation = {
      tabId: 'tab5',
      tabTitle: 'Onglet 5 — Voix',
      simpleText: emptyMsg,
      temporal: emptyMsg,
      spectral: `En attente d’un signal audio (Nyquist simulé actuel = ${fmt(simFe / 2, 0)} Hz).`,
      conclusion: emptyMsg,
    };
    registerInterpretation(entry);
    return entry;
  }

  const nyqSim = simFe / 2;
  const f0Str = detectedF0 ? `${detectedF0} Hz` : 'non détectée';
  const domFreq = dominantFreq ?? 0;

  const temporal = `Le signal acquis à Fe_micro = ${(nativeSr / 1000).toFixed(
    1
  )} kHz est rééchantillonné à Fe simulée = ${(simFe / 1000).toFixed(1)} kHz (Nyquist = ${fmt(
    nyqSim,
    0
  )} Hz). ${
    antiAliasing
      ? 'Avec le filtre anti-repliement ON, l’onde est lissée avant sous-échantillonnage.'
      : 'Avec le filtre OFF, le sous-échantillonnage crée des marches d’escalier et des composantes repliées audibles.'
  }`;

  const spectral = `Fréquence fondamentale détectée : f₀ = ${f0Str}, bande dominante vers ${domFreq} Hz. ${
    antiAliasing
      ? `Les fréquences au-delà de Fe/2 = ${fmt(nyqSim, 0)} Hz sont coupées avant décimation : plus de raies repliées en rouge.`
      : `Les composantes vocales comprises entre ${fmt(nyqSim, 0)} Hz et ${fmt(
          simFe,
          0
        )} Hz se replient en rouge dans [0 ; ${fmt(nyqSim, 0)} Hz] (son métallique).`
  }`;

  const conclusion = antiAliasing
    ? `Le filtre anti-repliement supprime l’aliasing vocal à Fe = ${(simFe / 1000).toFixed(
        1
      )} kHz au prix d’un léger étouffement des aigus (> ${fmt(nyqSim, 0)} Hz).`
    : `En baissant Fe simulée (16 → 8 → 4 → 2 kHz) sans filtre, l’aliasing devient très audible sur les consonnes aiguës et les harmoniques.`;

  const simpleText = `Voix analysée à Fe_micro = ${(nativeSr / 1000).toFixed(
    1
  )} kHz (f₀ = ${f0Str}, bande dominante ${domFreq} Hz). À Fe simulée = ${(simFe / 1000).toFixed(
    1
  )} kHz (Nyquist = ${fmt(nyqSim, 0)} Hz), ${
    antiAliasing
      ? 'le filtre ON coupe les aigus sans aliasing.'
      : 'le filtre OFF replie les hautes fréquences en rouge dans la bande audible.'
  } ${conclusion}`;

  const entry: StructuredInterpretation = {
    tabId: 'tab5',
    tabTitle: 'Onglet 5 — Voix',
    simpleText,
    temporal,
    spectral,
    conclusion,
  };
  registerInterpretation(entry);
  return entry;
}
