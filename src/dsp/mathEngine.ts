// ============================================================================
// MOTEUR DE CALCUL DSP — SPECTRUM LAB (ENSA · Traitement Numérique du Signal)
// Implémentation maison en TypeScript sans bibliothèque externe de calcul.
// Fonctions séparées conformes aux TP :
//   - fft : FFT radix-2 sans fenêtre (fenêtre « None »), spectre unilatéral
//   - generateSignal : génération temporelle (sinus, triangle, carré, dent de scie, formule)
//   - aliasFrequency : calcul de la fréquence repliée fa = |f − k·Fe|
//   - lpfReal : filtre passe-bas réel du 1er ordre H(f) = 1 / (1 + j·f/fc)
//   - lpfIdeal : filtre passe-bas idéal (gain 1 si f ≤ fc, 0 sinon, déphasage nul)
//   - synthesizeFromTable : composition x(t) = A0 + Σ Ai·cos(2π·fi·t)
//   - decimate : sous-échantillonnage avec filtre anti-repliement optionnel
// ============================================================================

export type WaveformType = 'sine' | 'triangle' | 'square' | 'sawtooth' | 'multitone' | 'custom';
export type FilterMode = 'real' | 'ideal' | 'both';

export interface SignalConfig {
  waveform: WaveformType;
  amplitude: number; // Amplitude A (V)
  f0: number; // Fréquence fondamentale (Hz)
  dcOffset: number; // Composante continue A0 (V)
  phaseDeg: number; // Phase initiale (degrés)
  customFormula: string; // Formule personnalisée saisie par l'utilisateur
  tones: Array<{ freq: number; amp: number; phaseDeg: number }>; // Somme de cosinus
}

export interface HarmonicComponent {
  index: number;
  freq: number;
  amp: number;
  phaseRad: number;
  aliasedFreq?: number;
  isAliased?: boolean;
}

export interface SynthesisRow {
  id: number;
  freq: number;
  amp: number;
  active: boolean;
}

export interface SamplingAnalysis {
  fMax: number;
  nyquistRate: number; // 2 * fMax
  nyquistLimit: number; // Fe / 2
  marginRatio: number; // Fe / (2 * fMax)
  status: 'shannon_ok' | 'shannon_limit' | 'aliasing';
  statusLabel: string;
  explanation: string;
  components: HarmonicComponent[];
  aliasedComponents: Array<{
    originalFreq: number;
    apparentFreq: number;
    amp: number;
    replicaOrder: number;
  }>;
}

export const MAX_SAMPLES = 65536;

/**
 * Parseur mathématique sécurisé (sans eval) pour évaluer x(t).
 * Fonctions et constantes supportées : cos, sin, pi, t, f0, A.
 */
