export type GroupId = 'none' | 'A' | 'B' | 'C' | 'D';

export type ActiveGroupId = 'A' | 'B' | 'C' | 'D';

export type CameraViewMode = '3d' | 'top' | 'side' | 'rear' | 'bottom';

export type ZoomRangeMeters = 3 | 6 | 12 | 18 | 24 | 30;

export type ModuleTab = 'position' | 'reflections' | 'reverb' | 'master';

export type WorkspaceViewMode =
  | 'stage3d'
  | 'visualMixer'
  | 'spectralEq'
  | 'mastering'
  | 'pitchTime';

export type BottomViewMode = 'timeline' | 'mixer' | 'split';

export type MobilePanelTab = 'channels' | 'stage' | 'modules' | 'bottom';

export interface AudioClip {
  id: string;
  name: string;
  bufferId: string;
  startTime: number;
  trimStart: number;
  trimEnd: number;
  sourceDuration: number;
  fadeIn: number;
  fadeOut: number;
  peaks: number[];
  channels: 1 | 2;
}

export interface StereoPointOffset {
  azimuth: number;
  elevation: number;
}

export interface HeadRotation {
  /** Degrees: -180 to +180 (+Right, -Left) */
  yaw: number;
  /** Degrees: -90 to +90 (+Up, -Down) */
  pitch: number;
  /** Degrees: -90 to +90 (+Right tilt) */
  roll: number;
}

export interface ChannelPosition {
  mode: 'cartesian' | 'polar';
  /** +X = Right, +Y = Up, -Z = Front (meters) */
  x: number;
  y: number;
  z: number;
  /** Degrees: -180 to +180 (0 = Front, -90 = Left, +90 = Right) */
  azimuth: number;
  /** Degrees: -90 to +90 */
  elevation: number;
  /** Meters: 0.1 to 30 */
  distance: number;
  azimuthScale: number;
  distanceScale: number;
  directGainDb: number;
  occlusion: number;
  stereoWidth: number;
  stereoLinked: boolean;
  stereoLeftOffset: StereoPointOffset;
  stereoRightOffset: StereoPointOffset;
}

/* --- Module 4: Surgical, Dynamic & Spectral EQ (FabFilter Pro-Q style) --- */
export type EqFilterType = 'bell' | 'lowshelf' | 'highshelf' | 'lowcut' | 'highcut' | 'notch';

export type EqRoutingMode = 'stereo' | 'left' | 'right' | 'mid' | 'side';

export interface EqBand {
  id: string;
  enabled: boolean;
  type: EqFilterType;
  frequency: number; // 20..20000 Hz
  gainDb: number; // -24..+24 dB
  q: number; // 0.25..18
  routing: EqRoutingMode;
  dynamicEnabled: boolean;
  dynamicThresholdDb: number; // -60..0 dB
  dynamicRangeDb: number; // -18..+18 dB (negative = dynamic cut, positive = expand)
}

export interface ChannelEqState {
  enabled: boolean;
  bands: EqBand[]; // up to 24 bands
  spectralSmooth: boolean;
  spectralAmount: number; // 0..100
  collisionCompareChannelId: string | null;
}

/* --- Module 3: Inter-Track Communication (IPC) & Smart Unmasking (Neutron style) --- */
export interface UnmaskingConfig {
  enabled: boolean;
  priorityChannelId: string | null;
  targetChannelId: string | null;
  amount: number; // 0..100 %
  sensitivity: number; // 0..100 %
  rangeDb: number; // -12..0 dB max dynamic ducking
}

/* --- Module 5: Mastering Suite & Mix Rebalance (Ozone style) --- */
export type TonalTargetProfile = 'moderno' | 'calido' | 'abierto' | 'bajoProfundo';

export interface MasterRebalanceState {
  enabled: boolean;
  vocalsDb: number; // -12..+12 dB
  bassDb: number; // -12..+12 dB
  drumsDb: number; // -12..+12 dB
  otherDb: number; // -12..+12 dB
}

export interface MultibandImagerState {
  enabled: boolean;
  lowWidth: number; // 0..200 % (<200 Hz)
  midWidth: number; // 0..200 % (200..3500 Hz)
  highWidth: number; // 0..200 % (>3500 Hz)
}

export interface ReferenceMatchState {
  enabled: boolean;
  referenceName: string | null;
  targetLufs: number;
  /** 8-band spectral delta in dB (60, 140, 320, 750, 1800, 4000, 8500, 14000 Hz) */
  eqDeltaDb: number[];
  amount: number; // 0..100 %
}

export interface MasteringSuiteState {
  maximizerEnabled: boolean;
  maximizerThresholdDb: number; // -24..0 dB
  maximizerCeilingDb: number; // -3..0 dBTP
  maximizerReleaseMs: number; // 20..400 ms
  imager: MultibandImagerState;
  tonalProfile: TonalTargetProfile;
  tonalStabilizerAmount: number; // 0..100 %
  referenceMatch: ReferenceMatchState;
  rebalance: MasterRebalanceState;
}

/* --- Module 6: Polyphonic Pitch & Time Editor (Melodyne DNA style) --- */
export interface PolyNote {
  id: string;
  startTime: number;
  duration: number;
  originalMidi: number; // e.g. 60 = C4
  midi: number; // edited pitch (fractional semitones allowed)
  formantShift: number; // -12..+12 semitones
  vibratoScale: number; // 0..2 (1 = natural)
  transitionSmooth: number; // 0..1
  velocity: number; // 0..1
  voiceIndex: number; // 0..3 for polyphonic chord separation (DNA)
}

