import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDynamicEqOffsetDb,
  computeFrequencyCollisions,
  detectSpectralResonances,
  evaluateEqCurveDb,
  fitSketchPointsToEqBands,
} from './spectralDsp';
import {
  analyzeBufferSpectralProfile,
  computeAmbisonicsAcnSn3dGains,
  computeRebalanceStemGains,
  computeReferenceMatchDelta,
  computeVbapSpeakerGains,
} from './masteringDsp';
import {
  analyzePolyphonicNotes,
  midiToFreq,
  midiToNoteName,
  quantizeNotes,
  renderEditedNotesToMono,
} from './pitchDsp';
import { encodeWavBuffer, getOutputChannelCountForFormat } from './offlineExporter';
import { EqBand } from '../types/orbita';

test('Spectral EQ curve math accurately boosts/cuts at target frequency and applies Dynamic EQ', () => {
  const band: EqBand = {
    id: 'b1',
    enabled: true,
    type: 'bell',
    frequency: 1000,
    gainDb: 6,
    q: 2.0,
    routing: 'stereo',
    dynamicEnabled: true,
    dynamicThresholdDb: -30,
    dynamicRangeDb: -6,
  };
  const curve = evaluateEqCurveDb([band], [100, 1000, 10000], 48000);
  assert.ok(curve[1] > 5.5 && curve[1] < 6.5, `Expected ~+6 dB at 1 kHz, got ${curve[1]}`);
  assert.ok(Math.abs(curve[0]) < 0.5, 'Far low frequency should be near 0 dB');

  // Dynamic EQ engages when measured level exceeds threshold
  assert.equal(computeDynamicEqOffsetDb(band, -40), 0);
  assert.ok(computeDynamicEqOffsetDb(band, -12) <= -5.5);
});

test('EQ Sketch converts freehand drawn curve into valid parametric filter bands', () => {
  const sketch = [
    { freqHz: 60, gainDb: -8 },
    { freqHz: 250, gainDb: -2 },
    { freqHz: 1200, gainDb: 4.5 },
    { freqHz: 5000, gainDb: 3.0 },
    { freqHz: 14000, gainDb: -4.0 },
  ];
  const bands = fitSketchPointsToEqBands(sketch, 6);
  assert.ok(bands.length >= 2 && bands.length <= 6);
  assert.ok(bands.some((b) => b.gainDb > 2.5));
});

test('IPC frequency collision & spectral resonance detectors find overlapping peaks', () => {
  const pSpec = new Float32Array(128).fill(-75);
  const tSpec = new Float32Array(128).fill(-75);
  // Create strong collision around ~1800 Hz (bin ~10 at 48kHz Nyquist 24kHz)
  for (let i = 7; i <= 14; i++) {
    pSpec[i] = -18;
    tSpec[i] = -20;
  }
  const collisions = computeFrequencyCollisions(pSpec, tSpec, 48000, 80, -8);
  const midCollision = collisions.find((c) => c.freqHz === 1800);
  assert.ok(midCollision && midCollision.severity > 0.5 && midCollision.suggestedCutDb < -2);

  // Narrow harsh peak at bin 20 (~3750 Hz)
  const harsh = new Float32Array(128).fill(-48);
  harsh[20] = -24;
  const resonances = detectSpectralResonances(harsh, 48000, 100);
  assert.ok(resonances.length >= 1 && resonances[0].cutDb < -1);
});