export function compileFormula(formula: string): {
  fn: ((t: number, f0: number, A: number) => number) | null;
  error: string | null;
} {
  const cleaned = formula
    .trim()
    .replace(/pi\s*\(\s*1\s*\)/gi, 'pi')
    .replace(/×/g, '*')
    .replace(/−/g, '-')
    .replace(/,/g, '.');

  if (!cleaned) {
    return { fn: null, error: 'Formule vide.' };
  }

  type Token =
    | { type: 'num'; value: number }
    | { type: 'id'; value: string }
    | { type: 'op'; value: string }
    | { type: 'paren'; value: '(' | ')' };

  const tokens: Token[] = [];
  let i = 0;
  while (i < cleaned.length) {
    const ch = cleaned[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      while (i < cleaned.length && /[0-9.eE]/.test(cleaned[i])) {
        if (
          (cleaned[i] === 'e' || cleaned[i] === 'E') &&
          i + 1 < cleaned.length &&
          (cleaned[i + 1] === '+' || cleaned[i + 1] === '-')
        ) {
          numStr += cleaned[i] + cleaned[i + 1];
          i += 2;
          continue;
        }
        numStr += cleaned[i++];
      }
      const val = Number(numStr);
      if (Number.isNaN(val)) {
        return { fn: null, error: `Nombre invalide : "${numStr}"` };
      }
      tokens.push({ type: 'num', value: val });
      continue;
    }
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < cleaned.length && /[a-zA-Z0-9_]/.test(cleaned[i])) {
        id += cleaned[i++];
      }
      tokens.push({ type: 'id', value: id.toLowerCase() });
      continue;
    }
    if ('+-*/^'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(' || ch === ')') {
      tokens.push({ type: 'paren', value: ch });
      i++;
      continue;
    }
    return { fn: null, error: `Caractère non autorisé : "${ch}"` };
  }

  type AST =
    | { kind: 'num'; value: number }
    | { kind: 'var'; name: string }
    | { kind: 'unary'; op: string; arg: AST }
    | { kind: 'bin'; op: string; left: AST; right: AST }
    | { kind: 'call'; name: string; arg: AST };

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  const parseExpr = (): AST => parseAddSub();

  const parseAddSub = (): AST => {
    let left = parseMulDiv();
    while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseMulDiv();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  };

  const parseMulDiv = (): AST => {
    let left = parsePow();
    while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parsePow();
      left = { kind: 'bin', op, left, right };
    }
    return left;
  };

  const parsePow = (): AST => {
    const base = parseUnary();
    if (peek() && peek().type === 'op' && peek().value === '^') {
      consume();
      const exp = parsePow();
      return { kind: 'bin', op: '^', left: base, right: exp };
    }
    return base;
  };

  const parseUnary = (): AST => {
    if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      return { kind: 'unary', op, arg: parseUnary() };
    }
    return parsePrimary();
  };

  const parsePrimary = (): AST => {
    const tok = peek();
    if (!tok) throw new Error('Expression incomplète.');
    if (tok.type === 'num') {
      consume();
      return { kind: 'num', value: tok.value };
    }
    if (tok.type === 'id') {
      consume();
      if (peek() && peek().type === 'paren' && peek().value === '(') {
        consume();
        const arg = parseExpr();
        const close = peek();
        if (!close || close.type !== 'paren' || close.value !== ')') {
          throw new Error(`Parenthèse fermante manquante après ${tok.value}(...)`);
        }
        consume();
        if (tok.value !== 'cos' && tok.value !== 'sin') {
          throw new Error(`Fonction non autorisée : "${tok.value}" (utilisez cos ou sin)`);
        }
        return { kind: 'call', name: tok.value, arg };
      }
      return { kind: 'var', name: tok.value };
    }
    if (tok.type === 'paren' && tok.value === '(') {
      consume();
      const expr = parseExpr();
      const close = peek();
      if (!close || close.type !== 'paren' || close.value !== ')') {
        throw new Error('Parenthèse fermante ")" manquante.');
      }
      consume();
      return { kind: 'unary', op: '+', arg: expr };
    }
    throw new Error('Syntaxe inattendue.');
  };

  let ast: AST;
  try {
    ast = parseExpr();
    if (pos < tokens.length) throw new Error('Fin de formule invalide.');
  } catch (err) {
    return { fn: null, error: err instanceof Error ? err.message : 'Erreur de syntaxe' };
  }

  const evalAst = (node: AST, t: number, f0: number, A: number): number => {
    switch (node.kind) {
      case 'num':
        return node.value;
      case 'var':
        if (node.name === 't') return t;
        if (node.name === 'f0' || node.name === 'f') return f0;
        if (node.name === 'a') return A;
        if (node.name === 'pi') return Math.PI;
        return 0;
      case 'unary': {
        const v = evalAst(node.arg, t, f0, A);
        return node.op === '-' ? -v : v;
      }
      case 'bin': {
        const l = evalAst(node.left, t, f0, A);
        const r = evalAst(node.right, t, f0, A);
        if (node.op === '+') return l + r;
        if (node.op === '-') return l - r;
        if (node.op === '*') return l * r;
        if (node.op === '/') return r === 0 ? 0 : l / r;
        if (node.op === '^') return Math.pow(l, r);
        return 0;
      }
      case 'call': {
        const x = evalAst(node.arg, t, f0, A);
        return node.name === 'sin' ? Math.sin(x) : Math.cos(x);
      }
    }
  };

  try {
    const testVal = evalAst(ast, 0.001, 10, 1);
    if (!Number.isFinite(testVal)) {
      return { fn: null, error: 'Valeur non finie.' };
    }
  } catch {
    return { fn: null, error: 'Évaluation impossible.' };
  }

  return {
    fn: (t: number, f0: number, A: number) => {
      const val = evalAst(ast, t, f0, A);
      return Number.isFinite(val) ? val : 0;
    },
    error: null,
  };
}

