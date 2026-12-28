import {
  AudioChannel,
  AutomationCurve,
  AutomationKeyframe,
  AutomationLane,
  AutomationParam,
  ChannelPosition,
  ProjectSnapshot,
  TimelineMarker,
  TrajectoryType,
} from '../types/orbita';
import {
  Vec3,
  azimuthToPan,
  clamp,
  computeEffectivePosition,
  polarToCartesian,
  wrapAzimuthDeg,
} from './dspMath';

export interface AutomationParamMeta {
  param: AutomationParam;
  scope: 'channel' | 'global';
  label: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export const AUTOMATION_PARAMS: AutomationParamMeta[] = [
  // Channel spatial & mix controls
  { param: 'azimuth', scope: 'channel', label: 'Azimut', unit: '°', min: -180, max: 180, step: 1, defaultValue: 0 },
  { param: 'elevation', scope: 'channel', label: 'Elevación', unit: '°', min: -90, max: 90, step: 1, defaultValue: 0 },
  { param: 'distance', scope: 'channel', label: 'Distancia', unit: 'm', min: 0.1, max: 30, step: 0.1, defaultValue: 2.5 },
  { param: 'volumeDb', scope: 'channel', label: 'Volumen', unit: 'dB', min: -96, max: 24, step: 0.5, defaultValue: 0 },
  { param: 'directGainDb', scope: 'channel', label: 'Gan. directa', unit: 'dB', min: -96, max: 24, step: 0.5, defaultValue: 0 },
  { param: 'occlusion', scope: 'channel', label: 'Oclusión', unit: '', min: 0, max: 1, step: 0.02, defaultValue: 0 },
  { param: 'stereoWidth', scope: 'channel', label: 'Anchura estéreo', unit: '°', min: 0, max: 180, step: 1, defaultValue: 45 },
  { param: 'azimuthScale', scope: 'channel', label: 'Esc. azimut', unit: 'x', min: 0.2, max: 4, step: 0.05, defaultValue: 1 },
  { param: 'distanceScale', scope: 'channel', label: 'Esc. distancia', unit: 'x', min: 0.01, max: 10, step: 0.05, defaultValue: 1 },
  // Global head rotation & acoustic bus controls
  { param: 'headYaw', scope: 'global', label: 'Cabeza Guiñada', unit: '°', min: -180, max: 180, step: 1, defaultValue: 0 },
  { param: 'headPitch', scope: 'global', label: 'Cabeza Cabeceo', unit: '°', min: -90, max: 90, step: 1, defaultValue: 0 },
  { param: 'headRoll', scope: 'global', label: 'Cabeza Alabeo', unit: '°', min: -90, max: 90, step: 1, defaultValue: 0 },
  { param: 'reflectionsGainDb', scope: 'global', label: 'Reflexiones', unit: 'dB', min: -96, max: 24, step: 0.5, defaultValue: -14 },
  { param: 'reverbGainDb', scope: 'global', label: 'Reverb', unit: 'dB', min: -96, max: 24, step: 0.5, defaultValue: -18 },
  { param: 'masterGainDb', scope: 'global', label: 'Maestro', unit: 'dB', min: -96, max: 24, step: 0.5, defaultValue: 0 },
];

export const AUTOMATION_PARAM_MAP: Record<AutomationParam, AutomationParamMeta> =
  AUTOMATION_PARAMS.reduce(
    (acc, meta) => {
      acc[meta.param] = meta;
      return acc;
    },
    {} as Record<AutomationParam, AutomationParamMeta>,
  );

export const TRAJECTORY_OPTIONS: { id: TrajectoryType; label: string; description: string }[] = [
  { id: 'circle', label: 'Círculo', description: 'Órbita completa de 360° alrededor del oyente' },
  { id: 'sideToSide', label: 'Lado a lado', description: 'Barrido izquierda (-90°) a derecha (+90°)' },
  { id: 'approach', label: 'Acercarse', description: 'Aproximación de lejos a cerca y alejamiento' },
  { id: 'spiral', label: 'Espiral', description: 'Órbita ascendente acercándose en espiral 3D' },
  { id: 'free', label: 'Libre', description: 'Prepara grabación libre al arrastrar en 3D o pad' },
];

export const MARKER_COLORS = ['#E69B3A', '#4BB2D0', '#63B983', '#D96B78', '#9D84E8'] as const;

export const SPEED_OF_SOUND_MPS = 343.0;

export function makeLaneId(
  scope: 'channel' | 'global',
  param: AutomationParam,
  channelId?: string,
): string {
  return scope === 'global' ? `global:${param}` : `${channelId ?? 'none'}:${param}`;
}

export function sortKeyframes(keyframes: AutomationKeyframe[]): AutomationKeyframe[] {
  return [...keyframes].sort((a, b) => a.time - b.time);
}

export function getBaseParamValue(
  snapshot: ProjectSnapshot,
  scope: 'channel' | 'global',
  param: AutomationParam,
  channelId?: string,
): number {
  const meta = AUTOMATION_PARAM_MAP[param];
  if (scope === 'global') {
    switch (param) {
      case 'headYaw':
        return snapshot.headRotation.yaw;
      case 'headPitch':
        return snapshot.headRotation.pitch;
      case 'headRoll':
        return snapshot.headRotation.roll;
      case 'reflectionsGainDb':
        return snapshot.reflections.gainDb;
      case 'reverbGainDb':
        return snapshot.reverb.gainDb;
      case 'masterGainDb':
        return snapshot.master.gainDb;
      default:
        return meta.defaultValue;
    }
  }

  const ch = snapshot.channels.find((c) => c.id === channelId);
  if (!ch) return meta.defaultValue;

  switch (param) {
    case 'azimuth':
      return ch.position.azimuth;
    case 'elevation':
      return ch.position.elevation;
    case 'distance':
      return ch.position.distance;
    case 'volumeDb':
      return ch.volumeDb;
    case 'directGainDb':
      return ch.position.directGainDb;
    case 'occlusion':
      return ch.position.occlusion;
    case 'stereoWidth':
      return ch.position.stereoWidth;
    case 'azimuthScale':
      return ch.position.azimuthScale;
    case 'distanceScale':
      return ch.position.distanceScale;
    default:
      return meta.defaultValue;
  }
}

/**
 * Evaluates a sorted list of keyframes at a given timeline time (seconds),
 * supporting Linear, Smooth (monotonic Hermite), and Step interpolation curves.
 */
export function evaluateAutomationLane(
  keyframes: AutomationKeyframe[],
  time: number,
  minVal = -Infinity,
  maxVal = Infinity,
): number | null {
  if (keyframes.length === 0) return null;
  if (keyframes.length === 1) return clamp(keyframes[0].value, minVal, maxVal);

  const sorted =
    keyframes.length > 1 && keyframes[0].time > keyframes[keyframes.length - 1].time
      ? sortKeyframes(keyframes)
      : keyframes;

  if (time <= sorted[0].time) return clamp(sorted[0].value, minVal, maxVal);
  const last = sorted[sorted.length - 1];
  if (time >= last.time) return clamp(last.value, minVal, maxVal);

  // Locate enclosing segment [i, i+1]
  let idx = 0;
  for (let i = 0; i < sorted.length - 1; i++) {
    if (time >= sorted[i].time && time <= sorted[i + 1].time) {
      idx = i;
      break;
    }
  }

  const k0 = sorted[idx];
  const k1 = sorted[idx + 1];
  const span = k1.time - k0.time;
  if (span <= 1e-6) return clamp(k1.value, minVal, maxVal);

  const u = clamp((time - k0.time) / span, 0, 1);

  if (k0.curve === 'step') {
    return clamp(u >= 0.999999 ? k1.value : k0.value, minVal, maxVal);
  }

  if (k0.curve === 'linear') {
    return clamp(k0.value + (k1.value - k0.value) * u, minVal, maxVal);
  }

  // Smooth curve: Catmull-Rom / monotone-clamped cubic Hermite interpolation
  const prev = sorted[Math.max(0, idx - 1)];
  const next = sorted[Math.min(sorted.length - 1, idx + 2)];

  const dSeg = (k1.value - k0.value) / span;
  let m0 = 0;
  let m1 = 0;

  if (idx > 0) {
    const dtPrev = k0.time - prev.time;
    const dPrev = dtPrev > 1e-6 ? (k0.value - prev.value) / dtPrev : dSeg;
    if (dPrev * dSeg > 0) {
      m0 = (dPrev + dSeg) * 0.5;
    }
  }
  if (idx + 2 < sorted.length) {
    const dtNext = next.time - k1.time;
    const dNext = dtNext > 1e-6 ? (next.value - k1.value) / dtNext : dSeg;
    if (dSeg * dNext > 0) {
      m1 = (dSeg + dNext) * 0.5;
    }
  }

  const u2 = u * u;
  const u3 = u2 * u;
  const h00 = 2 * u3 - 3 * u2 + 1;
  const h10 = u3 - 2 * u2 + u;
  const h01 = -2 * u3 + 3 * u2;
  const h11 = u3 - u2;

  const val = h00 * k0.value + h10 * span * m0 + h01 * k1.value + h11 * span * m1;
  const segMin = Math.min(k0.value, k1.value);
  const segMax = Math.max(k0.value, k1.value);
  return clamp(clamp(val, segMin, segMax), minVal, maxVal);
}

/**
 * Evaluates all enabled automation lanes on a ProjectSnapshot at `timeSec`,
 * returning a synchronized snapshot with updated polar+Cartesian positions, volumes, and globals.
 */
export function evaluateSnapshotAtTime(
  snapshot: ProjectSnapshot,
  timeSec: number,
): ProjectSnapshot {
  const activeLanes = snapshot.automationLanes.filter(
    (lane) => lane.enabled && lane.keyframes.length > 0,
  );
  if (activeLanes.length === 0) return snapshot;

  let headRotation = snapshot.headRotation;
  let reflections = snapshot.reflections;
  let reverb = snapshot.reverb;
  let master = snapshot.master;

  const channelOverrides = new Map<string, Partial<Record<AutomationParam, number>>>();

  for (const lane of activeLanes) {
    const meta = AUTOMATION_PARAM_MAP[lane.param];
    if (!meta) continue;
    const val = evaluateAutomationLane(lane.keyframes, timeSec, meta.min, meta.max);
    if (val === null) continue;

    if (lane.scope === 'global') {
      if (lane.param === 'headYaw') {
        headRotation = { ...headRotation, yaw: Number(wrapAzimuthDeg(val).toFixed(1)) };
      } else if (lane.param === 'headPitch') {
        headRotation = { ...headRotation, pitch: Number(val.toFixed(1)) };
      } else if (lane.param === 'headRoll') {
        headRotation = { ...headRotation, roll: Number(val.toFixed(1)) };
      } else if (lane.param === 'reflectionsGainDb') {
        reflections = { ...reflections, gainDb: Number(val.toFixed(2)) };
      } else if (lane.param === 'reverbGainDb') {
        reverb = { ...reverb, gainDb: Number(val.toFixed(2)) };
      } else if (lane.param === 'masterGainDb') {
        master = { ...master, gainDb: Number(val.toFixed(2)) };
      }
    } else if (lane.channelId) {
      let map = channelOverrides.get(lane.channelId);
      if (!map) {
        map = {};
        channelOverrides.set(lane.channelId, map);
      }
      map[lane.param] = val;
    }
  }

  const channels =
    channelOverrides.size === 0
      ? snapshot.channels
      : snapshot.channels.map((ch) => {
          const ov = channelOverrides.get(ch.id);
          if (!ov) return ch;

          let nextVol = ch.volumeDb;
          let posChanged = false;
          const nextPos: ChannelPosition = { ...ch.position };

          if (ov.volumeDb !== undefined) nextVol = Number(ov.volumeDb.toFixed(2));
          if (ov.azimuth !== undefined) {
            nextPos.azimuth = Number(wrapAzimuthDeg(ov.azimuth).toFixed(1));
            posChanged = true;
          }
          if (ov.elevation !== undefined) {
            nextPos.elevation = Number(clamp(ov.elevation, -90, 90).toFixed(1));
            posChanged = true;
          }
          if (ov.distance !== undefined) {
            nextPos.distance = Number(clamp(ov.distance, 0.1, 30).toFixed(2));
            posChanged = true;
          }
          if (ov.directGainDb !== undefined) {
            nextPos.directGainDb = Number(ov.directGainDb.toFixed(2));
          }
          if (ov.occlusion !== undefined) {
            nextPos.occlusion = Number(clamp(ov.occlusion, 0, 1).toFixed(3));
          }
          if (ov.stereoWidth !== undefined) {
            const w = Number(clamp(ov.stereoWidth, 0, 180).toFixed(1));
            nextPos.stereoWidth = w;
            if (nextPos.stereoLinked) {
              nextPos.stereoLeftOffset = { azimuth: -w / 2, elevation: 0 };
              nextPos.stereoRightOffset = { azimuth: w / 2, elevation: 0 };
            }
          }
          if (ov.azimuthScale !== undefined) {
            nextPos.azimuthScale = Number(clamp(ov.azimuthScale, 0.2, 4).toFixed(2));
          }
          if (ov.distanceScale !== undefined) {
            nextPos.distanceScale = Number(clamp(ov.distanceScale, 0.01, 10).toFixed(2));
          }

          if (posChanged) {
            const cart = polarToCartesian(nextPos.azimuth, nextPos.elevation, nextPos.distance);
            nextPos.x = cart.x;
            nextPos.y = cart.y;
            nextPos.z = cart.z;
          }

          return {
            ...ch,
            volumeDb: nextVol,
            pan: azimuthToPan(nextPos.azimuth),
            position: nextPos,
          };
        });

  return {
    ...snapshot,
    channels,
    headRotation,
    reflections,
    reverb,
    master,
  };
}

/**
 * Inserts or updates a keyframe at `time` (merging if within 0.025s of an existing keyframe).
 */
export function upsertKeyframe(
  lanes: AutomationLane[],
  scope: 'channel' | 'global',
  param: AutomationParam,
  time: number,
  value: number,
  curve: AutomationCurve = 'smooth',
  channelId?: string,
  idOverride?: string,
): AutomationLane[] {
  const meta = AUTOMATION_PARAM_MAP[param];
  const laneId = makeLaneId(scope, param, channelId);
  const clampedTime = Number(Math.max(0, time).toFixed(3));
  const clampedVal = Number(clamp(value, meta.min, meta.max).toFixed(3));

  const existingLane = lanes.find((l) => l.id === laneId);
  if (!existingLane) {
    const newKf: AutomationKeyframe = {
      id: idOverride ?? `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: clampedTime,
      value: clampedVal,
      curve,
    };
    return [
      ...lanes,
      {
        id: laneId,
        scope,
        channelId: scope === 'channel' ? channelId : undefined,
        param,
        enabled: true,
        keyframes: [newKf],
      },
    ];
  }

  const nearIdx = existingLane.keyframes.findIndex((k) => Math.abs(k.time - clampedTime) <= 0.025);
  let nextKfs: AutomationKeyframe[];
  if (nearIdx >= 0) {
    nextKfs = existingLane.keyframes.map((k, i) =>
      i === nearIdx ? { ...k, time: clampedTime, value: clampedVal, curve } : k,
    );
  } else {
    const newKf: AutomationKeyframe = {
      id: idOverride ?? `kf-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      time: clampedTime,
      value: clampedVal,
      curve,
    };
    nextKfs = sortKeyframes([...existingLane.keyframes, newKf]);
  }

  return lanes.map((l) => (l.id === laneId ? { ...l, enabled: true, keyframes: nextKfs } : l));
}

export function deleteKeyframes(
  lanes: AutomationLane[],
  laneId: string,
  keyframeIds: string[],
): AutomationLane[] {
  const idSet = new Set(keyframeIds);
  return lanes
    .map((lane) => {
      if (lane.id !== laneId) return lane;
      return {
        ...lane,
        keyframes: lane.keyframes.filter((k) => !idSet.has(k.id)),
      };
    })
    .filter((lane) => lane.keyframes.length > 0);
}

export function setKeyframesCurve(
  lanes: AutomationLane[],
  laneId: string,
  keyframeIds: string[],
  curve: AutomationCurve,
): AutomationLane[] {
  const idSet = new Set(keyframeIds);
  return lanes.map((lane) => {
    if (lane.id !== laneId) return lane;
    return {
      ...lane,
      keyframes: lane.keyframes.map((k) => (idSet.has(k.id) ? { ...k, curve } : k)),
    };
  });
}

/**
 * Snaps a time value to the closest timeline marker (within `markerThresholdSec`)
 * or to the beat grid (`gridStepSec`) when snap is enabled.
 */
export function snapTimeToGridOrMarkers(
  rawTime: number,
  snapEnabled: boolean,
  gridStepSec = 0.25,
  markers: TimelineMarker[] = [],
  markerThresholdSec = 0.16,
): number {
  const clamped = Math.max(0, rawTime);
  if (!snapEnabled) return Number(clamped.toFixed(3));

  // Prioritize magnetic snap to nearby timeline markers
  let closestMarker: number | null = null;
  let bestDist = markerThresholdSec;
  for (const m of markers) {
    const d = Math.abs(m.time - clamped);
    if (d <= bestDist) {
      bestDist = d;
      closestMarker = m.time;
    }
  }
  if (closestMarker !== null) {
    return Number(Math.max(0, closestMarker).toFixed(3));
  }

  if (gridStepSec > 0) {
    return Number((Math.round(clamped / gridStepSec) * gridStepSec).toFixed(3));
  }
  return Number(clamped.toFixed(3));
}

/**
 * Shifts one or multiple selected keyframes together in time and value.
 */
export function shiftKeyframes(
  lanes: AutomationLane[],
  laneId: string,
  keyframeIds: string[],
  deltaTime: number,
  deltaValue: number,
  snapEnabled = false,
  markers: TimelineMarker[] = [],
): AutomationLane[] {
  const idSet = new Set(keyframeIds);
  return lanes.map((lane) => {
    if (lane.id !== laneId) return lane;
    const meta = AUTOMATION_PARAM_MAP[lane.param];
    const nextKfs = lane.keyframes.map((k) => {
      if (!idSet.has(k.id)) return k;
      const nextTime = snapTimeToGridOrMarkers(k.time + deltaTime, snapEnabled, 0.25, markers);
      const nextVal = Number(clamp(k.value + deltaValue, meta.min, meta.max).toFixed(3));
      return { ...k, time: nextTime, value: nextVal };
    });
    return { ...lane, keyframes: sortKeyframes(nextKfs) };
  });
}

export interface CopiedKeyframe {
  timeOffset: number;
  value: number;
  curve: AutomationCurve;
}

export function copyKeyframes(
  lane: AutomationLane | undefined,
  keyframeIds: string[],
): CopiedKeyframe[] {
  if (!lane || keyframeIds.length === 0) return [];
  const idSet = new Set(keyframeIds);
  const selected = sortKeyframes(lane.keyframes.filter((k) => idSet.has(k.id)));
  if (selected.length === 0) return [];
  const baseTime = selected[0].time;
  return selected.map((k) => ({
    timeOffset: Number((k.time - baseTime).toFixed(3)),
    value: k.value,
    curve: k.curve,
  }));
}

export function pasteKeyframes(
  lanes: AutomationLane[],
  scope: 'channel' | 'global',
  param: AutomationParam,
  copied: CopiedKeyframe[],
  pasteAtTime: number,
  channelId?: string,
): { lanes: AutomationLane[]; pastedIds: string[] } {
  if (copied.length === 0) return { lanes, pastedIds: [] };
  let nextLanes = lanes;
  const pastedIds: string[] = [];
  const stamp = Date.now();
  copied.forEach((item, idx) => {
    const id = `kf-p-${stamp}-${idx}-${Math.random().toString(36).slice(2, 5)}`;
    pastedIds.push(id);
    nextLanes = upsertKeyframe(
      nextLanes,
      scope,
      param,
      Math.max(0, pasteAtTime + item.timeOffset),
      item.value,
      item.curve,
      channelId,
      id,
    );
  });
  return { lanes: nextLanes, pastedIds };
}

/**
 * Records a live motion sample (azimuth, elevation, distance) for a channel
 * while the user drags a source in 3D or on the Cartesian pad.
 */
export function recordChannelMotionSample(
  lanes: AutomationLane[],
  channelId: string,
  time: number,
  pos: { azimuth: number; elevation: number; distance: number },
  curve: AutomationCurve = 'smooth',
): AutomationLane[] {
  const quantTime = Number((Math.round(Math.max(0, time) / 0.08) * 0.08).toFixed(3));
  let next = upsertKeyframe(lanes, 'channel', 'azimuth', quantTime, pos.azimuth, curve, channelId);
  next = upsertKeyframe(next, 'channel', 'elevation', quantTime, pos.elevation, curve, channelId);
  next = upsertKeyframe(next, 'channel', 'distance', quantTime, pos.distance, curve, channelId);
  return next;
}

/**
 * Generates editable 3D trajectory keyframes for a channel across [startTime, endTime].
 */
export function applyTrajectoryToChannel(
  lanes: AutomationLane[],
  channel: AudioChannel,
  trajectory: TrajectoryType,
  startTime = 0,
  endTime = 8,
): AutomationLane[] {
  const t0 = Math.max(0, startTime);
  const dur = Math.max(1, endTime - t0);
  const stamp = Date.now();

  const replaceLane = (
    current: AutomationLane[],
    param: 'azimuth' | 'elevation' | 'distance',
    points: Array<{ frac: number; value: number; curve?: AutomationCurve }>,
  ): AutomationLane[] => {
    const laneId = makeLaneId('channel', param, channel.id);
    const meta = AUTOMATION_PARAM_MAP[param];
    const keyframes: AutomationKeyframe[] = points.map((p, idx) => ({
      id: `kf-tr-${param}-${stamp}-${idx}`,
      time: Number((t0 + p.frac * dur).toFixed(3)),
      value: Number(clamp(p.value, meta.min, meta.max).toFixed(2)),
      curve: p.curve ?? 'smooth',
    }));
    const without = current.filter((l) => l.id !== laneId);
    return [
      ...without,
      {
        id: laneId,
        scope: 'channel',
        channelId: channel.id,
        param,
        enabled: true,
        keyframes,
      },
    ];
  };

  const baseDist = clamp(channel.position.distance, 1.2, 8);
  const baseEl = channel.position.elevation;

  if (trajectory === 'circle') {
    let next = replaceLane(lanes, 'azimuth', [
      { frac: 0, value: -180, curve: 'linear' },
      { frac: 0.25, value: -90, curve: 'linear' },
      { frac: 0.5, value: 0, curve: 'linear' },
      { frac: 0.75, value: 90, curve: 'linear' },
      { frac: 1, value: 180, curve: 'linear' },
    ]);
    next = replaceLane(next, 'distance', [
      { frac: 0, value: baseDist, curve: 'smooth' },
      { frac: 1, value: baseDist, curve: 'smooth' },
    ]);
    next = replaceLane(next, 'elevation', [
      { frac: 0, value: baseEl, curve: 'smooth' },
      { frac: 1, value: baseEl, curve: 'smooth' },
    ]);
    return next;
  }

  if (trajectory === 'sideToSide') {
    let next = replaceLane(lanes, 'azimuth', [
      { frac: 0, value: -90, curve: 'smooth' },
      { frac: 0.5, value: 90, curve: 'smooth' },
      { frac: 1, value: -90, curve: 'smooth' },
    ]);
    next = replaceLane(next, 'distance', [
      { frac: 0, value: Math.min(baseDist, 2.8), curve: 'smooth' },
      { frac: 1, value: Math.min(baseDist, 2.8), curve: 'smooth' },
    ]);
    return next;
  }

  if (trajectory === 'approach') {
    let next = replaceLane(lanes, 'distance', [
      { frac: 0, value: 11.0, curve: 'smooth' },
      { frac: 0.48, value: 1.1, curve: 'smooth' },
      { frac: 1, value: 9.5, curve: 'smooth' },
    ]);
    next = replaceLane(next, 'azimuth', [
      { frac: 0, value: -32, curve: 'smooth' },
      { frac: 0.48, value: 0, curve: 'smooth' },
      { frac: 1, value: 38, curve: 'smooth' },
    ]);
    next = replaceLane(next, 'elevation', [
      { frac: 0, value: 6, curve: 'smooth' },
      { frac: 0.48, value: 0, curve: 'smooth' },
      { frac: 1, value: 8, curve: 'smooth' },
    ]);
    return next;
  }

  if (trajectory === 'spiral') {
    let next = replaceLane(lanes, 'azimuth', [
      { frac: 0, value: -180, curve: 'linear' },
      { frac: 0.25, value: 0, curve: 'linear' },
      { frac: 0.499, value: 180, curve: 'step' },
      { frac: 0.501, value: -180, curve: 'linear' },
      { frac: 0.75, value: 0, curve: 'linear' },
      { frac: 1, value: 180, curve: 'linear' },
    ]);
    next = replaceLane(next, 'distance', [
      { frac: 0, value: 8.5, curve: 'smooth' },
      { frac: 0.5, value: 4.2, curve: 'smooth' },
      { frac: 1, value: 1.3, curve: 'smooth' },
    ]);
    next = replaceLane(next, 'elevation', [
      { frac: 0, value: -18, curve: 'smooth' },
      { frac: 0.5, value: 14, curve: 'smooth' },
      { frac: 1, value: 46, curve: 'smooth' },
    ]);
    return next;
  }

  // 'free': anchor initial position at startTime so user can draw freely by dragging
  let next = replaceLane(lanes, 'azimuth', [
    { frac: 0, value: channel.position.azimuth, curve: 'smooth' },
  ]);
  next = replaceLane(next, 'elevation', [
    { frac: 0, value: channel.position.elevation, curve: 'smooth' },
  ]);
  next = replaceLane(next, 'distance', [
    { frac: 0, value: channel.position.distance, curve: 'smooth' },
  ]);
  return next;
}

/**
 * Samples 3D world points along a channel's automated position trajectory
 * for rendering the orbital path curve in the 3D Stage.
 */
export function sampleChannelTrajectoryPoints(
  snapshot: ProjectSnapshot,
  channelId: string,
  startTime: number,
  endTime: number,
  steps = 56,
): Vec3[] {
  const hasPosLane = snapshot.automationLanes.some(
    (l) =>
      l.enabled &&
      l.scope === 'channel' &&
      l.channelId === channelId &&
      l.keyframes.length >= 2 &&
      (l.param === 'azimuth' || l.param === 'elevation' || l.param === 'distance'),
  );
  if (!hasPosLane) return [];

  const dur = Math.max(0.25, endTime - startTime);
  const count = Math.max(8, Math.floor(steps));
  const points: Vec3[] = [];

  for (let i = 0; i <= count; i++) {
    const t = startTime + (i / count) * dur;
    const evalSnap = evaluateSnapshotAtTime(snapshot, t);
    const ch = evalSnap.channels.find((c) => c.id === channelId);
    if (!ch) continue;
    const eff = computeEffectivePosition(ch.position);
    points.push({ x: eff.x, y: eff.y, z: eff.z });
  }

  return points;
}

/**
 * Physical acoustic Doppler pitch ratio:
 * Approaching listener (distNow < distPrev, v_r < 0) => ratio > 1 (higher pitch)
 * Receding from listener (distNow > distPrev, v_r > 0) => ratio < 1 (lower pitch)
 * Clamped smoothly to [0.72, 1.38] for musical stability.
 */
export function computeDopplerPitchRatio(
  prevDistanceM: number,
  nextDistanceM: number,
  dtSec: number,
  dopplerEnabled: boolean,
): number {
  if (!dopplerEnabled || !Number.isFinite(dtSec) || dtSec <= 1e-4) {
    return 1.0;
  }
  const radialVelocity = (nextDistanceM - prevDistanceM) / dtSec; // m/s (+ receding, - approaching)
  if (Math.abs(radialVelocity) < 0.02) return 1.0;

  // Exaggerate slightly (1.8x studio Doppler factor) so realistic 2-12m sweeps are clearly audible
  const effectiveVel = clamp(radialVelocity * 1.8, -120, 140);
  const ratio = SPEED_OF_SOUND_MPS / (SPEED_OF_SOUND_MPS + effectiveVel);
  return Number(clamp(ratio, 0.72, 1.38).toFixed(4));
}
