import {
  MasterRebalanceState,
  TonalTargetProfile,
} from '../types/orbita';
import { clamp, dbToGain } from './dspMath';

const degToRad = (deg: number): number => (deg * Math.PI) / 180;

export const MATCH_BAND_CENTERS_HZ = [60, 140, 320, 750, 1800, 4000, 8500, 14000] as const;

export const TONAL_PROFILES: Record<
  TonalTargetProfile,
  { label: string; description: string; targetBandsDb: [number, number, number, number] }
> = {
  moderno: {
    label: 'Moderno',
    description: 'Subgraves firmes, medios limpios y brillo controlado para streaming.',
    targetBandsDb: [0.5, -0.5, 0.0, 1.0],
  },
  calido: {
    label: 'Cálido',
    description: 'Cuerpo analógico en graves/medios-graves y agudos sedosos.',
    targetBandsDb: [1.5, 1.0, -0.5, -1.2],
  },
  abierto: {
    label: 'Abierto',
    description: 'Claridad vocal y aire en altas frecuencias con graves ligeros.',
    targetBandsDb: [-1.0, 0.0, 1.2, 2.0],
  },
  bajoProfundo: {
    label: 'Bajo profundo',
    description: 'Extensión extra en subgraves y pegada de club o cine.',
    targetBandsDb: [3.0, 0.4, -0.4, 0.6],
  },
};

export interface ReferenceProfilePreset {
  id: string;
  name: string;
  targetLufs: number;
  bandLevelsDb: number[]; // 8 bands matching MATCH_BAND_CENTERS_HZ
}

export const BUILTIN_REFERENCE_PROFILES: ReferenceProfilePreset[] = [
  {
    id: 'ref-pop-moderno',
    name: 'Referencia Pop / Electrónica (-11 LUFS)',
    targetLufs: -11,
    bandLevelsDb: [-16, -18, -22, -23, -21, -20, -22, -26],
  },
  {
    id: 'ref-cine-atmos',
    name: 'Referencia Cine Espacial (-18 LUFS)',
    targetLufs: -18,
    bandLevelsDb: [-17, -20, -23, -24, -23, -24, -27, -31],
  },
  {
    id: 'ref-acustico',
    name: 'Referencia Acústico / Jazz (-15 LUFS)',
    targetLufs: -15,
    bandLevelsDb: [-22, -20, -21, -22, -22, -24, -27, -32],
  },
];

/**
 * Analyzes a raw time-domain mono Float32Array into 8 octave-spaced energy bands (in dBFS)
 * and integrated LUFS approximation using Goertzel DFT probes across frames.
 */
export function analyzeBufferSpectralProfile(
  samples: Float32Array,
  sampleRate: number,
): { bandLevelsDb: number[]; integratedLufs: number } {
  const len = samples.length;
  if (len < 64) {
    return { bandLevelsDb: MATCH_BAND_CENTERS_HZ.map(() => -60), integratedLufs: -70 };
  }

  // RMS / LUFS estimate
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    sumSq += samples[i] * samples[i];
  }
  const meanSq = sumSq / len;
  const integratedLufs = meanSq > 1e-10 ? Number((-0.691 + 10 * Math.log10(meanSq)).toFixed(1)) : -70;

  // Goertzel magnitude across up to 8 evenly spaced analysis windows (512 samples each)
  const winSize = 512;
  const numWindows = Math.min(12, Math.max(1, Math.floor(len / winSize)));
  const stride = Math.max(1, Math.floor((len - winSize) / Math.max(1, numWindows)));
  const energies = new Float64Array(MATCH_BAND_CENTERS_HZ.length);

  for (let w = 0; w < numWindows; w++) {
    const start = w * stride;
    for (let b = 0; b < MATCH_BAND_CENTERS_HZ.length; b++) {
      const freq = Math.min(MATCH_BAND_CENTERS_HZ[b], sampleRate * 0.45);
      const omega = (2 * Math.PI * freq) / sampleRate;
      const coeff = 2 * Math.cos(omega);
      let s0 = 0;
      let s1 = 0;
      let s2 = 0;
      for (let n = 0; n < winSize && start + n < len; n++) {
        // Hann window
        const hann = 0.5 * (1 - Math.cos((2 * Math.PI * n) / (winSize - 1)));
        s0 = samples[start + n] * hann + coeff * s1 - s2;
        s2 = s1;
        s1 = s0;
      }
      const power = s1 * s1 + s2 * s2 - coeff * s1 * s2;
      energies[b] += Math.max(0, power) / (winSize * winSize);
    }
  }

  const bandLevelsDb = Array.from(energies).map((e) => {
    const avg = e / numWindows;
    return Number(clamp(10 * Math.log10(Math.max(1e-10, avg)), -72, 0).toFixed(1));
  });

  return { bandLevelsDb, integratedLufs };
}