/**
 * Évalue la valeur instantanée du signal x(t) à l'instant t (en secondes).
 */
export function evaluateSignal(
  config: SignalConfig,
  t: number,
  compiledCustom?: ((t: number, f0: number, A: number) => number) | null
): number {
  const { waveform, amplitude, f0, dcOffset, phaseDeg, tones } = config;
  const phaseRad = (phaseDeg * Math.PI) / 180;

  if (waveform === 'custom') {
    return compiledCustom ? dcOffset + compiledCustom(t, f0, amplitude) : dcOffset;
  }

  if (waveform === 'multitone') {
    let sum = dcOffset;
    for (const tone of tones) {
      sum += tone.amp * Math.cos(2 * Math.PI * tone.freq * t + (tone.phaseDeg * Math.PI) / 180);
    }
    return sum;
  }

  const u = f0 * t + phaseRad / (2 * Math.PI);
  const frac = u - Math.floor(u);

  switch (waveform) {
    case 'sine':
      return dcOffset + amplitude * Math.cos(2 * Math.PI * f0 * t + phaseRad);
    case 'triangle':
      return dcOffset + amplitude * (1 - 4 * Math.abs(frac - 0.5));
    case 'square':
      return dcOffset + amplitude * (frac < 0.5 ? 1 : -1);
    case 'sawtooth':
      return dcOffset + amplitude * (2 * frac - 1);
    default:
      return dcOffset;
  }
}

/**
 * Génère N échantillons temporels { t, y } à la fréquence d'échantillonnage fs.
 */
export function generateSignal(
  config: SignalConfig,
  fs: number,
  N: number,
  compiledCustom?: ((t: number, f0: number, A: number) => number) | null
): { t: Float64Array; y: Float64Array } {
  const safeN = Math.min(MAX_SAMPLES, Math.max(2, Math.floor(N)));
  const t = new Float64Array(safeN);
  const y = new Float64Array(safeN);
  const ts = 1 / fs;
  for (let i = 0; i < safeN; i++) {
    const ti = i * ts;
    t[i] = ti;
    y[i] = evaluateSignal(config, ti, compiledCustom);
  }
  return { t, y };
}

/**
 * Retourne la puissance de 2 immédiatement supérieure ou égale à n.
 */
export function nextPow2(n: number): number {
  let p = 1;
  while (p < n) p <<= 1;
  return p;
}

/**
 * Transformée de Fourier Rapide (FFT) Radix-2 en place (sans bibliothèque externe).
 */
