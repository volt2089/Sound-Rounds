import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyTrajectoryToChannel,
  computeDopplerPitchRatio,
  copyKeyframes,
  deleteKeyframes,
  evaluateAutomationLane,
  evaluateSnapshotAtTime,
  makeLaneId,
  pasteKeyframes,
  recordChannelMotionSample,
  sampleChannelTrajectoryPoints,
  setKeyframesCurve,
  shiftKeyframes,
  snapTimeToGridOrMarkers,
  upsertKeyframe,
} from './automation';
import { createChannel, createEmptyProjectSnapshot } from '../state/channelLogic';
import { AutomationKeyframe, TimelineMarker } from '../types/orbita';

test('evaluateAutomationLane accurately interpolates linear, smooth, and step curves', () => {
  const linearKfs: AutomationKeyframe[] = [
    { id: 'k1', time: 0, value: -90, curve: 'linear' },
    { id: 'k2', time: 4, value: 90, curve: 'linear' },
  ];
  assert.equal(evaluateAutomationLane(linearKfs, 0), -90);
  assert.equal(evaluateAutomationLane(linearKfs, 2), 0);
  assert.equal(evaluateAutomationLane(linearKfs, 4), 90);

  const stepKfs: AutomationKeyframe[] = [
    { id: 's1', time: 0, value: -90, curve: 'step' },
    { id: 's2', time: 4, value: 90, curve: 'step' },
  ];
  assert.equal(evaluateAutomationLane(stepKfs, 3.9), -90);
  assert.equal(evaluateAutomationLane(stepKfs, 4.0), 90);

  const smoothKfs: AutomationKeyframe[] = [
    { id: 'c1', time: 0, value: 0, curve: 'smooth' },
    { id: 'c2', time: 2, value: 100, curve: 'smooth' },
  ];
  const atQuarter = evaluateAutomationLane(smoothKfs, 0.5)!;
  const atHalf = evaluateAutomationLane(smoothKfs, 1.0)!;
  const atThreeQuarters = evaluateAutomationLane(smoothKfs, 1.5)!;
  // Smooth ease-in-out is slower near endpoints than linear (25 / 75) and hits 50 at midpoint
  assert.ok(atQuarter < 25 && atQuarter > 5);
  assert.ok(Math.abs(atHalf - 50) < 1e-4);
  assert.ok(atThreeQuarters > 75 && atThreeQuarters < 95);
});

test('multi-keyframe copy, paste, shift, curve change, and delete work cleanly', () => {
  const laneId = makeLaneId('channel', 'azimuth', 'ch-1');
  let lanes = upsertKeyframe([], 'channel', 'azimuth', 0, -90, 'linear', 'ch-1', 'k1');
  lanes = upsertKeyframe(lanes, 'channel', 'azimuth', 2, 90, 'linear', 'ch-1', 'k2');

  // Change curve on multiple keyframes
  lanes = setKeyframesCurve(lanes, laneId, ['k1', 'k2'], 'smooth');
  assert.equal(lanes[0].keyframes[0].curve, 'smooth');
  assert.equal(lanes[0].keyframes[1].curve, 'smooth');

  // Copy & paste at t = 4s
  const copied = copyKeyframes(lanes[0], ['k1', 'k2']);
  assert.equal(copied.length, 2);
  assert.equal(copied[0].timeOffset, 0);
  assert.equal(copied[1].timeOffset, 2);

  const pasted = pasteKeyframes(lanes, 'channel', 'azimuth', copied, 4, 'ch-1');
  assert.equal(pasted.lanes[0].keyframes.length, 4);
  assert.equal(pasted.lanes[0].keyframes[2].time, 4);
  assert.equal(pasted.lanes[0].keyframes[3].time, 6);

  // Move multiple pasted keyframes together (+1s, -10°)
  const shifted = shiftKeyframes(pasted.lanes, laneId, pasted.pastedIds, 1, -10, false, []);
  assert.equal(shifted[0].keyframes[2].time, 5);
  assert.equal(shifted[0].keyframes[2].value, -100);
  assert.equal(shifted[0].keyframes[3].time, 7);
  assert.equal(shifted[0].keyframes[3].value, 80);

  // Delete selected keyframes
  const afterDel = deleteKeyframes(shifted, laneId, pasted.pastedIds);
  assert.equal(afterDel[0].keyframes.length, 2);
});

