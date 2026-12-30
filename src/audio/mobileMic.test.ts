import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildMicConstraints,
  checkMicrophoneEnvironment,
  formatMicrophoneError,
  isOverconstrainedError,
  selectPreferredRecordingMimeType,
} from './mobileMic';

test('checkMicrophoneEnvironment rejects insecure HTTP mobile LAN context with HTTPS guidance', () => {
  const result = checkMicrophoneEnvironment({
    isSecureContext: false,
    hasMediaDevices: false,
    hasGetUserMedia: false,
    hasMediaRecorder: true,
    hostname: '192.168.1.25',
  });
  assert.equal(result.ok, false);
  assert.match(result.errorMessage ?? '', /HTTPS/i);
  assert.match(result.errorMessage ?? '', /192\.168\.1\.25/);
});

test('checkMicrophoneEnvironment rejects missing getUserMedia and MediaRecorder cleanly', () => {
  const noGum = checkMicrophoneEnvironment({
    isSecureContext: true,
    hasMediaDevices: false,
    hasGetUserMedia: false,
    hasMediaRecorder: true,
  });
  assert.equal(noGum.ok, false);
  assert.match(noGum.errorMessage ?? '', /getUserMedia/i);

  const noRecorder = checkMicrophoneEnvironment({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetUserMedia: true,
    hasMediaRecorder: false,
  });
  assert.equal(noRecorder.ok, false);
  assert.match(noRecorder.errorMessage ?? '', /MediaRecorder/i);

  const valid = checkMicrophoneEnvironment({
    isSecureContext: true,
    hasMediaDevices: true,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
  });
  assert.equal(valid.ok, true);
});

test('selectPreferredRecordingMimeType negotiates opus on Android Chrome and mp4 on iOS Safari', () => {
  const androidMime = selectPreferredRecordingMimeType(
    (mime) => mime === 'audio/webm;codecs=opus' || mime === 'audio/webm',
  );
  assert.equal(androidMime, 'audio/webm;codecs=opus');

  const iosMime = selectPreferredRecordingMimeType(
    (mime) => mime === 'audio/mp4' || mime === 'audio/mp4;codecs=mp4a.40.2',
  );
  assert.equal(iosMime, 'audio/mp4;codecs=mp4a.40.2');

  const iosBasicMime = selectPreferredRecordingMimeType((mime) => mime === 'audio/mp4');
  assert.equal(iosBasicMime, 'audio/mp4');

  const fallbackMime = selectPreferredRecordingMimeType(() => false);
  assert.equal(fallbackMime, undefined);
});

test('formatMicrophoneError returns actionable Spanish messages for permission and hardware errors', () => {
  const denied = formatMicrophoneError({ name: 'NotAllowedError' }, true);
  assert.match(denied, /denegado/i);
  assert.match(denied, /Safari|Chrome/i);

  const missing = formatMicrophoneError({ name: 'NotFoundError' }, true);
  assert.match(missing, /No se detectó ningún micrófono/i);

  const busy = formatMicrophoneError({ name: 'NotReadableError' }, true);
  assert.match(busy, /otra aplicación/i);

  const insecure = formatMicrophoneError({ name: 'NotAllowedError' }, false);
  assert.match(insecure, /HTTPS/i);
});

test('buildMicConstraints and isOverconstrainedError support mobile fallback', () => {
  const strict = buildMicConstraints(false);
  assert.equal(typeof strict.audio, 'object');
  const relaxed = buildMicConstraints(true);
  assert.equal(relaxed.audio, true);
  assert.equal(isOverconstrainedError({ name: 'OverconstrainedError' }), true);
  assert.equal(isOverconstrainedError({ name: 'NotAllowedError' }), false);
});