export function fftRadix2(re: Float64Array, im: Float64Array, inverse = false): void {
  const n = re.length;
  if (n <= 1) return;

  // Permutation par inversion de bits (bit-reversal)
  let j = 0;
  for (let i = 1; i < n; i++) {
    let bit = n >> 1;
    while (j & bit) {
      j ^= bit;
      bit >>= 1;
    }
    j ^= bit;
    if (i < j) {
      const tr = re[i];
      re[i] = re[j];
      re[j] = tr;
      const ti = im[i];
      im[i] = im[j];
      im[j] = ti;
    }
  }

  const dir = inverse ? 1 : -1;
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const angle = (dir * 2 * Math.PI) / len;
    const wlenRe = Math.cos(angle);
    const wlenIm = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let wRe = 1;
      let wIm = 0;
      for (let k = 0; k < half; k++) {
        const uRe = re[i + k];
        const uIm = im[i + k];
        const vRe = re[i + k + half] * wRe - im[i + k + half] * wIm;
        const vIm = re[i + k + half] * wIm + im[i + k + half] * wRe;

        re[i + k] = uRe + vRe;
        im[i + k] = uIm + vIm;
        re[i + k + half] = uRe - vRe;
        im[i + k + half] = uIm - vIm;

        const nextWRe = wRe * wlenRe - wIm * wlenIm;
        wIm = wRe * wlenIm + wIm * wlenRe;
        wRe = nextWRe;
      }
    }
  }

  if (inverse) {
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
  }
}

export interface SpectrumResult {
  freqs: Float64Array;
  amps: Float64Array; // Spectre unilatéral linéaire : A_i = 2|X[i]|/N, A_0 = |X[0]|/N
  phases: Float64Array;
  df: number;
  fftSize: number;
}

/**
 * Calcule le spectre d'amplitude unilatéral linéaire par FFT radix-2 SANS fenêtre (« None »).
 * Effectue un zero-padding vers la puissance de 2 supérieure si N n'est pas une puissance de 2.
 */
export function fft(samples: Float64Array, fe: number, minFftSize = 0): SpectrumResult {
  const N = Math.min(MAX_SAMPLES, samples.length);
  const fftSize = Math.min(MAX_SAMPLES, Math.max(nextPow2(N), minFftSize));
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);

  for (let i = 0; i < N; i++) {
    re[i] = samples[i];
  }

  fftRadix2(re, im, false);

  const half = fftSize >> 1;
  const freqs = new Float64Array(half + 1);
  const amps = new Float64Array(half + 1);
  const phases = new Float64Array(half + 1);
  const df = fe / fftSize;

  for (let k = 0; k <= half; k++) {
    freqs[k] = k * df;
    const mag = Math.hypot(re[k], im[k]);
    amps[k] = k === 0 || k === half ? mag / N : (2 * mag) / N;
    phases[k] = Math.atan2(im[k], re[k]);
  }

  return { freqs, amps, phases, df, fftSize };
}

/**
 * Calcule la fréquence apparente (repliée) fa = |f − k·Fe| avec k entier le plus proche de f/Fe.
 */
export function aliasFrequency(f: number, fe: number): { fa: number; k: number } {
  if (fe <= 0) return { fa: 0, k: 0 };
  const k = Math.round(f / fe);
  const fa = Math.abs(f - k * fe);
  return { fa, k };
}

/**
 * Réponse fréquentielle du filtre passe-bas réel du 1er ordre : H(f) = 1 / (1 + j·f/fc).
 */
export function lpf1Transfer(freq: number, fc: number): { gain: number; phaseRad: number } {
  if (fc <= 0) return { gain: 0, phaseRad: 0 };
  const r = Math.abs(freq) / fc;
  return {
    gain: 1 / Math.sqrt(1 + r * r),
    phaseRad: -Math.atan(r),
  };
}

/**
 * Filtre passe-bas RÉEL du 1er ordre : H(f) = 1 / (1 + j·f/fc).
 * Atténue progressivement (0,707 à fc) et introduit un déphasage (−45° à fc).
 */
