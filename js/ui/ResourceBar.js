import { BALANCE } from "../core/GameState.js";
import { getBuildingEffectsSum } from "../data/buildings.js";
import { fmtCompact } from "./format.js";
import { makeResizable } from "./resizable.js";

const RESOURCE_META = [
  { key: "gold", label: "Золото", stock: "playerGold", amountId: "goldAmount", changeId: "goldChange" },
  { key: "ore", label: "Руда", stock: "playerOre", amountId: "oreAmount", changeId: "oreChange" },
  { key: "goods", label: "Товары", stock: "playerGoods", amountId: "goodsAmount", changeId: "goodsChange" },
  { key: "food", label: "Продовольствие", stock: "playerFood", amountId: "foodAmount", changeId: "foodChange" },
  { key: "oil", label: "Нефть", stock: "playerOil", amountId: "oilAmount", changeId: "oilChange" },
  { key: "coal", label: "Уголь", stock: "playerCoal", amountId: "coalAmount", changeId: "coalChange" },
  { key: "timber", label: "Древесина", stock: "playerTimber", amountId: "timberAmount", changeId: "timberChange" },
  { key: "natural_gas", label: "Природный газ", stock: "playerNaturalGas", amountId: "naturalGasAmount", changeId: "naturalGasChange" },
  { key: "fish", label: "Рыба", stock: "playerFish", amountId: "fishAmount", changeId: "fishChange" },
];

const PERIODS = [
  { id: "day", label: "День", days: 1, suffix: "день" },
  { id: "week", label: "Неделя", days: 7, suffix: "нед." },
  { id: "month", label: "Месяц", days: BALANCE.DAYS_PER_MONTH, suffix: "мес." },
  { id: "year", label: "Год", days: BALANCE.DAYS_PER_YEAR, suffix: "год" },
];

const STORAGE_KEY = "ui-resource-hud";
const SIZE_KEY = "ui-size:resource-hud";

export default class ResourceBar {
  constructor(game) {
    this.game = game;
    this.element = document.getElementById("resourcesDisplay");
    this.periodIndex = 0;
    this._loadSettings();
    this._bindPeriodButton();
    this._bindCollapseButton();
    this._bindDragging();
    this._applyCollapsedState();
    this._applyPosition();
    makeResizable(this.element, {
      minW: 300,
      minH: 130,
      mode: "box",
      edges: ["e", "s", "se"],
      storageKey: SIZE_KEY,
    });
    this.refresh();
  }

  setGame(game) {
    this.game = game;
    this.refresh();
  }

