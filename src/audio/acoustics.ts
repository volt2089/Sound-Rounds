import { ReverbCategory, WallDistances, WallKey } from '../types/orbita';
import { azimuthToPan, cartesianToPolar, clamp } from './dspMath';

export const SPEED_OF_SOUND_MS = 343.0;
export const MIN_FILTER_HZ = 20;
export const MAX_FILTER_HZ = 20000;

export const WALL_KEYS: readonly WallKey[] = [
  'left',
  'right',
  'front',
  'back',
  'ceiling',
  'floor',
] as const;

export const WALL_LABELS: Record<WallKey, string> = {
  left: 'Izquierda',
  right: 'Derecha',
  front: 'Frente',
  back: 'Atrás',
  ceiling: 'Techo',
  floor: 'Suelo',
};

const WALL_REFLECTIVITY: Record<WallKey, number> = {
  left: 0.82,
  right: 0.82,
  front: 0.8,
  back: 0.78,
  ceiling: 0.72,
  floor: 0.76,
};

export interface ImageSourceTap {
  wall: WallKey;
  active: boolean;
  imagePos: { x: number; y: number; z: number };
  distanceMeters: number;
  delaySec: number;
  gain: number;
  pan: number;
}

/**
 * Computes 1st-order acoustic early reflections using the Image-Source Method
 * across the 6 enclosure walls (left, right, front, back, ceiling, floor).
 * A wall distance of 0 disables that boundary (0 = sin pared / free field).
 */
export function computeImageSources(
  sourcePos: { x: number; y: number; z: number },
  walls: WallDistances,
): ImageSourceTap[] {
  const { x: sx, y: sy, z: sz } = sourcePos;
  const directDist = Math.max(0.1, Math.hypot(sx, sy, sz));

  return WALL_KEYS.map((wall) => {
    const dist = clamp(Number.isFinite(walls[wall]) ? walls[wall] : 0, 0, 30);
    if (dist <= 0.001) {
      return {
        wall,
        active: false,
        imagePos: { x: 0, y: 0, z: 0 },
        distanceMeters: 0,
        delaySec: 0,
        gain: 0,
        pan: 0,
      };
    }

    let ix = sx;
    let iy = sy;
    let iz = sz;

    // Mirror source across each wall plane relative to listener at origin (0, 0, 0)
    switch (wall) {
      case 'left':
        ix = -2 * dist - sx;
        break;
      case 'right':
        ix = 2 * dist - sx;
        break;
      case 'front':
        iz = -2 * dist - sz;
        break;
      case 'back':
        iz = 2 * dist - sz;
        break;
      case 'ceiling':
        iy = 2 * dist - sy;
        break;
      case 'floor':
        iy = -2 * dist - sy;
        break;
    }

    const imageDist = Math.max(0.2, Math.hypot(ix, iy, iz));
    // Physical arrival delay relative to direct path (clamped safely for Web Audio DelayNode)
    const excessDist = Math.max(0.35, Math.abs(imageDist - directDist));
    const delaySec = clamp(excessDist / SPEED_OF_SOUND_MS, 0.001, 0.35);

    // Inverse-distance attenuation scaled by wall acoustic reflectivity
    const refGain = WALL_REFLECTIVITY[wall] * (1.25 / Math.max(1.0, imageDist));
    const gain = clamp(refGain, 0.02, 0.85);

    const polar = cartesianToPolar(ix, iy, iz);
    const pan = azimuthToPan(polar.azimuth);

    return {
      wall,
      active: true,
      imagePos: {
        x: Number(ix.toFixed(3)),
        y: Number(iy.toFixed(3)),
        z: Number(iz.toFixed(3)),
      },
      distanceMeters: Number(imageDist.toFixed(3)),
      delaySec: Number(delaySec.toFixed(5)),
      gain: Number(gain.toFixed(4)),
      pan,
    };
  });
}

/**
 * Logarithmic frequency conversion (20 Hz – 20 kHz) for smooth studio filter sliders.
 */
export function freqToSliderPos(hz: number): number {
  const safe = clamp(hz, MIN_FILTER_HZ, MAX_FILTER_HZ);
  return Math.log(safe / MIN_FILTER_HZ) / Math.log(MAX_FILTER_HZ / MIN_FILTER_HZ);
}

