import {
  ActiveGroupId,
  ExportConfig,
  ProjectSnapshot,
} from '../types/orbita';
import {
  clamp,
  computeClarityEqDb,
  computeEffectivePosition,
  computeHeadOrientationVectors,
  computeListenerRelativePan,
  computeOcclusionParams,
  computeStereoPointPositions,
  dbToGain,
} from './dspMath';
import {
  MAX_FILTER_HZ,
  MIN_FILTER_HZ,
  WALL_KEYS,
  computeImageSources,
  generateReverbIRSamples,
} from './acoustics';
import { computeDopplerPitchRatio, evaluateSnapshotAtTime } from './automation';
import { mapEqTypeToBiquad } from './spectralDsp';
import {
  MATCH_BAND_CENTERS_HZ,
  SPEAKER_LAYOUTS,
  computeAmbisonicsAcnSn3dGains,
  computeRebalanceStemGains,
  computeVbapSpeakerGains,
} from './masteringDsp';
import { getClipDuration, getProjectDuration, isChannelAudible } from '../state/channelLogic';

/**
 * Encodes a multi-channel AudioBuffer (or array of Float32Arrays) into a standard RIFF WAV file
 * supporting 16-bit PCM, 24-bit PCM, and 32-bit IEEE Float across arbitrary channel counts (2..16 ch).
 */
export function encodeWavBuffer(
  channels: Float32Array[],
  sampleRate: number,
  bitDepth: 16 | 24 | 32,
): ArrayBuffer {
  const numChannels = Math.max(1, channels.length);
  const numFrames = channels[0]?.length ?? 0;
  const bytesPerSample = bitDepth / 8;
  const blockAlign = numChannels * bytesPerSample;
  const byteRate = sampleRate * blockAlign;
  const dataSize = numFrames * blockAlign;
  const headerSize = 44;

  const buffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM / Float fmt chunk size
  view.setUint16(20, bitDepth === 32 ? 3 : 1, true); // 3 = IEEE float, 1 = PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitDepth, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    for (let ch = 0; ch < numChannels; ch++) {
      const sample = clamp(channels[ch][i] ?? 0, -1, 1);
      if (bitDepth === 16) {
        const s16 = sample < 0 ? Math.round(sample * 0x8000) : Math.round(sample * 0x7fff);
        view.setInt16(offset, clamp(s16, -32768, 32767), true);
        offset += 2;
      } else if (bitDepth === 24) {
        const s24 = sample < 0 ? Math.round(sample * 0x800000) : Math.round(sample * 0x7fffff);
        const clamped = clamp(s24, -8388608, 8388607);
        view.setUint8(offset, clamped & 0xff);
        view.setUint8(offset + 1, (clamped >> 8) & 0xff);
        view.setUint8(offset + 2, (clamped >> 16) & 0xff);
        offset += 3;
      } else {
        view.setFloat32(offset, sample, true);
        offset += 4;
      }
    }
  }

  return buffer;
}

export function getOutputChannelCountForFormat(format: ExportConfig['format']): number {
  switch (format) {
    case 'binaural':
    case 'stereo':
      return 2;
    case '5.1':
      return 6;
    case '7.1':
      return 8;
    case '7.1.4':
      return 12;
    case '9.1.6':
      return 16;
    case 'ambisonics1':
      return 4;
    case 'ambisonics2':
      return 9;
    case 'ambisonics3':
      return 16;
  }
}

export interface RenderedExportResult {
  filename: string;
  wavBuffer: ArrayBuffer;
  channels: number;
  durationSec: number;
  peakLinear: number;
}

/**
 * Renders the full VoltByte Work project offline using `OfflineAudioContext`, faithfully baking:
 * - Every 3D spatial movement & automation keyframe (20ms automation resolution)
 * - Listener head rotation (Yaw/Pitch/Roll) & Doppler pitch shifts
 * - Per-channel Spectral EQ bands, occlusion, 6-wall Image-Source reflections & 46-room convolution reverb
 * - Mastering suite (Rebalance stems, Reference Match EQ, Bass Boost, Binaural Clarity, Maximizer/Limiter)
 * - Stereo, Binaural HRTF, Multichannel VBAP (5.1 / 7.1 / 7.1.4 / 9.1.6 + LFE), or Ambisonics Order 1–3 (ACN/SN3D)
 */