  _loadSettings() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
      const index = PERIODS.findIndex((period) => period.id === saved.period);
      if (index >= 0) this.periodIndex = index;
      this.savedPosition = saved.position || null;
      this.isCollapsed = Boolean(saved.collapsed);
    } catch (_) {
      this.savedPosition = null;
      this.isCollapsed = false;
    }
  }

  _saveSettings() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        period: PERIODS[this.periodIndex].id,
        position: this.savedPosition,
        collapsed: this.isCollapsed,
      }));
    } catch (_) {}
  }

  _applyPosition() {
    if (!this.element || !this.savedPosition) return;
    if (Number.isFinite(this.savedPosition.left) && Number.isFinite(this.savedPosition.top)) {
      this.element.style.left = this.savedPosition.left + "px";
      this.element.style.top = this.savedPosition.top + "px";
      this.element.style.right = "auto";
      this._clampPosition();
    }
  }

  _clampPosition() {
    const rect = this.element.getBoundingClientRect();
    const left = Math.max(0, Math.min(rect.left, window.innerWidth - Math.min(rect.width, window.innerWidth)));
    const top = Math.max(0, Math.min(rect.top, window.innerHeight - Math.min(rect.height, window.innerHeight)));
    this.element.style.left = left + "px";
    this.element.style.top = top + "px";
    this.savedPosition = { left, top };
  }

  _bindPeriodButton() {
    this.periodButton = this.element.querySelector("#resourcePeriodButton");
    this.periodButton?.addEventListener("click", (event) => {
      event.stopPropagation();
      this.periodIndex = (this.periodIndex + 1) % PERIODS.length;
      this._saveSettings();
      this.refresh();
    });
  }

  _bindCollapseButton() {
    this.collapseButton = this.element.querySelector("#resourceCollapseButton");
    this.grid = this.element.querySelector(".resource-hud-grid");
    this.collapseButton?.addEventListener("click", (event) => {
      event.stopPropagation();
      this.isCollapsed = !this.isCollapsed;
      this._applyCollapsedState();
      this._saveSettings();
    });
  }

  _applyCollapsedState() {
    this.element.classList.toggle("is-collapsed", Boolean(this.isCollapsed));
    if (this.collapseButton) {
      this.collapseButton.textContent = this.isCollapsed ? "+" : "−";
      this.collapseButton.title = this.isCollapsed ? "Развернуть панель" : "Свернуть панель";
    }
  }

  _bindDragging() {
    this.dragHandle = this.element.querySelector("#resourceHudDragHandle");
    if (!this.dragHandle) return;

    this._onDragStart = (event) => {
      if (event.button !== 0 || event.target.closest("button")) return;
      event.preventDefault();
      const rect = this.element.getBoundingClientRect();
      const startX = event.clientX;
      const startY = event.clientY;
      const startLeft = rect.left;
      const startTop = rect.top;
      this.element.classList.add("resource-hud-dragging");

      const onMove = (moveEvent) => {
        const maxLeft = Math.max(0, window.innerWidth - this.element.offsetWidth);
        const maxTop = Math.max(0, window.innerHeight - this.element.offsetHeight);
        const left = Math.max(0, Math.min(maxLeft, startLeft + moveEvent.clientX - startX));
        const top = Math.max(0, Math.min(maxTop, startTop + moveEvent.clientY - startY));
        this.element.style.left = left + "px";
        this.element.style.top = top + "px";
        this.element.style.right = "auto";
      };

      const onMoveEnd = () => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onMoveEnd);
        this.element.classList.remove("resource-hud-dragging");
        this._clampPosition();
        this._saveSettings();
      };

      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onMoveEnd);
    };

    this.dragHandle.addEventListener("mousedown", this._onDragStart);
    this._onResize = () => {
      this._clampPosition();
      this._saveSettings();
    };
    window.addEventListener("resize", this._onResize);
  }

  _getWeeklyBalances() {
    const game = this.game;
    const pid = game.playerId;
    const weekly = Object.fromEntries(RESOURCE_META.map((resource) => [resource.key, 0]));
    const tickDays = BALANCE.ECONOMY_TICK_DAYS;

    for (const city of game.cities || []) {
      if (city.owner !== pid) continue;
      const production = game.getCityResourceProduction ? game.getCityResourceProduction(city) : {};
      weekly.gold += (game.getCityIncome ? game.getCityIncome(city) : 0) * tickDays;
      for (const key of ["gold", "ore", "goods", "food"]) {
        weekly[key] += (Number(production[key]) || 0) * tickDays;
      }
      weekly.goods += getBuildingEffectsSum(city, "goodsPerWeek") || 0;
    }

    for (const province of game.map?.provinces || []) {
      if (province.owner !== pid) continue;
      weekly.ore += getBuildingEffectsSum(province, "orePerWeek") || 0;
      weekly.food += getBuildingEffectsSum(province, "foodPerWeek") || 0;
      if (province.type !== "water" && province.vertices?.length >= 3) {
        weekly.gold += 5 * tickDays;
      }
    }

    if (!game.cheats?.infiniteResources) {
      const upkeep = (game.units || []).filter(
        (unit) => unit.owner === pid && unit.isAlive()
      ).length * tickDays;
      weekly.gold -= upkeep;
    }

    return weekly;
  }

  refresh() {
    if (!this.element || !this.game) return;
    const period = PERIODS[this.periodIndex];
    const weekly = this._getWeeklyBalances();
    if (this.periodButton) this.periodButton.textContent = period.label;

    for (const resource of RESOURCE_META) {
      const rawStock = this.game[resource.stock]
        ?? (resource.key === "natural_gas" ? this.game.playerNatural_gas : undefined)
        ?? 0;
      const stock = Number(rawStock) || 0;
      const balance = (weekly[resource.key] || 0) * period.days / BALANCE.ECONOMY_TICK_DAYS;
      const amountNode = this.element.querySelector("#" + resource.amountId);
      const changeNode = this.element.querySelector("#" + resource.changeId);
      if (amountNode) amountNode.textContent = fmtCompact(stock);
      if (changeNode) {
        const rounded = Math.round(balance * 10) / 10;
        changeNode.textContent = (rounded > 0 ? "+" : "") + rounded + " / " + period.suffix;
        changeNode.classList.toggle("positive", rounded > 0);
        changeNode.classList.toggle("negative", rounded < 0);
        changeNode.classList.toggle("neutral", rounded === 0);
        changeNode.title = resource.key === "gold"
          ? "Расчётный баланс с учётом доходов и содержания армии. Разовые расходы сразу отражаются в запасе."
          : "Расчётное регулярное производство. Разовые расходы сразу меняют запас, но не входят в прогноз.";
      }
    }
  }
}

