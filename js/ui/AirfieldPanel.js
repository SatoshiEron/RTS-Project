import { UNIT_TYPES } from "../entities/Unit.js";
import { CITY_LEVEL_NAMES } from "../data/buildings.js";
import { fmtCompact } from "./format.js";
import { makeResizable } from "./resizable.js";

// Specialized panel for standalone map airfields.
// Recruitment and upgrades continue using the existing GameState systems.
export default class AirfieldPanel {
  constructor(game) {
    this.game = game;
    this.currentAirfield = null;
    this.isProcessing = false;

    this.overlay = document.createElement("div");
    this.overlay.className = "city-panel-overlay";

    this.panel = document.createElement("div");
    this.panel.className = "city-panel airfield-panel";

    this.closeBtn = document.createElement("button");
    this.closeBtn.className = "close-btn";
    this.closeBtn.textContent = "✕";
    this.closeBtn.setAttribute("aria-label", "Закрыть панель аэродрома");

    this.content = document.createElement("div");
    this.content.id = "airfieldPanelContent";

    this.panel.append(this.closeBtn, this.content);
    document.body.append(this.overlay, this.panel);

    makeResizable(this.panel, {
      storageKey: "ui-size:airfield-panel",
      minW: 320,
      minH: 220,
    });

    this.closeBtn.addEventListener("click", () => this.hide());
    this.overlay.addEventListener("click", () => this.hide());
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") this.hide();
    });

    this.game.airfieldPanel = this;
    this.hide();
    console.log("🛩️ AirfieldPanel создан");
  }

  show(airfield) {
    if (!airfield || airfield.type !== "airfield") return;
    this.currentAirfield = airfield;
    this.render(airfield);
    this.overlay.classList.add("visible");
    this.panel.classList.add("visible");
  }

  hide() {
    this.overlay.classList.remove("visible");
    this.panel.classList.remove("visible");
    this.currentAirfield = null;
    this.missionAircraft = null;
    this.isProcessing = false;
  }

  isVisible() {
    return this.panel.classList.contains("visible");
  }

  showMissionSetup(aircraft) {
    if (!aircraft || !aircraft.isAir || aircraft.airTask?.type !== "parked") return;
    this.currentAirfield = null;
    this.missionAircraft = aircraft;
    this.overlay.classList.remove("visible");
    this.renderMissionSetup();
    this.panel.classList.add("visible");
  }

  renderMissionSetup() {
    const aircraft = this.missionAircraft;
    if (!aircraft) return;

    const min = this.game.BALANCE?.AIRCRAFT_MISSION_MIN_HOURS || 6;
    const max = this.game.BALANCE?.AIRCRAFT_MISSION_MAX_HOURS || 72;
    const step = this.game.BALANCE?.AIRCRAFT_MISSION_STEP_HOURS || 6;
    const hours = Math.max(min, Math.min(max,
      Number(this.game.pendingAircraftMissionDurationHours) || 24
    ));
    const fuel = Math.ceil(hours / 6);
    const gold = Math.ceil(hours / 12);
    const goods = Math.ceil(hours / 24);

    this.content.innerHTML = `
      <div class="city-panel-header">
        <h2>✈️ Назначение разведки</h2>
        <span class="city-owner player">Самолёт #${aircraft.id}</span>
      </div>
      <div class="city-panel-body">
        <div class="city-stat">
          <span class="label">Продолжительность облёта</span>
          <span class="value" id="airMissionDurationValue">${hours} ч</span>
        </div>
        <input id="airMissionDuration" type="range"
          min="${min}" max="${max}" step="${step}" value="${hours}"
          style="width:100%; margin:10px 0;">
        <div class="faction-slider-hint">От ${min} до ${max} часов. Перелёт до района и обратно рассчитывается отдельно.</div>
      </div>
      <div class="city-panel-section-title">Предварительная потребность</div>
      <div class="city-panel-body">
        <div class="city-stat"><span class="label">⛽ Топливо</span><span class="value" id="airMissionFuel">${fuel}</span></div>
        <div class="city-stat"><span class="label">💰 Золото</span><span class="value" id="airMissionGold">${gold}</span></div>
        <div class="city-stat"><span class="label">📦 Продукция</span><span class="value" id="airMissionGoods">${goods}</span></div>
      </div>
      <div class="faction-slider-hint" style="margin-top:8px;">
        Пока это расчётные значения: ресурсы не списываются и не требуются для запуска.
        Теперь выберите район разведки на карте. Esc или ПКМ отменяет назначение.
      </div>
    `;

    const slider = this.content.querySelector("#airMissionDuration");
    slider?.addEventListener("input", () => {
      const value = Number(slider.value);
      this.game.pendingAircraftMissionDurationHours = value;
      this.content.querySelector("#airMissionDurationValue").textContent = `${value} ч`;
      this.content.querySelector("#airMissionFuel").textContent = Math.ceil(value / 6);
      this.content.querySelector("#airMissionGold").textContent = Math.ceil(value / 12);
      this.content.querySelector("#airMissionGoods").textContent = Math.ceil(value / 24);
    });
  }

  getRenderSignature(airfield) {
    const capacity = this.game.getAirfieldCapacity?.(airfield) ?? 0;
    const aircraftSignature = this.game.units
      .filter(unit => unit && unit.isAir && unit.homeAirfieldId === airfield.id)
      .map(unit => `${unit.id}:${unit.airTask?.type || "parked"}:${Math.ceil(unit.hp || 0)}`)
      .join("|");
    return `${airfield.owner}:${airfield.level}:${Math.ceil(airfield.hp || 0)}:${capacity}:${aircraftSignature}`;
  }

  refresh() {
    if (!this.currentAirfield || !this.isVisible()) return;
    if (this.lastRenderSignature !== this.getRenderSignature(this.currentAirfield)) {
      this.render(this.currentAirfield);
    }
  }

  render(airfield) {
    this.lastRenderSignature = this.getRenderSignature(airfield);
    if (!airfield) return;

    const ownerName = airfield.owner === this.game.playerId
      ? "👤 Игрок"
      : airfield.owner === this.game.aiId
        ? "🤖 ИИ"
        : "🌿 Нейтрал";
    const ownerClass = airfield.owner === this.game.playerId
      ? "player"
      : airfield.owner === this.game.aiId
        ? "ai"
        : "neutral";

    const level = airfield.level || 1;
    const maxLevel = this.game.getMaxCityLevel?.() || 5;
    const hp = Math.floor(airfield.hp || 0);
    const maxHp = Math.floor(airfield.maxHp || 0);
    const aircraft = this.game.units.filter(unit =>
      unit && unit.isAir && unit.homeAirfieldId === airfield.id
    );
    const capacity = this.game.getAirfieldCapacity?.(airfield) ?? 0;
    const freeCapacity = Math.max(0, capacity - aircraft.length);

    const taskNames = {
      parked: "На аэродроме",
      outbound: "Вылет к району",
      orbit: "Разведка района",
      return: "Возвращается",
      stranded: "Без аэродрома",
    };

    const aircraftRows = aircraft.length
      ? aircraft.map(unit => {
          const task = unit.airTask?.type || "parked";
          const status = taskNames[task] || task;
          const hpText = `${Math.ceil(unit.hp || 0)}/${Math.ceil(unit.maxHp || 0)} HP`;
          return `
            <div class="city-stat">
              <span class="label">✈️ ${unit.typeName || UNIT_TYPES[unit.type]?.name || "Самолёт"} #${unit.id}</span>
              <span class="value">${status} · ${hpText}</span>
            </div>`;
        }).join("")
      : '<div class="faction-slider-hint">На аэродроме пока нет приписанных самолётов.</div>';

    const canControl = this.game.canControlOwner
      ? this.game.canControlOwner(airfield.owner)
      : airfield.owner === this.game.playerId;
    const availableTypes = this.game.getAvailableUnitTypes?.(airfield) || [];
    const stats = UNIT_TYPES.aircraft;
    const recruitCheck = this.game.canAffordAction
      ? this.game.canAffordAction(airfield, "recruit", "aircraft")
      : { ok: false };
    const resourceCheck = this.game.canAffordResources
      ? this.game.canAffordResources(airfield.owner, {
          ore: stats.oreCost || 0,
          goods: stats.goodsCost || 0,
          food: stats.foodCost || 0,
        })
      : { ok: true };

    const recruitAllowed = canControl &&
      availableTypes.includes("aircraft") &&
      freeCapacity > 0 &&
      recruitCheck.ok &&
      resourceCheck.ok;

    const manpower = this.game.getRecruitManpower?.("aircraft") || 0;
    const recruitCost = [
      `${stats.cost}💰`,
      manpower > 0 ? `${manpower}👥` : "",
      stats.oreCost ? `${stats.oreCost}🪨` : "",
      stats.goodsCost ? `${stats.goodsCost}📦` : "",
      stats.foodCost ? `${stats.foodCost}🌾` : "",
    ].filter(Boolean).join(" ");

    const upgradeCost = this.game.getUpgradeCost?.(airfield) || 0;
    const upgradeCheck = this.game.canAffordAction?.(airfield, "upgrade") || { ok: false };
    const canUpgradeLevel = this.game.canUpgradeCity?.(airfield) ?? level < maxLevel;
    const upgradeAllowed = canControl && canUpgradeLevel && upgradeCheck.ok;

    let recruitHint = "";
    if (!canControl) recruitHint = "Аэродром не находится под вашим контролем.";
    else if (!availableTypes.includes("aircraft")) recruitHint = "Этот объект не поддерживает найм авиации.";
    else if (freeCapacity <= 0) recruitHint = "Вместимость аэродрома заполнена. Улучшите аэродром или освободите место.";
    else if (!recruitCheck.ok) recruitHint = "Недостаточно золота или людских резервов.";
    else if (!resourceCheck.ok) recruitHint = "Недостаточно материальных ресурсов.";

    this.content.innerHTML = `
      <div class="city-panel-header">
        <h2>🛩️ ${airfield.name || `Аэродром #${airfield.id}`}</h2>
        <span class="city-owner ${ownerClass}">${ownerName}</span>
      </div>

      <div class="city-panel-body">
        <div class="city-stat">
          <span class="label">🏗️ Уровень аэродрома</span>
          <span class="value">${CITY_LEVEL_NAMES[level] || level} · ${level}/${maxLevel}</span>
        </div>
        <div class="city-stat">
          <span class="label">🛡️ Состояние</span>
          <span class="value">${hp}/${maxHp} HP</span>
        </div>
        <div class="city-stat">
          <span class="label">✈️ Приписано самолётов</span>
          <span class="value">${aircraft.length} / ${capacity} (свободно: ${freeCapacity})</span>
        </div>
        <div class="city-stat">
          <span class="label">📡 Радиус полёта разведчика</span>
          <span class="value">${((UNIT_TYPES.aircraft.flightRange || 0.25) * Math.max(1, level)).toFixed(2)} ед.</span>
        </div>
      </div>

      <div class="city-panel-section-title">✈️ Авиационная группа</div>
      <div>${aircraftRows}</div>
      <div class="faction-slider-hint" style="margin:4px 0 8px;">
        Для назначения разведывательной миссии выберите припаркованный самолёт непосредственно на карте.
      </div>

      <div class="city-panel-section-title">🛠️ Формирование авиации</div>
      <div class="city-panel-actions">
        <button class="action-btn" data-airfield-action="recruit" ${recruitAllowed ? "" : "disabled"}>
          ✈️ Нанять разведчик · ${recruitCost}
        </button>
      </div>
      ${recruitHint ? `<div class="faction-slider-hint" style="margin-top:5px;">${recruitHint}</div>` : ""}

      <div class="city-panel-section-title">⬆️ Развитие аэродрома</div>
      <div class="city-panel-actions">
        <button class="action-btn" data-airfield-action="upgrade" ${upgradeAllowed ? "" : "disabled"}>
          ${canUpgradeLevel ? `⬆️ Улучшить · ${fmtCompact(upgradeCost)}💰` : "Максимальный уровень"}
        </button>
      </div>
    `;

    this.content.querySelectorAll("[data-airfield-action]").forEach(button => {
      button.addEventListener("click", () => {
        this.handleAction(button.dataset.airfieldAction, airfield);
      });
    });
  }

  async handleAction(action, airfield) {
    if (this.isProcessing || !airfield) return;
    this.isProcessing = true;

    try {
      if (action === "recruit") {
        const result = this.game.tryRecruitUnit(airfield, "aircraft");
        if (!result.ok) {
          console.warn("🛩️ Найм самолёта отклонён:", result.reason);
          if (typeof window.terminalLog === "function") {
            window.terminalLog(`⚠️ Не удалось нанять разведчик: ${result.reason}`, "warning");
          }
        }
      } else if (action === "upgrade") {
        const result = this.game.tryUpgradeCity(airfield);
        if (!result.ok) {
          console.warn("🛩️ Улучшение аэродрома отклонено:", result.reason);
          if (typeof window.terminalLog === "function") {
            window.terminalLog(`⚠️ Не удалось улучшить аэродром: ${result.reason}`, "warning");
          }
        }
      }

      this.render(airfield);
    } finally {
      this.isProcessing = false;
    }
  }
}