export function lpfReal(samples: Float64Array, fe: number, fc: number): Float64Array {
  const N = Math.min(MAX_SAMPLES, samples.length);
  const fftSize = Math.min(MAX_SAMPLES, nextPow2(N));
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  for (let i = 0; i < N; i++) re[i] = samples[i];

  fftRadix2(re, im, false);
  const df = fe / fftSize;

  for (let k = 0; k < fftSize; k++) {
    const freq = k <= fftSize / 2 ? k * df : (k - fftSize) * df;
    const { gain, phaseRad } = lpf1Transfer(Math.abs(freq), fc);
    const signedPhase = freq >= 0 ? phaseRad : -phaseRad;
    const hRe = gain * Math.cos(signedPhase);
    const hIm = gain * Math.sin(signedPhase);
    const outRe = re[k] * hRe - im[k] * hIm;
    const outIm = re[k] * hIm + im[k] * hRe;
    re[k] = outRe;
    im[k] = outIm;
  }

  fftRadix2(re, im, true);
  return re.slice(0, N);
}

/**
 * Filtre passe-bas IDÉAL : gain = 1 pour |f| ≤ fc, gain = 0 pour |f| > fc, déphasage = 0.
 * Appliqué par masque fréquentiel exact.
 */
export function lpfIdeal(samples: Float64Array, fe: number, fc: number): Float64Array {
  const N = Math.min(MAX_SAMPLES, samples.length);
  const fftSize = Math.min(MAX_SAMPLES, nextPow2(N));
  const re = new Float64Array(fftSize);
  const im = new Float64Array(fftSize);
  for (let i = 0; i < N; i++) re[i] = samples[i];

  fftRadix2(re, im, false);
  const df = fe / fftSize;

  for (let k = 0; k < fftSize; k++) {
    const freqAbs = Math.abs(k <= fftSize / 2 ? k * df : (k - fftSize) * df);
    if (freqAbs > fc + 1e-9) {
      re[k] = 0;
      im[k] = 0;
    }
  }

  fftRadix2(re, im, true);
  return re.slice(0, N);
}

/**
 * Synthèse temporelle à partir du tableau de composition :
 *   x(t) = A0 + Σ Ai·cos(2π·fi·t) sur toutes les lignes actives.
 */
export function synthesizeFromTable(
  rows: SynthesisRow[],
  dcOffset: number,
  tArray: Float64Array
): Float64Array {
  const out = new Float64Array(tArray.length);
  const activeRows = rows.filter((r) => r.active && Number.isFinite(r.freq) && Number.isFinite(r.amp));

  for (let n = 0; n < tArray.length; n++) {
    const t = tArray[n];
    let acc = dcOffset;
    for (let i = 0; i < activeRows.length; i++) {
      acc += activeRows[i].amp * Math.cos(2 * Math.PI * activeRows[i].freq * t);
    }
    out[n] = acc;
  }
  return out;
}

/**
 * Filtre passe-bas anti-repliement utilisé avant décimation (coupure à fc).
 */
export function antiAliasFilter(samples: Float64Array, fe: number, fc: number): Float64Array {
  return lpfIdeal(samples, fe, Math.max(10, fc));
}

/**
 * Décimation d'un signal depuis feOrig vers feNew, avec filtre anti-repliement optionnel.
 * Si antiAliasing = true, filtre passe-bas à fc = feNew / 2 avant sous-échantillonnage.
 */
export function decimate(
  samples: Float64Array,
  feOrig: number,
  feNew: number,
  antiAliasing: boolean
): {
  resampledFullRate: Float64Array;
  decimatedSamples: Float64Array;
  decimatedTimes: Float64Array;
} {
  const conditioned = antiAliasing
    ? antiAliasFilter(samples, feOrig, Math.max(50, feNew * 0.48))
    : samples;

  const step = Math.max(1, feOrig / feNew);
  const resampledFullRate = new Float64Array(samples.length);
  const dots: number[] = [];
  const times: number[] = [];

  let nextIdx = 0;
  let held = conditioned[0] ?? 0;

  for (let i = 0; i < samples.length; i++) {
    if (i >= nextIdx) {
      const idx = Math.min(samples.length - 1, Math.round(nextIdx));
      held = conditioned[idx];
      dots.push(held);
      times.push(idx / feOrig);
      nextIdx += step;
    }
    resampledFullRate[i] = held;
  }

  return {
    resampledFullRate,
    decimatedSamples: Float64Array.from(dots),
    decimatedTimes: Float64Array.from(times),
  };
}