export function sliderPosToFreq(pos: number): number {
  const safe = clamp(pos, 0, 1);
  const hz = MIN_FILTER_HZ * Math.pow(MAX_FILTER_HZ / MIN_FILTER_HZ, safe);
  if (hz < 100) return Math.round(hz);
  if (hz < 1000) return Math.round(hz / 5) * 5;
  return Math.round(hz / 50) * 50;
}

export function formatFreqHz(hz: number): string {
  const safe = clamp(Math.round(hz), MIN_FILTER_HZ, MAX_FILTER_HZ);
  if (safe >= 1000) {
    return `${(safe / 1000).toFixed(safe >= 10000 ? 1 : 2)} kHz`;
  }
  return `${safe} Hz`;
}

export interface ReverbRoomSpec {
  id: string;
  name: string;
  category: ReverbCategory;
  seed: number;
  /** Base RT60 decay time at 100% size (seconds) */
  rt60Sec: number;
  /** Base pre-delay at 100% size (ms) */
  preDelayMs: number;
  /** High-frequency absorption / brightness cutoff (Hz) */
  dampingHz: number;
  /** Relative low-frequency tail decay multiplier (0.55..1.45) */
  lowDecayFactor: number;
  /** Early reflection density / echo spacing character (0.15..1.0) */
  diffusion: number;
  /** Early vs late energy balance (0.1..0.75) */
  earlyMix: number;
  /** Optional slap/flutter echo cadence (ms) for corridors, stairs, alleys */
  flutterMs?: number;
  /** Plate/metallic dispersion shimmer flag */
  isPlate?: boolean;
}

/**
 * Exact catalog of 46 procedural rooms generated entirely on-device:
 * - 11 Salas
 * - 18 Postproducción
 * - 17 Música
 */
