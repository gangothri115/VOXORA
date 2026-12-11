import test from 'node:test';
import assert from 'node:assert/strict';
import '../public/screens/call-stats.js';

const stats = globalThis.voxoraCallStats;

test('calculates bitrate from byte delta and elapsed seconds', () => {
  assert.equal(stats.calculateBitrate(125000, 1), 1000);
  assert.equal(stats.calculateBitrate(62500, 2), 250);
});

test('returns unavailable bitrate for invalid elapsed time', () => {
  assert.equal(stats.calculateBitrate(100, 0), null);
  assert.equal(stats.calculateBitrate(100, NaN), null);
});

test('calculates total sent plus received megabytes without double-counting', () => {
  assert.equal(stats.calculateUsageMb(1048576, 524288), 1.5);
  assert.equal(stats.calculateUsageMb(0, 0), 0);
});

test('uses counter deltas so repeated cumulative reports are not counted twice', () => {
  assert.equal(stats.calculateCounterDelta(150, 100), 50);
  assert.equal(stats.calculateCounterDelta(150, 150), 0);
  assert.equal(stats.calculateCounterDelta(25, 150), 25);
  assert.equal(stats.calculateCounterDelta(80, null), 80);
});
