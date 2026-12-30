import {
  ActiveGroupId,
  AudioChannel,
  AudioClip,
  ExportConfig,
  MeterReading,
  ProjectSnapshot,
  WallKey,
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
  extractWaveformPeaks,
} from './dspMath';
import {
  MAX_FILTER_HZ,
  MIN_FILTER_HZ,
  WALL_KEYS,
  computeImageSources,
  generateReverbIRSamples,
} from './acoustics';
import { computeDopplerPitchRatio, evaluateSnapshotAtTime } from './automation';
import {
  UNMASKING_CENTERS_HZ,
  computeDynamicEqOffsetDb,
  computeFrequencyCollisions,
  detectSpectralResonances,
  mapEqTypeToBiquad,
} from './spectralDsp';
import {
  MATCH_BAND_CENTERS_HZ,
  TONAL_PROFILES,
  analyzeBufferSpectralProfile,
  computeRebalanceStemGains,
} from './masteringDsp';
import { RenderedExportResult, renderProjectOffline } from './offlineExporter';
import { getClipDuration, getProjectDuration, isChannelAudible } from '../state/channelLogic';
import { buildDemoProject } from './demoSounds';
import {
  buildMicConstraints,
  checkMicrophoneEnvironment,
  formatMicrophoneError,
  isOverconstrainedError,
  selectPreferredRecordingMimeType,
} from './mobileMic';

interface ReflectionWallTap {
  delay: DelayNode;
  gain: GainNode;
}

interface WallSpatialBus {
  input: GainNode;
  panner: PannerNode;
}

interface ChannelNodes {
  input: GainNode;
  preEqAnalyser: AnalyserNode;
  eqInput: GainNode;
  eqOutput: GainNode;
  eqFilters: BiquadFilterNode[];
  unmaskFilters: BiquadFilterNode[];
  resonanceFilters: BiquadFilterNode[];
  inputSplitter: ChannelSplitterNode;
  leftToPannerL: GainNode;
  rightToPannerL: GainNode;
  rightToPannerR: GainNode;
  pannerL: PannerNode;
  pannerR: PannerNode;
  panAnchorL: StereoPannerNode;
  panAnchorR: StereoPannerNode;
  postPanSum: GainNode;
  occlusionFilter: BiquadFilterNode;
  gain: GainNode;
  analyserL: AnalyserNode;
  analyserR: AnalyserNode;
  meterSplitter: ChannelSplitterNode;
  sendAGain: GainNode;
  sendBGain: GainNode;
  reflInput: GainNode;
  reflTaps: Record<WallKey, ReflectionWallTap>;
  reverbSendGain: GainNode;
  outputGroup: ActiveGroupId | 'master';
  lockedInPerformance: boolean;
  eqSignature: string;
}

interface ActiveSource {
  channelId: string;
  source: AudioBufferSourceNode;
  fadeGain: GainNode;
}

const ZERO_METER: MeterReading = { peakL: 0, peakR: 0, rmsL: 0, rmsR: 0, lufs: -100 };

function ensureStereoNode<T extends AudioNode>(node: T): T {
  node.channelCount = 2;
  node.channelCountMode = 'explicit';
  node.channelInterpretation = 'speakers';
  return node;
}

function createSpatialPanner(
  ctx: AudioContext,
  panningModel: PanningModelType,
  rolloffFactor = 0.72,
  refDistance = 2.2,
): PannerNode {
  const panner = ctx.createPanner();
  panner.panningModel = panningModel;
  panner.distanceModel = 'inverse';
  panner.refDistance = refDistance;
  panner.maxDistance = 30.0;
  panner.rolloffFactor = rolloffFactor;
  panner.coneInnerAngle = 360;
  panner.coneOuterAngle = 360;
  panner.coneOuterGain = 1;
  return panner;
}

export class OrbitaAudioEngine {
  private ctx: AudioContext | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private channelNodes = new Map<string, ChannelNodes>();
  private groupNodes = new Map<ActiveGroupId, GainNode>();
  private sendNodes = new Map<
    'sendA' | 'sendB',
    { input: GainNode; gain: GainNode; delay: DelayNode; feedback: GainNode }
  >();

  // Early Reflections (6-wall directional Image-Source bus)
  private wallBuses = new Map<WallKey, WallSpatialBus>();
  private reflectionsHPF: BiquadFilterNode | null = null;
  private reflectionsLPF: BiquadFilterNode | null = null;
  private reflectionsGain: GainNode | null = null;

  // On-device 46-room Convolution Reverb bus
  private reverbInput: GainNode | null = null;
  private reverbConvolver: ConvolverNode | null = null;
  private reverbHPF: BiquadFilterNode | null = null;
  private reverbLPF: BiquadFilterNode | null = null;
  private reverbGain: GainNode | null = null;
  private irCache = new Map<string, AudioBuffer>();
  private currentReverbKey = '';

  // Master Chain + Ozone-style Mastering Suite DSP
  private masterInput: GainNode | null = null;
  private masterMatchFilters: BiquadFilterNode[] = [];
  private masterTonalFilters: BiquadFilterNode[] = [];
  private masterRebalanceBypass: GainNode | null = null;
  private masterRebalanceWet: GainNode | null = null;
  private rebalanceBassGain: GainNode | null = null;
  private rebalanceVocalsGain: GainNode | null = null;
  private rebalanceDrumsGain: GainNode | null = null;
  private rebalanceOtherGain: GainNode | null = null;
  private imagerMidGain: GainNode | null = null;
  private imagerSideGain: GainNode | null = null;
  private masterBassBoost: BiquadFilterNode | null = null;
  private masterClarityPeak: BiquadFilterNode | null = null;
  private masterClarityShelf: BiquadFilterNode | null = null;
  private masterGain: GainNode | null = null;
  private masterLimiter: DynamicsCompressorNode | null = null;
  private masterBypassSwitch: GainNode | null = null;
  private masterProcessedSwitch: GainNode | null = null;
  private masterMeterNode: AudioWorkletNode | null = null;
  private masterAnalyserL: AnalyserNode | null = null;
  private masterAnalyserR: AnalyserNode | null = null;
  private masterFftAnalyser: AnalyserNode | null = null;

  private masterMeter: MeterReading = { ...ZERO_METER };
  private scratchBuf = new Float32Array(256);
  private spectrumCache = new Float32Array(512);
  private spectrumCacheB = new Float32Array(512);
  private dynamicBandOffsets = new Map<string, number>();

  private activeSources: ActiveSource[] = [];
  private isPlaying = false;
  private playStartCtxTime = 0;
  private playStartOffset = 0;
  private currentTime = 0;
  private currentSnapshot: ProjectSnapshot | null = null;
  private loopTimer: number | null = null;
  private prevChannelDistances = new Map<string, number>();
  private lastDopplerTime = 0;

  // Mic recording state
  private mediaRecorder: MediaRecorder | null = null;
  private mediaStream: MediaStream | null = null;
  private recordedChunks: Blob[] = [];
  private isRecording = false;
  private workletReady = false;

  public async ensureContext(): Promise<AudioContext> {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      await this.setupMasterGraph(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      await this.ctx.resume();
    }
    return this.ctx;
  }

  public initDemoBuffersSync(): ProjectSnapshot {
    const sampleRate = this.ctx?.sampleRate ?? 48000;
    const offline = new OfflineAudioContext(2, 128, sampleRate);
    const { buffers, snapshot } = buildDemoProject(offline);
    buffers.forEach((buf, id) => {
      this.buffers.set(id, buf);
    });
    this.currentSnapshot = snapshot;
    return snapshot;
  }