test('all 5 trajectories generate valid keyframes and Left/Right sweeps for sideToSide', () => {
  const ch = createChannel(0, { id: 'ch-1' });
  const baseSnap = { ...createEmptyProjectSnapshot(), channels: [ch] };

  // Side-to-side hits Left (-90°) at t=0 and Right (+90°) at t=4
  const sideLanes = applyTrajectoryToChannel([], ch, 'sideToSide', 0, 8);
  const sideSnap = { ...baseSnap, automationLanes: sideLanes };
  const atStart = evaluateSnapshotAtTime(sideSnap, 0);
  const atMid = evaluateSnapshotAtTime(sideSnap, 4);
  assert.equal(atStart.channels[0].position.azimuth, -90);
  assert.ok(atStart.channels[0].position.x < -1);
  assert.equal(atMid.channels[0].position.azimuth, 90);
  assert.ok(atMid.channels[0].position.x > 1);

  // Circle produces 3D trajectory points around listener
  const circleLanes = applyTrajectoryToChannel([], ch, 'circle', 0, 8);
  const circleSnap = { ...baseSnap, automationLanes: circleLanes };
  const pts = sampleChannelTrajectoryPoints(circleSnap, 'ch-1', 0, 8, 32);
  assert.equal(pts.length, 33);
  assert.ok(pts.some((p) => p.x < -1));
  assert.ok(pts.some((p) => p.x > 1));

  // Approach sweeps from far to close
  const approachLanes = applyTrajectoryToChannel([], ch, 'approach', 0, 8);
  const approachSnap = { ...baseSnap, automationLanes: approachLanes };
  assert.ok(evaluateSnapshotAtTime(approachSnap, 0).channels[0].position.distance > 9);
  assert.ok(evaluateSnapshotAtTime(approachSnap, 3.84).channels[0].position.distance < 1.5);

  // Spiral orbits inward while ascending in elevation
  const spiralLanes = applyTrajectoryToChannel([], ch, 'spiral', 0, 8);
  const spiralSnap = { ...baseSnap, automationLanes: spiralLanes };
  assert.ok(
    evaluateSnapshotAtTime(spiralSnap, 7.9).channels[0].position.elevation >
      evaluateSnapshotAtTime(spiralSnap, 0.1).channels[0].position.elevation + 40,
  );

  // Free trajectory anchors initial point and motion recording appends samples
  const freeLanes = applyTrajectoryToChannel([], ch, 'free', 0, 8);
  const recorded = recordChannelMotionSample(freeLanes, 'ch-1', 1.2, {
    azimuth: 65,
    elevation: 15,
    distance: 3.4,
  });
  const recSnap = { ...baseSnap, automationLanes: recorded };
  assert.equal(evaluateSnapshotAtTime(recSnap, 1.2).channels[0].position.azimuth, 65);
});

test('evaluateSnapshotAtTime animates global head rotation and acoustic bus controls', () => {
  const base = createEmptyProjectSnapshot();
  let lanes = upsertKeyframe([], 'global', 'headYaw', 0, -45, 'linear');
  lanes = upsertKeyframe(lanes, 'global', 'headYaw', 4, 45, 'linear');
  lanes = upsertKeyframe(lanes, 'global', 'reverbGainDb', 0, -24, 'linear');
  lanes = upsertKeyframe(lanes, 'global', 'reverbGainDb', 4, -6, 'linear');

  const snap = { ...base, automationLanes: lanes };
  const mid = evaluateSnapshotAtTime(snap, 2);
  assert.equal(mid.headRotation.yaw, 0);
  assert.equal(mid.reverb.gainDb, -15);
});

test('marker magnetic snap and Doppler pitch shift behave physically', () => {
  const markers: TimelineMarker[] = [
    { id: 'm1', time: 1.37, label: 'Drop', color: '#E69B3A' },
  ];
  // Within 0.16s threshold snaps exactly to marker 1.37 instead of 0.25 grid
  assert.equal(snapTimeToGridOrMarkers(1.42, true, 0.25, markers), 1.37);
  // Outside marker threshold snaps to 0.25 grid
  assert.equal(snapTimeToGridOrMarkers(2.61, true, 0.25, markers), 2.5);

  // Approaching listener -> pitch ratio > 1
  const approachPitch = computeDopplerPitchRatio(10, 8, 0.1, true);
  assert.ok(approachPitch > 1.05 && approachPitch <= 1.38);

  // Receding from listener -> pitch ratio < 1
  const recedePitch = computeDopplerPitchRatio(4, 6, 0.1, true);
  assert.ok(recedePitch < 0.95 && recedePitch >= 0.72);

  // Disabled Doppler always returns unity 1.0
  assert.equal(computeDopplerPitchRatio(10, 2, 0.1, false), 1.0);
});