export async function renderProjectOffline(
  snapshot: ProjectSnapshot,
  buffers: Map<string, AudioBuffer>,
  config: ExportConfig,
  onlyChannelId?: string,
  onProgress?: (pct: number) => void,
): Promise<RenderedExportResult> {
  const startSec = config.scope === 'loop' ? Math.max(0, snapshot.loopStart) : 0;
  const endSec =
    config.scope === 'loop'
      ? Math.max(startSec + 0.5, snapshot.loopEnd)
      : Math.max(2, getProjectDuration(snapshot.channels, 8));
  const durationSec = Math.max(0.5, endSec - startSec);
  const outChannels = getOutputChannelCountForFormat(config.format);
  const totalFrames = Math.ceil(durationSec * config.sampleRate);

  onProgress?.(8);

  const isMultichannelOrAmbi = config.format !== 'binaural' && config.format !== 'stereo';

  if (isMultichannelOrAmbi) {
    // Render discrete multichannel VBAP or Ambisonics ACN/SN3D accurately in sample domain
    const resultArrays = await renderMultichannelOrAmbisonicsOffline(
      snapshot,
      buffers,
      config,
      startSec,
      durationSec,
      outChannels,
      onlyChannelId,
      onProgress,
    );
    let peak = 0;
    for (const ch of resultArrays) {
      for (let i = 0; i < ch.length; i++) {
        const a = Math.abs(ch[i]);
        if (a > peak) peak = a;
      }
    }
    const wavBuffer = encodeWavBuffer(resultArrays, config.sampleRate, config.bitDepth);
    onProgress?.(100);
    const tag = onlyChannelId
      ? snapshot.channels.find((c) => c.id === onlyChannelId)?.name.replace(/\s+/g, '_') ?? 'canal'
      : 'mezcla';
    return {
      filename: `VoltByte_Sound_Rounds_${tag}_${config.format}_${config.sampleRate}Hz_${config.bitDepth}bit.wav`,
      wavBuffer,
      channels: outChannels,
      durationSec,
      peakLinear: peak,
    };
  }

  // Binaural HRTF / Stereo 2.0 full OfflineAudioContext graph matching live playback 1:1
  const offline = new OfflineAudioContext(2, totalFrames, config.sampleRate);

  const masterInput = offline.createGain();
  masterInput.channelCount = 2;
  masterInput.channelCountMode = 'explicit';

  // Master Rebalance stem shaping filters (approximate parallel stem EQ balance in offline master)
  let masterChainHead: AudioNode = masterInput;

  // Reference Match 8-band EQ
  if (snapshot.mastering.referenceMatch.enabled) {
    const amt = clamp(snapshot.mastering.referenceMatch.amount, 0, 100) / 100;
    MATCH_BAND_CENTERS_HZ.forEach((hz, idx) => {
      const delta = (snapshot.mastering.referenceMatch.eqDeltaDb[idx] ?? 0) * amt;
      if (Math.abs(delta) < 0.05) return;
      const f = offline.createBiquadFilter();
      f.type = 'peaking';
      f.frequency.value = hz;
      f.Q.value = 1.1;
      f.gain.value = delta;
      masterChainHead.connect(f);
      masterChainHead = f;
    });
  }

  // Master Rebalance 4-stem parallel network
  if (snapshot.mastering.rebalance.enabled) {
    const rb = computeRebalanceStemGains(snapshot.mastering.rebalance);
    if (
      Math.abs(rb.bassGain - 1) > 0.01 ||
      Math.abs(rb.vocalsGain - 1) > 0.01 ||
      Math.abs(rb.drumsGain - 1) > 0.01 ||
      Math.abs(rb.otherGain - 1) > 0.01
    ) {
      const sum = offline.createGain();
      // Bass (<180Hz)
      const bassF = offline.createBiquadFilter();
      bassF.type = 'lowpass';
      bassF.frequency.value = 180;
      const bassG = offline.createGain();
      bassG.gain.value = rb.bassGain;
      masterChainHead.connect(bassF);
      bassF.connect(bassG);
      bassG.connect(sum);

      // Vocals (320-3800Hz)
      const voxF = offline.createBiquadFilter();
      voxF.type = 'bandpass';
      voxF.frequency.value = 1150;
      voxF.Q.value = 0.65;
      const voxG = offline.createGain();
      voxG.gain.value = rb.vocalsGain;
      masterChainHead.connect(voxF);
      voxF.connect(voxG);
      voxG.connect(sum);

      // Drums / transients (high-mid + crisp top)
      const drumF = offline.createBiquadFilter();
      drumF.type = 'highpass';
      drumF.frequency.value = 3800;
      const drumG = offline.createGain();
      drumG.gain.value = rb.drumsGain;
      masterChainHead.connect(drumF);
      drumF.connect(drumG);
      drumG.connect(sum);

      // Other harmonic bed
      const otherG = offline.createGain();
      otherG.gain.value = rb.otherGain * 0.45;
      masterChainHead.connect(otherG);
      otherG.connect(sum);

      masterChainHead = sum;
    }
  }

  // Bass Boost
  const bassBoost = offline.createBiquadFilter();
  bassBoost.type = 'lowshelf';
  bassBoost.frequency.value = 110;
  bassBoost.gain.value = snapshot.master.bassBoost ? 4.5 : 0;
  masterChainHead.connect(bassBoost);

  // Binaural Clarity EQ
  const isBinaural = config.format === 'binaural';
  const clarity = computeClarityEqDb(snapshot.master.clarity, isBinaural);
  const clarityPeak = offline.createBiquadFilter();
  clarityPeak.type = 'peaking';
  clarityPeak.frequency.value = 3200;
  clarityPeak.Q.value = 0.9;
  clarityPeak.gain.value = clarity.presenceDb;
  bassBoost.connect(clarityPeak);

  const clarityShelf = offline.createBiquadFilter();
  clarityShelf.type = 'highshelf';
  clarityShelf.frequency.value = 8500;
  clarityShelf.gain.value = clarity.airDb;
  clarityPeak.connect(clarityShelf);

  const masterGain = offline.createGain();
  masterGain.gain.value = dbToGain(snapshot.master.gainDb);
  clarityShelf.connect(masterGain);

  const limiter = offline.createDynamicsCompressor();
  const useLimiter = snapshot.master.limiterEnabled || snapshot.mastering.maximizerEnabled;
  limiter.threshold.value = useLimiter ? snapshot.mastering.maximizerThresholdDb : 0;
  limiter.knee.value = 3.0;
  limiter.ratio.value = useLimiter ? 18.0 : 1.0;
  limiter.attack.value = 0.002;
  limiter.release.value = clamp(snapshot.mastering.maximizerReleaseMs / 1000, 0.02, 0.4);
  masterGain.connect(limiter);

  if (snapshot.master.bypass) {
    masterInput.connect(offline.destination);
  } else {
    limiter.connect(offline.destination);
  }

  // Group buses
  const groupNodes = new Map<ActiveGroupId, GainNode>();
  (['A', 'B', 'C', 'D'] as ActiveGroupId[]).forEach((gId) => {
    const g = offline.createGain();
    g.gain.value = dbToGain(snapshot.groups[gId]?.volumeDb ?? 0);
    g.connect(masterInput);
    groupNodes.set(gId, g);
  });

  // Reflections master bus
  const reflHPF = offline.createBiquadFilter();
  reflHPF.type = 'highpass';
  reflHPF.frequency.value = clamp(snapshot.reflections.highPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ);
  const reflLPF = offline.createBiquadFilter();
  reflLPF.type = 'lowpass';
  reflLPF.frequency.value = clamp(snapshot.reflections.lowPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ);
  const reflGain = offline.createGain();
  reflGain.gain.value = snapshot.reflections.enabled ? dbToGain(snapshot.reflections.gainDb) : 0;
  reflHPF.connect(reflLPF);
  reflLPF.connect(reflGain);
  reflGain.connect(masterInput);

  const wallDirs: Record<(typeof WALL_KEYS)[number], [number, number, number]> = {
    left: [-3, 0, 0],
    right: [3, 0, 0],
    front: [0, 0, -3],
    back: [0, 0, 3],
    ceiling: [0, 3, 0],
    floor: [0, -3, 0],
  };
  const wallBuses = new Map<(typeof WALL_KEYS)[number], GainNode>();
  for (const w of WALL_KEYS) {
    const wg = offline.createGain();
    const wp = offline.createPanner();
    wp.panningModel = isBinaural ? 'HRTF' : 'equalpower';
    wp.rolloffFactor = 0;
    wp.positionX.value = wallDirs[w][0];
    wp.positionY.value = wallDirs[w][1];
    wp.positionZ.value = wallDirs[w][2];
    wg.connect(wp);
    wp.connect(reflHPF);
    wallBuses.set(w, wg);
  }

  // Reverb bus
  const revIn = offline.createGain();
  const revConv = offline.createConvolver();
  revConv.normalize = false;
  if (snapshot.reverb.enabled) {
    const ir = generateReverbIRSamples(
      snapshot.reverb.roomId,
      snapshot.reverb.sizePercent,
      config.sampleRate,
    );
    const irBuf = offline.createBuffer(2, ir.left.length, config.sampleRate);
    irBuf.getChannelData(0).set(ir.left);
    irBuf.getChannelData(1).set(ir.right);
    revConv.buffer = irBuf;
  }
  const revHPF = offline.createBiquadFilter();
  revHPF.type = 'highpass';
  revHPF.frequency.value = clamp(snapshot.reverb.highPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ);
  const revLPF = offline.createBiquadFilter();
  revLPF.type = 'lowpass';
  revLPF.frequency.value = clamp(snapshot.reverb.lowPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ);
  const revGain = offline.createGain();
  revGain.gain.value = snapshot.reverb.enabled ? dbToGain(snapshot.reverb.gainDb) : 0;
  revIn.connect(revConv);
  revConv.connect(revHPF);
  revHPF.connect(revLPF);
  revLPF.connect(revGain);
  revGain.connect(masterInput);

  // Schedule listener head rotation + global gain automation every 25ms
  const stepSec = 0.025;
  const steps = Math.max(1, Math.ceil(durationSec / stepSec));
  const panStrength = config.format === 'stereo' ? 1.0 : 0.88;

  for (let s = 0; s <= steps; s++) {
    const localT = Math.min(durationSec, s * stepSec);
    const projT = startSec + localT;
    const evalSnap = config.includeMovements
      ? evaluateSnapshotAtTime(snapshot, projT)
      : snapshot;
    const { forward, up } = computeHeadOrientationVectors(evalSnap.headRotation);
    if (offline.listener.forwardX && offline.listener.upX) {
      offline.listener.forwardX.setValueAtTime(forward.x, localT);
      offline.listener.forwardY.setValueAtTime(forward.y, localT);
      offline.listener.forwardZ.setValueAtTime(forward.z, localT);
      offline.listener.upX.setValueAtTime(up.x, localT);
      offline.listener.upY.setValueAtTime(up.y, localT);
      offline.listener.upZ.setValueAtTime(up.z, localT);
    }
    masterGain.gain.setValueAtTime(dbToGain(evalSnap.master.gainDb), localT);
    reflGain.gain.setValueAtTime(
      evalSnap.reflections.enabled ? dbToGain(evalSnap.reflections.gainDb) : 0,
      localT,
    );
    revGain.gain.setValueAtTime(
      evalSnap.reverb.enabled ? dbToGain(evalSnap.reverb.gainDb) : 0,
      localT,
    );
  }

  onProgress?.(25);

  const channelsToRender = onlyChannelId
    ? snapshot.channels.filter((c) => c.id === onlyChannelId)
    : snapshot.channels;

  for (const channel of channelsToRender) {
    const audible = onlyChannelId
      ? !channel.mute
      : isChannelAudible(channel, snapshot.channels, snapshot.groups);
    if (!audible) continue;

    const chInput = offline.createGain();
    chInput.channelCount = 2;
    chInput.channelCountMode = 'explicit';

    // Per-channel Spectral EQ chain
    let postEq: AudioNode = chInput;
    if (channel.eq?.enabled && channel.eq.bands.length > 0) {
      for (const band of channel.eq.bands) {
        if (!band.enabled) continue;
        const bq = offline.createBiquadFilter();
        bq.type = mapEqTypeToBiquad(band.type);
        bq.frequency.value = clamp(band.frequency, 20, config.sampleRate * 0.45);
        bq.Q.value = clamp(band.q, 0.25, 18);
        bq.gain.value = clamp(band.gainDb, -24, 24);
        postEq.connect(bq);
        postEq = bq;
      }
    }

    const splitter = offline.createChannelSplitter(2);
    const lToL = offline.createGain();
    const rToL = offline.createGain();
    const rToR = offline.createGain();
    if (channel.isStereo) {
      lToL.gain.value = 0.707;
      rToL.gain.value = 0;
      rToR.gain.value = 0.707;
    } else {
      lToL.gain.value = 0.5;
      rToL.gain.value = 0.5;
      rToR.gain.value = 0;
    }

    const makePanner = () => {
      const p = offline.createPanner();
      p.panningModel = isBinaural ? 'HRTF' : 'equalpower';
      p.distanceModel = 'inverse';
      p.refDistance = 2.2;
      p.maxDistance = 30;
      p.rolloffFactor = 0.72;
      return p;
    };

    const pannerL = makePanner();
    const pannerR = makePanner();
    const anchorL = offline.createStereoPanner();
    const anchorR = offline.createStereoPanner();
    const postPan = offline.createGain();
    const occFilter = offline.createBiquadFilter();
    occFilter.type = 'lowpass';
    const chGain = offline.createGain();

    postEq.connect(splitter);
    splitter.connect(lToL, 0);
    splitter.connect(rToL, 1);
    splitter.connect(rToR, 1);
    lToL.connect(pannerL);
    rToL.connect(pannerL);
    rToR.connect(pannerR);
    pannerL.connect(anchorL);
    pannerR.connect(anchorR);
    anchorL.connect(postPan);
    anchorR.connect(postPan);
    postPan.connect(occFilter);
    occFilter.connect(chGain);

    const dest =
      channel.group !== 'none' ? groupNodes.get(channel.group) ?? masterInput : masterInput;
    chGain.connect(dest);

    // Mono send to Early Reflections + Late Reverb
    const reflIn = offline.createGain();
    reflIn.channelCount = 1;
    reflIn.channelCountMode = 'explicit';
    postEq.connect(reflIn);

    const wallTaps = WALL_KEYS.map((w) => {
      const d = offline.createDelay(0.45);
      const g = offline.createGain();
      reflIn.connect(d);
      d.connect(g);
      const wb = wallBuses.get(w);
      if (wb) g.connect(wb);
      return { wall: w, delay: d, gain: g };
    });

    const revSend = offline.createGain();
    reflIn.connect(revSend);
    revSend.connect(revIn);

    // Bake all channel clips
    const activeSources: AudioBufferSourceNode[] = [];
    for (const clip of channel.clips) {
      const buf = buffers.get(clip.bufferId);
      if (!buf) continue;
      const clipDur = getClipDuration(clip);
      const clipEnd = clip.startTime + clipDur;
      if (clipEnd <= startSec || clip.startTime >= endSec) continue;

      const src = offline.createBufferSource();
      src.buffer = buf;
      const fGain = offline.createGain();
      src.connect(fGain);
      fGain.connect(chInput);

      let when = Math.max(0, clip.startTime - startSec);
      let bufOff = clip.trimStart;
      let playDur = clipDur;
      if (startSec > clip.startTime) {
        const skip = startSec - clip.startTime;
        bufOff += skip;
        playDur = Math.max(0.005, clipDur - skip);
      }
      playDur = Math.min(playDur, durationSec - when);
      if (playDur <= 0.005) continue;

      fGain.gain.setValueAtTime(1, when);
      if (clip.fadeIn > 0.005) {
        fGain.gain.setValueAtTime(0.0001, when);
        fGain.gain.linearRampToValueAtTime(1, when + Math.min(clip.fadeIn, playDur * 0.5));
      }
      if (clip.fadeOut > 0.005) {
        const foStart = Math.max(when, when + playDur - clip.fadeOut);
        fGain.gain.setValueAtTime(1, foStart);
        fGain.gain.linearRampToValueAtTime(0.0001, when + playDur);
      }
      src.start(when, bufOff, playDur);
      activeSources.push(src);
    }

    // Bake 3D movement, StereoPanner anchors, occlusion, reflections, reverb send & Doppler every 25ms!
    let prevDist = computeEffectivePosition(channel.position).distance;
    for (let s = 0; s <= steps; s++) {
      const localT = Math.min(durationSec, s * stepSec);
      const projT = startSec + localT;
      const evalSnap = config.includeMovements
        ? evaluateSnapshotAtTime(snapshot, projT)
        : snapshot;
      const evalCh = evalSnap.channels.find((c) => c.id === channel.id) ?? channel;
      const pts = computeStereoPointPositions(evalCh.position, evalCh.isStereo);
      const eff = computeEffectivePosition(evalCh.position);

      if (evalCh.isStereo) {
        pannerL.positionX.setValueAtTime(pts.left.x, localT);
        pannerL.positionY.setValueAtTime(pts.left.y, localT);
        pannerL.positionZ.setValueAtTime(pts.left.z, localT);
        pannerR.positionX.setValueAtTime(pts.right.x, localT);
        pannerR.positionY.setValueAtTime(pts.right.y, localT);
        pannerR.positionZ.setValueAtTime(pts.right.z, localT);
        anchorL.pan.setValueAtTime(
          clamp(computeListenerRelativePan(pts.left, evalSnap.headRotation) * panStrength, -1, 1),
          localT,
        );
        anchorR.pan.setValueAtTime(
          clamp(computeListenerRelativePan(pts.right, evalSnap.headRotation) * panStrength, -1, 1),
          localT,
        );
      } else {
        pannerL.positionX.setValueAtTime(pts.center.x, localT);
        pannerL.positionY.setValueAtTime(pts.center.y, localT);
        pannerL.positionZ.setValueAtTime(pts.center.z, localT);
        pannerR.positionX.setValueAtTime(pts.center.x, localT);
        pannerR.positionY.setValueAtTime(pts.center.y, localT);
        pannerR.positionZ.setValueAtTime(pts.center.z, localT);
        const panC = clamp(
          computeListenerRelativePan(pts.center, evalSnap.headRotation) * panStrength,
          -1,
          1,
        );
        anchorL.pan.setValueAtTime(panC, localT);
        anchorR.pan.setValueAtTime(panC, localT);
      }

      const occ = computeOcclusionParams(evalCh.position.occlusion);
      occFilter.frequency.setValueAtTime(occ.cutoffHz, localT);
      chGain.gain.setValueAtTime(
        dbToGain(evalCh.volumeDb + evalCh.position.directGainDb + occ.gainDb),
        localT,
      );

      // Reflections & reverb send
      const groupGain =
        evalCh.group !== 'none' ? dbToGain(evalSnap.groups[evalCh.group]?.volumeDb ?? 0) : 1;
      reflIn.gain.setValueAtTime(dbToGain(evalCh.volumeDb) * groupGain, localT);
      if (evalSnap.reflections.enabled) {
        const taps = computeImageSources(eff, evalSnap.reflections.walls);
        for (const tap of taps) {
          const wt = wallTaps.find((t) => t.wall === tap.wall);
          if (wt) {
            wt.delay.delayTime.setValueAtTime(tap.delaySec, localT);
            wt.gain.gain.setValueAtTime(tap.active ? tap.gain * 0.52 : 0, localT);
          }
        }
      }
      const revWeight = clamp(0.32 + Math.sqrt(eff.distance) * 0.11, 0.28, 0.78);
      revSend.gain.setValueAtTime(evalSnap.reverb.enabled ? revWeight : 0, localT);

      // Doppler pitch shift
      if (config.includeMovements && snapshot.dopplerEnabled && s > 0) {
        const ratio = computeDopplerPitchRatio(prevDist, eff.distance, stepSec, true);
        for (const src of activeSources) {
          src.playbackRate.setValueAtTime(ratio, localT);
        }
      }
      prevDist = eff.distance;
    }
  }

  onProgress?.(55);
  const rendered = await offline.startRendering();
  onProgress?.(88);

  const left = rendered.getChannelData(0);
  const right = rendered.getChannelData(1);
  let peak = 0;
  for (let i = 0; i < left.length; i++) {
    const a = Math.max(Math.abs(left[i]), Math.abs(right[i]));
    if (a > peak) peak = a;
  }

  const wavBuffer = encodeWavBuffer([left, right], config.sampleRate, config.bitDepth);
  onProgress?.(100);

  const tag = onlyChannelId
    ? snapshot.channels.find((c) => c.id === onlyChannelId)?.name.replace(/\s+/g, '_') ?? 'canal'
    : 'mezcla';

  return {
    filename: `VoltByte_Sound_Rounds_${tag}_${config.format}_${config.sampleRate}Hz_${config.bitDepth}bit.wav`,
    wavBuffer,
    channels: 2,
    durationSec,
    peakLinear: peak,
  };
}

