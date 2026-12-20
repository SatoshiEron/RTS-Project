// Тесты схемы инженерного меню. Запуск:
// node --experimental-default-type=module tools/tuning_test.mjs
import assert from 'node:assert/strict';
import FrontlineSystem, { FRONT_CFG_DEFAULTS } from '../js/systems/FrontlineSystem.js';
import CombatSystem, { CAPTURE_DEFAULTS } from '../js/systems/CombatSystem.js';
import { PARAMS, readParam, writeParam, snapshot, applySnapshot, resetAll } from '../js/ui/tuningSchema.js';

const makeTargets = () => {
  const game = { map: { provinces: [] }, units: [], cities: [] };
  const combat = new CombatSystem(game);
  return { front: new FrontlineSystem(game), combat };
};

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('дефолты лежат внутри диапазонов ползунков', () => {
  for (const p of PARAMS) {
    const def = p.target === 'front' ? FRONT_CFG_DEFAULTS[p.key] : CAPTURE_DEFAULTS[p.key];
    assert.notEqual(def, undefined, `нет дефолта для ${p.key}`);
    assert.ok(def >= p.min && def <= p.max, `${p.key}: ${def} вне [${p.min}, ${p.max}]`);
  }
});

test('значения по умолчанию совпадают с прежними (поведение не изменилось)', () => {
  assert.equal(FRONT_CFG_DEFAULTS.ownerBaseline, 0.55);
  assert.equal(FRONT_CFG_DEFAULTS.unitPressure, 0.82);
  assert.equal(FRONT_CFG_DEFAULTS.fightBoost, 1.15);
  assert.equal(FRONT_CFG_DEFAULTS.radiusFactor, 0.08);
  assert.equal(FRONT_CFG_DEFAULTS.radiusMin, 0.003);
  assert.equal(FRONT_CFG_DEFAULTS.radiusMax, 0.025);
});

test('writeParam ограничивает диапазон и отвергает нечисла', () => {
  const t = makeTargets();
  const p = PARAMS.find((x) => x.key === 'lerp');
  assert.equal(writeParam(t, p, 99), p.max);
  assert.equal(writeParam(t, p, -5), p.min);
  assert.equal(writeParam(t, p, 'abc'), null);
  assert.equal(t.front.cfg.lerp, p.min);
});

test('целочисленный параметр округляется', () => {
  const t = makeTargets();
  const p = PARAMS.find((x) => x.key === 'chaikinIterations');
  assert.equal(writeParam(t, p, 2.7), 3);
  assert.equal(t.front.cfg.chaikinIterations, 3);
});

test('захват: запись идёт в живой объект combat.capture', () => {
  const t = makeTargets();
  const p = PARAMS.find((x) => x.key === 'rate');
  writeParam(t, p, 0.1);
  assert.equal(t.combat.capture.rate, 0.1);
});

test('cityR сбрасывает кэш якорей городов (изменение видно сразу)', () => {
  const t = makeTargets();
  t.front._citySig = 'x';
  writeParam(t, PARAMS.find((x) => x.key === 'cityR'), 0.2);
  assert.equal(t.front._citySig, null);
});

test('radiusFactor сбрасывает кэш радиусов провинций', () => {
  const t = makeTargets();
  t.front._provinceCacheKey = 'x';
  writeParam(t, PARAMS.find((x) => x.key === 'radiusFactor'), 0.1);
  assert.equal(t.front._provinceCacheKey, null);
});

test('cutoffK пересобирает таблицу exp', () => {
  const t = makeTargets();
  const before = t.front._expTable[255];
  writeParam(t, PARAMS.find((x) => x.key === 'cutoffK'), 6);
  assert.notEqual(t.front._expTable[255], before);
  assert.ok(Math.abs(t.front._expTable[255] - Math.exp(-6)) < 1e-6);
});

test('snapshot → JSON → applySnapshot возвращает те же значения', () => {
  const a = makeTargets();
  writeParam(a, PARAMS.find((x) => x.key === 'unitPressure'), 1.4);
  writeParam(a, PARAMS.find((x) => x.key === 'rate'), 0.12);
  const json = JSON.stringify(snapshot(a));
  const b = makeTargets();
  const res = applySnapshot(b, JSON.parse(json));
  assert.deepEqual(res.ignored, []);
  assert.equal(b.front.cfg.unitPressure, 1.4);
  assert.equal(b.combat.capture.rate, 0.12);
  assert.deepEqual(snapshot(b), snapshot(a));
});

test('applySnapshot: неверные значения и не-объекты не ломают состояние', () => {
  const t = makeTargets();
  const res = applySnapshot(t, { front: { lerp: 'много', unitPressure: 1 } });
  assert.deepEqual(res.ignored, ['lerp']);
  assert.equal(t.front.cfg.unitPressure, 1);
  assert.equal(applySnapshot(t, null).applied, 0);
  assert.equal(applySnapshot(t, 42).applied, 0);
});

test('resetAll возвращает все параметры к дефолтам', () => {
  const t = makeTargets();
  for (const p of PARAMS) writeParam(t, p, (p.min + p.max) / 2);
  resetAll(t);
  for (const p of PARAMS) {
    const def = p.target === 'front' ? FRONT_CFG_DEFAULTS[p.key] : CAPTURE_DEFAULTS[p.key];
    assert.equal(readParam(t, p), def, p.key);
  }
});

test('ключи схемы не дублируются внутри одной стороны', () => {
  const seen = new Set();
  for (const p of PARAMS) {
    const id = p.target + ':' + p.key;
    assert.ok(!seen.has(id), 'дубль ' + id);
    seen.add(id);
  }
});

let failed = 0;
for (const { name, fn } of tests) {
  try { fn(); console.log('ok  -', name); }
  catch (e) { failed++; console.log('FAIL-', name, '\n     ', e.message); }
}
console.log(`\n${tests.length - failed}/${tests.length} проверок пройдено`);
process.exit(failed ? 1 : 0);
