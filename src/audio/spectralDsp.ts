import { EqBand, EqFilterType, MAX_EQ_BANDS } from '../types/orbita';
import { clamp } from './dspMath';

export const EQ_MIN_HZ = 20;
export const EQ_MAX_HZ = 20000;
export const EQ_MIN_DB = -24;
export const EQ_MAX_DB = 24;

export const UNMASKING_CENTERS_HZ = [160, 380, 820, 1800, 3800, 7600] as const;

export function mapEqTypeToBiquad(type: EqFilterType): BiquadFilterType {
  switch (type) {
    case 'bell':
      return 'peaking';
    case 'lowshelf':
      return 'lowshelf';
    case 'highshelf':
      return 'highshelf';
    case 'lowcut':
      return 'highpass';
    case 'highcut':
      return 'lowpass';
    case 'notch':
      return 'notch';
  }
}

export function freqToNormX(freqHz: number): number {
  const f = clamp(freqHz, EQ_MIN_HZ, EQ_MAX_HZ);
  return Math.log10(f / EQ_MIN_HZ) / Math.log10(EQ_MAX_HZ / EQ_MIN_HZ);
}

export function normXToFreq(normX: number): number {
  const t = clamp(normX, 0, 1);
  return Number((EQ_MIN_HZ * Math.pow(EQ_MAX_HZ / EQ_MIN_HZ, t)).toFixed(1));
}

export function gainToNormY(gainDb: number): number {
  return 1 - (clamp(gainDb, EQ_MIN_DB, EQ_MAX_DB) - EQ_MIN_DB) / (EQ_MAX_DB - EQ_MIN_DB);
}

export function normYToGain(normY: number): number {
  const t = clamp(1 - normY, 0, 1);
  return Number((EQ_MIN_DB + t * (EQ_MAX_DB - EQ_MIN_DB)).toFixed(1));
}

/**
 * Computes exact digital biquad magnitude response in dB at frequency `freqHz`
 * for a single EQ band using RBJ audio EQ cookbook formulas.
 */