  private async setupMasterGraph(ctx: AudioContext): Promise<void> {
    this.masterInput = ensureStereoNode(ctx.createGain());

    // 1) Reference Match 8-band EQ bank
    let chainHead: AudioNode = this.masterInput;
    this.masterMatchFilters = MATCH_BAND_CENTERS_HZ.map((hz) => {
      const f = ensureStereoNode(ctx.createBiquadFilter());
      f.type = 'peaking';
      f.frequency.value = hz;
      f.Q.value = 1.1;
      f.gain.value = 0;
      chainHead.connect(f);
      chainHead = f;
      return f;
    });

    // 2) Tonal Balance 4-band stabilizer (80Hz, 420Hz, 2200Hz, 9500Hz)
    const tonalFreqs = [80, 420, 2200, 9500];
    this.masterTonalFilters = tonalFreqs.map((hz, i) => {
      const f = ensureStereoNode(ctx.createBiquadFilter());
      f.type = i === 0 ? 'lowshelf' : i === 3 ? 'highshelf' : 'peaking';
      f.frequency.value = hz;
      f.Q.value = 0.85;
      f.gain.value = 0;
      chainHead.connect(f);
      chainHead = f;
      return f;
    });

    // 3) Master Rebalance 4-Stem Parallel Matrix (Bass / Vocals / Drums / Other)
    const rbSum = ensureStereoNode(ctx.createGain());
    this.masterRebalanceBypass = ensureStereoNode(ctx.createGain());
    this.masterRebalanceBypass.gain.value = 1;
    this.masterRebalanceWet = ensureStereoNode(ctx.createGain());
    this.masterRebalanceWet.gain.value = 0;

    chainHead.connect(this.masterRebalanceBypass);
    this.masterRebalanceBypass.connect(rbSum);

    const bassLP = ensureStereoNode(ctx.createBiquadFilter());
    bassLP.type = 'lowpass';
    bassLP.frequency.value = 180;
    this.rebalanceBassGain = ensureStereoNode(ctx.createGain());
    chainHead.connect(bassLP);
    bassLP.connect(this.rebalanceBassGain);
    this.rebalanceBassGain.connect(this.masterRebalanceWet);

    const voxBP = ensureStereoNode(ctx.createBiquadFilter());
    voxBP.type = 'bandpass';
    voxBP.frequency.value = 1150;
    voxBP.Q.value = 0.65;
    this.rebalanceVocalsGain = ensureStereoNode(ctx.createGain());
    chainHead.connect(voxBP);
    voxBP.connect(this.rebalanceVocalsGain);
    this.rebalanceVocalsGain.connect(this.masterRebalanceWet);

    const drumHP = ensureStereoNode(ctx.createBiquadFilter());
    drumHP.type = 'highpass';
    drumHP.frequency.value = 3800;
    this.rebalanceDrumsGain = ensureStereoNode(ctx.createGain());
    chainHead.connect(drumHP);
    drumHP.connect(this.rebalanceDrumsGain);
    this.rebalanceDrumsGain.connect(this.masterRebalanceWet);

    this.rebalanceOtherGain = ensureStereoNode(ctx.createGain());
    this.rebalanceOtherGain.gain.value = 0.45;
    chainHead.connect(this.rebalanceOtherGain);
    this.rebalanceOtherGain.connect(this.masterRebalanceWet);
    this.masterRebalanceWet.connect(rbSum);

    // 4) Stereo Imager Mid/Side Matrix
    const msSplit = ctx.createChannelSplitter(2);
    const msMerge = ctx.createChannelMerger(2);
    const midSum = ctx.createGain();
    const sideSum = ctx.createGain();
    const invR = ctx.createGain();
    invR.gain.value = -1;
    const invSide = ctx.createGain();
    invSide.gain.value = -1;
    this.imagerMidGain = ctx.createGain();
    this.imagerMidGain.gain.value = 0.5;
    this.imagerSideGain = ctx.createGain();
    this.imagerSideGain.gain.value = 0.5;

    rbSum.connect(msSplit);
    msSplit.connect(midSum, 0);
    msSplit.connect(midSum, 1);
    msSplit.connect(sideSum, 0);
    msSplit.connect(invR, 1);
    invR.connect(sideSum);

    midSum.connect(this.imagerMidGain);
    sideSum.connect(this.imagerSideGain);

    // L = Mid + Side, R = Mid - Side
    this.imagerMidGain.connect(msMerge, 0, 0);
    this.imagerSideGain.connect(msMerge, 0, 0);
    this.imagerMidGain.connect(msMerge, 0, 1);
    this.imagerSideGain.connect(invSide);
    invSide.connect(msMerge, 0, 1);

    // 5) Realce de graves + Binaural Clarity + Master Gain + Maximizer/Limiter
    this.masterBassBoost = ensureStereoNode(ctx.createBiquadFilter());
    this.masterBassBoost.type = 'lowshelf';
    this.masterBassBoost.frequency.value = 110;
    this.masterBassBoost.gain.value = 0;

    this.masterClarityPeak = ensureStereoNode(ctx.createBiquadFilter());
    this.masterClarityPeak.type = 'peaking';
    this.masterClarityPeak.frequency.value = 3200;
    this.masterClarityPeak.Q.value = 0.9;
    this.masterClarityPeak.gain.value = 0;

    this.masterClarityShelf = ensureStereoNode(ctx.createBiquadFilter());
    this.masterClarityShelf.type = 'highshelf';
    this.masterClarityShelf.frequency.value = 8500;
    this.masterClarityShelf.gain.value = 0;

    this.masterGain = ensureStereoNode(ctx.createGain());
    this.masterLimiter = ensureStereoNode(ctx.createDynamicsCompressor());
    this.masterLimiter.threshold.value = -1.0;
    this.masterLimiter.knee.value = 3.0;
    this.masterLimiter.ratio.value = 18.0;
    this.masterLimiter.attack.value = 0.002;
    this.masterLimiter.release.value = 0.085;

    this.masterBypassSwitch = ensureStereoNode(ctx.createGain());
    this.masterProcessedSwitch = ensureStereoNode(ctx.createGain());
    this.masterBypassSwitch.gain.value = 0;
    this.masterProcessedSwitch.gain.value = 1;

    const meterTap = ensureStereoNode(ctx.createGain());

    msMerge.connect(this.masterBassBoost);
    this.masterBassBoost.connect(this.masterClarityPeak);
    this.masterClarityPeak.connect(this.masterClarityShelf);
    this.masterClarityShelf.connect(this.masterGain);
    this.masterGain.connect(this.masterLimiter);
    this.masterLimiter.connect(this.masterProcessedSwitch);
    this.masterProcessedSwitch.connect(meterTap);

    this.masterInput.connect(this.masterBypassSwitch);
    this.masterBypassSwitch.connect(meterTap);

    // Analysers (L/R meter + Master FFT spectrum)
    const splitter = ctx.createChannelSplitter(2);
    this.masterAnalyserL = ctx.createAnalyser();
    this.masterAnalyserR = ctx.createAnalyser();
    this.masterAnalyserL.fftSize = 256;
    this.masterAnalyserR.fftSize = 256;
    this.masterFftAnalyser = ctx.createAnalyser();
    this.masterFftAnalyser.fftSize = 1024;
    this.masterFftAnalyser.smoothingTimeConstant = 0.78;
    meterTap.connect(splitter);
    meterTap.connect(this.masterFftAnalyser);
    splitter.connect(this.masterAnalyserL, 0);
    splitter.connect(this.masterAnalyserR, 1);

    try {
      if (ctx.audioWorklet) {
        await ctx.audioWorklet.addModule('/worklets/meter-processor.js');
        const worklet = new AudioWorkletNode(ctx, 'orbita-meter-processor', {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          outputChannelCount: [2],
        });
        worklet.port.onmessage = (e: MessageEvent<MeterReading>) => {
          this.masterMeter = e.data;
        };
        meterTap.connect(worklet);
        worklet.connect(ctx.destination);
        this.masterMeterNode = worklet;
        this.workletReady = true;
      } else {
        meterTap.connect(ctx.destination);
      }
    } catch {
      meterTap.connect(ctx.destination);
      this.workletReady = false;
    }

    const listener = ctx.listener;
    if (listener.positionX) {
      listener.positionX.value = 0;
      listener.positionY.value = 0;
      listener.positionZ.value = 0;
    } else if (typeof listener.setPosition === 'function') {
      listener.setPosition(0, 0, 0);
    }

    (['A', 'B', 'C', 'D'] as ActiveGroupId[]).forEach((groupId) => {
      const gNode = ensureStereoNode(ctx.createGain());
      gNode.connect(this.masterInput!);
      this.groupNodes.set(groupId, gNode);
    });

    const setupSend = (id: 'sendA' | 'sendB', delayTime: number, fbAmount: number) => {
      const input = ctx.createGain();
      const delay = ctx.createDelay(1.0);
      delay.delayTime.value = delayTime;
      const feedback = ctx.createGain();
      feedback.gain.value = fbAmount;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = id === 'sendA' ? 5200 : 3400;
      const gain = ctx.createGain();

      input.connect(delay);
      delay.connect(lp);
      lp.connect(feedback);
      feedback.connect(delay);
      lp.connect(gain);
      gain.connect(this.masterInput!);

      this.sendNodes.set(id, { input, gain, delay, feedback });
    };

    setupSend('sendA', 0.14, 0.28);
    setupSend('sendB', 0.29, 0.42);

    // Early Reflections Bus
    this.reflectionsHPF = ctx.createBiquadFilter();
    this.reflectionsHPF.type = 'highpass';
    this.reflectionsHPF.frequency.value = 120;
    this.reflectionsHPF.Q.value = 0.707;

    this.reflectionsLPF = ctx.createBiquadFilter();
    this.reflectionsLPF.type = 'lowpass';
    this.reflectionsLPF.frequency.value = 9500;
    this.reflectionsLPF.Q.value = 0.707;

    this.reflectionsGain = ctx.createGain();
    this.reflectionsGain.gain.value = 0;

    this.reflectionsHPF.connect(this.reflectionsLPF);
    this.reflectionsLPF.connect(this.reflectionsGain);
    this.reflectionsGain.connect(this.masterInput);

    const wallDirections: Record<WallKey, [number, number, number]> = {
      left: [-3, 0, 0],
      right: [3, 0, 0],
      front: [0, 0, -3],
      back: [0, 0, 3],
      ceiling: [0, 3, 0],
      floor: [0, -3, 0],
    };

    for (const wall of WALL_KEYS) {
      const input = ctx.createGain();
      const panner = createSpatialPanner(ctx, 'HRTF', 0);
      const [wx, wy, wz] = wallDirections[wall];
      this.setPannerPosition(panner, wx, wy, wz, ctx.currentTime, 0.001);
      input.connect(panner);
      panner.connect(this.reflectionsHPF);
      this.wallBuses.set(wall, { input, panner });
    }

    // Convolution Reverb Bus
    this.reverbInput = ctx.createGain();
    this.reverbConvolver = ctx.createConvolver();
    this.reverbConvolver.normalize = false;

    this.reverbHPF = ctx.createBiquadFilter();
    this.reverbHPF.type = 'highpass';
    this.reverbHPF.frequency.value = 100;
    this.reverbHPF.Q.value = 0.707;

    this.reverbLPF = ctx.createBiquadFilter();
    this.reverbLPF.type = 'lowpass';
    this.reverbLPF.frequency.value = 11000;
    this.reverbLPF.Q.value = 0.707;

    this.reverbGain = ctx.createGain();
    this.reverbGain.gain.value = 0;

    this.reverbInput.connect(this.reverbConvolver);
    this.reverbConvolver.connect(this.reverbHPF);
    this.reverbHPF.connect(this.reverbLPF);
    this.reverbLPF.connect(this.reverbGain);
    this.reverbGain.connect(this.masterInput);
  }