/**
 * Extrait les composantes fréquentielles d'un signal (analytiques ou par FFT pour formule libre).
 */
export function extractHarmonicComponents(
  config: SignalConfig,
  maxHarmonics = 25,
  compiledCustom?: ((t: number, f0: number, A: number) => number) | null
): HarmonicComponent[] {
  const { waveform, amplitude, f0, dcOffset, phaseDeg, tones } = config;
  const basePhase = (phaseDeg * Math.PI) / 180;
  const list: HarmonicComponent[] = [];

  if (Math.abs(dcOffset) > 1e-6) {
    list.push({ index: 0, freq: 0, amp: Math.abs(dcOffset), phaseRad: dcOffset >= 0 ? 0 : Math.PI });
  }

  if (waveform === 'sine') {
    list.push({ index: 1, freq: f0, amp: amplitude, phaseRad: basePhase });
    return list;
  }

  if (waveform === 'multitone') {
    tones.forEach((t, idx) => {
      if (t.amp > 1e-6) {
        list.push({
          index: idx + 1,
          freq: t.freq,
          amp: t.amp,
          phaseRad: (t.phaseDeg * Math.PI) / 180,
        });
      }
    });
    return list.sort((a, b) => a.freq - b.freq);
  }

  if (waveform === 'triangle') {
    for (let k = 1; k <= maxHarmonics; k++) {
      const n = 2 * k - 1;
      list.push({
        index: n,
        freq: n * f0,
        amp: (8 * amplitude) / (Math.PI * Math.PI * n * n),
        phaseRad: n * basePhase,
      });
    }
    return list;
  }

  if (waveform === 'square') {
    for (let k = 1; k <= maxHarmonics; k++) {
      const n = 2 * k - 1;
      list.push({
        index: n,
        freq: n * f0,
        amp: (4 * amplitude) / (Math.PI * n),
        phaseRad: n * basePhase - Math.PI / 2,
      });
    }
    return list;
  }

  if (waveform === 'sawtooth') {
    for (let n = 1; n <= maxHarmonics; n++) {
      list.push({
        index: n,
        freq: n * f0,
        amp: (2 * amplitude) / (Math.PI * n),
        phaseRad: n * basePhase + Math.PI / 2,
      });
    }
    return list;
  }

  // Formule personnalisée : identification des pics par FFT sans fenêtre
  const fsAnalyze = Math.max(50000, f0 * 40);
  const N = 4096;
  const buf = new Float64Array(N);
  for (let i = 0; i < N; i++) {
    buf[i] = evaluateSignal({ ...config, dcOffset: 0 }, i / fsAnalyze, compiledCustom);
  }
  const spec = fft(buf, fsAnalyze, 8192);
  const peaks: HarmonicComponent[] = [];
  for (let k = 1; k < spec.amps.length - 1; k++) {
    if (spec.amps[k] > 0.05 && spec.amps[k] >= spec.amps[k - 1] && spec.amps[k] >= spec.amps[k + 1]) {
      const alpha = spec.amps[k - 1];
      const beta = spec.amps[k];
      const gamma = spec.amps[k + 1];
      const denom = alpha - 2 * beta + gamma;
      const p = Math.abs(denom) > 1e-12 ? (0.5 * (alpha - gamma)) / denom : 0;
      const exactFreq = (k + p) * spec.df;
      if (!peaks.find((pk) => Math.abs(pk.freq - exactFreq) < spec.df * 4)) {
        peaks.push({
          index: peaks.length + 1,
          freq: Math.round(exactFreq * 10) / 10,
          amp: spec.amps[k],
          phaseRad: spec.phases[k],
        });
      }
    }
  }
  return peaks.slice(0, maxHarmonics);
}