export function evaluateBandResponseDb(
  band: EqBand,
  freqHz: number,
  sampleRate = 48000,
  dynamicOffsetDb = 0,
): number {
  if (!band.enabled) return 0;

  const f0 = clamp(band.frequency, EQ_MIN_HZ, Math.min(EQ_MAX_HZ, sampleRate * 0.45));
  const f = clamp(freqHz, EQ_MIN_HZ, sampleRate * 0.48);
  const w0 = (2 * Math.PI * f0) / sampleRate;
  const w = (2 * Math.PI * f) / sampleRate;
  const q = clamp(band.q, 0.25, 18);
  const gainDb = clamp(band.gainDb + dynamicOffsetDb, -30, 30);

  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * q);
  const A = Math.pow(10, gainDb / 40);

  let b0 = 1;
  let b1 = 0;
  let b2 = 0;
  let a0 = 1;
  let a1 = 0;
  let a2 = 0;

  if (band.type === 'bell') {
    b0 = 1 + alpha * A;
    b1 = -2 * cosW0;
    b2 = 1 - alpha * A;
    a0 = 1 + alpha / A;
    a1 = -2 * cosW0;
    a2 = 1 - alpha / A;
  } else if (band.type === 'lowshelf') {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 - (A - 1) * cosW0 + sqA);
    b1 = 2 * A * (A - 1 - (A + 1) * cosW0);
    b2 = A * (A + 1 - (A - 1) * cosW0 - sqA);
    a0 = A + 1 + (A - 1) * cosW0 + sqA;
    a1 = -2 * (A - 1 + (A + 1) * cosW0);
    a2 = A + 1 + (A - 1) * cosW0 - sqA;
  } else if (band.type === 'highshelf') {
    const sqA = 2 * Math.sqrt(A) * alpha;
    b0 = A * (A + 1 + (A - 1) * cosW0 + sqA);
    b1 = -2 * A * (A - 1 + (A + 1) * cosW0);
    b2 = A * (A + 1 + (A - 1) * cosW0 - sqA);
    a0 = A + 1 - (A - 1) * cosW0 + sqA;
    a1 = 2 * (A - 1 - (A + 1) * cosW0);
    a2 = A + 1 - (A - 1) * cosW0 - sqA;
  } else if (band.type === 'lowcut') {
    b0 = (1 + cosW0) / 2;
    b1 = -(1 + cosW0);
    b2 = (1 + cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (band.type === 'highcut') {
    b0 = (1 - cosW0) / 2;
    b1 = 1 - cosW0;
    b2 = (1 - cosW0) / 2;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  } else if (band.type === 'notch') {
    b0 = 1;
    b1 = -2 * cosW0;
    b2 = 1;
    a0 = 1 + alpha;
    a1 = -2 * cosW0;
    a2 = 1 - alpha;
  }

  // Evaluate |H(e^jw)|^2
  const cosW = Math.cos(w);
  const sinW = Math.sin(w);
  const cos2W = Math.cos(2 * w);
  const sin2W = Math.sin(2 * w);

  const numRe = b0 + b1 * cosW + b2 * cos2W;
  const numIm = -(b1 * sinW + b2 * sin2W);
  const denRe = a0 + a1 * cosW + a2 * cos2W;
  const denIm = -(a1 * sinW + a2 * sin2W);

  const numMagSq = numRe * numRe + numIm * numIm;
  const denMagSq = Math.max(1e-18, denRe * denRe + denIm * denIm);
  const mag = Math.sqrt(Math.max(1e-12, numMagSq / denMagSq));
  return clamp(20 * Math.log10(mag), -36, 36);
}

/**
 * Computes combined magnitude response curve in dB across an array of frequencies.
 */
export function evaluateEqCurveDb(
  bands: EqBand[],
  frequencies: number[],
  sampleRate = 48000,
  dynamicOffsets?: Record<string, number>,
): number[] {
  return frequencies.map((freq) => {
    let total = 0;
    for (const band of bands) {
      if (!band.enabled) continue;
      total += evaluateBandResponseDb(band, freq, sampleRate, dynamicOffsets?.[band.id] ?? 0);
    }
    return clamp(total, -30, 30);
  });
}

/**
 * Computes Dynamic EQ modulation gain (in dB) when local spectrum energy exceeds threshold.
 */
export function computeDynamicEqOffsetDb(band: EqBand, measuredBandDb: number): number {
  if (!band.enabled || !band.dynamicEnabled) return 0;
  const overDb = measuredBandDb - band.dynamicThresholdDb;
  if (overDb <= 0) return 0;
  const ratio = clamp(overDb / 18, 0, 1);
  return Number((band.dynamicRangeDb * ratio).toFixed(2));
}

export interface SketchPoint {
  freqHz: number;
  gainDb: number;
}

/**
 * EQ Sketch solver: takes a freehand drawn frequency/gain polyline and converts it into
 * clean, musically spaced parametric EQ bands (up to `maxNodes`).
 */
export function fitSketchPointsToEqBands(
  rawPoints: SketchPoint[],
  maxNodes = 8,
): EqBand[] {
  if (rawPoints.length < 2) return [];

  const sorted = [...rawPoints]
    .map((p) => ({
      freqHz: clamp(p.freqHz, EQ_MIN_HZ, EQ_MAX_HZ),
      gainDb: clamp(p.gainDb, EQ_MIN_DB, EQ_MAX_DB),
    }))
    .sort((a, b) => a.freqHz - b.freqHz);

  const minLog = Math.log10(sorted[0].freqHz);
  const maxLog = Math.log10(sorted[sorted.length - 1].freqHz);
  const spanOctaves = Math.max(0.25, (maxLog - minLog) / Math.log10(2));
  const nodeCount = clamp(Math.round(spanOctaves * 1.4), 2, Math.min(maxNodes, MAX_EQ_BANDS));

  const bands: EqBand[] = [];
  for (let i = 0; i < nodeCount; i++) {
    const t = nodeCount === 1 ? 0.5 : i / (nodeCount - 1);
    const targetLog = minLog + t * (maxLog - minLog);
    const targetFreq = Math.pow(10, targetLog);

    // Interpolate drawn gain at targetFreq
    let gain = sorted[0].gainDb;
    for (let j = 0; j < sorted.length - 1; j++) {
      const a = sorted[j];
      const b = sorted[j + 1];
      if (targetFreq >= a.freqHz && targetFreq <= b.freqHz) {
        const span = Math.max(1e-6, b.freqHz - a.freqHz);
        const frac = (targetFreq - a.freqHz) / span;
        gain = a.gainDb + (b.gainDb - a.gainDb) * frac;
        break;
      }
    }

    if (Math.abs(gain) < 0.45 && i > 0 && i < nodeCount - 1) continue;

    let type: EqFilterType = 'bell';
    if (i === 0 && targetFreq < 120 && gain < -10) type = 'lowcut';
    else if (i === 0 && targetFreq < 160) type = 'lowshelf';
    else if (i === nodeCount - 1 && targetFreq > 6500 && gain < -10) type = 'highcut';
    else if (i === nodeCount - 1 && targetFreq > 5000) type = 'highshelf';

    bands.push({
      id: `eq-sketch-${Date.now()}-${i}`,
      enabled: true,
      type,
      frequency: Number(targetFreq.toFixed(1)),
      gainDb: Number(clamp(gain, -18, 18).toFixed(1)),
      q: type === 'bell' ? 1.45 : 0.85,
      routing: 'stereo',
      dynamicEnabled: false,
      dynamicThresholdDb: -24,
      dynamicRangeDb: -4,
    });
  }

  return bands.slice(0, MAX_EQ_BANDS);
}

export interface FrequencyCollision {
  freqHz: number;
  severity: number; // 0..1
  suggestedCutDb: number;
}

/**
 * Inter-Track Communication (IPC) collision analyzer:
 * Compares two dB spectra (priority track vs target track) across key musical bands
 * and returns collision hotspots + dynamic unmasking filter cuts.
 */
export function computeFrequencyCollisions(
  prioritySpectrumDb: Float32Array,
  targetSpectrumDb: Float32Array,
  sampleRate: number,
  amountPercent: number,
  maxRangeDb = -6,
): FrequencyCollision[] {
  const bins = Math.min(prioritySpectrumDb.length, targetSpectrumDb.length);
  if (bins < 8) return [];
  const nyquist = sampleRate / 2;
  const amount = clamp(amountPercent, 0, 100) / 100;

  return UNMASKING_CENTERS_HZ.map((centerHz) => {
    const loBin = clamp(Math.floor(((centerHz * 0.72) / nyquist) * bins), 1, bins - 1);
    const hiBin = clamp(Math.ceil(((centerHz * 1.38) / nyquist) * bins), loBin, bins - 1);

    let pSum = 0;
    let tSum = 0;
    let count = 0;
    for (let b = loBin; b <= hiBin; b++) {
      pSum += prioritySpectrumDb[b];
      tSum += targetSpectrumDb[b];
      count++;
    }
    const pAvg = pSum / Math.max(1, count);
    const tAvg = tSum / Math.max(1, count);

    // Normalize -80..0 dBFS to 0..1 energy
    const pEnergy = clamp((pAvg + 75) / 60, 0, 1);
    const tEnergy = clamp((tAvg + 75) / 60, 0, 1);

    // Masking occurs strongly when BOTH priority & target have strong energy in this band
    const overlap = Math.sqrt(pEnergy * tEnergy);
    const severity = clamp((overlap - 0.22) / 0.68, 0, 1);
    const suggestedCutDb = Number((severity * amount * clamp(maxRangeDb, -14, 0)).toFixed(2));

    return {
      freqHz: centerHz,
      severity,
      suggestedCutDb,
    };
  });
}

export interface SpectralResonance {
  freqHz: number;
  excessDb: number;
  cutDb: number;
}

/**
 * Spectral Processing: detects narrow harsh spectral peaks protruding above their local neighborhood
 * and returns gentle dynamic smoothing cuts.
 */
export function detectSpectralResonances(
  spectrumDb: Float32Array,
  sampleRate: number,
  amountPercent: number,
): SpectralResonance[] {
  const bins = spectrumDb.length;
  if (bins < 32 || amountPercent <= 0) return [];
  const nyquist = sampleRate / 2;
  const amount = clamp(amountPercent, 0, 100) / 100;
  const found: SpectralResonance[] = [];

  for (let i = 4; i < bins - 4; i++) {
    const freqHz = (i / bins) * nyquist;
    if (freqHz < 350 || freqHz > 14000) continue;

    const val = spectrumDb[i];
    if (val < -58) continue;

    const localAvg =
      (spectrumDb[i - 4] +
        spectrumDb[i - 3] +
        spectrumDb[i - 2] +
        spectrumDb[i + 2] +
        spectrumDb[i + 3] +
        spectrumDb[i + 4]) /
      6;
    const excess = val - localAvg;

    if (excess > 5.5 && val >= spectrumDb[i - 1] && val >= spectrumDb[i + 1]) {
      const cutDb = -clamp((excess - 4.5) * 0.45 * amount, 0.4, 7.5);
      found.push({
        freqHz: Number(freqHz.toFixed(0)),
        excessDb: Number(excess.toFixed(1)),
        cutDb: Number(cutDb.toFixed(2)),
      });
    }
  }

  return found.sort((a, b) => b.excessDb - a.excessDb).slice(0, 4);
}