  private getOrCreateReverbIR(ctx: AudioContext, roomId: string, sizePercent: number): AudioBuffer {
    const roundedSize = Math.round(clamp(sizePercent, 50, 100));
    const key = `${roomId}:${roundedSize}:${ctx.sampleRate}`;
    const existing = this.irCache.get(key);
    if (existing) return existing;

    const generated = generateReverbIRSamples(roomId, roundedSize, ctx.sampleRate);
    const buffer = ctx.createBuffer(2, generated.left.length, ctx.sampleRate);
    buffer.getChannelData(0).set(generated.left);
    buffer.getChannelData(1).set(generated.right);

    if (this.irCache.size >= 12) {
      const oldestKey = this.irCache.keys().next().value;
      if (oldestKey) this.irCache.delete(oldestKey);
    }
    this.irCache.set(key, buffer);
    return buffer;
  }

  private ensureChannelNodes(
    channel: AudioChannel,
    panningModel: PanningModelType,
  ): ChannelNodes | null {
    if (!this.ctx || !this.masterInput) return null;
    let nodes = this.channelNodes.get(channel.id);

    if (!nodes) {
      const input = ensureStereoNode(this.ctx.createGain());
      const preEqAnalyser = this.ctx.createAnalyser();
      preEqAnalyser.fftSize = 1024;
      preEqAnalyser.smoothingTimeConstant = 0.76;
      input.connect(preEqAnalyser);

      const eqInput = ensureStereoNode(this.ctx.createGain());
      const eqOutput = ensureStereoNode(this.ctx.createGain());
      input.connect(eqInput);
      eqInput.connect(eqOutput);

      // 6-band dynamic IPC Unmasking filter bank + 4-band spectral resonance smoother
      let dynHead: AudioNode = eqOutput;
      const unmaskFilters = UNMASKING_CENTERS_HZ.map((hz) => {
        const f = ensureStereoNode(this.ctx!.createBiquadFilter());
        f.type = 'peaking';
        f.frequency.value = hz;
        f.Q.value = 1.6;
        f.gain.value = 0;
        dynHead.connect(f);
        dynHead = f;
        return f;
      });
      const resonanceFilters = [1200, 2600, 4800, 7500].map((hz) => {
        const f = ensureStereoNode(this.ctx!.createBiquadFilter());
        f.type = 'peaking';
        f.frequency.value = hz;
        f.Q.value = 5.5;
        f.gain.value = 0;
        dynHead.connect(f);
        dynHead = f;
        return f;
      });

      const inputSplitter = this.ctx.createChannelSplitter(2);
      const leftToPannerL = this.ctx.createGain();
      const rightToPannerL = this.ctx.createGain();
      const rightToPannerR = this.ctx.createGain();

      const pannerL = createSpatialPanner(this.ctx, panningModel);
      const pannerR = createSpatialPanner(this.ctx, panningModel);
      const panAnchorL = this.ctx.createStereoPanner();
      const panAnchorR = this.ctx.createStereoPanner();
      const postPanSum = ensureStereoNode(this.ctx.createGain());

      const occlusionFilter = ensureStereoNode(this.ctx.createBiquadFilter());
      occlusionFilter.type = 'lowpass';
      occlusionFilter.frequency.value = 20000;
      occlusionFilter.Q.value = 0.707;

      const gain = ensureStereoNode(this.ctx.createGain());

      const meterSplitter = this.ctx.createChannelSplitter(2);
      const analyserL = this.ctx.createAnalyser();
      const analyserR = this.ctx.createAnalyser();
      analyserL.fftSize = 256;
      analyserR.fftSize = 256;

      const sendAGain = ensureStereoNode(this.ctx.createGain());
      const sendBGain = ensureStereoNode(this.ctx.createGain());

      const reflInput = this.ctx.createGain();
      reflInput.channelCount = 1;
      reflInput.channelCountMode = 'explicit';
      reflInput.channelInterpretation = 'speakers';
      dynHead.connect(reflInput);

      const reflTaps = {} as Record<WallKey, ReflectionWallTap>;
      for (const wall of WALL_KEYS) {
        const delay = this.ctx.createDelay(0.45);
        delay.delayTime.value = 0.015;
        const tapGain = this.ctx.createGain();
        tapGain.gain.value = 0;

        reflInput.connect(delay);
        delay.connect(tapGain);
        const wallBus = this.wallBuses.get(wall);
        if (wallBus) tapGain.connect(wallBus.input);
        reflTaps[wall] = { delay, gain: tapGain };
      }

      const reverbSendGain = this.ctx.createGain();
      reverbSendGain.gain.value = 0;
      reflInput.connect(reverbSendGain);
      if (this.reverbInput) {
        reverbSendGain.connect(this.reverbInput);
      }

      dynHead.connect(inputSplitter);
      inputSplitter.connect(leftToPannerL, 0);
      inputSplitter.connect(rightToPannerL, 1);
      inputSplitter.connect(rightToPannerR, 1);

      leftToPannerL.connect(pannerL);
      rightToPannerL.connect(pannerL);
      rightToPannerR.connect(pannerR);

      pannerL.connect(panAnchorL);
      pannerR.connect(panAnchorR);
      panAnchorL.connect(postPanSum);
      panAnchorR.connect(postPanSum);

      postPanSum.connect(occlusionFilter);
      occlusionFilter.connect(gain);

      gain.connect(meterSplitter);
      meterSplitter.connect(analyserL, 0);
      meterSplitter.connect(analyserR, 1);

      gain.connect(sendAGain);
      gain.connect(sendBGain);

      const sendABus = this.sendNodes.get('sendA');
      const sendBBus = this.sendNodes.get('sendB');
      if (sendABus) sendAGain.connect(sendABus.input);
      if (sendBBus) sendBGain.connect(sendBBus.input);

      const targetDest =
        channel.group !== 'none'
          ? this.groupNodes.get(channel.group) ?? this.masterInput
          : this.masterInput;
      gain.connect(targetDest);

      nodes = {
        input,
        preEqAnalyser,
        eqInput,
        eqOutput,
        eqFilters: [],
        unmaskFilters,
        resonanceFilters,
        inputSplitter,
        leftToPannerL,
        rightToPannerL,
        rightToPannerR,
        pannerL,
        pannerR,
        panAnchorL,
        panAnchorR,
        postPanSum,
        occlusionFilter,
        gain,
        analyserL,
        analyserR,
        meterSplitter,
        sendAGain,
        sendBGain,
        reflInput,
        reflTaps,
        reverbSendGain,
        outputGroup: channel.group !== 'none' ? channel.group : 'master',
        lockedInPerformance: false,
        eqSignature: '',
      };
      this.channelNodes.set(channel.id, nodes);
    }

    return nodes;
  }

