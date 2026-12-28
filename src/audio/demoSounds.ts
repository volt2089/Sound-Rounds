import { AudioChannel, AudioClip, ProjectSnapshot } from '../types/orbita';
import { extractWaveformPeaks } from './dspMath';
import {
  createChannel,
  createDefaultGroups,
  createDefaultMaster,
  createDefaultMasteringSuite,
  createDefaultReflections,
  createDefaultReverb,
  createDefaultSends,
  createDefaultUnmasking,
} from '../state/channelLogic';

export interface GeneratedDemoData {
  buffers: Map<string, AudioBuffer>;
  snapshot: ProjectSnapshot;
}

function createStereoBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  render: (t: number, i: number, sr: number) => [number, number],
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(2, length, sr);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  for (let i = 0; i < length; i++) {
    const [l, r] = render(i / sr, i, sr);
    left[i] = l;
    right[i] = r;
  }
  return buffer;
}

function createMonoBuffer(
  ctx: BaseAudioContext,
  durationSec: number,
  render: (t: number, i: number, sr: number) => number,
): AudioBuffer {
  const sr = ctx.sampleRate;
  const length = Math.floor(sr * durationSec);
  const buffer = ctx.createBuffer(1, length, sr);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < length; i++) {
    data[i] = render(i / sr, i, sr);
  }
  return buffer;
}

function makeDemoClip(
  id: string,
  name: string,
  bufferId: string,
  buffer: AudioBuffer,
  startTime = 0,
): AudioClip {
  const monoMix = buffer.getChannelData(0);
  return {
    id,
    name,
    bufferId,
    startTime,
    trimStart: 0,
    trimEnd: Number(buffer.duration.toFixed(3)),
    sourceDuration: Number(buffer.duration.toFixed(3)),
    fadeIn: 0.04,
    fadeOut: 0.08,
    peaks: extractWaveformPeaks(monoMix, 120),
    channels: buffer.numberOfChannels > 1 ? 2 : 1,
  };
}

/**
 * Generates deterministic, musical studio stems completely procedurally using Web Audio buffers.
 * Zero network fetches, zero external audio assets.
 */
