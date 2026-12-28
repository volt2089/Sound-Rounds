import test from 'node:test';
import assert from 'node:assert/strict';
import {
  canAddChannel,
  createChannel,
  createDefaultGroups,
  createHistory,
  getClipDuration,
  isChannelAudible,
  moveClip,
  pushHistory,
  redoHistory,
  setClipFades,
  splitClipAtTime,
  trimClipEnd,
  trimClipStart,
  undoHistory,
  validateAudioFile,
} from './channelLogic';
import { AudioClip, MAX_FILE_SIZE_BYTES } from '../types/orbita';

const sampleClip: AudioClip = {
  id: 'clip-1',
  name: 'Sintetizador',
  bufferId: 'buf-1',
  startTime: 2,
  trimStart: 0,
  trimEnd: 8,
  sourceDuration: 8,
  fadeIn: 0.5,
  fadeOut: 0.5,
  peaks: [0.2, 0.5, 0.8, 0.3],
  channels: 2,
};

test('supports unlimited channels beyond 16', () => {
  const list = Array.from({ length: 32 }, (_, i) => createChannel(i));
  assert.equal(list.length, 32);
  assert.equal(canAddChannel(list), true);
});

test('mute and solo logic respects channel and group buses', () => {
  const groups = createDefaultGroups();
  const ch1 = createChannel(0, { id: 'c1', group: 'A' });
  const ch2 = createChannel(1, { id: 'c2', group: 'B' });
  const all = [ch1, ch2];

  assert.equal(isChannelAudible(ch1, all, groups), true);

  // Mute channel 1
  ch1.mute = true;
  assert.equal(isChannelAudible(ch1, all, groups), false);
  assert.equal(isChannelAudible(ch2, all, groups), true);
  ch1.mute = false;

  // Solo channel 1 silences channel 2
  ch1.solo = true;
  assert.equal(isChannelAudible(ch1, all, groups), true);
  assert.equal(isChannelAudible(ch2, all, groups), false);
  ch1.solo = false;

  // Solo group B makes ch2 audible and ch1 silent
  groups.B.solo = true;
  assert.equal(isChannelAudible(ch1, all, groups), false);
  assert.equal(isChannelAudible(ch2, all, groups), true);
});

test('clip move, trim, fade clamp, and split work accurately', () => {
  const moved = moveClip(sampleClip, 3.12, 0.25);
  assert.equal(moved.startTime, 3);

  const trimmedStart = trimClipStart(sampleClip, 1.5);
  assert.equal(trimmedStart.startTime, 3.5);
  assert.equal(trimmedStart.trimStart, 1.5);
  assert.equal(getClipDuration(trimmedStart), 6.5);

  const trimmedEnd = trimClipEnd(sampleClip, -2);
  assert.equal(trimmedEnd.trimEnd, 6);
  assert.equal(getClipDuration(trimmedEnd), 6);

  const faded = setClipFades(trimmedEnd, 5, 5);
  assert.equal(faded.fadeIn + faded.fadeOut, 6);

  const split = splitClipAtTime(sampleClip, 5, 'clip-2');
  assert.ok(split);
  const [left, right] = split;
  assert.equal(left.startTime, 2);
  assert.equal(left.trimStart, 0);
  assert.equal(left.trimEnd, 3);
  assert.equal(right.startTime, 5);
  assert.equal(right.trimStart, 3);
  assert.equal(right.trimEnd, 8);

  // Splitting outside bounds returns null
  assert.equal(splitClipAtTime(sampleClip, 1), null);
  assert.equal(splitClipAtTime(sampleClip, 2.02), null);
});

test('file validation accepts WAV/MP3/FLAC/OGG/M4A and rejects invalid or oversized files', () => {
  assert.equal(validateAudioFile({ name: 'voz.wav', size: 1024, type: 'audio/wav' }).valid, true);
  assert.equal(validateAudioFile({ name: 'musica.flac', size: 2048 }).valid, true);
  assert.equal(validateAudioFile({ name: 'ambiente.m4a', size: 2048 }).valid, true);
  assert.equal(validateAudioFile({ name: 'documento.pdf', size: 1024, type: 'application/pdf' }).valid, false);
  assert.equal(validateAudioFile({ name: 'vacio.wav', size: 0 }).valid, false);
  assert.equal(validateAudioFile({ name: 'enorme.wav', size: MAX_FILE_SIZE_BYTES + 1 }).valid, false);
});

test('undo and redo history transitions preserve snapshots', () => {
  let h = createHistory(1);
  h = pushHistory(h, 2);
  h = pushHistory(h, 3);
  assert.equal(h.present, 3);

  h = undoHistory(h);
  assert.equal(h.present, 2);
  h = undoHistory(h);
  assert.equal(h.present, 1);
  h = redoHistory(h);
  assert.equal(h.present, 2);
});