  private syncChannelEqGraph(channel: AudioChannel, nodes: ChannelNodes, now: number, ramp: number): void {
    if (!this.ctx) return;
    const eq = channel.eq;
    const activeBands = eq && eq.enabled ? eq.bands.filter((b) => b.enabled) : [];
    const sig = activeBands.map((b) => `${b.id}:${b.type}:${b.routing}`).join('|');

    if (sig !== nodes.eqSignature) {
      try {
        nodes.eqInput.disconnect();
        for (const f of nodes.eqFilters) f.disconnect();
      } catch {
        // ignore
      }
      nodes.eqFilters = [];

      if (activeBands.length === 0) {
        nodes.eqInput.connect(nodes.eqOutput);
      } else {
        let head: AudioNode = nodes.eqInput;
        for (const band of activeBands) {
          const bq = ensureStereoNode(this.ctx.createBiquadFilter());
          bq.type = mapEqTypeToBiquad(band.type);
          bq.frequency.value = clamp(band.frequency, 20, this.ctx.sampleRate * 0.45);
          bq.Q.value = clamp(band.q, 0.25, 18);
          bq.gain.value = clamp(band.gainDb, -24, 24);
          head.connect(bq);
          head = bq;
          nodes.eqFilters.push(bq);
        }
        head.connect(nodes.eqOutput);
      }
      nodes.eqSignature = sig;
    }

    // Update live filter parameters smoothly (including any real-time Dynamic EQ offset)
    for (let i = 0; i < activeBands.length; i++) {
      const band = activeBands[i];
      const bq = nodes.eqFilters[i];
      if (!bq) continue;
      const dynOff = this.dynamicBandOffsets.get(band.id) ?? 0;
      bq.frequency.setTargetAtTime(clamp(band.frequency, 20, this.ctx.sampleRate * 0.45), now, ramp);
      bq.Q.setTargetAtTime(clamp(band.q, 0.25, 18), now, ramp);
      bq.gain.setTargetAtTime(clamp(band.gainDb + dynOff, -24, 24), now, ramp);
    }
  }

  /**
   * Real-time dynamic DSP step called every ~30ms during playback:
   * - Updates Dynamic EQ band offsets
   * - Updates Spectral Resonance smoothing filters
   * - Updates Inter-Track IPC Unmasking dips on target track when priority track plays
   */
  private processRealTimeSpectralDsp(snapshot: ProjectSnapshot): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const sr = this.ctx.sampleRate;

    // 1. Dynamic EQ & Spectral Resonance per channel
    for (const ch of snapshot.channels) {
      const nodes = this.channelNodes.get(ch.id);
      if (!nodes) continue;

      const needsSpec =
        (ch.eq?.enabled && ch.eq.bands.some((b) => b.enabled && b.dynamicEnabled)) ||
        (ch.eq?.enabled && ch.eq.spectralSmooth);

      if (needsSpec) {
        nodes.preEqAnalyser.getFloatFrequencyData(this.spectrumCache);
        const nyquist = sr / 2;

        // Dynamic EQ offsets
        if (ch.eq?.enabled) {
          const activeBands = ch.eq.bands.filter((b) => b.enabled);
          activeBands.forEach((band, idx) => {
            if (!band.dynamicEnabled) {
              this.dynamicBandOffsets.delete(band.id);
              return;
            }
            const bin = clamp(
              Math.round((band.frequency / nyquist) * this.spectrumCache.length),
              1,
              this.spectrumCache.length - 1,
            );
            const measuredDb = this.spectrumCache[bin];
            const offset = computeDynamicEqOffsetDb(band, measuredDb);
            this.dynamicBandOffsets.set(band.id, offset);
            const bq = nodes.eqFilters[idx];
            if (bq) {
              bq.gain.setTargetAtTime(clamp(band.gainDb + offset, -24, 24), now, 0.04);
            }
          });
        }

        // Spectral Resonance smoothing
        if (ch.eq?.enabled && ch.eq.spectralSmooth) {
          const res = detectSpectralResonances(this.spectrumCache, sr, ch.eq.spectralAmount);
          nodes.resonanceFilters.forEach((f, idx) => {
            const hit = res[idx];
            if (hit) {
              f.frequency.setTargetAtTime(clamp(hit.freqHz, 300, 16000), now, 0.06);
              f.gain.setTargetAtTime(hit.cutDb, now, 0.05);
            } else {
              f.gain.setTargetAtTime(0, now, 0.08);
            }
          });
        } else {
          nodes.resonanceFilters.forEach((f) => f.gain.setTargetAtTime(0, now, 0.08));
        }
      } else {
        nodes.resonanceFilters.forEach((f) => f.gain.setTargetAtTime(0, now, 0.08));
      }
    }

