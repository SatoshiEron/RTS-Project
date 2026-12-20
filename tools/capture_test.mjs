// Тесты модели захвата провинций (CombatSystem.captureStep / updateProvinceCapture).
// Запуск: node --experimental-default-type=module tools/capture_test.mjs
import assert from 'node:assert/strict';
import CombatSystem, { captureStep, unitCombatValue } from '../js/systems/CombatSystem.js';

const cfg = new CombatSystem({}).capture;
const INF = 15;   // пехота: атака 10 + защита 5
const ARM = 37;   // бронетанковая: 22 + 15

// Шаг модели с постоянным состоянием боя; возвращает время до захвата (или null).
function timeToCapture({ A, D, progress = 0, faction = 2, seconds = 300, dt = 0.1 }) {
  let st = { progress, idle: 0, faction };
  for (let t = 0; t < seconds; t += dt) {
    st = captureStep(st, { A, D, attackerFaction: 2 }, cfg, dt);
    if (st.captured) return t + dt;
  }
  return null;
}

const tests = [];
const test = (name, fn) => tests.push({ name, fn });

test('одиночный пехотинец не захватывает провинцию владельца', () => {
  // A = 15, D = 12 (базовый гарнизон): доля 0.56 < 0.6 — перевеса нет
  assert.equal(timeToCapture({ A: INF, D: cfg.baseGarrison, seconds: 300 }), null);
});

test('два пехотинца захватывают постепенно (десятки секунд, не несколько)', () => {
  const t = timeToCapture({ A: 2 * INF, D: cfg.baseGarrison });
  assert.ok(t !== null, 'должен захватить');
  assert.ok(t > 20 && t < 90, `время ${t.toFixed(1)} с вне ожидаемого диапазона 20–90`);
});

test('четыре пехотинца захватывают быстрее двух', () => {
  const two = timeToCapture({ A: 2 * INF, D: cfg.baseGarrison });
  const four = timeToCapture({ A: 4 * INF, D: cfg.baseGarrison });
  assert.ok(four < two, `четыре (${four}) должны быть быстрее двух (${two})`);
  assert.ok(four > 15, `четыре захватывают слишком быстро: ${four}`);
});

test('защитники сильнее — прогресс обращается назад и не растёт', () => {
  let st = { progress: 0.5, idle: 0, faction: 2 };
  for (let t = 0; t < 10; t += 0.1) {
    st = captureStep(st, { A: 2 * INF, D: 60, attackerFaction: 2 }, cfg, 0.1);
    assert.equal(st.captured, false);
  }
  assert.equal(st.progress, 0);
});

test('перевеса нет (доля ниже порога, защитники слабее) — прогресс замирает', () => {
  let st = { progress: 0.3, idle: 0, faction: 2 };
  for (let t = 0; t < 30; t += 0.1) {
    st = captureStep(st, { A: 30, D: 25, attackerFaction: 2 }, cfg, 0.1);
  }
  assert.ok(Math.abs(st.progress - 0.3) < 1e-9, `прогресс: ${st.progress}`);
});

test('атакующие ушли — прогресс держится holdSec, затем затухает', () => {
  let st = { progress: 0.5, idle: 0, faction: 2 };
  const dt = 0.1;
  // до holdSec прогресс не меняется
  for (let t = 0; t < cfg.holdSec - 0.5; t += dt) {
    st = captureStep(st, { A: 0, D: cfg.baseGarrison, attackerFaction: null }, cfg, dt);
  }
  assert.ok(Math.abs(st.progress - 0.5) < 1e-9, `в период удержания: ${st.progress}`);
  // ещё 10 с: затухание идёт примерно с момента holdSec, т.е. около 9.5 с
  for (let t = 0; t < 10; t += dt) {
    st = captureStep(st, { A: 0, D: cfg.baseGarrison, attackerFaction: null }, cfg, dt);
  }
  const expected = 0.5 - cfg.decayRate * 9.5;
  assert.ok(Math.abs(st.progress - expected) < 0.02, `после затухания: ${st.progress}, ожидалось ~${expected.toFixed(3)}`);
});

test('смена претендента сбрасывает прогресс', () => {
  const st = captureStep(
    { progress: 0.5, idle: 0, faction: 2 },
    { A: 2 * INF, D: 0, attackerFaction: 3 },
    cfg,
    0.001
  );
  assert.ok(st.progress < 0.01, `прогресс должен сброситься: ${st.progress}`);
  assert.equal(st.faction, 3);
});

