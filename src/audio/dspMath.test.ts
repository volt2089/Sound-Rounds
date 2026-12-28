import test from 'node:test';
import assert from 'node:assert/strict';
import {
  azimuthToPan,
  cartesianToPolar,
  computeClarityEqDb,
  computeEffectivePosition,
  computeFadeGain,
  computeHeadOrientationVectors,
  computeListenerRelativePan,
  computeOcclusionParams,
  computeStereoPointPositions,
  dbToGain,
  equalPowerPanGains,
  extractWaveformPeaks,
  formatDb,
  formatTimecode,
  gainToDb,
  polarToCartesian,
} from './dspMath';

test('dB to gain conversion handles silence, unity, and boost accurately', () => {
  assert.equal(dbToGain(-96), 0);
  assert.equal(dbToGain(-120), 0);
  assert.ok(Math.abs(dbToGain(0) - 1) < 1e-6);
  assert.ok(Math.abs(dbToGain(-6) - 0.501187) < 1e-4);
  assert.ok(Math.abs(dbToGain(24) - 15.84893) < 1e-3);
  assert.ok(Math.abs(gainToDb(1) - 0) < 1e-6);
  assert.equal(gainToDb(0), -96);
});

test('equal-power stereo pan separates Left and Right cleanly', () => {
  const fullLeft = equalPowerPanGains(-1);
  assert.ok(Math.abs(fullLeft.left - 1) < 1e-6);
  assert.ok(Math.abs(fullLeft.right - 0) < 1e-6);

  const fullRight = equalPowerPanGains(1);
  assert.ok(Math.abs(fullRight.left - 0) < 1e-6);
  assert.ok(Math.abs(fullRight.right - 1) < 1e-6);

  const center = equalPowerPanGains(0);
  assert.ok(Math.abs(center.left - Math.SQRT1_2) < 1e-6);
  assert.ok(Math.abs(center.right - Math.SQRT1_2) < 1e-6);
});

test('polar <-> Cartesian conversion preserves Front, Left, Right, Rear, and Elevation', () => {
  const front = polarToCartesian(0, 0, 5);
  assert.deepEqual(front, { x: 0, y: 0, z: -5 });

  const right = polarToCartesian(90, 0, 4);
  assert.deepEqual(right, { x: 4, y: 0, z: 0 });

  const left = polarToCartesian(-90, 0, 4);
  assert.deepEqual(left, { x: -4, y: 0, z: 0 });

  const backPolar = cartesianToPolar(-4, 0, 0);
  assert.equal(backPolar.azimuth, -90);
  assert.equal(backPolar.elevation, 0);
  assert.equal(backPolar.distance, 4);

  const elevated = polarToCartesian(45, 30, 10);
  const roundTrip = cartesianToPolar(elevated.x, elevated.y, elevated.z);
  assert.ok(Math.abs(roundTrip.azimuth - 45) < 0.2);
  assert.ok(Math.abs(roundTrip.elevation - 30) < 0.2);
  assert.ok(Math.abs(roundTrip.distance - 10) < 0.05);

  // Lower hemisphere: Front-Below (0°, -40°) => y < 0, z < 0
  const frontBelow = polarToCartesian(0, -40, 4);
  assert.ok(frontBelow.y < -2.4 && frontBelow.z < -2.9);
  const fbPolar = cartesianToPolar(frontBelow.x, frontBelow.y, frontBelow.z);
  assert.ok(Math.abs(fbPolar.azimuth - 0) < 0.2);
  assert.ok(Math.abs(fbPolar.elevation - -40) < 0.2);

  // Lower hemisphere: Rear-Below (180°, -40°) => y < 0, z > 0
  const rearBelow = polarToCartesian(180, -40, 4);
  assert.ok(rearBelow.y < -2.4 && rearBelow.z > 2.9);
  const rbPolar = cartesianToPolar(rearBelow.x, rearBelow.y, rearBelow.z);
  assert.ok(Math.abs(Math.abs(rbPolar.azimuth) - 180) < 0.2);
  assert.ok(Math.abs(rbPolar.elevation - -40) < 0.2);

  // Deep Nadir (-85°, 12 m) => unrestricted negative Y below -11 m
  const nadir = polarToCartesian(0, -85, 12);
  assert.ok(nadir.y < -11.9);
});

test('azimuthToPan maps left/right azimuth accurately', () => {
  assert.equal(azimuthToPan(-90), -1);
  assert.equal(azimuthToPan(0), 0);
  assert.equal(azimuthToPan(90), 1);
});

test('fade envelope shapes fade-in and fade-out smoothly', () => {
  assert.equal(computeFadeGain(0, 4, 1, 1), 0);
  assert.ok(Math.abs(computeFadeGain(0.5, 4, 1, 1) - 0.5) < 1e-5);
  assert.equal(computeFadeGain(2, 4, 1, 1), 1);
  assert.ok(Math.abs(computeFadeGain(3.5, 4, 1, 1) - 0.5) < 1e-5);
  assert.equal(computeFadeGain(4, 4, 1, 1), 0);
});