    // 2. Inter-Track Communication (IPC) Smart Unmasking
    const um = snapshot.unmasking;
    for (const [chId, nodes] of this.channelNodes.entries()) {
      if (
        um &&
        um.enabled &&
        um.priorityChannelId &&
        um.targetChannelId === chId &&
        um.priorityChannelId !== chId
      ) {
        const prioNodes = this.channelNodes.get(um.priorityChannelId);
        if (prioNodes) {
          prioNodes.preEqAnalyser.getFloatFrequencyData(this.spectrumCache);
          nodes.preEqAnalyser.getFloatFrequencyData(this.spectrumCacheB);
          const collisions = computeFrequencyCollisions(
            this.spectrumCache,
            this.spectrumCacheB,
            sr,
            um.amount,
            um.rangeDb,
          );
          collisions.forEach((c, idx) => {
            const f = nodes.unmaskFilters[idx];
            if (f) f.gain.setTargetAtTime(c.suggestedCutDb, now, 0.045);
          });
          continue;
        }
      }
      nodes.unmaskFilters.forEach((f) => f.gain.setTargetAtTime(0, now, 0.08));
    }
  }

  private setPannerPosition(
    panner: PannerNode,
    x: number,
    y: number,
    z: number,
    now: number,
    ramp: number,
  ): void {
    if (panner.positionX) {
      panner.positionX.setTargetAtTime(x, now, ramp);
      panner.positionY.setTargetAtTime(y, now, ramp);
      panner.positionZ.setTargetAtTime(z, now, ramp);
    } else if (typeof panner.setPosition === 'function') {
      panner.setPosition(x, y, z);
    }
  }

  public syncSnapshot(snapshot: ProjectSnapshot, preserveBase = false): void {
    if (!preserveBase) {
      this.currentSnapshot = snapshot;
    }
    if (!this.ctx || !this.masterInput || !this.masterGain || !this.masterLimiter) return;

    const now = this.ctx.currentTime;
    const ramp = 0.025;

    const isBinaural = snapshot.master.outputMode === 'binaural';
    const perfMode = snapshot.master.performanceMode;
    const desiredPanModel: PanningModelType =
      perfMode || snapshot.master.outputMode === 'stereo' ? 'equalpower' : 'HRTF';

    // Sync Listener Head Rotation
    const { forward, up } = computeHeadOrientationVectors(snapshot.headRotation);
    const listener = this.ctx.listener;
    if (listener.forwardX && listener.upX) {
      listener.forwardX.setTargetAtTime(forward.x, now, ramp);
      listener.forwardY.setTargetAtTime(forward.y, now, ramp);
      listener.forwardZ.setTargetAtTime(forward.z, now, ramp);
      listener.upX.setTargetAtTime(up.x, now, ramp);
      listener.upY.setTargetAtTime(up.y, now, ramp);
      listener.upZ.setTargetAtTime(up.z, now, ramp);
    } else if (typeof listener.setOrientation === 'function') {
      listener.setOrientation(forward.x, forward.y, forward.z, up.x, up.y, up.z);
    }

    // Sync Reflections Master Bus
    const refl = snapshot.reflections;
    if (this.reflectionsHPF && this.reflectionsLPF && this.reflectionsGain) {
      this.reflectionsHPF.frequency.setTargetAtTime(
        clamp(refl.highPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ),
        now,
        ramp,
      );
      this.reflectionsLPF.frequency.setTargetAtTime(
        clamp(refl.lowPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ),
        now,
        ramp,
      );
      this.reflectionsGain.gain.setTargetAtTime(refl.enabled ? dbToGain(refl.gainDb) : 0, now, ramp);
    }
    for (const wallBus of this.wallBuses.values()) {
      if (wallBus.panner.panningModel !== desiredPanModel) {
        wallBus.panner.panningModel = desiredPanModel;
      }
    }

    // Sync Convolution Reverb Bus
    const rev = snapshot.reverb;
    if (this.reverbConvolver && this.reverbHPF && this.reverbLPF && this.reverbGain) {
      this.reverbHPF.frequency.setTargetAtTime(
        clamp(rev.highPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ),
        now,
        ramp,
      );
      this.reverbLPF.frequency.setTargetAtTime(
        clamp(rev.lowPassHz, MIN_FILTER_HZ, MAX_FILTER_HZ),
        now,
        ramp,
      );

      const desiredRevKey = `${rev.roomId}:${Math.round(clamp(rev.sizePercent, 50, 100))}:${this.ctx.sampleRate}`;
      if (rev.enabled && desiredRevKey !== this.currentReverbKey) {
        const irBuf = this.getOrCreateReverbIR(this.ctx, rev.roomId, rev.sizePercent);
        this.reverbConvolver.buffer = irBuf;
        this.currentReverbKey = desiredRevKey;
      }
      this.reverbGain.gain.setTargetAtTime(rev.enabled ? dbToGain(rev.gainDb) : 0, now, ramp);
    }

    // Sync Ozone-style Mastering Suite DSP
    const ms = snapshot.mastering;
    if (ms) {
      // Reference Match 8-band EQ
      const refAmt = ms.referenceMatch.enabled ? clamp(ms.referenceMatch.amount, 0, 100) / 100 : 0;
      this.masterMatchFilters.forEach((f, idx) => {
        const g = (ms.referenceMatch.eqDeltaDb[idx] ?? 0) * refAmt;
        f.gain.setTargetAtTime(clamp(g, -9, 9), now, ramp);
      });

      // Tonal Balance 4-band Stabilizer
      const tonalAmt = clamp(ms.tonalStabilizerAmount, 0, 100) / 100;
      const profile = TONAL_PROFILES[ms.tonalProfile] ?? TONAL_PROFILES.moderno;
      this.masterTonalFilters.forEach((f, idx) => {
        f.gain.setTargetAtTime((profile.targetBandsDb[idx] ?? 0) * tonalAmt, now, ramp);
      });

      // Master Rebalance 4-Stem Network
      const rb = ms.rebalance;
      const isRbActive =
        rb.enabled &&
        (Math.abs(rb.vocalsDb) > 0.05 ||
          Math.abs(rb.bassDb) > 0.05 ||
          Math.abs(rb.drumsDb) > 0.05 ||
          Math.abs(rb.otherDb) > 0.05);
      if (
        this.masterRebalanceBypass &&
        this.masterRebalanceWet &&
        this.rebalanceBassGain &&
        this.rebalanceVocalsGain &&
        this.rebalanceDrumsGain &&
        this.rebalanceOtherGain
      ) {
        const weights = computeRebalanceStemGains(rb);
        this.masterRebalanceBypass.gain.setTargetAtTime(isRbActive ? 0 : 1, now, ramp);
        this.masterRebalanceWet.gain.setTargetAtTime(isRbActive ? 1 : 0, now, ramp);
        this.rebalanceBassGain.gain.setTargetAtTime(weights.bassGain, now, ramp);
        this.rebalanceVocalsGain.gain.setTargetAtTime(weights.vocalsGain, now, ramp);
        this.rebalanceDrumsGain.gain.setTargetAtTime(weights.drumsGain, now, ramp);
        this.rebalanceOtherGain.gain.setTargetAtTime(weights.otherGain * 0.45, now, ramp);
      }

      // Multiband Stereo Imager (average width scaled across M/S matrix)
      if (this.imagerMidGain && this.imagerSideGain) {
        const avgWidth = ms.imager.enabled
          ? (ms.imager.lowWidth * 0.2 + ms.imager.midWidth * 0.5 + ms.imager.highWidth * 0.3) / 100
          : 1.0;
        this.imagerMidGain.gain.setTargetAtTime(0.5, now, ramp);
        this.imagerSideGain.gain.setTargetAtTime(clamp(0.5 * avgWidth, 0, 1.15), now, ramp);
      }
    }

    // Master Bass Boost & Binaural Clarity EQ
    if (this.masterBassBoost) {
      this.masterBassBoost.gain.setTargetAtTime(snapshot.master.bassBoost ? 4.5 : 0, now, ramp);
    }
    const clarityEq = computeClarityEqDb(snapshot.master.clarity, isBinaural);
    if (this.masterClarityPeak && this.masterClarityShelf) {
      this.masterClarityPeak.gain.setTargetAtTime(clarityEq.presenceDb, now, ramp);
      this.masterClarityShelf.gain.setTargetAtTime(clarityEq.airDb, now, ramp);
    }

    // Master Gain, Maximizer/Limiter & Bypass
    const maximizerMakeUpDb =
      ms && ms.maximizerEnabled
        ? clamp(-ms.maximizerThresholdDb * 0.35 + ms.maximizerCeilingDb, -6, 12)
        : 0;
    const masterAmp = dbToGain(snapshot.master.gainDb + maximizerMakeUpDb);
    this.masterGain.gain.setTargetAtTime(masterAmp, now, ramp);

    const limiterOn = snapshot.master.limiterEnabled || Boolean(ms?.maximizerEnabled);
    this.masterLimiter.threshold.setTargetAtTime(
      limiterOn ? (ms?.maximizerThresholdDb ?? -1.0) : 0.0,
      now,
      ramp,
    );
    this.masterLimiter.ratio.setTargetAtTime(limiterOn ? 18.0 : 1.0, now, ramp);
    this.masterLimiter.release.setTargetAtTime(
      clamp((ms?.maximizerReleaseMs ?? 85) / 1000, 0.02, 0.4),
      now,
      ramp,
    );

    if (this.masterBypassSwitch && this.masterProcessedSwitch) {
      this.masterBypassSwitch.gain.setTargetAtTime(snapshot.master.bypass ? 1 : 0, now, ramp);
      this.masterProcessedSwitch.gain.setTargetAtTime(snapshot.master.bypass ? 0 : 1, now, ramp);
    }

    // Group bus volumes
    (['A', 'B', 'C', 'D'] as ActiveGroupId[]).forEach((gId) => {
      const gBus = snapshot.groups[gId];
      const gNode = this.groupNodes.get(gId);
      if (gBus && gNode) {
        gNode.gain.setTargetAtTime(dbToGain(gBus.volumeDb), now, ramp);
      }
    });

    // Send bus returns
    (['sendA', 'sendB'] as const).forEach((sId) => {
      const sBus = snapshot.sends[sId];
      const sNode = this.sendNodes.get(sId);
      if (sBus && sNode) {
        const amp = sBus.mute ? 0 : dbToGain(sBus.volumeDb);
        sNode.gain.gain.setTargetAtTime(amp, now, ramp);
      }
    });

    // Prune deleted channels
    const activeIds = new Set(snapshot.channels.map((c) => c.id));
    for (const [id, nodes] of this.channelNodes.entries()) {
      if (!activeIds.has(id)) {
        try {
          nodes.gain.disconnect();
          nodes.sendAGain.disconnect();
          nodes.sendBGain.disconnect();
          nodes.reflInput.disconnect();
          nodes.reverbSendGain.disconnect();
          for (const wall of WALL_KEYS) {
            nodes.reflTaps[wall].gain.disconnect();
          }
        } catch {
          // ignore
        }
        this.channelNodes.delete(id);
      }
    }

    // Update each active channel
    for (const channel of snapshot.channels) {
      const nodes = this.ensureChannelNodes(channel, desiredPanModel);
      if (!nodes) continue;

      this.syncChannelEqGraph(channel, nodes, now, ramp);

      if (nodes.pannerL.panningModel !== desiredPanModel) {
        nodes.pannerL.panningModel = desiredPanModel;
        nodes.pannerR.panningModel = desiredPanModel;
      }

      if (channel.isStereo) {
        nodes.leftToPannerL.gain.setTargetAtTime(0.707, now, ramp);
        nodes.rightToPannerL.gain.setTargetAtTime(0, now, ramp);
        nodes.rightToPannerR.gain.setTargetAtTime(0.707, now, ramp);
      } else {
        nodes.leftToPannerL.gain.setTargetAtTime(0.5, now, ramp);
        nodes.rightToPannerL.gain.setTargetAtTime(0.5, now, ramp);
        nodes.rightToPannerR.gain.setTargetAtTime(0, now, ramp);
      }

      const effPos = computeEffectivePosition(channel.position);

      const shouldUpdateSpatial = !perfMode || !nodes.lockedInPerformance;
      const panStrength = snapshot.master.outputMode === 'stereo' ? 1.0 : 0.88;
      if (shouldUpdateSpatial) {
        const pts = computeStereoPointPositions(channel.position, channel.isStereo);
        if (channel.isStereo) {
          this.setPannerPosition(nodes.pannerL, pts.left.x, pts.left.y, pts.left.z, now, ramp);
          this.setPannerPosition(nodes.pannerR, pts.right.x, pts.right.y, pts.right.z, now, ramp);
          const panL = clamp(
            computeListenerRelativePan(pts.left, snapshot.headRotation) * panStrength,
            -1,
            1,
          );
          const panR = clamp(
            computeListenerRelativePan(pts.right, snapshot.headRotation) * panStrength,
            -1,
            1,
          );
          nodes.panAnchorL.pan.setTargetAtTime(panL, now, ramp);
          nodes.panAnchorR.pan.setTargetAtTime(panR, now, ramp);
        } else {
          this.setPannerPosition(nodes.pannerL, pts.center.x, pts.center.y, pts.center.z, now, ramp);
          this.setPannerPosition(nodes.pannerR, pts.center.x, pts.center.y, pts.center.z, now, ramp);
          const panC = clamp(
            computeListenerRelativePan(pts.center, snapshot.headRotation) * panStrength,
            -1,
            1,
          );
          nodes.panAnchorL.pan.setTargetAtTime(panC, now, ramp);
          nodes.panAnchorR.pan.setTargetAtTime(panC, now, ramp);
        }
        nodes.lockedInPerformance = perfMode;
      } else if (!perfMode) {
        nodes.lockedInPerformance = false;
      }

      const occ = computeOcclusionParams(channel.position.occlusion);
      nodes.occlusionFilter.frequency.setTargetAtTime(occ.cutoffHz, now, ramp);

      const desiredTarget: ActiveGroupId | 'master' =
        channel.group !== 'none' ? channel.group : 'master';
      if (nodes.outputGroup !== desiredTarget) {
        try {
          const prevNode =
            nodes.outputGroup === 'master'
              ? this.masterInput
              : this.groupNodes.get(nodes.outputGroup);
          if (prevNode) nodes.gain.disconnect(prevNode);
        } catch {
          // ignore
        }
        const nextNode =
          desiredTarget === 'master'
            ? this.masterInput
            : this.groupNodes.get(desiredTarget) ?? this.masterInput;
        nodes.gain.connect(nextNode);
        nodes.outputGroup = desiredTarget;
      }

      const audible = isChannelAudible(channel, snapshot.channels, snapshot.groups);
      const groupGain =
        channel.group !== 'none' ? dbToGain(snapshot.groups[channel.group]?.volumeDb ?? 0) : 1;
      const baseChannelAmp = audible ? dbToGain(channel.volumeDb) * groupGain : 0;

      const totalDb = channel.volumeDb + channel.position.directGainDb + occ.gainDb;
      const linearGain = audible ? dbToGain(totalDb) : 0;

      nodes.gain.gain.setTargetAtTime(linearGain, now, ramp);
      nodes.sendAGain.gain.setTargetAtTime(audible ? dbToGain(channel.sendA) : 0, now, ramp);
      nodes.sendBGain.gain.setTargetAtTime(audible ? dbToGain(channel.sendB) : 0, now, ramp);

      nodes.reflInput.gain.setTargetAtTime(baseChannelAmp, now, ramp);

      if (refl.enabled && audible) {
        const imageTaps = computeImageSources(effPos, refl.walls);
        for (const tap of imageTaps) {
          const wallNode = nodes.reflTaps[tap.wall];
          if (tap.active) {
            wallNode.delay.delayTime.setTargetAtTime(tap.delaySec, now, ramp);
            wallNode.gain.gain.setTargetAtTime(tap.gain * 0.52, now, ramp);
          } else {
            wallNode.gain.gain.setTargetAtTime(0, now, ramp);
          }
        }
      } else {
        for (const wall of WALL_KEYS) {
          nodes.reflTaps[wall].gain.gain.setTargetAtTime(0, now, ramp);
        }
      }

      const reverbDistWeight = clamp(0.32 + Math.sqrt(effPos.distance) * 0.11, 0.28, 0.78);
      nodes.reverbSendGain.gain.setTargetAtTime(
        rev.enabled && audible ? reverbDistWeight : 0,
        now,
        ramp,
      );
    }
  }

  public applyPlaybackTime(timeSec: number, baseSnapshot: ProjectSnapshot, isMoving = true): void {
    this.currentSnapshot = baseSnapshot;
    const evaluated = evaluateSnapshotAtTime(baseSnapshot, timeSec);
    this.syncSnapshot(evaluated, true);

    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const dt = Math.max(0.015, Math.abs(timeSec - this.lastDopplerTime));
    this.lastDopplerTime = timeSec;

    for (const ch of evaluated.channels) {
      const eff = computeEffectivePosition(ch.position);
      const prevDist = this.prevChannelDistances.get(ch.id) ?? eff.distance;
      this.prevChannelDistances.set(ch.id, eff.distance);

      const ratio =
        isMoving && baseSnapshot.dopplerEnabled
          ? computeDopplerPitchRatio(prevDist, eff.distance, dt, true)
          : 1.0;

      for (const active of this.activeSources) {
        if (active.channelId === ch.id) {
          active.source.playbackRate.setTargetAtTime(ratio, now, 0.03);
        }
      }
    }
  }

  public async play(fromSec: number, snapshot: ProjectSnapshot): Promise<void> {
    const ctx = await this.ensureContext();
    this.stopSourcesOnly();
    this.prevChannelDistances.clear();
    this.lastDopplerTime = Math.max(0, fromSec);

    const evaluated = evaluateSnapshotAtTime(snapshot, Math.max(0, fromSec));
    this.currentSnapshot = snapshot;
    this.syncSnapshot(evaluated, true);

    this.isPlaying = true;
    this.playStartOffset = Math.max(0, fromSec);
    this.playStartCtxTime = ctx.currentTime;
    this.currentTime = this.playStartOffset;

    this.scheduleClipsFrom(this.playStartOffset, snapshot);
    this.scheduleLoopCheck();
  }

  private scheduleClipsFrom(offsetSec: number, snapshot: ProjectSnapshot): void {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const desiredPanModel: PanningModelType =
      snapshot.master.performanceMode || snapshot.master.outputMode === 'stereo'
        ? 'equalpower'
        : 'HRTF';

    for (const channel of snapshot.channels) {
      const nodes = this.ensureChannelNodes(channel, desiredPanModel);
      if (!nodes) continue;

      for (const clip of channel.clips) {
        const buffer = this.buffers.get(clip.bufferId);
        if (!buffer) continue;

        const clipDur = getClipDuration(clip);
        const clipEnd = clip.startTime + clipDur;
        if (clipEnd <= offsetSec) continue;

        const source = this.ctx.createBufferSource();
        source.buffer = buffer;

        const fadeGain = this.ctx.createGain();
        source.connect(fadeGain);
        fadeGain.connect(nodes.input);

        let when = now;
        let bufferOffset = clip.trimStart;
        let playDur = clipDur;

        if (offsetSec > clip.startTime) {
          const skip = offsetSec - clip.startTime;
          bufferOffset = clip.trimStart + skip;
          playDur = Math.max(0.005, clipDur - skip);
        } else {
          when = now + (clip.startTime - offsetSec);
        }

        const clipPlayStart = when;
        const clipPlayEnd = when + playDur;
        const elapsedIntoClip = Math.max(0, offsetSec - clip.startTime);

        fadeGain.gain.setValueAtTime(1, clipPlayStart);
        if (clip.fadeIn > 0.005 && elapsedIntoClip < clip.fadeIn) {
          const startRatio = elapsedIntoClip / clip.fadeIn;
          fadeGain.gain.setValueAtTime(startRatio, clipPlayStart);
          fadeGain.gain.linearRampToValueAtTime(1, clipPlayStart + (clip.fadeIn - elapsedIntoClip));
        }

        if (clip.fadeOut > 0.005) {
          const fadeOutStart = Math.max(clipPlayStart, clipPlayEnd - clip.fadeOut);
          fadeGain.gain.setValueAtTime(1, fadeOutStart);
          fadeGain.gain.linearRampToValueAtTime(0.0001, clipPlayEnd);
        }

        try {
          source.start(when, bufferOffset, playDur);
          this.activeSources.push({ channelId: channel.id, source, fadeGain });
        } catch {
          // ignore scheduling bounds edge case
        }
      }
    }
  }

  private scheduleLoopCheck(): void {
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
    }

    this.loopTimer = window.setInterval(() => {
      if (!this.isPlaying || !this.ctx || !this.currentSnapshot) return;
      const t = this.getCurrentTime();
      const activeSnap = this.currentSnapshot;

      if (activeSnap.loopEnabled && activeSnap.loopEnd > activeSnap.loopStart + 0.1) {
        if (t >= activeSnap.loopEnd) {
          this.playStartOffset = activeSnap.loopStart;
          this.playStartCtxTime = this.ctx.currentTime;
          this.currentTime = activeSnap.loopStart;
          this.prevChannelDistances.clear();
          this.lastDopplerTime = activeSnap.loopStart;
          this.stopSourcesOnly();
          this.scheduleClipsFrom(activeSnap.loopStart, activeSnap);
          this.applyPlaybackTime(activeSnap.loopStart, activeSnap, false);
          return;
        }
      } else {
        const end = getProjectDuration(activeSnap.channels, 8);
        if (t >= end) {
          this.pause();
          this.currentTime = 0;
          return;
        }
      }

      if (activeSnap.automationLanes.length > 0 || activeSnap.dopplerEnabled) {
        this.applyPlaybackTime(t, activeSnap, true);
      }

      this.processRealTimeSpectralDsp(activeSnap);
    }, 30);
  }

  public pause(): number {
    const pos = this.getCurrentTime();
    this.isPlaying = false;
    this.currentTime = pos;
    this.stopSourcesOnly();
    if (this.loopTimer !== null) {
      window.clearInterval(this.loopTimer);
      this.loopTimer = null;
    }
    return pos;
  }

  public stop(): void {
    this.pause();
    this.currentTime = 0;
  }

  public seek(sec: number, snapshot: ProjectSnapshot): void {
    const target = Math.max(0, sec);
    this.currentTime = target;
    if (this.isPlaying) {
      void this.play(target, snapshot);
    } else {
      this.applyPlaybackTime(target, snapshot, false);
    }
  }

  private stopSourcesOnly(): void {
    for (const item of this.activeSources) {
      try {
        item.source.stop();
        item.source.disconnect();
        item.fadeGain.disconnect();
      } catch {
        // already stopped
      }
    }
    this.activeSources = [];
  }

  public getCurrentTime(): number {
    if (!this.isPlaying || !this.ctx) return this.currentTime;
    return this.playStartOffset + (this.ctx.currentTime - this.playStartCtxTime);
  }

  public getIsPlaying(): boolean {
    return this.isPlaying;
  }

  public getSampleRate(): number {
    return this.ctx?.sampleRate ?? 48000;
  }

  public getOutputChannelCount(): number {
    return this.ctx?.destination.maxChannelCount ?? 2;
  }

  public getMasterGainReductionDb(): number {
    return this.masterLimiter ? Number(this.masterLimiter.reduction.toFixed(1)) : 0;
  }

  public getChannelSpectrumDb(channelId: string): Float32Array {
    const nodes = this.channelNodes.get(channelId);
    const out = new Float32Array(512).fill(-96);
    if (!nodes) return out;
    nodes.preEqAnalyser.getFloatFrequencyData(out);
    return out;
  }

  public getMasterSpectrumDb(): Float32Array {
    const out = new Float32Array(512).fill(-96);
    if (!this.masterFftAnalyser) return out;
    this.masterFftAnalyser.getFloatFrequencyData(out);
    return out;
  }

  public getDynamicBandOffsets(): Record<string, number> {
    return Object.fromEntries(this.dynamicBandOffsets.entries());
  }

  /**
   * Returns mono Float32Array + sampleRate for Pitch/Time DNA analysis.
   */
  public getBufferMonoSamples(bufferId: string): { samples: Float32Array; sampleRate: number } | null {
    const buf = this.buffers.get(bufferId);
    if (!buf) return null;
    const ch0 = buf.getChannelData(0);
    if (buf.numberOfChannels === 1) {
      return { samples: new Float32Array(ch0), sampleRate: buf.sampleRate };
    }
    const ch1 = buf.getChannelData(1);
    const mono = new Float32Array(buf.length);
    for (let i = 0; i < buf.length; i++) {
      mono[i] = 0.5 * (ch0[i] + ch1[i]);
    }
    return { samples: mono, sampleRate: buf.sampleRate };
  }

  /**
   * Stores a resynthesized buffer from the Polyphonic Pitch & Time DNA editor and returns new peaks.
   */
  public storeEditedBufferFromMono(
    mono: Float32Array,
    sampleRate: number,
  ): { bufferId: string; peaks: number[]; duration: number } {
    const offline = new OfflineAudioContext(1, Math.max(1, mono.length), sampleRate);
    const buf = offline.createBuffer(1, mono.length, sampleRate);
    buf.getChannelData(0).set(mono);
    const bufferId = `dna-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    this.buffers.set(bufferId, buf);
    return {
      bufferId,
      peaks: extractWaveformPeaks(mono, 120),
      duration: Number((mono.length / sampleRate).toFixed(3)),
    };
  }

  /**
   * Decodes an external reference audio file and computes its 8-band spectral contour & LUFS.
   */
  public async analyzeReferenceAudioFile(file: File): Promise<{
    name: string;
    bandLevelsDb: number[];
    integratedLufs: number;
  }> {
    const ctx = await this.ensureContext();
    const arr = await file.arrayBuffer();
    const audioBuf = await ctx.decodeAudioData(arr.slice(0));
    const ch0 = audioBuf.getChannelData(0);
    const mono =
      audioBuf.numberOfChannels > 1
        ? (() => {
            const ch1 = audioBuf.getChannelData(1);
            const m = new Float32Array(audioBuf.length);
            for (let i = 0; i < audioBuf.length; i++) m[i] = 0.5 * (ch0[i] + ch1[i]);
            return m;
          })()
        : ch0;

    const { bandLevelsDb, integratedLufs } = analyzeBufferSpectralProfile(mono, audioBuf.sampleRate);
    return {
      name: file.name.replace(/\.[^.]+$/, ''),
      bandLevelsDb,
      integratedLufs,
    };
  }

  /**
   * Computes current project mix spectral contour (by summing active clip buffers) for Reference Matching.
   */
  public analyzeCurrentProjectSpectralProfile(snapshot: ProjectSnapshot): {
    bandLevelsDb: number[];
    integratedLufs: number;
  } {
    const sr = this.getSampleRate();
    const len = Math.min(sr * 4, sr * Math.max(2, getProjectDuration(snapshot.channels, 4)));
    const mix = new Float32Array(len);
    for (const ch of snapshot.channels) {
      if (ch.mute) continue;
      const amp = dbToGain(ch.volumeDb);
      for (const clip of ch.clips) {
        const buf = this.buffers.get(clip.bufferId);
        if (!buf) continue;
        const data = buf.getChannelData(0);
        const start = Math.floor(clip.startTime * sr);
        const take = Math.min(data.length, len - start);
        for (let i = 0; i < take; i++) {
          if (start + i >= 0 && start + i < len) mix[start + i] += data[i] * amp * 0.5;
        }
      }
    }
    return analyzeBufferSpectralProfile(mix, sr);
  }

  /**
   * Full offline WAV export with ALL 3D sound movements, automation, Doppler, EQ, Reverb & Mastering.
   */
  public async exportProjectAudio(
    snapshot: ProjectSnapshot,
    config: ExportConfig,
    onlyChannelId?: string,
    onProgress?: (pct: number) => void,
  ): Promise<RenderedExportResult> {
    return renderProjectOffline(snapshot, this.buffers, config, onlyChannelId, onProgress);
  }

  public async playLRTest(): Promise<void> {
    const ctx = await this.ensureContext();
    if (!this.masterInput) return;
    if (this.currentSnapshot) {
      this.syncSnapshot(this.currentSnapshot);
    }
    const now = ctx.currentTime;
    const useHRTF =
      !this.currentSnapshot ||
      (this.currentSnapshot.master.outputMode === 'binaural' &&
        !this.currentSnapshot.master.performanceMode);

    const triggerTone = (freq: number, side: 'left' | 'right', startOffset: number, dur: number) => {
      const osc = ctx.createOscillator();
      const env = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = freq;

      env.gain.setValueAtTime(0.0001, now + startOffset);
      env.gain.linearRampToValueAtTime(0.32, now + startOffset + 0.02);
      env.gain.setValueAtTime(0.32, now + startOffset + dur - 0.04);
      env.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + dur);

      osc.connect(env);

      if (useHRTF) {
        const panner = createSpatialPanner(ctx, 'HRTF');
        const xPos = side === 'left' ? -2.5 : 2.5;
        this.setPannerPosition(panner, xPos, 0, 0, now + startOffset, 0.001);
        const anchor = ctx.createStereoPanner();
        anchor.pan.value = side === 'left' ? -0.9 : 0.9;
        env.connect(panner);
        panner.connect(anchor);
        anchor.connect(this.masterInput!);
      } else {
        const panner = ctx.createStereoPanner();
        panner.pan.value = side === 'left' ? -1 : 1;
        env.connect(panner);
        panner.connect(this.masterInput!);
      }

      osc.start(now + startOffset);
      osc.stop(now + startOffset + dur + 0.02);
    };

    triggerTone(440, 'left', 0.02, 0.45);
    triggerTone(587.33, 'right', 0.56, 0.45);
  }

  public async importAudioFile(file: File, startTime = 0): Promise<AudioClip> {
    const ctx = await this.ensureContext();
    const arrayBuffer = await file.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer.slice(0));
    const bufferId = `buf-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.buffers.set(bufferId, audioBuffer);

    const peaks = extractWaveformPeaks(audioBuffer.getChannelData(0), 120);
    const cleanName = file.name.replace(/\.[^.]+$/, '');

    return {
      id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName || 'Audio importado',
      bufferId,
      startTime,
      trimStart: 0,
      trimEnd: Number(audioBuffer.duration.toFixed(3)),
      sourceDuration: Number(audioBuffer.duration.toFixed(3)),
      fadeIn: 0.02,
      fadeOut: 0.02,
      peaks,
      channels: audioBuffer.numberOfChannels > 1 ? 2 : 1,
    };
  }

  public async startMicRecording(): Promise<void> {
    if (this.isRecording) return;

    const isSecure = typeof window !== 'undefined' ? window.isSecureContext : true;
    const envCheck = checkMicrophoneEnvironment({
      isSecureContext: isSecure,
      hasMediaDevices: typeof navigator !== 'undefined' && Boolean(navigator.mediaDevices),
      hasGetUserMedia:
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices) &&
        typeof navigator.mediaDevices.getUserMedia === 'function',
      hasMediaRecorder: typeof MediaRecorder !== 'undefined',
      hostname: typeof window !== 'undefined' ? window.location.hostname : undefined,
    });

    if (!envCheck.ok) {
      throw new Error(envCheck.errorMessage);
    }

    // Unlock AudioContext during the user tap gesture so mobile iOS/Android can decode & play right after
    await this.ensureContext();

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia(buildMicConstraints(false));
    } catch (err) {
      if (isOverconstrainedError(err)) {
        try {
          stream = await navigator.mediaDevices.getUserMedia(buildMicConstraints(true));
        } catch (fallbackErr) {
          throw new Error(formatMicrophoneError(fallbackErr, isSecure));
        }
      } else {
        throw new Error(formatMicrophoneError(err, isSecure));
      }
    }

    this.mediaStream = stream;
    this.recordedChunks = [];

    try {
      const preferredMime = selectPreferredRecordingMimeType(
        typeof MediaRecorder.isTypeSupported === 'function'
          ? (mime) => MediaRecorder.isTypeSupported(mime)
          : undefined,
      );
      const recorder = preferredMime
        ? new MediaRecorder(stream, { mimeType: preferredMime })
        : new MediaRecorder(stream);

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) this.recordedChunks.push(ev.data);
      };
      recorder.start(250);
      this.mediaRecorder = recorder;
      this.isRecording = true;
    } catch (err) {
      stream.getTracks().forEach((t) => t.stop());
      this.mediaStream = null;
      this.mediaRecorder = null;
      this.isRecording = false;
      throw new Error(formatMicrophoneError(err, isSecure));
    }
  }

  public async stopMicRecording(startTime = 0): Promise<AudioClip | null> {
    if (!this.isRecording || !this.mediaRecorder) return null;

    const recorder = this.mediaRecorder;
    const fallbackMime =
      recorder.mimeType ||
      selectPreferredRecordingMimeType(
        typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function'
          ? (mime) => MediaRecorder.isTypeSupported(mime)
          : undefined,
      ) ||
      'audio/webm';

    const blob = await new Promise<Blob>((resolve, reject) => {
      recorder.onstop = () => {
        resolve(new Blob(this.recordedChunks, { type: recorder.mimeType || fallbackMime }));
      };
      recorder.onerror = (ev) => {
        reject(ev);
      };
      if (recorder.state !== 'inactive') {
        recorder.stop();
      } else {
        resolve(new Blob(this.recordedChunks, { type: recorder.mimeType || fallbackMime }));
      }
    });

    this.mediaStream?.getTracks().forEach((t) => t.stop());
    this.mediaStream = null;
    this.mediaRecorder = null;
    this.isRecording = false;

    if (blob.size === 0) return null;
    const ctx = await this.ensureContext();
    const arr = await blob.arrayBuffer();
    const audioBuffer = await ctx.decodeAudioData(arr.slice(0));
    const bufferId = `rec-${Date.now()}`;
    this.buffers.set(bufferId, audioBuffer);

    return {
      id: `clip-rec-${Date.now()}`,
      name: `Grabación ${new Date().toLocaleTimeString('es-ES', { minute: '2-digit', second: '2-digit' })}`,
      bufferId,
      startTime,
      trimStart: 0,
      trimEnd: Number(audioBuffer.duration.toFixed(3)),
      sourceDuration: Number(audioBuffer.duration.toFixed(3)),
      fadeIn: 0.02,
      fadeOut: 0.02,
      peaks: extractWaveformPeaks(audioBuffer.getChannelData(0), 120),
      channels: audioBuffer.numberOfChannels > 1 ? 2 : 1,
    };
  }

  private sampleAnalyser(analyser: AnalyserNode | null): { peak: number; rms: number } {
    if (!analyser) return { peak: 0, rms: 0 };
    analyser.getFloatTimeDomainData(this.scratchBuf);
    let peak = 0;
    let sumSq = 0;
    for (let i = 0; i < this.scratchBuf.length; i++) {
      const s = this.scratchBuf[i];
      const abs = s < 0 ? -s : s;
      if (abs > peak) peak = abs;
      sumSq += s * s;
    }
    return { peak, rms: Math.sqrt(sumSq / this.scratchBuf.length) };
  }

  public getChannelMeter(channelId: string): MeterReading {
    const nodes = this.channelNodes.get(channelId);
    if (!nodes) return ZERO_METER;
    const l = this.sampleAnalyser(nodes.analyserL);
    const r = this.sampleAnalyser(nodes.analyserR);
    return { peakL: l.peak, peakR: r.peak, rmsL: l.rms, rmsR: r.rms, lufs: -100 };
  }

  public getMasterMeter(): MeterReading {
    if (this.workletReady && this.masterMeterNode) {
      return this.masterMeter;
    }
    const l = this.sampleAnalyser(this.masterAnalyserL);
    const r = this.sampleAnalyser(this.masterAnalyserR);
    const meanP = (l.rms * l.rms + r.rms * r.rms) / 2;
    const lufs = meanP > 1e-10 ? -0.691 + 10 * Math.log10(meanP) : -100;
    return { peakL: l.peak, peakR: r.peak, rmsL: l.rms, rmsR: r.rms, lufs };
  }

  public dispose(): void {
    this.stop();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
    }
  }
}

export const audioEngine = new OrbitaAudioEngine();