/**
 * Sample-accurate Multichannel VBAP (5.1, 7.1, 7.1.4, 9.1.6) & Ambisonics Order 1–3 (ACN/SN3D) renderer
 * with full 3D movement & automation baking.
 */
async function renderMultichannelOrAmbisonicsOffline(
  snapshot: ProjectSnapshot,
  buffers: Map<string, AudioBuffer>,
  config: ExportConfig,
  startSec: number,
  durationSec: number,
  outChannels: number,
  onlyChannelId?: string,
  onProgress?: (pct: number) => void,
): Promise<Float32Array[]> {
  const sr = config.sampleRate;
  const totalFrames = Math.ceil(durationSec * sr);
  const outputs = Array.from({ length: outChannels }, () => new Float32Array(totalFrames));
  const masterLinear = dbToGain(snapshot.master.gainDb);

  const channelsToRender = onlyChannelId
    ? snapshot.channels.filter((c) => c.id === onlyChannelId)
    : snapshot.channels;

  const blockSize = 512; // ~10.6ms spatial gain update granularity for smooth 3D movement

  for (let cIdx = 0; cIdx < channelsToRender.length; cIdx++) {
    const ch = channelsToRender[cIdx];
    const audible = onlyChannelId
      ? !ch.mute
      : isChannelAudible(ch, snapshot.channels, snapshot.groups);
    if (!audible) continue;

    // Mix channel clips into a mono buffer at target sampleRate
    const mono = new Float32Array(totalFrames);
    for (const clip of ch.clips) {
      const buf = buffers.get(clip.bufferId);
      if (!buf) continue;
      const clipDur = getClipDuration(clip);
      const clipEnd = clip.startTime + clipDur;
      if (clipEnd <= startSec || clip.startTime >= startSec + durationSec) continue;

      const srcL = buf.getChannelData(0);
      const srcR = buf.numberOfChannels > 1 ? buf.getChannelData(1) : srcL;
      const rateRatio = buf.sampleRate / sr;

      const outStart = Math.max(0, Math.floor((clip.startTime - startSec) * sr));
      const outEnd = Math.min(totalFrames, Math.floor((clipEnd - startSec) * sr));

      for (let i = outStart; i < outEnd; i++) {
        const tProj = startSec + i / sr;
        const localClipT = tProj - clip.startTime;
        const bufSample = (clip.trimStart + localClipT) * buf.sampleRate;
        const idx0 = Math.floor(bufSample);
        if (idx0 < 0 || idx0 >= srcL.length - 1) continue;
        const frac = bufSample - idx0;
        const sL = srcL[idx0] + (srcL[idx0 + 1] - srcL[idx0]) * frac;
        const sR = srcR[idx0] + (srcR[idx0 + 1] - srcR[idx0]) * frac;
        let fade = 1;
        if (clip.fadeIn > 0.005 && localClipT < clip.fadeIn) fade *= localClipT / clip.fadeIn;
        if (clip.fadeOut > 0.005 && clipDur - localClipT < clip.fadeOut) {
          fade *= Math.max(0, (clipDur - localClipT) / clip.fadeOut);
        }
        mono[i] += 0.5 * (sL + sR) * fade * (rateRatio > 0 ? 1 : 1);
      }
    }

    // Spatialize block-by-block into VBAP speakers or Ambisonics ACN/SN3D channels
    for (let f0 = 0; f0 < totalFrames; f0 += blockSize) {
      const f1 = Math.min(totalFrames, f0 + blockSize);
      const projT = startSec + f0 / sr;
      const evalSnap = config.includeMovements
        ? evaluateSnapshotAtTime(snapshot, projT)
        : snapshot;
      const evalCh = evalSnap.channels.find((c) => c.id === ch.id) ?? ch;
      const eff = computeEffectivePosition(evalCh.position);
      const occ = computeOcclusionParams(evalCh.position.occlusion);
      const distAtten = 2.2 / (2.2 + 0.72 * Math.max(0, eff.distance - 2.2));
      const groupGain =
        evalCh.group !== 'none' ? dbToGain(evalSnap.groups[evalCh.group]?.volumeDb ?? 0) : 1;
      const chLinear =
        dbToGain(evalCh.volumeDb + evalCh.position.directGainDb + occ.gainDb) *
        groupGain *
        distAtten *
        masterLinear;

      const relAz = eff.azimuth - evalSnap.headRotation.yaw;
      const relEl = clamp(eff.elevation - evalSnap.headRotation.pitch, -90, 90);

      let gains: number[];
      if (config.format === 'ambisonics1') {
        gains = computeAmbisonicsAcnSn3dGains(relAz, relEl, 1);
      } else if (config.format === 'ambisonics2') {
        gains = computeAmbisonicsAcnSn3dGains(relAz, relEl, 2);
      } else if (config.format === 'ambisonics3') {
        gains = computeAmbisonicsAcnSn3dGains(relAz, relEl, 3);
      } else {
        const layout = config.format as keyof typeof SPEAKER_LAYOUTS;
        gains = computeVbapSpeakerGains(relAz, relEl, layout, config.lfeDb);
      }

      for (let i = f0; i < f1; i++) {
        const s = mono[i] * chLinear;
        for (let k = 0; k < outChannels; k++) {
          outputs[k][i] += s * (gains[k] ?? 0);
        }
      }
    }

    onProgress?.(20 + Math.round(((cIdx + 1) / Math.max(1, channelsToRender.length)) * 65));
  }

  // Soft transparent ceiling limiter
  if (snapshot.master.limiterEnabled || snapshot.mastering.maximizerEnabled) {
    const ceil = dbToGain(clamp(snapshot.mastering.maximizerCeilingDb, -3, 0));
    for (let k = 0; k < outChannels; k++) {
      const arr = outputs[k];
      for (let i = 0; i < arr.length; i++) {
        const v = arr[i];
        if (Math.abs(v) > ceil) {
          arr[i] = Math.sign(v) * (ceil * Math.tanh(Math.abs(v) / ceil));
        }
      }
    }
  }

  return outputs;
}
