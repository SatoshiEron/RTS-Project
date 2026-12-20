// Параметры модели захвата провинций. Значения по умолчанию — для сброса
// в инженерном меню; рабочая копия живёт в this.capture каждого экземпляра.
export const CAPTURE_DEFAULTS = {
  minAttack: 30,        // минимальная боевая ценность атаки (≈ два пехотинца)
  baseGarrison: 12,     // базовая оборона владельца (≈ один пехотинец)
  shareThreshold: 0.6,  // доля атаки в бою, с которой прогресс растёт
  rate: 0.06,           // прогресс в секунду при полном перевесе
  reverseRate: 0.1,     // скорость обращения прогресса при перевесе защитников
  holdSec: 8,           // сколько прогресс держится после ухода атакующих
  decayRate: 0.03,      // затухание прогресса после holdSec
};

export default class CombatSystem {
  constructor(game) {
    this.game = game;

    this.unitAttackRadius = 0.03;
    this.cityAttackRadius = 0.04;
    this.provinceCaptureRadius = 0.05;

    // Старый параметр (один юнит на 0.2/с) больше не используется в захвате.
    this.captureSpeed = 0.2;

    // ЗАХВАТ ПРОВИНЦИЙ: модель соотношения сил (см. captureStep).
    this.capture = { ...CAPTURE_DEFAULTS };

    // ИЗМЕНЕНО: атака происходит раз в 0.6 сек.
    this.attackCooldown = 0.6;

    // ИЗМЕНЕНО: временные визуальные эффекты боя.
    this.combatEffects = [];

    // ИЗМЕНЕНО: длительность волны захвата провинции (сек.)
    this.provinceCaptureEffectLife = 0.7;
  }