export function buildDemoProject(ctx: BaseAudioContext): GeneratedDemoData {
  const duration = 8.0; // 4 bars at 120 BPM
  const beatDur = 0.5;

  // 1. Pulso Rítmico (Warm acoustic kick + crisp rim/hat pulse)
  let noiseSeed = 1337;
  const nextRand = () => {
    noiseSeed = (noiseSeed * 16807) % 2147483647;
    return (noiseSeed / 2147483647) * 2 - 1;
  };

  const pulseBuffer = createStereoBuffer(ctx, duration, (t) => {
    const beatPos = t % beatDur;
    const step = Math.floor(t / (beatDur / 2)) % 8;

    // Kick on beats 0, 2, 4, 6
    let kick = 0;
    if (step % 2 === 0) {
      const env = Math.exp(-beatPos * 14);
      const pitch = 52 + 95 * Math.exp(-beatPos * 36);
      kick = Math.sin(2 * Math.PI * pitch * beatPos) * env * 0.52;
    }

    // Soft shaker / hat on eighth-note offbeats
    const eighthPos = t % (beatDur / 2);
    const hatEnv = Math.exp(-eighthPos * 42) * (step % 2 === 1 ? 0.14 : 0.06);
    const hat = nextRand() * hatEnv;

    return [kick + hat * 0.85, kick + hat * 1.05];
  });

  // 2. Acorde Pad (Warm Rhodes-like minor 9th / major 7th progression)
  const chords = [
    [220.0, 261.63, 329.63, 392.0, 493.88], // Am9
    [174.61, 220.0, 261.63, 329.63, 392.0], // Fmaj9
    [196.0, 246.94, 293.66, 392.0, 440.0], // G6
    [164.81, 246.94, 293.66, 329.63, 392.0], // Em7
  ];

  const padBuffer = createStereoBuffer(ctx, duration, (t) => {
    const barIdx = Math.min(3, Math.floor(t / 2.0));
    const localT = t % 2.0;
    const attack = Math.min(1, localT / 0.14);
    const release = Math.min(1, Math.max(0, (2.0 - localT) / 0.25));
    const env = attack * release * 0.14;
    const notes = chords[barIdx];

    let l = 0;
    let r = 0;
    for (let n = 0; n < notes.length; n++) {
      const f = notes[n];
      const lfo = 1 + 0.002 * Math.sin(2 * Math.PI * (0.6 + n * 0.15) * t);
      l += Math.sin(2 * Math.PI * f * lfo * t) + 0.2 * Math.sin(4 * Math.PI * f * t);
      r += Math.sin(2 * Math.PI * (f * 1.003) * lfo * t + 0.7) + 0.2 * Math.sin(4 * Math.PI * f * t + 0.4);
    }
    return [l * env, r * env];
  });

  // 3. Arpegio Izquierda (Plucked synth/kalimba motif - Mono for crisp localization)
  const arpNotes = [440, 523.25, 659.25, 783.99, 659.25, 523.25, 587.33, 493.88];
  const arpBuffer = createMonoBuffer(ctx, duration, (t) => {
    const stepDur = 0.25;
    const idx = Math.floor(t / stepDur) % arpNotes.length;
    const localT = t % stepDur;
    const freq = arpNotes[idx];
    const env = Math.exp(-localT * 12) * Math.min(1, localT / 0.004);
    const fundamental = Math.sin(2 * Math.PI * freq * localT);
    const overtone = 0.35 * Math.sin(2 * Math.PI * freq * 2 * localT) * Math.exp(-localT * 24);
    return (fundamental + overtone) * env * 0.38;
  });

  // 4. Campana Derecha (Resonant FM bell chimes - Mono)
  const bellFreqs = [880, 1046.5, 783.99, 659.25];
  const bellBuffer = createMonoBuffer(ctx, duration, (t) => {
    const slotDur = 2.0;
    const idx = Math.floor(t / slotDur) % bellFreqs.length;
    const localT = t % slotDur;
    if (localT < 0.5) return 0; // enter on beat 2 of each bar
    const noteT = localT - 0.5;
    const f = bellFreqs[idx];
    const env = Math.exp(-noteT * 2.8) * Math.min(1, noteT / 0.005);
    const mod = Math.sin(2 * Math.PI * f * 2.41 * noteT) * Math.exp(-noteT * 6) * 1.2;
    return Math.sin(2 * Math.PI * f * noteT + mod) * env * 0.34;
  });

  const buffers = new Map<string, AudioBuffer>([
    ['demo-pulse', pulseBuffer],
    ['demo-pad', padBuffer],
    ['demo-arp', arpBuffer],
    ['demo-bell', bellBuffer],
  ]);

  const channels: AudioChannel[] = [
    createChannel(0, {
      id: 'ch-1',
      name: 'Pulso Rítmico',
      color: '#A78BFA',
      volumeDb: -1.5,
      group: 'A',
      isStereo: true,
      sendA: -18,
      position: {
        mode: 'polar',
        azimuth: 0,
        elevation: -8,
        distance: 2.2,
        x: 0,
        y: -0.306,
        z: -2.179,
        azimuthScale: 1,
        distanceScale: 1,
        directGainDb: 0,
        occlusion: 0,
        stereoWidth: 35,
        stereoLinked: true,
        stereoLeftOffset: { azimuth: -17.5, elevation: 0 },
        stereoRightOffset: { azimuth: 17.5, elevation: 0 },
      },
      clips: [makeDemoClip('clip-1', 'Pulso 120 BPM', 'demo-pulse', pulseBuffer, 0)],
    }),
    createChannel(1, {
      id: 'ch-2',
      name: 'Acorde Pad',
      color: '#38BDF8',
      volumeDb: -3.0,
      group: 'B',
      isStereo: true,
      sendA: -10,
      sendB: -14,
      position: {
        mode: 'polar',
        azimuth: -18,
        elevation: 10,
        distance: 3.6,
        x: -1.095,
        y: 0.625,
        z: -3.372,
        azimuthScale: 1,
        distanceScale: 1,
        directGainDb: 0,
        occlusion: 0,
        stereoWidth: 72,
        stereoLinked: true,
        stereoLeftOffset: { azimuth: -36, elevation: 0 },
        stereoRightOffset: { azimuth: 36, elevation: 0 },
      },
      clips: [makeDemoClip('clip-2', 'Progresión Am9', 'demo-pad', padBuffer, 0)],
    }),
    createChannel(2, {
      id: 'ch-3',
      name: 'Arpegio Izq.',
      color: '#34D399',
      volumeDb: -2.0,
      group: 'B',
      isStereo: false,
      sendA: -12,
      position: {
        mode: 'polar',
        azimuth: -54,
        elevation: 6,
        distance: 2.8,
        x: -2.253,
        y: 0.293,
        z: -1.637,
        azimuthScale: 1,
        distanceScale: 1,
        directGainDb: 0,
        occlusion: 0,
        stereoWidth: 0,
        stereoLinked: true,
        stereoLeftOffset: { azimuth: 0, elevation: 0 },
        stereoRightOffset: { azimuth: 0, elevation: 0 },
      },
      clips: [makeDemoClip('clip-3', 'Motivo Pluck', 'demo-arp', arpBuffer, 0)],
    }),
    createChannel(3, {
      id: 'ch-4',
      name: 'Campana Der.',
      color: '#FB7185',
      volumeDb: -2.5,
      group: 'A',
      isStereo: false,
      sendB: -8,
      position: {
        mode: 'polar',
        azimuth: 58,
        elevation: 22,
        distance: 3.2,
        x: 2.517,
        y: 1.199,
        z: -1.572,
        azimuthScale: 1,
        distanceScale: 1,
        directGainDb: 0,
        occlusion: 0,
        stereoWidth: 0,
        stereoLinked: true,
        stereoLeftOffset: { azimuth: 0, elevation: 0 },
        stereoRightOffset: { azimuth: 0, elevation: 0 },
      },
      clips: [makeDemoClip('clip-4', 'Campana FM', 'demo-bell', bellBuffer, 0)],
    }),
  ];

  const snapshot: ProjectSnapshot = {
    channels,
    groups: createDefaultGroups(),
    sends: createDefaultSends(),
    reflections: createDefaultReflections(),
    reverb: createDefaultReverb(),
    master: createDefaultMaster(),
    mastering: createDefaultMasteringSuite(),
    unmasking: {
      ...createDefaultUnmasking(),
      priorityChannelId: 'ch-3',
      targetChannelId: 'ch-2',
    },
    headRotation: { yaw: 0, pitch: 0, roll: 0 },
    automationLanes: [],
    markers: [
      { id: 'mk-1', time: 0, label: 'Intro', color: '#A78BFA' },
      { id: 'mk-2', time: 4, label: 'Puente', color: '#FB7185' },
    ],
    dopplerEnabled: false,
    loopStart: 0,
    loopEnd: 8,
    loopEnabled: true,
  };

  return { buffers, snapshot };
}
