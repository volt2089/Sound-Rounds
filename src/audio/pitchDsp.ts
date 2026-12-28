import { PolyNote } from '../types/orbita';
import { clamp } from './dspMath';

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'] as const;

export function midiToFreq(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

export function freqToMidi(freq: number): number {
  if (freq <= 0) return 60;
  return 69 + 12 * Math.log2(freq / 440);
}

export function midiToNoteName(midi: number): string {
  const rounded = Math.round(midi);
  const name = NOTE_NAMES[((rounded % 12) + 12) % 12];
  const octave = Math.floor(rounded / 12) - 1;
  return `${name}${octave}`;
}

/**
 * Polyphonic DNA Pitch & Time Analyzer:
 * Scans a mono audio signal using harmonic-comb Goertzel detection across MIDI notes 36 (C2) to 84 (C6),
 * detecting both monophonic melodies and simultaneous polyphonic chord notes (up to 4 voices per frame),
 * then groups consecutive frames into clean editable `PolyNote` blobs.
 */
export function analyzePolyphonicNotes(
  samples: Float32Array,
  sampleRate: number,
  dnaPolyphonic = true,
  maxDurationSec = 16,
): PolyNote[] {
  const maxSamples = Math.min(samples.length, Math.floor(sampleRate * maxDurationSec));
  if (maxSamples < 512) return [];

  const frameDur = 0.125; // 125 ms musical sixteenth-note resolution at 120 BPM
  const hopSize = Math.max(256, Math.floor(sampleRate * frameDur));
  const winSize = Math.min(2048, Math.max(512, Math.floor(sampleRate * 0.042)));
  const minMidi = 40; // E2 (~82 Hz)
  const maxMidi = 84; // C6 (~1046 Hz)
  const numFrames = Math.floor((maxSamples - winSize) / hopSize);
  if (numFrames <= 0) return [];

  // Precompute Hann window
  const hann = new Float32Array(winSize);
  for (let i = 0; i < winSize; i++) {
    hann[i] = 0.5 * (1 - Math.cos((2 * Math.PI * i) / (winSize - 1)));
  }

  // Precompute Goertzel coefficients for each MIDI semitone + 2nd harmonic verification
  const coeffs1 = new Float64Array(maxMidi - minMidi + 1);
  const coeffs2 = new Float64Array(maxMidi - minMidi + 1);
  for (let m = minMidi; m <= maxMidi; m++) {
    const f1 = midiToFreq(m);
    coeffs1[m - minMidi] = 2 * Math.cos((2 * Math.PI * f1) / sampleRate);
    coeffs2[m - minMidi] = 2 * Math.cos((2 * Math.PI * Math.min(f1 * 2, sampleRate * 0.45)) / sampleRate);
  }

  const goertzelEnergy = (start: number, coeff: number): number => {
    let s0 = 0;
    let s1 = 0;
    let s2 = 0;
    for (let i = 0; i < winSize; i++) {
      s0 = samples[start + i] * hann[i] + coeff * s1 - s2;
      s2 = s1;
      s1 = s0;
    }
    return Math.max(0, s1 * s1 + s2 * s2 - coeff * s1 * s2) / (winSize * winSize);
  };

  interface ActiveBlob {
    midi: number;
    startFrame: number;
    endFrame: number;
    maxEnergy: number;
    voiceIndex: number;
  }

  const completed: ActiveBlob[] = [];
  let active: ActiveBlob[] = [];

  for (let f = 0; f < numFrames; f++) {
    const start = f * hopSize;

    // Frame RMS gate
    let rmsSq = 0;
    for (let i = 0; i < winSize; i += 4) {
      const v = samples[start + i];
      rmsSq += v * v;
    }
    const rms = Math.sqrt(rmsSq / (winSize / 4));
    if (rms < 0.006) {
      completed.push(...active);
      active = [];
      continue;
    }

    const scores: { midi: number; score: number }[] = [];
    for (let m = minMidi; m <= maxMidi; m++) {
      const idx = m - minMidi;
      const e1 = goertzelEnergy(start, coeffs1[idx]);
      const e2 = goertzelEnergy(start, coeffs2[idx]);
      // Favor true fundamentals (fundamental + harmonic reinforcement)
      const score = Math.sqrt(e1) + 0.25 * Math.sqrt(e2);
      scores.push({ midi: m, score });
    }

    // Find local spectral peaks across semitones
    const peaks: { midi: number; score: number }[] = [];
    const maxScore = Math.max(...scores.map((s) => s.score));
    if (maxScore < 0.008) {
      completed.push(...active);
      active = [];
      continue;
    }

    for (let i = 1; i < scores.length - 1; i++) {
      const curr = scores[i];
      if (
        curr.score > scores[i - 1].score &&
        curr.score >= scores[i + 1].score &&
        curr.score > maxScore * (dnaPolyphonic ? 0.34 : 0.72)
      ) {
        peaks.push(curr);
      }
    }

    peaks.sort((a, b) => b.score - a.score);
    const maxVoices = dnaPolyphonic ? 4 : 1;
    const chosen: { midi: number; score: number }[] = [];
    for (const p of peaks) {
      // Suppress octave-up ghost harmonic duplicates if fundamental is much stronger
      const isGhostOctave = chosen.some(
        (c) => Math.abs(p.midi - (c.midi + 12)) <= 1 && c.score > p.score * 1.4,
      );
      if (isGhostOctave) continue;
      chosen.push(p);
      if (chosen.length >= maxVoices) break;
    }

    // Match chosen pitches with active note blobs
    const nextActive: ActiveBlob[] = [];
    const matchedChosen = new Set<number>();

    for (const blob of active) {
      const matchIdx = chosen.findIndex(
        (c, idx) => !matchedChosen.has(idx) && Math.abs(c.midi - blob.midi) <= 0.5,
      );
      if (matchIdx >= 0) {
        matchedChosen.add(matchIdx);
        blob.endFrame = f + 1;
        blob.maxEnergy = Math.max(blob.maxEnergy, chosen[matchIdx].score);
        nextActive.push(blob);
      } else {
        completed.push(blob);
      }
    }

    chosen.forEach((c, idx) => {
      if (!matchedChosen.has(idx)) {
        nextActive.push({
          midi: c.midi,
          startFrame: f,
          endFrame: f + 1,
          maxEnergy: c.score,
          voiceIndex: idx,
        });
      }
    });

    active = nextActive;
  }

  completed.push(...active);

  const globalMax = Math.max(0.05, ...completed.map((b) => b.maxEnergy));
  return completed
    .filter((b) => b.endFrame - b.startFrame >= 1)
    .map((b, i) => ({
      id: `note-${i}-${b.midi}-${b.startFrame}`,
      startTime: Number((b.startFrame * frameDur).toFixed(3)),
      duration: Number(Math.max(frameDur, (b.endFrame - b.startFrame) * frameDur).toFixed(3)),
      originalMidi: b.midi,
      midi: b.midi,
      formantShift: 0,
      vibratoScale: 1,
      transitionSmooth: 0.35,
      velocity: Number(clamp(b.maxEnergy / globalMax, 0.2, 1).toFixed(2)),
      voiceIndex: b.voiceIndex,
    }))
    .sort((a, b) => a.startTime - b.startTime || a.midi - b.midi);
}

/**
 * Quantizes note start times to a musical grid (e.g. 0.125s = 1/16, 0.25s = 1/8, 0.5s = 1/4 at 120 BPM).
 */
export function quantizeNotes(
  notes: PolyNote[],
  gridSec: number,
  strength = 1.0,
  selectedIds?: Set<string>,
): PolyNote[] {
  const safeGrid = Math.max(0.03125, gridSec);
  const k = clamp(strength, 0, 1);
  return notes.map((n) => {
    if (selectedIds && selectedIds.size > 0 && !selectedIds.has(n.id)) return n;
    const snapped = Math.round(n.startTime / safeGrid) * safeGrid;
    const nextStart = Math.max(0, n.startTime + (snapped - n.startTime) * k);
    return {
      ...n,
      startTime: Number(nextStart.toFixed(3)),
    };
  });
}

/**
 * Natural harmonic + formant-preserving resynthesis of edited PolyNote blobs into a clean Float32Array.
 * Supports individual DNA chord note retuning, formant shifting, vibrato control, and smooth transitions.
 */
export function renderEditedNotesToMono(
  notes: PolyNote[],
  durationSec: number,
  sampleRate: number,
): Float32Array {
  const totalSamples = Math.max(1, Math.floor(durationSec * sampleRate));
  const out = new Float32Array(totalSamples);
  if (notes.length === 0) return out;

  const sorted = [...notes].sort((a, b) => a.startTime - b.startTime);

  for (let nIdx = 0; nIdx < sorted.length; nIdx++) {
    const note = sorted[nIdx];
    const startSample = clamp(Math.floor(note.startTime * sampleRate), 0, totalSamples - 1);
    const durSamples = Math.max(64, Math.floor(note.duration * sampleRate));
    const endSample = Math.min(totalSamples, startSample + durSamples);

    const baseFreq = midiToFreq(note.midi);
    // Find previous note in same voice for smooth pitch transition
    const prevSameVoice = sorted
      .slice(0, nIdx)
      .reverse()
      .find((p) => p.voiceIndex === note.voiceIndex && Math.abs(p.startTime + p.duration - note.startTime) < 0.12);
    const startFreq = prevSameVoice ? midiToFreq(prevSameVoice.midi) : baseFreq;

    // Formant spectral tilt shift: shifts relative harmonic envelope centroid
    const formantRatio = Math.pow(2, clamp(note.formantShift, -12, 12) / 12);
    const formantCenterHz = clamp(950 * formantRatio, 240, 4600);
    const vibratoDepth = 0.0045 * clamp(note.vibratoScale, 0, 2);
    const glideTime = clamp(note.transitionSmooth, 0, 1) * 0.08;

    let phase = 0;
    const attackSec = Math.min(0.025, note.duration * 0.25);
    const releaseSec = Math.min(0.06, note.duration * 0.35);

    for (let s = startSample; s < endSample; s++) {
      const localT = (s - startSample) / sampleRate;
      const remainT = (endSample - s) / sampleRate;

      const envIn = attackSec > 0 ? Math.min(1, localT / attackSec) : 1;
      const envOut = releaseSec > 0 ? Math.min(1, remainT / releaseSec) : 1;
      const env = envIn * envOut * note.velocity * 0.24;

      const glideFrac = glideTime > 0.001 ? clamp(localT / glideTime, 0, 1) : 1;
      const smoothGlide = glideFrac * glideFrac * (3 - 2 * glideFrac);
      const vib = 1 + vibratoDepth * Math.sin(2 * Math.PI * 5.6 * localT);
      const instFreq = (startFreq + (baseFreq - startFreq) * smoothGlide) * vib;

      phase += (2 * Math.PI * instFreq) / sampleRate;

      // Rich natural timbre with 5 harmonics shaped by the formant resonance curve
      let sample = 0;
      for (let h = 1; h <= 5; h++) {
        const hFreq = instFreq * h;
        if (hFreq >= sampleRate * 0.45) break;
        const distOct = Math.log2(hFreq / formantCenterHz);
        const formantWeight = Math.exp(-0.5 * distOct * distOct * 0.85);
        const harmAmp = (1 / Math.pow(h, 0.9)) * (0.45 + 0.55 * formantWeight);
        sample += harmAmp * Math.sin(phase * h);
      }

      out[s] += sample * env;
    }
  }

  // Soft ceiling normalization so polyphonic chords never clip
  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  if (peak > 0.92) {
    const scale = 0.92 / peak;
    for (let i = 0; i < totalSamples; i++) out[i] *= scale;
  }

  return out;
}