export interface AudioChannel {
  id: string;
  name: string;
  color: string;
  volumeDb: number;
  /** -1 (Full Left) to +1 (Full Right) */
  pan: number;
  mute: boolean;
  solo: boolean;
  group: GroupId;
  /** Send level in dB (-96 to +12) */
  sendA: number;
  sendB: number;
  isStereo: boolean;
  clips: AudioClip[];
  position: ChannelPosition;
  eq: ChannelEqState;
}

export interface GroupBus {
  id: ActiveGroupId;
  name: string;
  color: string;
  volumeDb: number;
  mute: boolean;
  solo: boolean;
}

export interface SendBus {
  id: 'sendA' | 'sendB';
  name: string;
  volumeDb: number;
  mute: boolean;
}

export type WallKey = 'left' | 'right' | 'front' | 'back' | 'ceiling' | 'floor';

export type WallDistances = Record<WallKey, number>;

export interface ReflectionsState {
  enabled: boolean;
  /** Wall distances in meters from listener (0 = no wall / open field, max 30 m) */
  walls: WallDistances;
  /** Reflections return gain in dB (-96 to +24) */
  gainDb: number;
  /** High-pass filter cutoff (20 Hz to 20000 Hz) */
  highPassHz: number;
  /** Low-pass filter cutoff (20 Hz to 20000 Hz) */
  lowPassHz: number;
}

export type ReverbCategory = 'Salas' | 'Postproducción' | 'Música';

export interface ReverbState {
  enabled: boolean;
  roomId: string;
  /** Virtual room size percentage (50 to 100 %) */
  sizePercent: number;
  /** Reverb return gain in dB (-96 to +24) */
  gainDb: number;
  /** High-pass filter cutoff (20 Hz to 20000 Hz) */
  highPassHz: number;
  /** Low-pass filter cutoff (20 Hz to 20000 Hz) */
  lowPassHz: number;
  favoriteRoomIds: string[];
}

export type SpatialOutputMode =
  | 'binaural'
  | 'stereo'
  | '5.1'
  | '7.1'
  | '7.1.4'
  | '9.1.6'
  | 'ambisonics';

export interface MasterState {
  gainDb: number;
  clarity: number;
  bassBoost: boolean;
  limiterEnabled: boolean;
  bypass: boolean;
  performanceMode: boolean;
  outputMode: SpatialOutputMode;
  lfeDb: number; // -24..+12 dB
  ambisonicsOrder: 1 | 2 | 3;
}

export interface MeterReading {
  peakL: number;
  peakR: number;
  rmsL: number;
  rmsR: number;
  lufs: number;
}

export type AutomationCurve = 'linear' | 'smooth' | 'step';

export type TrajectoryType = 'circle' | 'sideToSide' | 'approach' | 'spiral' | 'free';

export type ChannelAutomationParam =
  | 'azimuth'
  | 'elevation'
  | 'distance'
  | 'volumeDb'
  | 'directGainDb'
  | 'occlusion'
  | 'stereoWidth'
  | 'azimuthScale'
  | 'distanceScale';

export type GlobalAutomationParam =
  | 'headYaw'
  | 'headPitch'
  | 'headRoll'
  | 'reflectionsGainDb'
  | 'reverbGainDb'
  | 'masterGainDb';

export type AutomationParam = ChannelAutomationParam | GlobalAutomationParam;

export interface AutomationKeyframe {
  id: string;
  time: number;
  value: number;
  curve: AutomationCurve;
}

export interface AutomationLane {
  id: string;
  scope: 'channel' | 'global';
  channelId?: string;
  param: AutomationParam;
  enabled: boolean;
  keyframes: AutomationKeyframe[];
}

export interface TimelineMarker {
  id: string;
  time: number;
  label: string;
  color: string;
}

export interface ExportConfig {
  format:
    | 'binaural'
    | 'stereo'
    | '5.1'
    | '7.1'
    | '7.1.4'
    | '9.1.6'
    | 'ambisonics1'
    | 'ambisonics2'
    | 'ambisonics3';
  sampleRate: 44100 | 48000 | 96000;
  bitDepth: 16 | 24 | 32;
  scope: 'full' | 'loop' | 'stems';
  includeMovements: boolean;
  lfeDb: number;
}

export interface ProjectSnapshot {
  channels: AudioChannel[];
  groups: Record<ActiveGroupId, GroupBus>;
  sends: Record<'sendA' | 'sendB', SendBus>;
  reflections: ReflectionsState;
  reverb: ReverbState;
  master: MasterState;
  mastering: MasteringSuiteState;
  unmasking: UnmaskingConfig;
  headRotation: HeadRotation;
  automationLanes: AutomationLane[];
  markers: TimelineMarker[];
  dopplerEnabled: boolean;
  loopStart: number;
  loopEnd: number;
  loopEnabled: boolean;
}

export interface HistoryState<T> {
  past: T[];
  present: T;
  future: T[];
}

export const CHANNEL_PALETTE = [
  '#A78BFA', // VoltByte Violet
  '#FB7185', // VoltByte Crimson
  '#F8FAFC', // Pure Alabaster
  '#38BDF8', // Studio Ice
  '#34D399', // Acoustic Mint
  '#FBBF24', // Warm Brass
  '#C084FC', // Soft Orchid
  '#F472B6', // Rose Signal
  '#60A5FA', // Cobalt Air
  '#2DD4BF', // Teal Studio
  '#FB923C', // Copper
  '#A3E635', // Lime Trace
  '#818CF8', // Periwinkle
  '#E879F9', // Fuchsia Light
  '#94A3B8', // Slate Silver
  '#FCA5A5', // Coral Mist
] as const;

export const MAX_EQ_BANDS = 24;
export const MAX_FILE_SIZE_BYTES = 250 * 1024 * 1024; // 250 MB per audio file
export const SUPPORTED_AUDIO_EXTENSIONS = ['wav', 'mp3', 'flac', 'ogg', 'm4a'] as const;
