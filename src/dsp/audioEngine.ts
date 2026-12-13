import { decimate } from './mathEngine';

let sharedAudioCtx: AudioContext | null = null;

export function getAudioContext(): AudioContext {
  if (!sharedAudioCtx) {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    sharedAudioCtx = new AudioCtx();
  }
  if (sharedAudioCtx.state === 'suspended') {
    sharedAudioCtx.resume();
  }
  return sharedAudioCtx;
}

/**
 * Joue un aperçu audio du signal temporel généré.
 */
export function playSignalPreview(
  sampleGenerator: (t: number) => number,
  durationSec = 1.1,
  freqMultiplier = 1
): () => void {
  const ctx = getAudioContext();
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);

  let maxAbs = 0.001;
  for (let i = 0; i < length; i++) {
    const val = sampleGenerator((i / sr) * freqMultiplier);
    data[i] = val;
    if (Math.abs(val) > maxAbs) maxAbs = Math.abs(val);
  }

  const fadeSamples = Math.min(Math.floor(sr * 0.03), Math.floor(length / 4));
  const gainScale = 0.28 / maxAbs;
  for (let i = 0; i < length; i++) {
    let env = 1;
    if (i < fadeSamples) env = i / fadeSamples;
    else if (i > length - fadeSamples) env = (length - i) / fadeSamples;
    data[i] = data[i] * gainScale * env;
  }

  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  source.start();

  return () => {
    try {
      source.stop();
    } catch {
      // déjà arrêté
    }
  };
}

/**
 * Simule la décimation d'une voix enregistrée à une fréquence Fe cible,
 * avec filtre anti-repliement ON ou OFF.
 */
export function processVoiceAtSampleRate(
  rawSamples: Float32Array,
  nativeSampleRate: number,
  targetFe: number,
  antiAliasing: boolean
): {
  processed: Float32Array;
  sampledDots: Float64Array;
  sampledTimes: Float64Array;
} {
  const src64 = new Float64Array(rawSamples.length);
  for (let i = 0; i < rawSamples.length; i++) {
    src64[i] = rawSamples[i];
  }

  const { resampledFullRate, decimatedSamples, decimatedTimes } = decimate(
    src64,
    nativeSampleRate,
    targetFe,
    antiAliasing
  );

  const processed = new Float32Array(rawSamples.length);
  for (let i = 0; i < rawSamples.length; i++) {
    processed[i] = resampledFullRate[i];
  }

  return {
    processed,
    sampledDots: decimatedSamples,
    sampledTimes: decimatedTimes,
  };
}

export function playFloat32Buffer(samples: Float32Array, sampleRate: number): () => void {
  const ctx = getAudioContext();
  const buffer = ctx.createBuffer(1, samples.length, sampleRate);
  const channel = buffer.getChannelData(0);
  let maxAbs = 0.01;
  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) > maxAbs) maxAbs = Math.abs(samples[i]);
  }
  const scale = Math.min(1, 0.7 / maxAbs);
  for (let i = 0; i < samples.length; i++) {
    channel[i] = samples[i] * scale;
  }

  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start();
  return () => {
    try {
      src.stop();
    } catch {
      // ignoré
    }
  };
}