export const REVERB_ROOMS: readonly ReverbRoomSpec[] = [
  // === SALAS (11) ===
  {
    id: 'concierto-1',
    name: 'Concierto 1',
    category: 'Salas',
    seed: 101,
    rt60Sec: 2.35,
    preDelayMs: 24,
    dampingHz: 7400,
    lowDecayFactor: 1.18,
    diffusion: 0.9,
    earlyMix: 0.28,
  },
  {
    id: 'concierto-2',
    name: 'Concierto 2',
    category: 'Salas',
    seed: 102,
    rt60Sec: 2.85,
    preDelayMs: 31,
    dampingHz: 6200,
    lowDecayFactor: 1.24,
    diffusion: 0.94,
    earlyMix: 0.24,
  },
  {
    id: 'estudio-grabacion-grande',
    name: 'Estudio de grabación grande',
    category: 'Salas',
    seed: 103,
    rt60Sec: 1.28,
    preDelayMs: 14,
    dampingHz: 8600,
    lowDecayFactor: 1.02,
    diffusion: 0.86,
    earlyMix: 0.36,
  },
  {
    id: 'estudio-grabacion-pequeno',
    name: 'Estudio de grabación pequeño',
    category: 'Salas',
    seed: 104,
    rt60Sec: 0.62,
    preDelayMs: 6,
    dampingHz: 9400,
    lowDecayFactor: 0.92,
    diffusion: 0.8,
    earlyMix: 0.45,
  },
  {
    id: 'salon-real',
    name: 'Salón real',
    category: 'Salas',
    seed: 105,
    rt60Sec: 3.15,
    preDelayMs: 28,
    dampingHz: 7100,
    lowDecayFactor: 1.22,
    diffusion: 0.88,
    earlyMix: 0.3,
  },
  {
    id: 'catedral',
    name: 'Catedral',
    category: 'Salas',
    seed: 106,
    rt60Sec: 4.9,
    preDelayMs: 42,
    dampingHz: 4800,
    lowDecayFactor: 1.38,
    diffusion: 0.95,
    earlyMix: 0.2,
  },
  {
    id: 'iglesia',
    name: 'Iglesia',
    category: 'Salas',
    seed: 107,
    rt60Sec: 3.45,
    preDelayMs: 30,
    dampingHz: 5600,
    lowDecayFactor: 1.28,
    diffusion: 0.91,
    earlyMix: 0.24,
  },
  {
    id: 'capilla',
    name: 'Capilla',
    category: 'Salas',
    seed: 108,
    rt60Sec: 2.15,
    preDelayMs: 18,
    dampingHz: 6800,
    lowDecayFactor: 1.15,
    diffusion: 0.85,
    earlyMix: 0.32,
  },
  {
    id: 'sala-grande',
    name: 'Sala grande',
    category: 'Salas',
    seed: 109,
    rt60Sec: 1.95,
    preDelayMs: 20,
    dampingHz: 7200,
    lowDecayFactor: 1.12,
    diffusion: 0.88,
    earlyMix: 0.3,
  },
  {
    id: 'sala-mediana',
    name: 'Sala mediana',
    category: 'Salas',
    seed: 110,
    rt60Sec: 1.15,
    preDelayMs: 12,
    dampingHz: 8200,
    lowDecayFactor: 1.0,
    diffusion: 0.84,
    earlyMix: 0.38,
  },
  {
    id: 'sala-pequena',
    name: 'Sala pequeña',
    category: 'Salas',
    seed: 111,
    rt60Sec: 0.58,
    preDelayMs: 5,
    dampingHz: 9100,
    lowDecayFactor: 0.94,
    diffusion: 0.78,
    earlyMix: 0.48,
  },

  // === POSTPRODUCCIÓN (18) ===
  {
    id: 'oficina-1',
    name: 'Oficina 1',
    category: 'Postproducción',
    seed: 201,
    rt60Sec: 0.44,
    preDelayMs: 4,
    dampingHz: 6800,
    lowDecayFactor: 0.82,
    diffusion: 0.72,
    earlyMix: 0.56,
  },
  {
    id: 'oficina-2',
    name: 'Oficina 2',
    category: 'Postproducción',
    seed: 202,
    rt60Sec: 0.68,
    preDelayMs: 7,
    dampingHz: 7600,
    lowDecayFactor: 0.88,
    diffusion: 0.74,
    earlyMix: 0.52,
  },
  {
    id: 'estudio-pequeno',
    name: 'Estudio pequeño',
    category: 'Postproducción',
    seed: 203,
    rt60Sec: 0.38,
    preDelayMs: 3.5,
    dampingHz: 8800,
    lowDecayFactor: 0.85,
    diffusion: 0.82,
    earlyMix: 0.54,
  },
  {
    id: 'conferencias',
    name: 'Conferencias',
    category: 'Postproducción',
    seed: 204,
    rt60Sec: 1.05,
    preDelayMs: 11,
    dampingHz: 6400,
    lowDecayFactor: 0.96,
    diffusion: 0.76,
    earlyMix: 0.44,
  },
  {
    id: 'sotano',
    name: 'Sótano',
    category: 'Postproducción',
    seed: 205,
    rt60Sec: 1.48,
    preDelayMs: 9,
    dampingHz: 4200,
    lowDecayFactor: 1.32,
    diffusion: 0.68,
    earlyMix: 0.48,
    flutterMs: 22,
  },
  {
    id: 'cuarto-vacio',
    name: 'Cuarto vacío',
    category: 'Postproducción',
    seed: 206,
    rt60Sec: 1.18,
    preDelayMs: 7,
    dampingHz: 11200,
    lowDecayFactor: 1.04,
    diffusion: 0.62,
    earlyMix: 0.55,
    flutterMs: 17,
  },
  {
    id: 'sala-de-casa',
    name: 'Sala de casa',
    category: 'Postproducción',
    seed: 207,
    rt60Sec: 0.52,
    preDelayMs: 5,
    dampingHz: 5800,
    lowDecayFactor: 0.9,
    diffusion: 0.78,
    earlyMix: 0.52,
  },
  {
    id: 'escalera',
    name: 'Escalera',
    category: 'Postproducción',
    seed: 208,
    rt60Sec: 1.85,
    preDelayMs: 10,
    dampingHz: 10400,
    lowDecayFactor: 1.12,
    diffusion: 0.55,
    earlyMix: 0.52,
    flutterMs: 28,
  },
  {
    id: 'pasillo',
    name: 'Pasillo',
    category: 'Postproducción',
    seed: 209,
    rt60Sec: 1.42,
    preDelayMs: 8,
    dampingHz: 9200,
    lowDecayFactor: 1.05,
    diffusion: 0.58,
    earlyMix: 0.54,
    flutterMs: 24,
  },
  {
    id: 'bano',
    name: 'Baño',
    category: 'Postproducción',
    seed: 210,
    rt60Sec: 0.96,
    preDelayMs: 3.5,
    dampingHz: 13800,
    lowDecayFactor: 0.95,
    diffusion: 0.66,
    earlyMix: 0.6,
    flutterMs: 12,
  },
  {
    id: 'aseo',
    name: 'Aseo',
    category: 'Postproducción',
    seed: 211,
    rt60Sec: 0.56,
    preDelayMs: 2.2,
    dampingHz: 14500,
    lowDecayFactor: 0.86,
    diffusion: 0.62,
    earlyMix: 0.64,
    flutterMs: 8.5,
  },
  {
    id: 'auto-1',
    name: 'Auto 1',
    category: 'Postproducción',
    seed: 212,
    rt60Sec: 0.19,
    preDelayMs: 1.4,
    dampingHz: 4600,
    lowDecayFactor: 0.72,
    diffusion: 0.7,
    earlyMix: 0.7,
  },
  {
    id: 'auto-2',
    name: 'Auto 2',
    category: 'Postproducción',
    seed: 213,
    rt60Sec: 0.27,
    preDelayMs: 2.0,
    dampingHz: 5400,
    lowDecayFactor: 0.78,
    diffusion: 0.72,
    earlyMix: 0.66,
  },
  {
    id: 'cabina',
    name: 'Cabina',
    category: 'Postproducción',
    seed: 214,
    rt60Sec: 0.22,
    preDelayMs: 1.8,
    dampingHz: 5200,
    lowDecayFactor: 0.7,
    diffusion: 0.82,
    earlyMix: 0.65,
  },
  {
    id: 'cine',
    name: 'Cine',
    category: 'Postproducción',
    seed: 215,
    rt60Sec: 0.92,
    preDelayMs: 16,
    dampingHz: 5100,
    lowDecayFactor: 1.08,
    diffusion: 0.88,
    earlyMix: 0.34,
  },
  {
    id: 'almacen',
    name: 'Almacén',
    category: 'Postproducción',
    seed: 216,
    rt60Sec: 2.95,
    preDelayMs: 26,
    dampingHz: 8400,
    lowDecayFactor: 1.24,
    diffusion: 0.72,
    earlyMix: 0.38,
    flutterMs: 42,
  },
  {
    id: 'calle',
    name: 'Calle',
    category: 'Postproducción',
    seed: 217,
    rt60Sec: 1.35,
    preDelayMs: 22,
    dampingHz: 6400,
    lowDecayFactor: 0.86,
    diffusion: 0.5,
    earlyMix: 0.45,
    flutterMs: 56,
  },
  {
    id: 'callejon',
    name: 'Callejón',
    category: 'Postproducción',
    seed: 218,
    rt60Sec: 1.65,
    preDelayMs: 14,
    dampingHz: 7800,
    lowDecayFactor: 0.94,
    diffusion: 0.46,
    earlyMix: 0.56,
    flutterMs: 32,
  },

  // === MÚSICA (17) ===
  {
    id: 'sala-de-estudio',
    name: 'Sala de estudio',
    category: 'Música',
    seed: 301,
    rt60Sec: 1.12,
    preDelayMs: 11,
    dampingHz: 8900,
    lowDecayFactor: 1.04,
    diffusion: 0.88,
    earlyMix: 0.38,
  },
  {
    id: 'escenario',
    name: 'Escenario',
    category: 'Música',
    seed: 302,
    rt60Sec: 1.68,
    preDelayMs: 19,
    dampingHz: 7600,
    lowDecayFactor: 1.12,
    diffusion: 0.85,
    earlyMix: 0.34,
  },
  {
    id: 'arena',
    name: 'Arena',
    category: 'Música',
    seed: 303,
    rt60Sec: 3.85,
    preDelayMs: 36,
    dampingHz: 6100,
    lowDecayFactor: 1.3,
    diffusion: 0.92,
    earlyMix: 0.22,
  },
  {
    id: 'ambiente-intenso',
    name: 'Ambiente intenso',
    category: 'Música',
    seed: 304,
    rt60Sec: 1.05,
    preDelayMs: 6,
    dampingHz: 10800,
    lowDecayFactor: 0.96,
    diffusion: 0.94,
    earlyMix: 0.5,
  },
  {
    id: 'ambiente-de-placa',
    name: 'Ambiente de placa',
    category: 'Música',
    seed: 305,
    rt60Sec: 0.95,
    preDelayMs: 4,
    dampingHz: 12600,
    lowDecayFactor: 0.92,
    diffusion: 0.96,
    earlyMix: 0.42,
    isPlate: true,
  },
  {
    id: 'ambiente-medio',
    name: 'Ambiente medio',
    category: 'Música',
    seed: 306,
    rt60Sec: 0.72,
    preDelayMs: 5,
    dampingHz: 9800,
    lowDecayFactor: 0.94,
    diffusion: 0.88,
    earlyMix: 0.48,
  },
  {
    id: 'ambiente-pequeno',
    name: 'Ambiente pequeño',
    category: 'Música',
    seed: 307,
    rt60Sec: 0.42,
    preDelayMs: 3,
    dampingHz: 10400,
    lowDecayFactor: 0.88,
    diffusion: 0.85,
    earlyMix: 0.56,
  },
  {
    id: 'sala-vocal-1',
    name: 'Sala vocal 1',
    category: 'Música',
    seed: 308,
    rt60Sec: 1.45,
    preDelayMs: 18,
    dampingHz: 8400,
    lowDecayFactor: 0.96,
    diffusion: 0.92,
    earlyMix: 0.3,
  },
  {
    id: 'sala-vocal-2',
    name: 'Sala vocal 2',
    category: 'Música',
    seed: 309,
    rt60Sec: 1.95,
    preDelayMs: 24,
    dampingHz: 7800,
    lowDecayFactor: 1.02,
    diffusion: 0.94,
    earlyMix: 0.26,
  },
  {
    id: 'placa-vocal',
    name: 'Placa vocal',
    category: 'Música',
    seed: 310,
    rt60Sec: 1.85,
    preDelayMs: 14,
    dampingHz: 12200,
    lowDecayFactor: 0.9,
    diffusion: 0.98,
    earlyMix: 0.24,
    isPlate: true,
  },
  {
    id: 'bateria-1',
    name: 'Batería 1',
    category: 'Música',
    seed: 311,
    rt60Sec: 0.86,
    preDelayMs: 8,
    dampingHz: 10200,
    lowDecayFactor: 1.08,
    diffusion: 0.84,
    earlyMix: 0.46,
  },
  {
    id: 'bateria-2',
    name: 'Batería 2',
    category: 'Música',
    seed: 312,
    rt60Sec: 1.34,
    preDelayMs: 12,
    dampingHz: 9400,
    lowDecayFactor: 1.14,
    diffusion: 0.86,
    earlyMix: 0.42,
  },
  {
    id: 'placa-de-percusion',
    name: 'Placa de percusión',
    category: 'Música',
    seed: 313,
    rt60Sec: 1.25,
    preDelayMs: 7,
    dampingHz: 13200,
    lowDecayFactor: 0.95,
    diffusion: 0.97,
    earlyMix: 0.34,
    isPlate: true,
  },
  {
    id: 'ambiente-de-percusion',
    name: 'Ambiente de percusión',
    category: 'Música',
    seed: 314,
    rt60Sec: 0.64,
    preDelayMs: 5,
    dampingHz: 11200,
    lowDecayFactor: 1.0,
    diffusion: 0.86,
    earlyMix: 0.54,
  },
  {
    id: 'sala-acustica',
    name: 'Sala acústica',
    category: 'Música',
    seed: 315,
    rt60Sec: 1.52,
    preDelayMs: 15,
    dampingHz: 8800,
    lowDecayFactor: 1.06,
    diffusion: 0.9,
    earlyMix: 0.34,
  },
  {
    id: 'sala-de-cuerdas',
    name: 'Sala de cuerdas',
    category: 'Música',
    seed: 316,
    rt60Sec: 2.55,
    preDelayMs: 26,
    dampingHz: 7600,
    lowDecayFactor: 1.18,
    diffusion: 0.95,
    earlyMix: 0.25,
  },
  {
    id: 'placa-de-cuerdas',
    name: 'Placa de cuerdas',
    category: 'Música',
    seed: 317,
    rt60Sec: 2.35,
    preDelayMs: 16,
    dampingHz: 11400,
    lowDecayFactor: 1.04,
    diffusion: 0.98,
    earlyMix: 0.22,
    isPlate: true,
  },
] as const;

