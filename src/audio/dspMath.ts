export const MIN_GAIN_DB = -96;
export const MAX_GAIN_DB = 24;
export const MIN_DISTANCE_M = 0.1;
export const MAX_DISTANCE_M = 30;

export function clamp(value: number, min: number, max: number): number {
  if (Number.isNaN(value)) return min;
  return Math.min(max, Math.max(min, value));
}

/**
 * Converts decibels (-96 to +24 dB) to linear amplitude.
 * At or below -96 dB returns exact 0 for true silence.
 */
export function dbToGain(db: number): number {
  const clamped = clamp(db, MIN_GAIN_DB, MAX_GAIN_DB);
  if (clamped <= MIN_GAIN_DB) return 0;
  return Math.pow(10, clamped / 20);
}

/**
 * Converts linear amplitude to decibels, clamped to [-96, +24].
 */
export function gainToDb(gain: number): number {
  if (!Number.isFinite(gain) || gain <= 1e-5) return MIN_GAIN_DB;
  return clamp(20 * Math.log10(gain), MIN_GAIN_DB, MAX_GAIN_DB);
}

/**
 * Equal-power stereo panning gains.
 * pan = -1 => Full Left (L = 1, R = 0)
 * pan =  0 => Center (L = 0.7071, R = 0.7071)
 * pan = +1 => Full Right (L = 0, R = 1)
 */
export function equalPowerPanGains(pan: number): { left: number; right: number } {
  const p = clamp(pan, -1, 1);
  const angle = ((p + 1) * Math.PI) / 4;
  return {
    left: Math.cos(angle),
    right: Math.sin(angle),
  };
}

/**
 * Converts polar spatial coordinates (azimuth deg, elevation deg, distance m)
 * to right-handed Three.js / Web Audio Cartesian coordinates:
 * +X = Right, +Y = Up, -Z = Front
 * azimuth = 0° => (0, 0, -d) Front
 * azimuth = +90° => (+d, 0, 0) Right
 * azimuth = -90° => (-d, 0, 0) Left
 * azimuth = ±180° => (0, 0, +d) Rear
 */
export function polarToCartesian(
  azimuthDeg: number,
  elevationDeg: number,
  distanceM: number,
): { x: number; y: number; z: number } {
  const az = (clamp(azimuthDeg, -180, 180) * Math.PI) / 180;
  const el = (clamp(elevationDeg, -90, 90) * Math.PI) / 180;
  const d = clamp(distanceM, MIN_DISTANCE_M, MAX_DISTANCE_M);

  const cosEl = Math.cos(el);
  const x = d * cosEl * Math.sin(az);
  const y = d * Math.sin(el);
  const z = -d * cosEl * Math.cos(az);

  return {
    x: Math.abs(x) < 1e-6 ? 0 : Number(x.toFixed(3)),
    y: Math.abs(y) < 1e-6 ? 0 : Number(y.toFixed(3)),
    z: Math.abs(z) < 1e-6 ? 0 : Number(z.toFixed(3)),
  };
}

/**
 * Converts right-handed Cartesian coordinates (+X Right, +Y Up, -Z Front)
 * to polar spatial coordinates (azimuth ±180°, elevation ±90°, distance 0.1..30 m).
 */
export function cartesianToPolar(
  x: number,
  y: number,
  z: number,
): { azimuth: number; elevation: number; distance: number } {
  const rawDist = Math.hypot(x, y, z);
  const distance = clamp(rawDist, MIN_DISTANCE_M, MAX_DISTANCE_M);

  if (rawDist < 1e-6) {
    return { azimuth: 0, elevation: 0, distance: MIN_DISTANCE_M };
  }

  const elevation = clamp((Math.asin(clamp(y / rawDist, -1, 1)) * 180) / Math.PI, -90, 90);
  const azimuth = clamp((Math.atan2(x, -z) * 180) / Math.PI, -180, 180);

  return {
    azimuth: Number(azimuth.toFixed(1)),
    elevation: Number(elevation.toFixed(1)),
    distance: Number(distance.toFixed(2)),
  };
}