test('waveform peak extraction and formatters work deterministically', () => {
  const samples = new Float32Array([0.1, -0.8, 0.2, 0.4]);
  const peaks = extractWaveformPeaks(samples, 2);
  assert.equal(peaks.length, 2);
  assert.ok(Math.abs(peaks[0] - 0.8) < 1e-6);
  assert.ok(Math.abs(peaks[1] - 0.4) < 1e-6);

  assert.equal(formatTimecode(65.42), '01:05.42');
  assert.equal(formatDb(-96), '-∞ dB');
  assert.equal(formatDb(3.5), '+3.5 dB');
});

test('effective spatial scaling applies azimuthScale (0.2..4) and distanceScale (0.01..10)', () => {
  const eff = computeEffectivePosition({
    azimuth: 45,
    elevation: 10,
    distance: 4,
    azimuthScale: 2,
    distanceScale: 2.5,
  });
  assert.equal(eff.azimuth, 90);
  assert.equal(eff.distance, 10);
  assert.ok(eff.x > 9.5); // +X Right
});

test('stereo L/R points respect mono collapse, mirrored width, and independent offsets', () => {
  const basePos = {
    azimuth: 0,
    elevation: 0,
    distance: 4,
    azimuthScale: 1,
    distanceScale: 1,
    stereoWidth: 180,
    stereoLinked: true,
    stereoLeftOffset: { azimuth: -30, elevation: 15 },
    stereoRightOffset: { azimuth: 60, elevation: -10 },
  };

  // Mono collapses L and R to center
  const mono = computeStereoPointPositions(basePos, false);
  assert.deepEqual(mono.left, mono.center);
  assert.deepEqual(mono.right, mono.center);

  // Mirrored stereo at width 180° puts L at -90° (-X) and R at +90° (+X)
  const mirrored = computeStereoPointPositions(basePos, true);
  assert.equal(mirrored.leftAzimuth, -90);
  assert.equal(mirrored.rightAzimuth, 90);
  assert.equal(mirrored.left.x, -4);
  assert.equal(mirrored.right.x, 4);

  // Independent stereo puts L and R at asymmetric custom angles
  const indep = computeStereoPointPositions({ ...basePos, stereoLinked: false }, true);
  assert.equal(indep.leftAzimuth, -30);
  assert.equal(indep.rightAzimuth, 60);
  assert.ok(indep.left.y > 0);
  assert.ok(indep.right.y < 0);
});

test('occlusion and binaural clarity curves behave accurately', () => {
  const open = computeOcclusionParams(0);
  assert.equal(open.cutoffHz, 20000);
  assert.equal(open.gainDb, 0);

  const fullOcc = computeOcclusionParams(1);
  assert.equal(fullOcc.cutoffHz, 420);
  assert.equal(fullOcc.gainDb, -12);

  // Clarity is active ONLY in binaural mode
  assert.deepEqual(computeClarityEqDb(100, false), { presenceDb: 0, airDb: 0 });
  const binHigh = computeClarityEqDb(100, true);
  assert.ok(binHigh.presenceDb > 4);
  assert.ok(binHigh.airDb > 3);
});

test('head rotation produces orthonormal Web Audio forward and up vectors', () => {
  const neutral = computeHeadOrientationVectors({ yaw: 0, pitch: 0, roll: 0 });
  assert.deepEqual(neutral.forward, { x: 0, y: 0, z: -1 });
  assert.deepEqual(neutral.up, { x: 0, y: 1, z: 0 });

  // Turn head +90° Right -> looking along +X
  const right = computeHeadOrientationVectors({ yaw: 90, pitch: 0, roll: 0 });
  assert.deepEqual(right.forward, { x: 1, y: 0, z: 0 });
  assert.deepEqual(right.up, { x: 0, y: 1, z: 0 });

  // Arbitrary compound rotation stays orthonormal (unit lengths and dot === 0)
  const compound = computeHeadOrientationVectors({ yaw: 37, pitch: -24, roll: 18 });
  const fLen = Math.hypot(compound.forward.x, compound.forward.y, compound.forward.z);
  const uLen = Math.hypot(compound.up.x, compound.up.y, compound.up.z);
  const dot =
    compound.forward.x * compound.up.x +
    compound.forward.y * compound.up.y +
    compound.forward.z * compound.up.z;

  assert.ok(Math.abs(fLen - 1) < 1e-4);
  assert.ok(Math.abs(uLen - 1) < 1e-4);
  assert.ok(Math.abs(dot) < 1e-4);
});

test('computeListenerRelativePan separates Left/Right and rotates with listener head yaw', () => {
  const neutral = { yaw: 0, pitch: 0, roll: 0 };
  assert.equal(computeListenerRelativePan({ x: -3, y: 0, z: 0 }, neutral), -1);
  assert.equal(computeListenerRelativePan({ x: 3, y: 0, z: 0 }, neutral), 1);
  assert.equal(computeListenerRelativePan({ x: 0, y: 0, z: -3 }, neutral), 0);

  // If listener turns head +90° Right, a front source (0,0,-3) is now directly to the listener's LEFT (-1)
  assert.equal(computeListenerRelativePan({ x: 0, y: 0, z: -3 }, { yaw: 90, pitch: 0, roll: 0 }), -1);
  // If listener turns head -90° Left, a front source (0,0,-3) is now directly to the listener's RIGHT (+1)
  assert.equal(computeListenerRelativePan({ x: 0, y: 0, z: -3 }, { yaw: -90, pitch: 0, roll: 0 }), 1);
});