export function getReverbRoomById(id: string): ReverbRoomSpec {
  return REVERB_ROOMS.find((r) => r.id === id) ?? REVERB_ROOMS[2]; // Estudio de grabación grande
}

function normalizeSearchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

export function filterReverbRooms(
  query: string,
  category: ReverbCategory | 'Todas' | 'Favoritos',
  favoriteRoomIds: readonly string[],
): ReverbRoomSpec[] {
  const normQuery = normalizeSearchText(query);
  const favSet = new Set(favoriteRoomIds);

  return REVERB_ROOMS.filter((room) => {
    if (category === 'Favoritos' && !favSet.has(room.id)) return false;
    if (category !== 'Todas' && category !== 'Favoritos' && room.category !== category) {
      return false;
    }
    if (!normQuery) return true;
    return (
      normalizeSearchText(room.name).includes(normQuery) ||
      normalizeSearchText(room.category).includes(normQuery)
    );
  });
}

function createMulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface GeneratedReverbIR {
  left: Float32Array;
  right: Float32Array;
  sampleRate: number;
  durationSec: number;
  effectiveRt60Sec: number;
}

/**
 * Deterministically synthesizes a stereo Impulse Response for any of the 46 rooms
 * scaled by virtual room size (50..100%). Identical output in live & offline export.
 */