/**
 * Maps azimuth degrees (-180..+180) to stereo pan (-1..+1) for Phase 1 L/R positioning.
 * -90° => -1 (Left), 0° => 0 (Center), +90° => +1 (Right), ±180° => 0 (Rear center).
 */
export function azimuthToPan(azimuthDeg: number): number {
  const rad = (clamp(azimuthDeg, -180, 180) * Math.PI) / 180;
  return Number(clamp(Math.sin(rad), -1, 1).toFixed(3));
}

/**
 * Calculates smooth cosine-shaped fade envelope multiplier [0..1] for a position inside a clip.
 */
export function computeFadeGain(
  timeInClip: number,
  clipDuration: number,
  fadeIn: number,
  fadeOut: number,
): number {
  if (clipDuration <= 0 || timeInClip < 0 || timeInClip > clipDuration) {
    return 0;
  }

  let gain = 1;
  if (fadeIn > 0 && timeInClip < fadeIn) {
    const t = clamp(timeInClip / fadeIn, 0, 1);
    gain *= 0.5 - 0.5 * Math.cos(Math.PI * t);
  }
  if (fadeOut > 0 && timeInClip > clipDuration - fadeOut) {
    const remaining = clipDuration - timeInClip;
    const t = clamp(remaining / fadeOut, 0, 1);
    gain *= 0.5 - 0.5 * Math.cos(Math.PI * t);
  }

  return clamp(gain, 0, 1);
}

/**
 * Extracts normalized [0..1] peak waveform buckets from PCM samples for timeline display.
 */
export function extractWaveformPeaks(samples: Float32Array, buckets: number): number[] {
  const count = Math.max(1, Math.floor(buckets));
  const peaks: number[] = new Array(count).fill(0);
  if (samples.length === 0) return peaks;

  const blockSize = samples.length / count;
  for (let i = 0; i < count; i++) {
    const start = Math.floor(i * blockSize);
    const end = Math.min(samples.length, Math.max(start + 1, Math.floor((i + 1) * blockSize)));
    let maxVal = 0;
    for (let j = start; j < end; j++) {
      const v = Math.abs(samples[j]);
      if (v > maxVal) maxVal = v;
    }
    peaks[i] = clamp(maxVal, 0, 1);
  }
  return peaks;
}

/**
 * Formats seconds as studio timecode MM:SS.cc (centiseconds)
 */
