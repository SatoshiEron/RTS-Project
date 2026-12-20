import assert from "node:assert/strict";
import FrontlineSystem from "../js/systems/FrontlineSystem.js";

const game = { units: [] };
const frontline = new FrontlineSystem(game);
const N = frontline.N;
const intervalMs = frontline.cfg.recalcInterval * 1000;
const cellSize = 1 / (N - 1);

function setVerticalBoundary(boundary) {
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const d = x / (N - 1) - boundary;
      frontline.controlP[i] = 0.5 + d * 0.5;
      frontline.controlA[i] = 0.5 - d * 0.5;
    }
  }
}

function maxPointDisplacement(a, b) {
  assert.equal(a.length, b.length, "contour count changed during interpolation");
  let max = 0;
  for (let i = 0; i < a.length; i++) {
    assert.equal(a[i].length, b[i].length, "point count changed during interpolation");
    for (let j = 0; j < a[i].length; j++) {
      const dx = a[i][j].x - b[i][j].x;
      const dy = a[i][j].y - b[i][j].y;
      max = Math.max(max, Math.hypot(dx, dy));
    }
  }
  return max;
}

// Test 1: a moving synthetic front is rendered continuously between recalculations.
setVerticalBoundary(0.45);
frontline.contours = frontline._extractContours();
let maxStep = 0;
let samples = 0;
const sampleCount = 10;
const allowedStep = cellSize * 0.25;

for (let tick = 0; tick < 50; tick++) {
  const previous = frontline.contours;
  setVerticalBoundary(0.45 + (tick + 1) * 0.001);
  const next = frontline._extractContours();
  const transitionStart = tick * intervalMs;

  frontline._prevContours = previous;
  frontline._nextContours = next;
  frontline._contourFrom = transitionStart;
  frontline.contours = next;

  let last = frontline.getInterpolatedContours(transitionStart);
  for (let sample = 1; sample <= sampleCount; sample++) {
    const now = transitionStart + intervalMs * sample / sampleCount;
    const current = frontline.getInterpolatedContours(now);
    maxStep = Math.max(maxStep, maxPointDisplacement(last, current));
    last = current;
    samples++;
  }
}

assert.ok(
  maxStep <= allowedStep,
  `interpolated contour moved ${maxStep.toFixed(6)}, limit is ${allowedStep.toFixed(6)}`
);
console.log(
  `PASS interpolation: 50 ticks, ${samples} samples, max step ${maxStep.toFixed(6)} (limit ${allowedStep.toFixed(6)}; cell ${cellSize.toFixed(6)})`
);

// Test 2: both ambiguous Marching Squares cases retain their diagonal while
// the cell mean jitters inside the ±0.02 hysteresis band.
function setSaddleValues(caseId, mean) {
  const values = caseId === 5
    ? [0.4, -0.4, 0.4, -0.4 + 4 * mean]
    : [-0.4, 0.4, -0.4, 0.4 + 4 * mean];

  // Cell corners in row-major storage: a=0, b=1, c=3, d=2.
  const corners = [0, 1, 3, 2];
  for (let i = 0; i < 4; i++) {
    const d = values[i];
    const index = corners[i];
    frontline.controlP[index] = 0.5 + d * 0.5;
    frontline.controlA[index] = 0.5 - d * 0.5;
  }
}

function testSaddle(caseId) {
  frontline.N = 2;
  frontline.cfg.saddleHysteresis = 0.02;
  frontline._saddleChoices.fill(0);

  setSaddleValues(caseId, -0.01);
  frontline._extractContours();
  const initial = frontline._saddleChoices[0];
  assert.equal(initial, -1, `case ${caseId}: initial negative mean should select -1`);

  let changes = 0;
  let previous = initial;
  for (let tick = 0; tick < 50; tick++) {
    const mean = tick % 2 === 0 ? 0.01 : -0.01;
    setSaddleValues(caseId, mean);
    frontline._extractContours();
    const current = frontline._saddleChoices[0];
    if (current !== previous) changes++;
    previous = current;
  }
  assert.equal(changes, 0, `case ${caseId}: diagonal flipped inside hysteresis band`);

  // A value beyond the positive threshold must still be able to switch it.
  setSaddleValues(caseId, 0.03);
  frontline._extractContours();
  assert.equal(frontline._saddleChoices[0], 1, `case ${caseId}: strong positive mean did not switch diagonal`);
  changes++;

  // Returning to jitter inside the band must preserve the new choice.
  for (let tick = 0; tick < 10; tick++) {
    setSaddleValues(caseId, tick % 2 === 0 ? 0.01 : -0.01);
    frontline._extractContours();
    assert.equal(frontline._saddleChoices[0], 1, `case ${caseId}: diagonal flipped after threshold crossing`);
  }

  assert.ok(changes <= 1, `case ${caseId}: more than one change in the hysteresis test`);
  console.log(`PASS saddle case ${caseId}: 50 jitter ticks caused 0 flips; threshold crossing caused 1 deliberate switch`);
}

testSaddle(5);
testSaddle(10);
console.log("All frontline smoothness tests passed.");