  update(dt) {
    const units = this.game.units.filter((u) => u.isAlive());

    // ИЗМЕНЕНО: обновляем временные эффекты.
    this.updateCombatEffects(dt);

    // ============================================================
    // 1. БОИ ЮНИТ ↔ ЮНИТ
    // ============================================================

    for (let i = 0; i < units.length; i++) {
      for (let j = i + 1; j < units.length; j++) {
        const a = units[i];
        const b = units[j];

        // ИЗМЕНЕНО: защита от дубликатов юнитов в массиве
        if (a === b) continue;
        if (a.id === b.id) continue;

        if (a.owner === b.owner) continue;
        if (!a.isAlive() || !b.isAlive()) continue;

        // ИЗМЕНЕНО: не атаковать, если фракции в мире.
        if (!this.game.isAtWar(a.owner, b.owner)) continue;

        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // ИЗМЕНЕНО: радиус атаки из юнита (арта бьёт дальше).
        const aRadius = a.attackRadius || this.unitAttackRadius;
        const bRadius = b.attackRadius || this.unitAttackRadius;
        const maxRadius = Math.max(aRadius, bRadius);

        if (dist < maxRadius) {
          a.combatTargetId = b.id;
          b.combatTargetId = a.id;

          if (!a.movementCommandActive) {
            a.state = "fighting";
          }

          if (!b.movementCommandActive) {
            b.state = "fighting";
          }

          a.attackTimer = Math.max(0, (a.attackTimer || 0) - dt);
          b.attackTimer = Math.max(0, (b.attackTimer || 0) - dt);

          // ======================================================
          // АТАКА A — только если A достаёт до B
          // ======================================================

          if (a.attackTimer <= 0 && a.isAlive() && b.isAlive() && dist < aRadius) {
            const damage = Math.max(1, a.attack - b.defense);

            // ИЗМЕНЕНО: учёт численности и потерь (mobilization v2).
            this.game.lastCombatDay = this.game.gameDay;
            const prevMen = b.men || 0;
            b.takeDamage(damage);
            this.game.onCasualties(b, prevMen);
            a.attackTimer = this.attackCooldown;

            console.log(
              `⚔️ Юнит #${a.id} (${a.typeName || a.type}) нанёс ${damage} урона юниту #${b.id}`
            );

            this.addAttackEffect(a, b, damage);

            if (!b.isAlive()) {
              a.combatTargetId = null;

              if (!a.movementCommandActive) {
                a.state = "idle";
              }

              console.log(`💀 Юнит #${b.id} уничтожен юнитом #${a.id}`);
            }
          }

          // ======================================================
          // АТАКА B — только если B достаёт до A
          // ======================================================

          if (b.attackTimer <= 0 && a.isAlive() && b.isAlive() && dist < bRadius) {
            const damage = Math.max(1, b.attack - a.defense);

            // ИЗМЕНЕНО: учёт численности и потерь (mobilization v2).
            this.game.lastCombatDay = this.game.gameDay;
            const prevMen = a.men || 0;
            a.takeDamage(damage);
            this.game.onCasualties(a, prevMen);
            b.attackTimer = this.attackCooldown;

            console.log(
              `⚔️ Юнит #${b.id} (${b.typeName || b.type}) нанёс ${damage} урона юниту #${a.id}`
            );

            this.addAttackEffect(b, a, damage);

            if (!a.isAlive()) {
              b.combatTargetId = null;

              if (!b.movementCommandActive) {
                b.state = "idle";
              }

              console.log(`💀 Юнит #${a.id} уничтожен юнитом #${b.id}`);
            }
          }
        } else {
          if (a.combatTargetId === b.id) {
            a.combatTargetId = null;

            if (!a.movementCommandActive && a.state === "fighting") {
              a.state = "idle";
            }
          }

          if (b.combatTargetId === a.id) {
            b.combatTargetId = null;

            if (!b.movementCommandActive && b.state === "fighting") {
              b.state = "idle";
            }
          }
        }
      }
    }

    // ============================================================
    // 2. ОСАДЫ ГОРОДОВ
    // ============================================================

    for (const unit of units) {
      if (!unit.isAlive()) continue;

      // ИЗМЕНЕНО: перебираем ВСЕ города, фильтруем внутри цикла.
      for (const city of this.game.cities) {
        // Жёсткая защита: свой город не бьём никогда.
        if (city.owner === unit.owner) continue;

        // Юнит уже захватил этот город.
        if (unit.lastCityId === city.id) continue;
        // ИЗМЕНЕНО: нейтральные города (owner === 0) НЕ бьём.
        // Захват нейтралов идёт только через GameState.tryCaptureCity —
        // юнит входит в город и захватывает мгновенно, без осады.
        if (city.owner === 0) continue;

        // ИЗМЕНЕНО: нельзя атаковать город в мире.
        if (
          city.owner !== 0 &&
          !this.game.isAtWar(unit.owner, city.owner)
        ) {
          continue;
        }

        const dx = unit.x - city.x;
        const dy = unit.y - city.y;
        const dist = Math.sqrt(dx * dx + dy * dy);

        if (dist >= this.cityAttackRadius) continue;

        // Если игрок отдал приказ на движение — приказ приоритетнее.
        if (!unit.movementCommandActive) {
          unit.state = "fighting";
        }

        unit.cityAttackTimer = Math.max(
          0,
          (unit.cityAttackTimer || 0) - dt
        );

        if (unit.cityAttackTimer <= 0) {
          // Повторная проверка прямо перед уроном.
          if (city.owner === unit.owner) continue;
          // ИЗМЕНЕНО: ещё одна проверка нейтрала прямо перед уроном.
          if (city.owner === 0) continue;

          const damage = Math.max(1, unit.attack - (city.defense || 20));

          city.takeDamage(damage);
          unit.cityAttackTimer = this.attackCooldown;

          console.log(
            `🏰 Юнит #${unit.id} (${unit.typeName || unit.type}) нанёс ${damage} урона городу "${city.name}" (HP: ${Math.floor(
              city.hp
            )}/${city.maxHp})`
          );

          this.addCityAttackEffect(unit, city, damage);
        }

        if (city.isDestroyed()) {
          city.owner = unit.owner;
          city.hp = city.maxHp * 0.5;
          unit.lastCityId = city.id;

          // ИЗМЕНЕНО: смена владельца через осаду → пересборка территории.
          if (this.game.renderer && this.game.renderer.markTerritoryDirty) {
            this.game.renderer.markTerritoryDirty();
          }

          console.log(
            `🏙️ Город "${city.name}" захвачен юнитом #${unit.id}`
          );

          if (!unit.movementCommandActive) {
            unit.state = "idle";
          }
        }
      }
    }

    // ============================================================
    // 3. ЗАХВАТ ПРОВИНЦИЙ (соотношение сил)
    // ============================================================

    this.updateProvinceCapture(dt);

    // ============================================================
    // 4. УДАЛЕНИЕ МЁРТВЫХ ЮНИТОВ
    // ============================================================

    this.game.units = this.game.units.filter((u) => u.isAlive());
  }