/**
 * Computes an 8-band Reference Match EQ delta curve (clamped safely to ±9 dB)
 * aligning the current mix's spectral balance to a reference track's contour.
 */
export function computeReferenceMatchDelta(
  currentBandsDb: number[],
  referenceBandsDb: number[],
): number[] {
  const count = Math.min(currentBandsDb.length, referenceBandsDb.length, MATCH_BAND_CENTERS_HZ.length);
  if (count === 0) return MATCH_BAND_CENTERS_HZ.map(() => 0);

  // Normalize average loudness offset so matching adjusts tonal shape rather than raw volume
  const avgCurr = currentBandsDb.slice(0, count).reduce((a, b) => a + b, 0) / count;
  const avgRef = referenceBandsDb.slice(0, count).reduce((a, b) => a + b, 0) / count;
  const offset = avgRef - avgCurr;

  return Array.from({ length: MATCH_BAND_CENTERS_HZ.length }, (_, i) => {
    if (i >= count) return 0;
    const rawDelta = referenceBandsDb[i] - (currentBandsDb[i] + offset);
    return Number(clamp(rawDelta * 0.72, -9, 9).toFixed(1));
  });
}

/**
 * Computes effective linear gains for the 4 parallel Master Rebalance stem bands:
 * Bass (<180 Hz mono-focused), Vocals (320–3800 Hz Mid-focused),
 * Drums (punchy low-mid + upper transient presence), Other (Side/harmonic bed).
 */
export function computeRebalanceStemGains(state: MasterRebalanceState): {
  vocalsGain: number;
  bassGain: number;
  drumsGain: number;
  otherGain: number;
} {
  if (!state.enabled) {
    return { vocalsGain: 1, bassGain: 1, drumsGain: 1, otherGain: 1 };
  }
  return {
    vocalsGain: dbToGain(clamp(state.vocalsDb, -12, 12)),
    bassGain: dbToGain(clamp(state.bassDb, -12, 12)),
    drumsGain: dbToGain(clamp(state.drumsDb, -12, 12)),
    otherGain: dbToGain(clamp(state.otherDb, -12, 12)),
  };
}

/* --- Multichannel Speaker Layouts (VBAP) & Ambisonics (ACN/SN3D) --- */

export interface SpeakerDef {
  id: string;
  azimuthDeg: number;
  elevationDeg: number;
  isLfe?: boolean;
}

