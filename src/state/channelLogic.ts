import {
  ActiveGroupId,
  AudioChannel,
  AudioClip,
  CHANNEL_PALETTE,
  ChannelEqState,
  GroupBus,
  HistoryState,
  MAX_FILE_SIZE_BYTES,
  MasterState,
  MasteringSuiteState,
  ProjectSnapshot,
  ReflectionsState,
  ReverbState,
  SUPPORTED_AUDIO_EXTENSIONS,
  SendBus,
  UnmaskingConfig,
} from '../types/orbita';
import { azimuthToPan, clamp, polarToCartesian } from '../audio/dspMath';

export const MIN_CLIP_DURATION = 0.08; // 80ms minimum clip length
export const MAX_HISTORY_STEPS = 50;
export const REVERB_FAVORITES_STORAGE_KEY = 'voltbyte_reverb_favorites_v1';

export function createDefaultGroups(): Record<ActiveGroupId, GroupBus> {
  return {
    A: { id: 'A', name: 'Grupo A', color: '#A78BFA', volumeDb: 0, mute: false, solo: false },
    B: { id: 'B', name: 'Grupo B', color: '#FB7185', volumeDb: 0, mute: false, solo: false },
    C: { id: 'C', name: 'Grupo C', color: '#38BDF8', volumeDb: 0, mute: false, solo: false },
    D: { id: 'D', name: 'Grupo D', color: '#34D399', volumeDb: 0, mute: false, solo: false },
  };
}

export function createDefaultSends(): Record<'sendA' | 'sendB', SendBus> {
  return {
    sendA: { id: 'sendA', name: 'Envío 1', volumeDb: 0, mute: false },
    sendB: { id: 'sendB', name: 'Envío 2', volumeDb: 0, mute: false },
  };
}

export function createDefaultReflections(): ReflectionsState {
  return {
    enabled: true,
    walls: {
      left: 4.5,
      right: 4.5,
      front: 5.0,
      back: 5.0,
      ceiling: 3.4,
      floor: 1.8,
    },
    gainDb: -14,
    highPassHz: 120,
    lowPassHz: 9500,
  };
}

export function loadSavedFavoriteRooms(): string[] {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return [];
    const raw = window.localStorage.getItem(REVERB_FAVORITES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
  } catch {
    return [];
  }
}

export function saveFavoriteRooms(ids: string[]): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(REVERB_FAVORITES_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    // ignore storage quota / private mode errors
  }
}

export function createDefaultReverb(): ReverbState {
  const savedFavs = loadSavedFavoriteRooms();
  return {
    enabled: true,
    roomId: 'estudio-grabacion-grande',
    sizePercent: 80,
    gainDb: -18,
    highPassHz: 100,
    lowPassHz: 11000,
    favoriteRoomIds:
      savedFavs.length > 0 ? savedFavs : ['estudio-grabacion-grande', 'concierto-1', 'placa-vocal'],
  };
}

export function createDefaultMaster(): MasterState {
  return {
    gainDb: 0,
    clarity: 50,
    bassBoost: false,
    limiterEnabled: true,
    bypass: false,
    performanceMode: false,
    outputMode: 'binaural',
    lfeDb: 0,
    ambisonicsOrder: 1,
  };
}

export function createDefaultChannelEq(): ChannelEqState {
  return {
    enabled: true,
    bands: [],
    spectralSmooth: false,
    spectralAmount: 35,
    collisionCompareChannelId: null,
  };
}

export function createDefaultUnmasking(): UnmaskingConfig {
  return {
    enabled: false,
    priorityChannelId: null,
    targetChannelId: null,
    amount: 55,
    sensitivity: 60,
    rangeDb: -6,
  };
}

export function createDefaultMasteringSuite(): MasteringSuiteState {
  return {
    maximizerEnabled: true,
    maximizerThresholdDb: -2.0,
    maximizerCeilingDb: -1.0,
    maximizerReleaseMs: 85,
    imager: {
      enabled: false,
      lowWidth: 85,
      midWidth: 105,
      highWidth: 120,
    },
    tonalProfile: 'moderno',
    tonalStabilizerAmount: 0,
    referenceMatch: {
      enabled: false,
      referenceName: null,
      targetLufs: -14,
      eqDeltaDb: [0, 0, 0, 0, 0, 0, 0, 0],
      amount: 65,
    },
    rebalance: {
      enabled: true,
      vocalsDb: 0,
      bassDb: 0,
      drumsDb: 0,
      otherDb: 0,
    },
  };
}