/**
 * Analyse de la condition de Shannon-Nyquist (Fe > 2·fmax) et du repliement spectral.
 */
export function analyzeSampling(
  config: SignalConfig,
  fe: number,
  antiAliasingEnabled: boolean,
  compiledCustom?: ((t: number, f0: number, A: number) => number) | null
): SamplingAnalysis {
  const allComponents = extractHarmonicComponents(config, 15, compiledCustom).filter((c) => c.freq > 0);
  const maxAmp = allComponents.reduce((m, c) => Math.max(m, c.amp), 0.001);
  const significant = allComponents.filter((c) => c.amp >= maxAmp * 0.04);
  const fMax = significant.reduce((m, c) => Math.max(m, c.freq), config.f0);

  const nyquistLimit = fe / 2;
  const nyquistRate = 2 * fMax;
  const marginRatio = nyquistRate > 0 ? fe / nyquistRate : 0;

  const aliasedComponents: SamplingAnalysis['aliasedComponents'] = [];
  const analyzedComponents: HarmonicComponent[] = allComponents.map((c) => {
    const isAboveNyquist = c.freq > nyquistLimit + 1e-6;
    const isAtNyquist = Math.abs(c.freq - nyquistLimit) <= Math.max(0.5, nyquistLimit * 0.005);

    if (antiAliasingEnabled && isAboveNyquist) {
      return { ...c, aliasedFreq: c.freq, isAliased: false };
    }

    const { fa, k } = aliasFrequency(c.freq, fe);
    if (isAboveNyquist) {
      aliasedComponents.push({
        originalFreq: c.freq,
        apparentFreq: Math.round(fa * 100) / 100,
        amp: c.amp,
        replicaOrder: k,
      });
    }
    return {
      ...c,
      aliasedFreq: isAboveNyquist ? fa : c.freq,
      isAliased: isAboveNyquist && !isAtNyquist,
    };
  });

  let status: SamplingAnalysis['status'] = 'shannon_ok';
  let statusLabel = '🟢 RESPECT DE SHANNON (Fe > 2·fmax)';
  let explanation =
    'Les répliques centrées sur k·Fe sont séparées : aucune composante ne se replie dans [0 ; Fe/2].';

  if (antiAliasingEnabled && fe < nyquistRate) {
    status = 'shannon_ok';
    statusLabel = '🟢 PROTÉGÉ PAR FILTRE ANTI-REPLIEMENT';
    explanation = `Le filtre passe-bas avant échantillonnage (fc ≤ ${Math.round(
      nyquistLimit
    )} Hz) coupe les composantes > Fe/2 et supprime le repliement.`;
  } else if (Math.abs(fe - nyquistRate) <= Math.max(1, nyquistRate * 0.015)) {
    status = 'shannon_limit';
    statusLabel = '🟠 LIMITE DE SHANNON (Fe = 2·fmax)';
    explanation = `fmax coïncide avec Fe/2 (${nyquistLimit.toFixed(
      0
    )} Hz) : les répliques se touchent et les échantillons dépendent de la phase φ₀.`;
  } else if (fe < nyquistRate) {
    status = 'aliasing';
    statusLabel = '🔴 NON-RESPECT DE SHANNON (Fe < 2·fmax)';
    const first = aliasedComponents[0];
    explanation = first
      ? `Fe (${fe} Hz) < 2·fmax (${Math.round(nyquistRate)} Hz) : ${first.originalFreq} Hz se replie sur ${
          first.apparentFreq
        } Hz.`
      : `Fe (${fe} Hz) < 2·fmax (${Math.round(nyquistRate)} Hz) : chevauchement des répliques.`;
  }

  return {
    fMax,
    nyquistRate,
    nyquistLimit,
    marginRatio,
    status,
    statusLabel,
    explanation,
    components: analyzedComponents,
    aliasedComponents,
  };
}