export function formatTimecode(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const centis = Math.floor((safe - Math.floor(safe)) * 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${String(centis).padStart(2, '0')}`;
}

/**
 * Formats dB cleanly with tabular consistency
 */
export function formatDb(db: number): string {
  if (db <= MIN_GAIN_DB + 0.05) return '-∞ dB';
  const sign = db > 0.05 ? '+' : '';
  return `${sign}${db.toFixed(1)} dB`;
}

/**
 * Maps linear meter amplitude [0..1.5] to normalized meter bar percentage [0..100]
 * using a logarithmic scale from -60 dB to +3 dB.
 */
export function linearToMeterPercent(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-4) return 0;
  const db = 20 * Math.log10(linear);
  const normalized = (db + 60) / 63; // -60 dB -> 0%, +3 dB -> 100%
  return clamp(normalized * 100, 0, 100);
}

/**
 * Wraps any angle in degrees into [-180, 180].
 */
export function wrapAzimuthDeg(deg: number): number {
  let a = ((deg + 180) % 360 + 360) % 360 - 180;
  if (a === -180 && deg > 0) a = 180;
  return Number(a.toFixed(2));
}

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

/**
 * Applies azimuthScale (0.2..4) and distanceScale (0.01..10) to a channel's base position.
 */
export function computeEffectivePosition(pos: {
  azimuth: number;
  elevation: number;
  distance: number;
  azimuthScale: number;
  distanceScale: number;
}): { azimuth: number; elevation: number; distance: number; x: number; y: number; z: number } {
  const azScale = clamp(pos.azimuthScale, 0.2, 4);
  const distScale = clamp(pos.distanceScale, 0.01, 10);
  const effectiveAz = wrapAzimuthDeg(pos.azimuth * azScale);
  const effectiveEl = clamp(pos.elevation, -90, 90);
  const effectiveDist = clamp(pos.distance * distScale, MIN_DISTANCE_M, MAX_DISTANCE_M);
  const cart = polarToCartesian(effectiveAz, effectiveEl, effectiveDist);
  return {
    azimuth: effectiveAz,
    elevation: effectiveEl,
    distance: Number(effectiveDist.toFixed(2)),
    ...cart,
  };
}

/**
 * Computes 3D L and R acoustic source positions for stereo channels (mirrored or independent),
 * or collapses both to center for mono channels.
 */
export function computeStereoPointPositions(
  pos: {
    azimuth: number;
    elevation: number;
    distance: number;
    azimuthScale: number;
    distanceScale: number;
    stereoWidth: number;
    stereoLinked: boolean;
    stereoLeftOffset: { azimuth: number; elevation: number };
    stereoRightOffset: { azimuth: number; elevation: number };
  },
  isStereo: boolean,
): { center: Vec3; left: Vec3; right: Vec3; leftAzimuth: number; rightAzimuth: number } {
  const eff = computeEffectivePosition(pos);
  const center: Vec3 = { x: eff.x, y: eff.y, z: eff.z };

  if (!isStereo) {
    return {
      center,
      left: center,
      right: center,
      leftAzimuth: eff.azimuth,
      rightAzimuth: eff.azimuth,
    };
  }

  let azL: number;
  let elL: number;
  let azR: number;
  let elR: number;

  if (pos.stereoLinked) {
    const halfWidth = clamp(pos.stereoWidth, 0, 180) / 2;
    azL = wrapAzimuthDeg(eff.azimuth - halfWidth);
    azR = wrapAzimuthDeg(eff.azimuth + halfWidth);
    elL = eff.elevation;
    elR = eff.elevation;
  } else {
    azL = wrapAzimuthDeg(eff.azimuth + clamp(pos.stereoLeftOffset.azimuth, -180, 180));
    elL = clamp(eff.elevation + clamp(pos.stereoLeftOffset.elevation, -90, 90), -90, 90);
    azR = wrapAzimuthDeg(eff.azimuth + clamp(pos.stereoRightOffset.azimuth, -180, 180));
    elR = clamp(eff.elevation + clamp(pos.stereoRightOffset.elevation, -90, 90), -90, 90);
  }

  return {
    center,
    left: polarToCartesian(azL, elL, eff.distance),
    right: polarToCartesian(azR, elR, eff.distance),
    leftAzimuth: azL,
    rightAzimuth: azR,
  };
}

/**
 * Maps occlusion [0..1] to realistic low-pass cutoff (20kHz -> 420Hz) and attenuation (0 -> -12 dB).
 */
export function computeOcclusionParams(occlusion: number): { cutoffHz: number; gainDb: number } {
  const occ = clamp(occlusion, 0, 1);
  // Logarithmic frequency sweep for natural perceptual darkening
  const cutoffHz = Math.round(20000 * Math.pow(420 / 20000, occ));
  const gainDb = Number((-12 * occ).toFixed(2));
  return { cutoffHz, gainDb };
}

/**
 * Computes binaural clarity EQ gains (active strictly in binaural output mode).
 * clarity 0..100 -> -3 dB to +5.5 dB presence/air shaping.
 */
export function computeClarityEqDb(
  clarity: number,
  isBinaural: boolean,
): { presenceDb: number; airDb: number } {
  if (!isBinaural) {
    return { presenceDb: 0, airDb: 0 };
  }
  const c = clamp(clarity, 0, 100);
  const norm = (c - 50) / 50; // -1 to +1
  const presenceDb = Number((norm >= 0 ? norm * 5.0 : norm * 3.0).toFixed(2));
  const airDb = Number((norm >= 0 ? norm * 4.0 : norm * 2.5).toFixed(2));
  return { presenceDb, airDb };
}

/**
 * Converts listener head rotation (yaw ±180°, pitch ±90°, roll ±90°) into orthonormal
 * right-handed Web Audio AudioListener forward & up vectors (YXZ Euler order).
 * Default (0,0,0): forward = (0, 0, -1), up = (0, 1, 0).
 * +yaw turns head RIGHT (+X), +pitch tilts head UP (+Y), +roll tilts head RIGHT.
 */
export function computeHeadOrientationVectors(head: {
  yaw: number;
  pitch: number;
  roll: number;
}): { forward: Vec3; up: Vec3 } {
  const yawRad = (-clamp(head.yaw, -180, 180) * Math.PI) / 180; // right-handed Y rotation: -yaw faces +X
  const pitchRad = (clamp(head.pitch, -90, 90) * Math.PI) / 180;
  const rollRad = (-clamp(head.roll, -90, 90) * Math.PI) / 180;

  const cy = Math.cos(yawRad);
  const sy = Math.sin(yawRad);
  const cp = Math.cos(pitchRad);
  const sp = Math.sin(pitchRad);
  const cr = Math.cos(rollRad);
  const sr = Math.sin(rollRad);

  // Rotate base forward (0, 0, -1) by R_y(yaw) * R_x(pitch) * R_z(roll)
  // Since roll around Z doesn't change (0, 0, -1):
  // R_x(pitch) * (0, 0, -1) = (0, sp, -cp)
  // R_y(yaw) * (0, sp, -cp) = (-sy * cp, sp, -cy * cp)
  const fx = -sy * cp;
  const fy = sp;
  const fz = -cy * cp;

  // Rotate base up (0, 1, 0):
  // R_z(roll) * (0, 1, 0) = (-sr, cr, 0)
  // R_x(pitch) * (-sr, cr, 0) = (-sr, cr * cp, cr * sp)
  // R_y(yaw) * (-sr, cr*cp, cr*sp) = (-cy*sr + sy*cr*sp, cr*cp, sy*sr + cy*cr*sp)
  const ux = -cy * sr + sy * cr * sp;
  const uy = cr * cp;
  const uz = sy * sr + cy * cr * sp;

  const clean = (v: number) => (Math.abs(v) < 1e-6 ? 0 : Number(v.toFixed(6)));
  return {
    forward: { x: clean(fx), y: clean(fy), z: clean(fz) },
    up: { x: clean(ux), y: clean(uy), z: clean(uz) },
  };
}

/**
 * Projects a 3D world source point onto the listener's head-relative Right axis
 * (right = forward x up), returning a signed lateral pan value in [-1, +1]:
 * -1 => directly Left of listener's head
 *  0 => Front, Rear, or directly Above/Below listener
 * +1 => directly Right of listener's head
 */
export function computeListenerRelativePan(
  point: Vec3,
  head: { yaw: number; pitch: number; roll: number },
): number {
  const dist = Math.hypot(point.x, point.y, point.z);
  if (dist < 1e-5) return 0;

  const { forward, up } = computeHeadOrientationVectors(head);
  // Right = forward x up (right-handed coordinates: (0,0,-1) x (0,1,0) = (1,0,0))
  const rx = forward.y * up.z - forward.z * up.y;
  const ry = forward.z * up.x - forward.x * up.z;
  const rz = forward.x * up.y - forward.y * up.x;
  const rLen = Math.hypot(rx, ry, rz);
  if (rLen < 1e-5) return 0;

  const dot = (point.x * rx + point.y * ry + point.z * rz) / (dist * rLen);
  return Number(clamp(dot, -1, 1).toFixed(4));
}