export const SPEAKER_LAYOUTS: Record<'5.1' | '7.1' | '7.1.4' | '9.1.6', SpeakerDef[]> = {
  '5.1': [
    { id: 'L', azimuthDeg: -30, elevationDeg: 0 },
    { id: 'R', azimuthDeg: 30, elevationDeg: 0 },
    { id: 'C', azimuthDeg: 0, elevationDeg: 0 },
    { id: 'LFE', azimuthDeg: 0, elevationDeg: 0, isLfe: true },
    { id: 'Ls', azimuthDeg: -110, elevationDeg: 0 },
    { id: 'Rs', azimuthDeg: 110, elevationDeg: 0 },
  ],
  '7.1': [
    { id: 'L', azimuthDeg: -30, elevationDeg: 0 },
    { id: 'R', azimuthDeg: 30, elevationDeg: 0 },
    { id: 'C', azimuthDeg: 0, elevationDeg: 0 },
    { id: 'LFE', azimuthDeg: 0, elevationDeg: 0, isLfe: true },
    { id: 'Lss', azimuthDeg: -90, elevationDeg: 0 },
    { id: 'Rss', azimuthDeg: 90, elevationDeg: 0 },
    { id: 'Lrs', azimuthDeg: -145, elevationDeg: 0 },
    { id: 'Rrs', azimuthDeg: 145, elevationDeg: 0 },
  ],
  '7.1.4': [
    { id: 'L', azimuthDeg: -30, elevationDeg: 0 },
    { id: 'R', azimuthDeg: 30, elevationDeg: 0 },
    { id: 'C', azimuthDeg: 0, elevationDeg: 0 },
    { id: 'LFE', azimuthDeg: 0, elevationDeg: 0, isLfe: true },
    { id: 'Lss', azimuthDeg: -90, elevationDeg: 0 },
    { id: 'Rss', azimuthDeg: 90, elevationDeg: 0 },
    { id: 'Lrs', azimuthDeg: -145, elevationDeg: 0 },
    { id: 'Rrs', azimuthDeg: 145, elevationDeg: 0 },
    { id: 'Ltf', azimuthDeg: -45, elevationDeg: 45 },
    { id: 'Rtf', azimuthDeg: 45, elevationDeg: 45 },
    { id: 'Ltr', azimuthDeg: -135, elevationDeg: 45 },
    { id: 'Rtr', azimuthDeg: 135, elevationDeg: 45 },
  ],
  '9.1.6': [
    { id: 'L', azimuthDeg: -30, elevationDeg: 0 },
    { id: 'R', azimuthDeg: 30, elevationDeg: 0 },
    { id: 'C', azimuthDeg: 0, elevationDeg: 0 },
    { id: 'LFE', azimuthDeg: 0, elevationDeg: 0, isLfe: true },
    { id: 'Lw', azimuthDeg: -60, elevationDeg: 0 },
    { id: 'Rw', azimuthDeg: 60, elevationDeg: 0 },
    { id: 'Lss', azimuthDeg: -95, elevationDeg: 0 },
    { id: 'Rss', azimuthDeg: 95, elevationDeg: 0 },
    { id: 'Lrs', azimuthDeg: -145, elevationDeg: 0 },
    { id: 'Rrs', azimuthDeg: 145, elevationDeg: 0 },
    { id: 'Ltf', azimuthDeg: -45, elevationDeg: 45 },
    { id: 'Rtf', azimuthDeg: 45, elevationDeg: 45 },
    { id: 'Ltm', azimuthDeg: -90, elevationDeg: 55 },
    { id: 'Rtm', azimuthDeg: 90, elevationDeg: 55 },
    { id: 'Ltr', azimuthDeg: -135, elevationDeg: 45 },
    { id: 'Rtr', azimuthDeg: 135, elevationDeg: 45 },
  ],
};

function dirVec(azDeg: number, elDeg: number): [number, number, number] {
  const az = degToRad(azDeg);
  const el = degToRad(elDeg);
  const cosEl = Math.cos(el);
  return [Math.sin(az) * cosEl, Math.sin(el), Math.cos(az) * cosEl];
}

/**
 * Constant-power 3D Vector-Based Amplitude Panning (VBAP / MDAP) speaker weights
 * for 5.1, 7.1, 7.1.4, and 9.1.6 layouts, with dedicated LFE send gain.
 */