  // ============================================================
  // ВИЗУАЛЬНЫЕ ЭФФЕКТЫ БОЯ
  // ============================================================

  addAttackEffect(attacker, target, damage) {
    this.combatEffects.push({
      type: "unitAttack",
      x1: attacker.x,
      y1: attacker.y,
      x2: target.x,
      y2: target.y,
      targetX: target.x,
      targetY: target.y,
      damage,
      life: 0.18,
      maxLife: 0.18,
    });
  }

  addCityAttackEffect(attacker, city, damage) {
    this.combatEffects.push({
      type: "cityAttack",
      x1: attacker.x,
      y1: attacker.y,
      x2: city.x,
      y2: city.y,
      targetX: city.x,
      targetY: city.y,
      damage,
      life: 0.2,
      maxLife: 0.2,
    });
  }

  addProvinceCaptureEffect(prov, centerX, centerY, ownerId) {
    let maxRadius = 0.05;

    if (prov.vertices && prov.vertices.length > 0) {
      for (const v of prov.vertices) {
        const d = Math.hypot(v.x - centerX, v.y - centerY);
        if (d > maxRadius) maxRadius = d;
      }
    }

    this.combatEffects.push({
      type: "provinceCapture",
      x: centerX,
      y: centerY,
      maxRadius,
      ownerId,
      life: this.provinceCaptureEffectLife,
      maxLife: this.provinceCaptureEffectLife,
    });
  }

  updateCombatEffects(dt) {
    if (!this.combatEffects.length) return;

    for (const effect of this.combatEffects) {
      effect.life -= dt;
    }

    this.combatEffects = this.combatEffects.filter(
      (effect) => effect.life > 0
    );
  }

  // ============================================================
  // ЗАХВАТ ПРОВИНЦИЙ
  // Политический владелец меняется только при устойчивом перевесе.
  // Визуальные поля FrontlineSystem (controlP/controlA) здесь не читаются.
  // ============================================================

