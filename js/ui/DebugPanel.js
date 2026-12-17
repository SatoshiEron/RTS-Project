// ============================================================
// ИНЖЕНЕРНОЕ МЕНЮ (W+F) — отладочная панель поверх игры.
// Тумблеры слоёв/анимаций и живые параметры рендера и фронта.
// Только для тестирования: ничего не сохраняет, на баланс не влияет.
// ============================================================

export default class DebugPanel {
  constructor(game, renderer) {
    this.game = game;
    this.renderer = renderer;
    this.isVisible = false;

    this._pressed = new Set();
    this._chordFired = false;

    this._build();
    this._bindKeys();
    this._bindMetrics();

    this.game.debugPanel = this;
  }

  // ============================================================
  // DOM
  // ============================================================
  _build() {
    this.panel = document.createElement("div");
    this.panel.className = "debug-panel";

    const header = document.createElement("div");
    header.className = "debug-panel-header";
    header.textContent = "🛠 Инженерное меню";
    const hint = document.createElement("span");
    hint.className = "debug-panel-hint";
    hint.textContent = "W+F";
    header.appendChild(hint);
    this.panel.appendChild(header);

    // --- Слои и анимации ---
    this.panel.appendChild(this._section("Слои и анимации"));
    const r = this.renderer;
    this.panel.appendChild(this._check("Территория фракций", () => r.showTerritory, (v) => (r.showTerritory = v)));
    this.panel.appendChild(this._check("Геометрические точки провинций", () => r.showGeometryPoints, (v) => (r.showGeometryPoints = v)));
    this.panel.appendChild(this._check("Точки дорог и ЖД", () => r.showRoadRailPoints, (v) => (r.showRoadRailPoints = v)));
    this.panel.appendChild(this._check("Военный фронт", () => r.showMilitaryFront, (v) => (r.showMilitaryFront = v)));
    this.panel.appendChild(this._check("Политическая граница", () => r.showPoliticalFront, (v) => (r.showPoliticalFront = v)));
    this.panel.appendChild(this._check("Огни на дорогах", () => r.roadAnim.enabled, (v) => (r.roadAnim.enabled = v)));
    this.panel.appendChild(this._check("Огни от уровня города", () => r.roadAnim.levelScale, (v) => (r.roadAnim.levelScale = v)));

    // --- Параметры ---
    this.panel.appendChild(this._section("Параметры"));
    const fl = () => this.game.frontline.cfg;
    this.panel.appendChild(this._slider("Толщина границ провинций", 0.5, 4, 0.1,
      () => r.provinceBorderWidth, (v) => (r.provinceBorderWidth = v)));
    this.panel.appendChild(this._slider("Плотность огней", 0, 2, 0.05,
      () => r.roadAnim.density, (v) => (r.roadAnim.density = v)));
    this.panel.appendChild(this._slider("Фронт: инерция", 0.05, 0.8, 0.01,
      () => fl().lerp, (v) => (fl().lerp = v)));
    this.panel.appendChild(this._slider("Фронт: порог присутствия", 0.05, 0.4, 0.01,
      () => fl().presenceThreshold, (v) => (fl().presenceThreshold = v)));
    this.panel.appendChild(this._slider("Фронт: радиус юнита", 0.03, 0.15, 0.005,
      () => fl().unitR, (v) => (fl().unitR = v)));
    this.panel.appendChild(this._slider("Фронт: радиус города", 0.06, 0.25, 0.005,
      () => fl().cityR, (v) => (fl().cityR = v)));

    // --- Действия и метрики ---
    this.panel.appendChild(this._section("Диагностика"));
    const rebuildBtn = document.createElement("button");
    rebuildBtn.className = "debug-panel-btn";
    rebuildBtn.textContent = "Пересобрать территорию";
    rebuildBtn.addEventListener("click", () => {
      this.renderer.markTerritoryDirty();
    });
    this.panel.appendChild(rebuildBtn);

    this.metricsEl = document.createElement("div");
    this.metricsEl.className = "debug-panel-metrics";
    this.panel.appendChild(this.metricsEl);

    document.body.appendChild(this.panel);
    this.hide();
  }

  _section(title) {
    const el = document.createElement("div");
    el.className = "debug-panel-section";
    el.textContent = title;
    return el;
  }

  _check(label, get, set) {
    const row = document.createElement("label");
    row.className = "debug-panel-row debug-panel-check";
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = !!get();
    box.addEventListener("change", () => set(box.checked));
    const span = document.createElement("span");
    span.textContent = label;
    row.appendChild(box);
    row.appendChild(span);
    return row;
  }

  _slider(label, min, max, step, get, set) {
    const row = document.createElement("div");
    row.className = "debug-panel-row debug-panel-slider";

    const caption = document.createElement("span");
    caption.className = "debug-panel-slider-label";
    caption.textContent = label;

    const value = document.createElement("span");
    value.className = "debug-panel-slider-value";

    const input = document.createElement("input");
    input.type = "range";
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = get();
    value.textContent = Number(get()).toFixed(2);

    input.addEventListener("input", () => {
      const v = parseFloat(input.value);
      set(v);
      value.textContent = v.toFixed(2);
    });

    const top = document.createElement("div");
    top.className = "debug-panel-slider-top";
    top.appendChild(caption);
    top.appendChild(value);

    row.appendChild(top);
    row.appendChild(input);
    return row;
  }

  // ============================================================
  // КОМБИНАЦИЯ W+F
  // ============================================================
  _bindKeys() {
    window.addEventListener("keydown", (e) => {
      const tag = e.target && e.target.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA") return;
      if (e.code !== "KeyW" && e.code !== "KeyF") return;

      this._pressed.add(e.code);
      if (this._pressed.has("KeyW") && this._pressed.has("KeyF") && !this._chordFired) {
        this._chordFired = true;
        this.toggle();
      }
    });

    window.addEventListener("keyup", (e) => {
      this._pressed.delete(e.code);
      if (e.code === "KeyW" || e.code === "KeyF") this._chordFired = false;
    });
  }

  // ============================================================
  // МЕТРИКИ (обновляются, пока панель видима)
  // ============================================================
  _bindMetrics() {
    this._metricsTimer = setInterval(() => {
      if (!this.isVisible) return;
      const fl = this.game.frontline;
      if (!fl) return;
      this.metricsEl.textContent =
        `Фронт: ${fl.lastMs.toFixed(1)} мс · источников ${fl.lastSources} · ` +
        `точек ${fl.lastPoints} · ${this.game.isAtWar(this.game.playerId, this.game.aiId) ? "⚔️ война" : "🕊️ мир"}`;
    }, 500);
  }

  toggle() {
    this.isVisible ? this.hide() : this.show();
  }

  show() {
    this.isVisible = true;
    this.panel.classList.add("visible");
  }

  hide() {
    this.isVisible = false;
    this.panel.classList.remove("visible");
  }
}