export function createChannel(
  existingCount: number,
  overrides?: Partial<AudioChannel>,
): AudioChannel {
  const index = existingCount;
  const color = overrides?.color ?? CHANNEL_PALETTE[index % CHANNEL_PALETTE.length];
  const defaultAzimuth = overrides?.position?.azimuth ?? 0;
  const defaultElevation = overrides?.position?.elevation ?? 0;
  const defaultDistance = overrides?.position?.distance ?? 2.4;
  const coords = polarToCartesian(defaultAzimuth, defaultElevation, defaultDistance);

  return {
    id: overrides?.id ?? `ch-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    name: overrides?.name ?? `Canal ${index + 1}`,
    color,
    volumeDb: overrides?.volumeDb ?? 0,
    pan: overrides?.pan ?? azimuthToPan(defaultAzimuth),
    mute: overrides?.mute ?? false,
    solo: overrides?.solo ?? false,
    group: overrides?.group ?? 'none',
    sendA: overrides?.sendA ?? -96,
    sendB: overrides?.sendB ?? -96,
    isStereo: overrides?.isStereo ?? true,
    clips: overrides?.clips ?? [],
    position: {
      mode: 'polar',
      x: coords.x,
      y: coords.y,
      z: coords.z,
      azimuth: defaultAzimuth,
      elevation: defaultElevation,
      distance: defaultDistance,
      azimuthScale: 1,
      distanceScale: 1,
      directGainDb: 0,
      occlusion: 0,
      stereoWidth: 45,
      stereoLinked: true,
      stereoLeftOffset: { azimuth: -22.5, elevation: 0 },
      stereoRightOffset: { azimuth: 22.5, elevation: 0 },
      ...overrides?.position,
    },
    eq: overrides?.eq ?? createDefaultChannelEq(),
  };
}

/** Unlimited audio channels supported */
export function canAddChannel(_channels: AudioChannel[]): boolean {
  return true;
}

/**
 * Determines whether a channel is audible considering channel-level AND group-level Mute/Solo.
 */
export function isChannelAudible(
  channel: AudioChannel,
  allChannels: AudioChannel[],
  groups: Record<ActiveGroupId, GroupBus>,
): boolean {
  const anyChannelSolo = allChannels.some((ch) => ch.solo);
  const anyGroupSolo = Object.values(groups).some((g) => g.solo);
  const groupBus = channel.group !== 'none' ? groups[channel.group] : null;

  if (channel.mute) return false;
  if (groupBus && groupBus.mute && !channel.solo) return false;

  if (anyChannelSolo || anyGroupSolo) {
    const matchesChannelSolo = channel.solo;
    const matchesGroupSolo = Boolean(groupBus && groupBus.solo);
    return matchesChannelSolo || matchesGroupSolo;
  }

  return true;
}

export function getClipDuration(clip: AudioClip): number {
  return Math.max(0, clip.trimEnd - clip.trimStart);
}

export function getProjectDuration(channels: AudioChannel[], minDuration = 16): number {
  let maxEnd = minDuration;
  for (const ch of channels) {
    for (const clip of ch.clips) {
      const end = clip.startTime + getClipDuration(clip);
      if (end > maxEnd) maxEnd = end;
    }
  }
  return maxEnd;
}

export function moveClip(clip: AudioClip, nextStartTime: number, snapStepSec = 0): AudioClip {
  let start = Math.max(0, nextStartTime);
  if (snapStepSec > 0) {
    start = Math.round(start / snapStepSec) * snapStepSec;
  }
  return {
    ...clip,
    startTime: Number(Math.max(0, start).toFixed(3)),
  };
}

export function trimClipStart(clip: AudioClip, deltaSec: number): AudioClip {
  const minDelta = -clip.trimStart;
  const maxDelta = clip.trimEnd - clip.trimStart - MIN_CLIP_DURATION;
  const applied = clamp(deltaSec, minDelta, maxDelta);

  const nextStartTime = Math.max(0, clip.startTime + applied);
  const actualDelta = nextStartTime - clip.startTime;
  const nextTrimStart = clamp(clip.trimStart + actualDelta, 0, clip.trimEnd - MIN_CLIP_DURATION);
  const nextDuration = clip.trimEnd - nextTrimStart;

  const { fadeIn, fadeOut } = clampFadesToDuration(clip.fadeIn, clip.fadeOut, nextDuration);

  return {
    ...clip,
    startTime: Number(nextStartTime.toFixed(3)),
    trimStart: Number(nextTrimStart.toFixed(3)),
    fadeIn,
    fadeOut,
  };
}

export function trimClipEnd(clip: AudioClip, deltaSec: number): AudioClip {
  const minEnd = clip.trimStart + MIN_CLIP_DURATION;
  const maxEnd = clip.sourceDuration;
  const nextTrimEnd = clamp(clip.trimEnd + deltaSec, minEnd, maxEnd);
  const nextDuration = nextTrimEnd - clip.trimStart;

  const { fadeIn, fadeOut } = clampFadesToDuration(clip.fadeIn, clip.fadeOut, nextDuration);

  return {
    ...clip,
    trimEnd: Number(nextTrimEnd.toFixed(3)),
    fadeIn,
    fadeOut,
  };
}

export function clampFadesToDuration(
  fadeIn: number,
  fadeOut: number,
  duration: number,
): { fadeIn: number; fadeOut: number } {
  const safeDur = Math.max(0, duration);
  let fIn = clamp(fadeIn, 0, safeDur);
  let fOut = clamp(fadeOut, 0, safeDur);

  if (fIn + fOut > safeDur && fIn + fOut > 0) {
    const ratio = safeDur / (fIn + fOut);
    fIn *= ratio;
    fOut *= ratio;
  }

  return {
    fadeIn: Number(fIn.toFixed(3)),
    fadeOut: Number(fOut.toFixed(3)),
  };
}

export function setClipFades(clip: AudioClip, fadeIn: number, fadeOut: number): AudioClip {
  const duration = getClipDuration(clip);
  const clamped = clampFadesToDuration(fadeIn, fadeOut, duration);
  return {
    ...clip,
    fadeIn: clamped.fadeIn,
    fadeOut: clamped.fadeOut,
  };
}

export function splitClipAtTime(
  clip: AudioClip,
  splitTime: number,
  rightId = `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
): [AudioClip, AudioClip] | null {
  const duration = getClipDuration(clip);
  const localOffset = splitTime - clip.startTime;

  if (localOffset < MIN_CLIP_DURATION || duration - localOffset < MIN_CLIP_DURATION) {
    return null;
  }

  const splitBufferPoint = Number((clip.trimStart + localOffset).toFixed(3));
  const leftDuration = splitBufferPoint - clip.trimStart;
  const rightDuration = clip.trimEnd - splitBufferPoint;

  const leftFades = clampFadesToDuration(clip.fadeIn, Math.min(clip.fadeOut, 0.02), leftDuration);
  const rightFades = clampFadesToDuration(Math.min(clip.fadeIn, 0.02), clip.fadeOut, rightDuration);

  const leftClip: AudioClip = {
    ...clip,
    trimEnd: splitBufferPoint,
    fadeIn: leftFades.fadeIn,
    fadeOut: leftFades.fadeOut,
  };

  const rightClip: AudioClip = {
    ...clip,
    id: rightId,
    name: `${clip.name} (2)`,
    startTime: Number(splitTime.toFixed(3)),
    trimStart: splitBufferPoint,
    fadeIn: rightFades.fadeIn,
    fadeOut: rightFades.fadeOut,
  };

  return [leftClip, rightClip];
}

export interface FileValidationResult {
  valid: boolean;
  error?: string;
}

export function validateAudioFile(file: {
  name: string;
  size: number;
  type?: string;
}): FileValidationResult {
  if (!file || !file.name) {
    return { valid: false, error: 'Archivo inválido o sin nombre.' };
  }

  if (file.size <= 0) {
    return { valid: false, error: `El archivo "${file.name}" está vacío.` };
  }

  if (file.size > MAX_FILE_SIZE_BYTES) {
    const maxMb = Math.round(MAX_FILE_SIZE_BYTES / (1024 * 1024));
    return {
      valid: false,
      error: `El archivo "${file.name}" supera el límite máximo de ${maxMb} MB.`,
    };
  }

  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const hasSupportedExt = (SUPPORTED_AUDIO_EXTENSIONS as readonly string[]).includes(ext);
  const mime = (file.type ?? '').toLowerCase();
  const hasSupportedMime =
    mime.includes('audio/wav') ||
    mime.includes('audio/x-wav') ||
    mime.includes('audio/mpeg') ||
    mime.includes('audio/mp3') ||
    mime.includes('audio/flac') ||
    mime.includes('audio/x-flac') ||
    mime.includes('audio/ogg') ||
    mime.includes('audio/mp4') ||
    mime.includes('audio/x-m4a') ||
    mime.includes('audio/aac');

  if (!hasSupportedExt && !hasSupportedMime) {
    return {
      valid: false,
      error: `Formato no compatible (.${ext || '?'}). Usa WAV, MP3, FLAC, OGG o M4A.`,
    };
  }

  return { valid: true };
}

export function createHistory<T>(initial: T): HistoryState<T> {
  return {
    past: [],
    present: initial,
    future: [],
  };
}

export function pushHistory<T>(state: HistoryState<T>, nextPresent: T): HistoryState<T> {
  const nextPast = [...state.past, state.present];
  if (nextPast.length > MAX_HISTORY_STEPS) {
    nextPast.shift();
  }
  return {
    past: nextPast,
    present: nextPresent,
    future: [],
  };
}

export function undoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.past.length === 0) return state;
  const previous = state.past[state.past.length - 1];
  const nextPast = state.past.slice(0, -1);
  return {
    past: nextPast,
    present: previous,
    future: [state.present, ...state.future],
  };
}

export function redoHistory<T>(state: HistoryState<T>): HistoryState<T> {
  if (state.future.length === 0) return state;
  const next = state.future[0];
  const nextFuture = state.future.slice(1);
  return {
    past: [...state.past, state.present],
    present: next,
    future: nextFuture,
  };
}

export function createEmptyProjectSnapshot(): ProjectSnapshot {
  return {
    channels: [],
    groups: createDefaultGroups(),
    sends: createDefaultSends(),
    reflections: createDefaultReflections(),
    reverb: createDefaultReverb(),
    master: createDefaultMaster(),
    mastering: createDefaultMasteringSuite(),
    unmasking: createDefaultUnmasking(),
    headRotation: { yaw: 0, pitch: 0, roll: 0 },
    automationLanes: [],
    markers: [],
    dopplerEnabled: false,
    loopStart: 0,
    loopEnd: 8,
    loopEnabled: true,
  };
}
