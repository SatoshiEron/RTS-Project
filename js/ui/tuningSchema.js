// ============================================================
// СХЕМА НАСТРАИВАЕМЫХ ПАРАМЕТРОВ (инженерное меню).
// Чистая логика, без DOM: чтение/запись/сохранение/сброс.
// targets = { front: game.frontline, combat: game.combat }
// ============================================================
import { FRONT_CFG_DEFAULTS } from '../systems/FrontlineSystem.js';
import { CAPTURE_DEFAULTS } from '../systems/CombatSystem.js';

export const PARAMS = [
  // --- Фронт: обновление и инерция ---
  { target: 'front', group: 'Фронт · обновление', key: 'recalcInterval', label: 'Частота пересчёта, с', min: 0.1, max: 2, step: 0.05 },
  { target: 'front', group: 'Фронт · обновление', key: 'lerp', label: 'Инерция (доля за пересчёт)', min: 0.05, max: 0.8, step: 0.01 },
  // --- Фронт: силы и города ---
  { target: 'front', group: 'Фронт · силы', key: 'unitPressure', label: 'Давление юнита', min: 0.1, max: 2, step: 0.02 },
  { target: 'front', group: 'Фронт · силы', key: 'fightBoost', label: 'Множитель давления в бою', min: 1, max: 2, step: 0.05 },
  { target: 'front', group: 'Фронт · силы', key: 'ownerBaseline', label: 'Базовый контроль владельца', min: 0, max: 1, step: 0.01 },
  { target: 'front', group: 'Фронт · силы', key: 'cityW', label: 'Вес города', min: 0, max: 5, step: 0.1 },
  { target: 'front', group: 'Фронт · силы', key: 'cityR', label: 'Радиус города', min: 0.06, max: 0.3, step: 0.005 },
  { target: 'front', group: 'Фронт · силы', key: 'cutoffK', label: 'Отсечка ядра (× радиус)', min: 2, max: 6, step: 0.1 },
  // --- Фронт: радиус юнита внутри провинции ---
  { target: 'front', group: 'Фронт · радиус юнита', key: 'radiusFactor', label: 'Доля размера провинции', min: 0.02, max: 0.2, step: 0.01 },
  { target: 'front', group: 'Фронт · радиус юнита', key: 'radiusMin', label: 'Минимум', min: 0.001, max: 0.02, step: 0.001 },
  { target: 'front', group: 'Фронт · радиус юнита', key: 'radiusMax', label: 'Максимум', min: 0.01, max: 0.06, step: 0.001 },
  // --- Фронт: контур ---
  { target: 'front', group: 'Фронт · контур', key: 'presenceThreshold', label: 'Порог присутствия', min: 0.05, max: 0.4, step: 0.01 },
  { target: 'front', group: 'Фронт · контур', key: 'contestFloor', label: 'Минимум слабейшей стороны', min: 0, max: 0.2, step: 0.005 },
  { target: 'front', group: 'Фронт · контур', key: 'chaikinIterations', label: 'Сглаживание Чайкина, проходов', min: 0, max: 4, step: 1, integer: true },
  { target: 'front', group: 'Фронт · контур', key: 'hotRadius', label: 'Радиус «горячего» участка', min: 0.01, max: 0.1, step: 0.005 },
  // --- Захват провинций ---
  { target: 'capture', group: 'Захват · пороги', key: 'minAttack', label: 'Минимальная атака', min: 5, max: 100, step: 1 },
  { target: 'capture', group: 'Захват · пороги', key: 'shareThreshold', label: 'Доля атаки для роста', min: 0.5, max: 0.9, step: 0.01 },
  { target: 'capture', group: 'Захват · пороги', key: 'baseGarrison', label: 'Базовый гарнизон владельца', min: 0, max: 40, step: 1 },
  { target: 'capture', group: 'Захват · скорость', key: 'rate', label: 'Рост прогресса в секунду', min: 0.01, max: 0.3, step: 0.005 },
  { target: 'capture', group: 'Захват · скорость', key: 'reverseRate', label: 'Обращение прогресса', min: 0.01, max: 0.5, step: 0.01 },
  { target: 'capture', group: 'Захват · скорость', key: 'holdSec', label: 'Удержание после ухода, с', min: 0, max: 30, step: 0.5 },
  { target: 'capture', group: 'Захват · скорость', key: 'decayRate', label: 'Затухание в секунду', min: 0, max: 0.2, step: 0.005 },
];

function bucketFor(targets, p) {
  return p.target === 'front' ? targets.front.cfg : targets.combat.capture;
}

export function readParam(targets, p) {
  return bucketFor(targets, p)[p.key];
}

// Возвращает применённое значение или null, если значение не число.
export function writeParam(targets, p, raw) {
  const v = Number(raw);
  if (!Number.isFinite(v)) return null;
  let clamped = Math.min(p.max, Math.max(p.min, v));
  if (p.integer) clamped = Math.round(clamped);
  if (p.target === 'front') targets.front.applyConfig(p.key, clamped);
  else targets.combat.capture[p.key] = clamped;
  return clamped;
}

export function groupedParams() {
  const map = new Map();
  for (const p of PARAMS) {
    if (!map.has(p.group)) map.set(p.group, []);
    map.get(p.group).push(p);
  }
  return map;
}

export function snapshot(targets) {
  const out = { version: 1, front: {}, capture: {} };
  for (const p of PARAMS) {
    (p.target === 'front' ? out.front : out.capture)[p.key] = readParam(targets, p);
  }
  return out;
}

// Применяет набор значений. Неизвестные и нечисловые поля пропускаются и перечисляются.
export function applySnapshot(targets, data) {
  if (!data || typeof data !== 'object') return { applied: 0, ignored: ['(не объект)'] };
  let applied = 0;
  const ignored = [];
  for (const p of PARAMS) {
    const bucket = (p.target === 'front' ? data.front : data.capture) || {};
    if (!(p.key in bucket)) continue;
    if (writeParam(targets, p, bucket[p.key]) === null) ignored.push(p.key);
    else applied++;
  }
  return { applied, ignored };
}

export function resetAll(targets) {
  for (const p of PARAMS) {
    const def = p.target === 'front' ? FRONT_CFG_DEFAULTS[p.key] : CAPTURE_DEFAULTS[p.key];
    writeParam(targets, p, def);
  }
}