  updateProvinceCapture(dt) {
    const g = this.game;
    const provinces = g.map.provinces || [];
    if (!provinces.length) return;

    const alive = g.units.filter((u) => u.isAlive());
    const cfg = this.capture;

    for (const prov of provinces) {
      if (prov.type === "water") continue;

      const verts = prov.vertices;
      if (!verts || verts.length < 3) continue;

      // Bounding box — быстрая отбраковка юнитов вне провинции.
      let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
      let cx = 0, cy = 0;
      for (const v of verts) {
        if (v.x < minX) minX = v.x;
        if (v.x > maxX) maxX = v.x;
        if (v.y < minY) minY = v.y;
        if (v.y > maxY) maxY = v.y;
        cx += v.x;
        cy += v.y;
      }
      cx /= verts.length;
      cy /= verts.length;

      // Боевая ценность каждой фракции, находящейся внутри провинции.
      const strength = new Map();
      for (const u of alive) {
        if (u.x < minX || u.x > maxX || u.y < minY || u.y > maxY) continue;
        if (!pointInPolygon(u.x, u.y, verts)) continue;
        strength.set(u.owner, (strength.get(u.owner) || 0) + unitCombatValue(u));
      }

      const owner = prov.owner || 0;

      // Защитник — владелец. Базовая оборона не даёт одному слабому
      // юниту перевесить владельца в пустой провинции.
      const D = owner !== 0
        ? (strength.get(owner) || 0) + cfg.baseGarrison
        : 0;

      // Претендент — фракция с наибольшей силой внутри, враждебная владельцу
      // (нейтральная провинция — враждебна любой фракции).
      let attacker = null;
      let A = 0;
      for (const [f, s] of strength) {
        if (f === owner) continue;
        if (owner !== 0 && !g.isAtWar(f, owner)) continue;
        if (s > A) {
          A = s;
          attacker = f;
        }
      }

      const next = captureStep(
        {
          progress: prov.captureProgress || 0,
          idle: prov.captureIdle || 0,
          faction: prov.captureFaction ?? null,
        },
        { A, D, attackerFaction: attacker },
        cfg,
        dt
      );

      prov.captureProgress = next.progress;
      prov.captureIdle = next.idle;
      prov.captureFaction = next.faction;

      if (next.captured) {
        prov.owner = attacker;

        // Смена политического владельца требует пересборки заливки территории.
        if (g.renderer && typeof g.renderer.markTerritoryDirty === "function") {
          g.renderer.markTerritoryDirty();
        }

        prov.captureProgress = 0;
        prov.captureIdle = 0;
        prov.captureFaction = null;

        console.log(`🗺️ Провинция #${prov.id} захвачена фракцией ${attacker}`);

        this.addProvinceCaptureEffect(prov, cx, cy, attacker);
      }
    }
  }
}


// Боевая ценность подразделения: (атака + защита) × доля здоровья × доля личного состава.
// Нижняя граница личного состава — 0.1, чтобы юнит с остатком людей не обнулялся.
export function unitCombatValue(u) {
  const hpRatio = u.maxHp > 0 ? Math.max(0, u.hp) / u.maxHp : 0;
  const menRatio = u.maxMen > 0
    ? Math.min(1, Math.max(0.1, u.men / u.maxMen))
    : 1;
  return ((u.attack || 0) + (u.defense || 0)) * hpRatio * menRatio;
}

// Один шаг прогресса захвата провинции. Чистая функция — тестируется отдельно.
//   st  = { progress, idle, faction }   — состояние провинции
//   env = { A, D, attackerFaction }     — силы атаки и обороны, претендент (или null)
// Правила:
//   • перевес атакующих (A ≥ minAttack и доля A/(A+D) > shareThreshold) — прогресс растёт
//     пропорционально величине перевеса;
//   • защитники сильнее (D > A) — прогресс обращается назад;
//   • перевеса нет, но атакующие есть — прогресс замирает;
//   • атакующих нет — прогресс держится holdSec, затем затухает.
export function captureStep(st, env, cfg, dt) {
  let progress = st.progress;
  let idle = st.idle;
  let faction = st.faction;

  // Новый претендент сбрасывает накопленный прогресс.
  if (env.attackerFaction !== null && env.attackerFaction !== faction) {
    progress = 0;
    faction = env.attackerFaction;
  }

  const A = env.A;
  const D = env.D;
  const hasAttackers = env.attackerFaction !== null && A > 0;

  if (hasAttackers) {
    idle = 0;
    const share = A / (A + D);
    if (A >= cfg.minAttack && share > cfg.shareThreshold) {
      const advantage = Math.min(1, (share - cfg.shareThreshold) / (1 - cfg.shareThreshold));
      progress += cfg.rate * advantage * dt;
    } else if (D > A) {
      progress -= cfg.reverseRate * (D / (A + D)) * dt;
    }
  } else {
    idle += dt;
    if (idle > cfg.holdSec) {
      progress -= cfg.decayRate * dt;
    }
  }

  if (progress < 0) progress = 0;

  const captured = progress >= 1;
  if (captured) progress = 0;

  return { progress, idle, faction, captured };
}

function pointInPolygon(x, y, vertices) {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i].x, yi = vertices[i].y;
    const xj = vertices[j].x, yj = vertices[j].y;
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
  }
  return inside;
}