export function generateReverbIRSamples(
  roomId: string,
  sizePercent: number,
  sampleRate: number,
): GeneratedReverbIR {
  const room = getReverbRoomById(roomId);
  const sizeScale = clamp(sizePercent, 50, 100) / 100;
  const effectiveRt60Sec = Number((room.rt60Sec * sizeScale).toFixed(3));
  const preDelaySec = (room.preDelayMs * sizeScale) / 1000;

  // Tail duration reaches ~-66 dB while staying bounded cleanly for real-time convolution
  const durationSec = clamp(preDelaySec + effectiveRt60Sec * 1.15, 0.16, 5.8);
  const length = Math.max(512, Math.floor(durationSec * sampleRate));
  const left = new Float32Array(length);
  const right = new Float32Array(length);

  const rand = createMulberry32(room.seed * 7919 + Math.round(sizePercent) * 31);
  const preDelaySamples = Math.min(length - 256, Math.floor(preDelaySec * sampleRate));

  // 1. Early reflection cluster shaped by room diffusion & optional flutter cadence
  const earlyTapCount = Math.round(14 + room.diffusion * 26);
  const earlySpanSec = Math.min(durationSec * 0.45, 0.045 + effectiveRt60Sec * 0.08);
  for (let t = 0; t < earlyTapCount; t++) {
    const frac = (t + 0.35 + rand() * 0.65) / earlyTapCount;
    const tapOffset = Math.floor(frac * earlySpanSec * sampleRate);
    const idx = preDelaySamples + tapOffset;
    if (idx >= length) break;
    const amp = Math.pow(1 - frac * 0.72, 1.3) * room.earlyMix * (0.55 + rand() * 0.45);
    const signL = rand() > 0.5 ? 1 : -1;
    const signR = rand() > 0.5 ? 1 : -1;
    const pan = rand() * 2 - 1;
    left[idx] += signL * amp * (0.75 - 0.25 * pan);
    right[idx] += signR * amp * (0.75 + 0.25 * pan);
  }

  // Optional slap/flutter echoes (corridors, staircases, tiled rooms, alleys)
  if (room.flutterMs && room.flutterMs > 0) {
    const cadence = Math.max(4, room.flutterMs * sizeScale) / 1000;
    for (let k = 1; k <= 10; k++) {
      const idx = preDelaySamples + Math.floor(k * cadence * sampleRate);
      if (idx >= length) break;
      const amp = Math.pow(0.74, k) * 0.32;
      const side = k % 2 === 0 ? 1 : -1;
      left[idx] += amp * (side > 0 ? 0.9 : 0.45);
      right[idx] += amp * (side < 0 ? 0.9 : 0.45);
    }
  }

  // 2. Dual-band exponential diffuse tail with one-pole air absorption & plate dispersion
  const decayHighRate = 6.9078 / Math.max(0.08, effectiveRt60Sec); // -60 dB at RT60
  const decayLowRate = 6.9078 / Math.max(0.1, effectiveRt60Sec * room.lowDecayFactor);
  const attackSamples = Math.max(16, Math.floor((room.isPlate ? 0.004 : 0.018) * sampleRate));

  // One-pole lowpass coefficient from room dampingHz
  const alpha = clamp(
    (2 * Math.PI * clamp(room.dampingHz, 1200, 18000)) /
      (2 * Math.PI * clamp(room.dampingHz, 1200, 18000) + sampleRate),
    0.04,
    0.95,
  );
  const lowAlpha = clamp((2 * Math.PI * 380) / (2 * Math.PI * 380 + sampleRate), 0.01, 0.25);

  let lpL = 0;
  let lpR = 0;
  let subL = 0;
  let subR = 0;
  const densityThreshold = 1 - clamp(room.diffusion, 0.3, 1.0);

  for (let i = preDelaySamples; i < length; i++) {
    const n = i - preDelaySamples;
    const tSec = n / sampleRate;
    const attackEnv = n < attackSamples ? n / attackSamples : 1.0;

    // Sparse velvet noise for lower diffusion rooms, dense Gaussian-like noise for lush halls/plates
    let rawL = 0;
    let rawR = 0;
    if (rand() >= densityThreshold * 0.72) {
      rawL = (rand() + rand() - 1) * 1.15;
    }
    if (rand() >= densityThreshold * 0.72) {
      rawR = (rand() + rand() - 1) * 1.15;
    }

    // Time-varying HF absorption (air absorbs highs faster over time)
    const timeAlpha = clamp(alpha / (1 + tSec * (room.isPlate ? 0.25 : 0.85)), 0.02, 0.95);
    lpL += timeAlpha * (rawL - lpL);
    lpR += timeAlpha * (rawR - lpR);

    subL += lowAlpha * (rawL - subL);
    subR += lowAlpha * (rawR - subR);

    const envHi = Math.exp(-decayHighRate * tSec) * attackEnv;
    const envLo = Math.exp(-decayLowRate * tSec) * attackEnv;

    const hiL = (lpL - subL) * envHi;
    const hiR = (lpR - subR) * envHi;
    const loL = subL * envLo * (room.isPlate ? 0.55 : 0.85);
    const loR = subR * envLo * (room.isPlate ? 0.55 : 0.85);

    // Subtle stereo blend for natural spaciousness while preserving decorrelation
    const tailL = (hiL + loL) * 0.88 + (hiR + loR) * 0.12;
    const tailR = (hiR + loR) * 0.88 + (hiL + loL) * 0.12;

    left[i] += tailL;
    right[i] += tailR;
  }

  // Smooth fade-out on final 15ms to guarantee zero click at buffer boundary
  const fadeOutLen = Math.min(length, Math.floor(0.015 * sampleRate));
  for (let k = 0; k < fadeOutLen; k++) {
    const g = k / fadeOutLen;
    left[length - 1 - k] *= g;
    right[length - 1 - k] *= g;
  }

  // Energy-balanced normalization so small booths and cathedrals maintain consistent loudness
  let energy = 0;
  let peak = 0;
  for (let i = 0; i < length; i++) {
    const l = left[i];
    const r = right[i];
    energy += l * l + r * r;
    const absL = l < 0 ? -l : l;
    const absR = r < 0 ? -r : r;
    if (absL > peak) peak = absL;
    if (absR > peak) peak = absR;
  }

  const rmsScale = energy > 1e-9 ? 0.34 / Math.sqrt(energy / (sampleRate * 0.18)) : 1;
  const peakLimit = peak > 1e-9 ? 0.92 / peak : 1;
  const norm = Math.min(rmsScale, peakLimit);

  for (let i = 0; i < length; i++) {
    left[i] *= norm;
    right[i] *= norm;
  }

  return {
    left,
    right,
    sampleRate,
    durationSec,
    effectiveRt60Sec,
  };
}