test('нейтральная провинция: одна бронетанковая захватывает за 10–25 с', () => {
  const t = timeToCapture({ A: ARM, D: 0 });
  assert.ok(t !== null && t > 10 && t < 25, `время ${t}`);
});

test('нейтральная провинция: один ополченец без поддержки не захватывает', () => {
  const militia = unitCombatValue({ attack: 6, defense: 3, hp: 80, maxHp: 80 });
  assert.equal(timeToCapture({ A: militia, D: 0, seconds: 300 }), null);
});

test('unitCombatValue: учитывает здоровье и личный состав, минимум 0.1 людей', () => {
  assert.equal(unitCombatValue({ attack: 10, defense: 5, hp: 100, maxHp: 100 }), 15);
  assert.equal(unitCombatValue({ attack: 10, defense: 5, hp: 50, maxHp: 100 }), 7.5);
  assert.equal(unitCombatValue({ attack: 10, defense: 5, hp: 100, maxHp: 100, men: 0, maxMen: 1000 }), 1.5);
  assert.equal(unitCombatValue({ attack: 10, defense: 5, hp: 100, maxHp: 100, men: 500, maxMen: 1000 }), 7.5);
});

// Интеграция: CombatSystem.update на заглушке игры (провинция + юниты).
function makeGame(provOwner, units) {
  const prov = {
    id: 1,
    type: 'land',
    owner: provOwner,
    vertices: [{ x: 0.4, y: 0.4 }, { x: 0.6, y: 0.4 }, { x: 0.6, y: 0.6 }, { x: 0.4, y: 0.6 }],
    properties: {},
  };
  return {
    map: { provinces: [prov] },
    units: units.map((u, i) => ({
      id: i + 1, owner: u.owner, x: u.x, y: u.y, hp: 100, maxHp: 100,
      attack: 10, defense: 5, state: 'idle', men: 0, maxMen: 0,
      isAlive() { return this.hp > 0; },
    })),
    cities: [],
    isAtWar: (a, b) => a !== b,
    prov,
  };
}

function runIntegration(game, seconds, dt = 0.1) {
  const combat = new CombatSystem(game);
  game.combat = combat;
  let t = 0;
  for (; t < seconds; t += dt) {
    combat.update(dt);
    if (game.prov.owner !== 1) return t + dt;
  }
  return null;
}

test('интеграция: один пехотинец в чужой провинции — владелец не меняется за 120 с', () => {
  const g = makeGame(1, [{ owner: 2, x: 0.5, y: 0.5 }]);
  assert.equal(runIntegration(g, 120), null);
  assert.equal(g.prov.owner, 1);
});

test('интеграция: два пехотинца меняют владельца постепенно', () => {
  const g = makeGame(1, [{ owner: 2, x: 0.5, y: 0.5 }, { owner: 2, x: 0.52, y: 0.5 }]);
  const t = runIntegration(g, 120);
  assert.ok(t !== null && t > 20, `время ${t}`);
  assert.equal(g.prov.owner, 2);
});

test('интеграция: захват помечает слой политической территории для перерисовки', () => {
  const g = makeGame(1, [{ owner: 2, x: 0.5, y: 0.5 }, { owner: 2, x: 0.52, y: 0.5 }]);
  let dirtyCalls = 0;
  g.renderer = { markTerritoryDirty() { dirtyCalls++; } };
  const t = runIntegration(g, 120);
  assert.ok(t !== null, 'провинция должна быть захвачена');
  assert.equal(g.prov.owner, 2);
  assert.equal(dirtyCalls, 1, `ожидался один запрос перерисовки, получено ${dirtyCalls}`);
});

test('интеграция: союзный юнит (не в войне) не захватывает', () => {
  const g = makeGame(1, [{ owner: 1, x: 0.5, y: 0.5 }, { owner: 3, x: 0.52, y: 0.5 }]);
  g.isAtWar = () => false;
  assert.equal(runIntegration(g, 120), null);
});

let failed = 0;
for (const { name, fn } of tests) {
  try {
    fn();
    console.log('ok  -', name);
  } catch (e) {
    failed++;
    console.log('FAIL-', name, '\n     ', e.message);
  }
}
console.log(`\n${tests.length - failed}/${tests.length} проверок пройдено`);
process.exit(failed ? 1 : 0);