export function computeVbapSpeakerGains(
  azimuthDeg: number,
  elevationDeg: number,
  layout: '5.1' | '7.1' | '7.1.4' | '9.1.6',
  lfeDb = 0,
): number[] {
  const speakers = SPEAKER_LAYOUTS[layout];
  const src = dirVec(azimuthDeg, elevationDeg);
  const rawWeights = speakers.map((spk) => {
    if (spk.isLfe) return 0;
    const sv = dirVec(spk.azimuthDeg, spk.elevationDeg);
    const dot = src[0] * sv[0] + src[1] * sv[1] + src[2] * sv[2];
    // Focused cosine lobe for crisp VBAP localization across nearest speaker triplet
    return Math.pow(Math.max(0, (dot + 0.15) / 1.15), 4.0);
  });

  // Keep top 3 nearest speakers for clean VBAP triangulation and normalize power to 1
  const indexed = rawWeights
    .map((w, idx) => ({ w, idx }))
    .sort((a, b) => b.w - a.w);
  const kept = new Float64Array(speakers.length);
  let sumSq = 0;
  for (let k = 0; k < Math.min(3, indexed.length); k++) {
    kept[indexed[k].idx] = indexed[k].w;
    sumSq += indexed[k].w * indexed[k].w;
  }

  const norm = sumSq > 1e-10 ? 1 / Math.sqrt(sumSq) : 0;
  const lfeLinear = dbToGain(clamp(lfeDb, -24, 12)) * 0.35;

  return speakers.map((spk, i) => (spk.isLfe ? lfeLinear : kept[i] * norm));
}

/**
 * Ambisonics ACN/SN3D Spherical Harmonics Encoder for Orders 1 (4ch), 2 (9ch), and 3 (16ch).
 * Convention: azimuth=0 Front (+X in Ambisonics), +90 Left (+Y in Ambisonics; note our UI +90=Right so phi = -azimuth).
 */
export function computeAmbisonicsAcnSn3dGains(
  azimuthDeg: number,
  elevationDeg: number,
  order: 1 | 2 | 3,
): number[] {
  // Ambisonics standard phi: positive counter-clockwise (Left), so phi = -azimuthDeg
  const phi = degToRad(-azimuthDeg);
  const theta = degToRad(elevationDeg);

  const cosP = Math.cos(phi);
  const sinP = Math.sin(phi);
  const cos2P = Math.cos(2 * phi);
  const sin2P = Math.sin(2 * phi);
  const cos3P = Math.cos(3 * phi);
  const sin3P = Math.sin(3 * phi);

  const cosT = Math.cos(theta);
  const sinT = Math.sin(theta);
  const cos2T = cosT * cosT;
  const sin2T = sinT * sinT;

  const out: number[] = [
    // Order 0 (ACN 0)
    1,
    // Order 1 (ACN 1, 2, 3 -> Y, Z, X)
    sinP * cosT,
    sinT,
    cosP * cosT,
  ];

  if (order >= 2) {
    const s3_2 = Math.sqrt(3) / 2;
    out.push(
      // ACN 4..8
      s3_2 * sin2P * cos2T,
      Math.sqrt(3) * sinP * sinT * cosT,
      0.5 * (3 * sin2T - 1),
      Math.sqrt(3) * cosP * sinT * cosT,
      s3_2 * cos2P * cos2T,
    );
  }

  if (order >= 3) {
    const s5_8 = Math.sqrt(5 / 8);
    const s15_2 = Math.sqrt(15) / 2;
    const s3_8 = Math.sqrt(3 / 8);
    out.push(
      // ACN 9..15
      s5_8 * sin3P * cos2T * cosT,
      s15_2 * sin2P * sinT * cos2T,
      s3_8 * sinP * cosT * (5 * sin2T - 1),
      0.5 * sinT * (5 * sin2T - 3),
      s3_8 * cosP * cosT * (5 * sin2T - 1),
      s15_2 * cos2P * sinT * cos2T,
      s5_8 * cos3P * cos2T * cosT,
    );
  }

  return out;
}