test('Mastering Reference Match, Rebalance Stems, VBAP Multichannel & Ambisonics ACN/SN3D', () => {
  const sr = 48000;
  const buf = new Float32Array(sr);
  for (let i = 0; i < sr; i++) {
    buf[i] = 0.25 * Math.sin((2 * Math.PI * 440 * i) / sr);
  }
  const profile = analyzeBufferSpectralProfile(buf, sr);
  assert.equal(profile.bandLevelsDb.length, 8);
  assert.ok(profile.integratedLufs > -30 && profile.integratedLufs < 0);

  const delta = computeReferenceMatchDelta(profile.bandLevelsDb, [-18, -18, -20, -20, -20, -20, -22, -25]);
  assert.equal(delta.length, 8);

  const rb = computeRebalanceStemGains({
    enabled: true,
    vocalsDb: 6,
    bassDb: -6,
    drumsDb: 0,
    otherDb: 0,
  });
  assert.ok(rb.vocalsGain > 1.9 && rb.bassGain < 0.52);

  // VBAP 5.1 Left (-30°) should concentrate power on speaker 0 (L)
  const vbapL = computeVbapSpeakerGains(-30, 0, '5.1', 0);
  assert.equal(vbapL.length, 6);
  assert.ok(vbapL[0] > vbapL[1] * 2);

  // Ambisonics Order 1 (4ch), Order 2 (9ch), Order 3 (16ch)
  const foaLeft = computeAmbisonicsAcnSn3dGains(-90, 0, 1);
  assert.equal(foaLeft.length, 4);
  assert.ok(foaLeft[1] > 0.99, 'ACN 1 (Y) should be +1 for Left (-90°)');
  assert.equal(computeAmbisonicsAcnSn3dGains(0, 0, 2).length, 9);
  assert.equal(computeAmbisonicsAcnSn3dGains(0, 0, 3).length, 16);
});

test('Polyphonic DNA analyzer detects chord notes, quantizes, and resynthesizes cleanly', () => {
  const sr = 48000;
  const dur = 1.0;
  const samples = new Float32Array(sr * dur);
  // Synthesize A3 (MIDI 57, 220Hz) + E4 (MIDI 64, 329.63Hz) chord
  const f1 = midiToFreq(57);
  const f2 = midiToFreq(64);
  for (let i = 0; i < samples.length; i++) {
    const t = i / sr;
    samples[i] = 0.35 * Math.sin(2 * Math.PI * f1 * t) + 0.32 * Math.sin(2 * Math.PI * f2 * t);
  }
  const notes = analyzePolyphonicNotes(samples, sr, true);
  assert.ok(notes.length >= 2, `Expected >=2 polyphonic notes, got ${notes.length}`);
  assert.ok(notes.some((n) => Math.abs(n.midi - 57) <= 1));
  assert.ok(notes.some((n) => Math.abs(n.midi - 64) <= 1));
  assert.equal(midiToNoteName(69), 'A4');

  const q = quantizeNotes([{ ...notes[0], startTime: 0.27 }], 0.25, 1.0);
  assert.equal(q[0].startTime, 0.25);

  const rendered = renderEditedNotesToMono(notes, dur, sr);
  assert.equal(rendered.length, sr);
  let rms = 0;
  for (let i = 0; i < rendered.length; i++) rms += rendered[i] * rendered[i];
  assert.ok(Math.sqrt(rms / rendered.length) > 0.02, 'Resynthesized audio must be non-silent');
});

test('WAV encoder builds valid 16/24/32-bit RIFF headers for stereo and multichannel', () => {
  const chL = new Float32Array([0, 0.5, -0.5, 0.25]);
  const chR = new Float32Array([0, -0.5, 0.5, -0.25]);
  const wav16 = encodeWavBuffer([chL, chR], 48000, 16);
  const wav24 = encodeWavBuffer([chL, chR], 48000, 24);
  const wav32 = encodeWavBuffer([chL, chR], 96000, 32);

  assert.equal(wav16.byteLength, 44 + 4 * 2 * 2);
  assert.equal(wav24.byteLength, 44 + 4 * 2 * 3);
  assert.equal(wav32.byteLength, 44 + 4 * 2 * 4);

  const view = new DataView(wav32);
  assert.equal(view.getUint16(20, true), 3); // IEEE float
  assert.equal(view.getUint32(24, true), 96000);
  assert.equal(getOutputChannelCountForFormat('7.1.4'), 12);
  assert.equal(getOutputChannelCountForFormat('ambisonics3'), 16);
});
