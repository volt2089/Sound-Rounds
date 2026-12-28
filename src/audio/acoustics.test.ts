import test from 'node:test';
import assert from 'node:assert/strict';
import {
  REVERB_ROOMS,
  computeImageSources,
  filterReverbRooms,
  formatFreqHz,
  freqToSliderPos,
  generateReverbIRSamples,
  getReverbRoomById,
  sliderPosToFreq,
} from './acoustics';

test('catalog contains exact 46 on-device rooms across Salas (11), Postproducción (18), and Música (17)', () => {
  assert.equal(REVERB_ROOMS.length, 46);

  const salas = REVERB_ROOMS.filter((r) => r.category === 'Salas');
  const post = REVERB_ROOMS.filter((r) => r.category === 'Postproducción');
  const musica = REVERB_ROOMS.filter((r) => r.category === 'Música');

  assert.equal(salas.length, 11);
  assert.equal(post.length, 18);
  assert.equal(musica.length, 17);

  // Unique IDs and names
  const ids = new Set(REVERB_ROOMS.map((r) => r.id));
  const names = new Set(REVERB_ROOMS.map((r) => r.name));
  assert.equal(ids.size, 46);
  assert.equal(names.size, 46);

  // Verify key named rooms from spec exist
  for (const requiredName of [
    'Concierto 1',
    'Concierto 2',
    'Estudio de grabación grande',
    'Estudio de grabación pequeño',
    'Salón real',
    'Catedral',
    'Iglesia',
    'Capilla',
    'Oficina 1',
    'Baño',
    'Auto 1',
    'Callejón',
    'Placa vocal',
    'Placa de percusión',
    'Ambiente de percusión',
    'Sala de cuerdas',
    'Placa de cuerdas',
  ]) {
    assert.ok(names.has(requiredName), `Falta la sala "${requiredName}"`);
  }
});

test('reverb search supports accents/diacritics, categories, and favorites', () => {
  // Diacritic-insensitive search: "bano" -> "Baño", "salon" -> "Salón real"
  const banoMatches = filterReverbRooms('bano', 'Todas', []);
  assert.equal(banoMatches.length, 1);
  assert.equal(banoMatches[0].name, 'Baño');

  const salonMatches = filterReverbRooms('salon', 'Salas', []);
  assert.equal(salonMatches.length, 1);
  assert.equal(salonMatches[0].name, 'Salón real');

  const favMatches = filterReverbRooms('', 'Favoritos', ['catedral', 'placa-vocal']);
  assert.equal(favMatches.length, 2);
  assert.deepEqual(
    favMatches.map((r) => r.id).sort(),
    ['catedral', 'placa-vocal'],
  );
});

test('image-source method mirrors 6 walls accurately and omits walls set to 0 (sin pared)', () => {
  const source = { x: 1.0, y: 0.5, z: -2.0 };
  const allWalls = {
    left: 4.0,
    right: 3.0,
    front: 5.0,
    back: 6.0,
    ceiling: 3.0,
    floor: 2.0,
  };

  const taps = computeImageSources(source, allWalls);
  assert.equal(taps.length, 6);
  assert.ok(taps.every((t) => t.active));

  const byWall = Object.fromEntries(taps.map((t) => [t.wall, t]));

  // Left wall at x=-4 mirrors sx=+1 to ix=-9
  assert.equal(byWall.left.imagePos.x, -9);
  assert.ok(byWall.left.pan < -0.7, 'Left wall reflection should pan left');

  // Right wall at x=+3 mirrors sx=+1 to ix=+5
  assert.equal(byWall.right.imagePos.x, 5);
  assert.ok(byWall.right.pan > 0.7, 'Right wall reflection should pan right');

  // Front wall at z=-5 mirrors sz=-2 to iz=-8
  assert.equal(byWall.front.imagePos.z, -8);

  // Back wall at z=+6 mirrors sz=-2 to iz=+14
  assert.equal(byWall.back.imagePos.z, 14);

  // Ceiling at y=+3 mirrors sy=+0.5 to iy=+5.5
  assert.equal(byWall.ceiling.imagePos.y, 5.5);

  // Floor at y=-2 mirrors sy=+0.5 to iy=-4.5
  assert.equal(byWall.floor.imagePos.y, -4.5);

  // Physical delays and gains are positive and bounded
  for (const t of taps) {
    assert.ok(t.delaySec >= 0.001 && t.delaySec <= 0.35);
    assert.ok(t.gain > 0 && t.gain <= 0.85);
  }

  // Setting ceiling and back to 0 disables those boundaries cleanly (0 = sin pared)
  const partialTaps = computeImageSources(source, { ...allWalls, ceiling: 0, back: 0 });
  const activeCount = partialTaps.filter((t) => t.active).length;
  assert.equal(activeCount, 4);
  const ceilingTap = partialTaps.find((t) => t.wall === 'ceiling')!;
  assert.equal(ceilingTap.active, false);
  assert.equal(ceilingTap.gain, 0);
  assert.equal(ceilingTap.delaySec, 0);
});

test('procedural stereo IR generator is deterministic, size-scaled, decorrelated, and bounded', () => {
  const irA = generateReverbIRSamples('catedral', 100, 48000);
  const irB = generateReverbIRSamples('catedral', 100, 48000);
  const irHalf = generateReverbIRSamples('catedral', 50, 48000);
  const irCar = generateReverbIRSamples('auto-1', 100, 48000);

  // Deterministic across invocations
  assert.equal(irA.left.length, irB.left.length);
  for (let i = 0; i < 200; i++) {
    assert.equal(irA.left[i], irB.left[i]);
    assert.equal(irA.right[i], irB.right[i]);
  }

  // Size 50% produces shorter IR than 100%
  assert.ok(irHalf.durationSec < irA.durationSec);
  assert.ok(irHalf.effectiveRt60Sec < irA.effectiveRt60Sec);

  // Catedral has much longer RT60 than Auto 1
  assert.ok(irA.effectiveRt60Sec > irCar.effectiveRt60Sec * 10);

  // Bounded amplitudes, no NaNs, and true stereo decorrelation (L !== R)
  let maxAbs = 0;
  let diffSum = 0;
  for (let i = 0; i < irCar.left.length; i++) {
    const l = irCar.left[i];
    const r = irCar.right[i];
    assert.ok(Number.isFinite(l) && Number.isFinite(r));
    maxAbs = Math.max(maxAbs, Math.abs(l), Math.abs(r));
    diffSum += Math.abs(l - r);
  }
  assert.ok(maxAbs > 0.05 && maxAbs <= 0.95, `IR peak out of range: ${maxAbs}`);
  assert.ok(diffSum > 1, 'Stereo IR channels should be decorrelated');
});

test('logarithmic filter frequency conversion spans 20 Hz to 20 kHz smoothly', () => {
  assert.equal(sliderPosToFreq(0), 20);
  assert.equal(sliderPosToFreq(1), 20000);
  assert.ok(Math.abs(freqToSliderPos(20) - 0) < 1e-6);
  assert.ok(Math.abs(freqToSliderPos(20000) - 1) < 1e-6);
  assert.equal(formatFreqHz(80), '80 Hz');
  assert.equal(formatFreqHz(2500), '2.50 kHz');
  assert.equal(formatFreqHz(20000), '20.0 kHz');
  assert.equal(getReverbRoomById('non-existent').id, 'estudio-grabacion-grande');
});
