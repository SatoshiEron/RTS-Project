// ============================================================
// ИНЖЕНЕРНОЕ МЕНЮ (W+F) — лаборатория визуальной настройки.
// Все параметры действуют сразу и сбрасываются при перезагрузке.
// ============================================================

export default class DebugPanel {
  constructor(game, renderer) {
    this.game = game;
    this.renderer = renderer;
    this.isVisible = false;
    this._pressed = new Set();
    this._chordFired = false;
    this._sliders = [];

    this._build();
    this._bindKeys();
    this._bindMetrics();
    this.game.debugPanel = this;
  }

  _build() {
    this.panel = document.createElement("div");
    this.panel.className = "debug-panel";

    const header = document.createElement("div");
    header.className = "debug-panel-header";
    header.textContent = "🛠 Инженерная лаборатория";
    const hint = document.createElement("span");
    hint.className = "debug-panel-hint";
    hint.textContent = "W+F";
    header.appendChild(hint);
    this.panel.appendChild(header);

    const r = this.renderer;
    const fl = () => this.game.frontline.cfg;
    const style = () => r.controlStyle;

    this.panel.appendChild(this._section("Тестовые читы"));
    this.panel.appendChild(this._check(
      "Управление обеими сторонами",
      () => this.game.cheats.controlBothSides,
      v => {
        this.game.cheats.controlBothSides = v;
        this.game.selectedUnit = null;
        this.game.selectedUnits = [];
        console.log(v ? "🧪 Управление обеими сторонами включено" : "🧪 Управление обеими сторонами выключено");
      }
    ));
    this.panel.appendChild(this._check(
      "Бесконечные ресурсы",
      () => this.game.cheats.infiniteResources,
      v => {
        this.game.cheats.infiniteResources = v;
        console.log(v ? "🧪 Бесконечные ресурсы включены" : "🧪 Бесконечные ресурсы выключены");
      }
    ));

    this.panel.appendChild(this._section("Слои"));
    this.panel.appendChild(this._check("Территория фракций", () => r.showTerritory, v => r.showTerritory = v));
    this.panel.appendChild(this._check("Геометрические точки провинций", () => r.showGeometryPoints, v => r.showGeometryPoints = v));
    this.panel.appendChild(this._check("Точки дорог и ЖД", () => r.showRoadRailPoints, v => r.showRoadRailPoints = v));
    this.panel.appendChild(this._check("Контроль территорий", () => r.showControl, v => r.showControl = v));
    this.panel.appendChild(this._check("Линия фронта", () => r.showMilitaryFront, v => r.showMilitaryFront = v));
    this.panel.appendChild(this._check("Политическая граница", () => r.showPoliticalFront, v => r.showPoliticalFront = v));
    this.panel.appendChild(this._check("Огни на дорогах", () => r.roadAnim.enabled, v => r.roadAnim.enabled = v));
    this.panel.appendChild(this._check("Огни с учётом уровня города", () => r.roadAnim.levelScale, v => r.roadAnim.levelScale = v));

    this.panel.appendChild(this._section("Контроль территорий · заливка"));
    this.panel.appendChild(this._slider("Порог появления", 0.01, 0.4, 0.01,
      () => style().minTotal, v => { style().minTotal = v; r._controlLayerStamp = -1; }));
    this.panel.appendChild(this._slider("Насыщение влияния", 0.2, 2, 0.05,
      () => style().strengthScale, v => { style().strengthScale = v; r._controlLayerStamp = -1; }));
    this.panel.appendChild(this._slider("Ширина смешения цветов", 0.03, 0.5, 0.01,
      () => style().boundaryWidth, v => { style().boundaryWidth = v; r._controlLayerStamp = -1; }));
    this.panel.appendChild(this._slider("Базовая прозрачность", 0, 0.8, 0.01,
      () => style().alphaBase, v => { style().alphaBase = v; r._controlLayerStamp = -1; }));
    this.panel.appendChild(this._slider("Добавка прозрачности", 0, 1, 0.01,
      () => style().alphaBoost, v => { style().alphaBoost = v; r._controlLayerStamp = -1; }));
    this.panel.appendChild(this._slider("Разрешение слоя", 128, 512, 32,
      () => r.controlLayer.width, v => {
        const size = Math.round(v / 32) * 32;
        r.controlLayer.width = size;
        r.controlLayer.height = size;
        r._controlLayerStamp = -1;
      }, 0));

    this.panel.appendChild(this._section("Поведение фронта"));
    this.panel.appendChild(this._slider("Инерция движения", 0.05, 0.8, 0.01, () => fl().lerp, v => fl().lerp = v));
    this.panel.appendChild(this._slider("Интервал пересчёта, сек", 0.1, 0.8, 0.05, () => fl().recalcInterval, v => fl().recalcInterval = v));
    this.panel.appendChild(this._slider("Порог присутствия", 0.05, 0.4, 0.01, () => fl().presenceThreshold, v => fl().presenceThreshold = v));
    this.panel.appendChild(this._slider("Минимум противника", 0.005, 0.15, 0.005, () => fl().contestFloor, v => fl().contestFloor = v));
    this.panel.appendChild(this._slider("Радиус влияния юнита", 0.02, 0.15, 0.005, () => fl().unitR, v => fl().unitR = v));
    this.panel.appendChild(this._slider("Радиус влияния города", 0.04, 0.25, 0.005, () => fl().cityR, v => fl().cityR = v));
    this.panel.appendChild(this._slider("Вес города-якоря", 0.25, 4, 0.05, () => fl().cityW, v => fl().cityW = v));
    this.panel.appendChild(this._slider("Длина хвоста влияния", 2, 6, 0.1, () => fl().cutoffK, v => fl().cutoffK = v));
    this.panel.appendChild(this._slider("Гистерезис диагоналей", 0, 0.08, 0.002, () => fl().saddleHysteresis, v => fl().saddleHysteresis = v));
    this.panel.appendChild(this._slider("Сглаживание контура", 0, 4, 1, () => fl().chaikinIterations, v => fl().chaikinIterations = Math.round(v), 0));
    this.panel.appendChild(this._slider("Радиус боевого участка", 0.01, 0.1, 0.005, () => fl().hotRadius, v => fl().hotRadius = v));

    this.panel.appendChild(this._section("Внешний вид фронта"));
    this.panel.appendChild(this._slider("Толщина линии", 0.5, 8, 0.25, () => r.militaryFrontWidth, v => r.militaryFrontWidth = v));
    this.panel.appendChild(this._slider("Свечение линии", 0, 24, 1, () => r.militaryFrontGlow, v => r.militaryFrontGlow = v, 0));
    this.panel.appendChild(this._slider("Толщина боевого участка", 1, 2.5, 0.05, () => r.hotFrontWidth, v => r.hotFrontWidth = v));
    this.panel.appendChild(this._slider("Свечение боевого участка", 0, 30, 1, () => r.hotFrontGlow, v => r.hotFrontGlow = v, 0));
    this.panel.appendChild(this._slider("Толщина границ провинций", 0.5, 4, 0.1, () => r.provinceBorderWidth, v => r.provinceBorderWidth = v));

    this.panel.appendChild(this._section("Прочее"));
    this.panel.appendChild(this._slider("Плотность огней на дорогах", 0, 2, 0.05,
      () => r.roadAnim.density, v => r.roadAnim.density = v));

    const actions = document.createElement("div");
    actions.className = "debug-panel-actions";
    const reset = document.createElement("button");
    reset.className = "debug-panel-btn";
    reset.textContent = "↺ Сбросить параметры";
    reset.addEventListener("click", () => this._resetParameters());
    actions.appendChild(reset);
    this.panel.appendChild(actions);

    this.panel.appendChild(this._section("Диагностика"));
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

  _slider(label, min, max, step, get, set, precision = null) {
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
    const initial = Number(get());
    input.value = initial;
    const digits = precision === null
      ? (String(step).includes(".") ? String(step).split(".")[1].length : 0)
      : precision;
    value.textContent = initial.toFixed(digits);
    const refresh = v => { value.textContent = Number(v).toFixed(digits); };
    input.addEventListener("input", () => {
      const v = parseFloat(input.value);
      set(v);
      refresh(v);
    });
    this._sliders.push({ input, get, set, defaultValue: initial, refresh });
    const top = document.createElement("div");
    top.className = "debug-panel-slider-top";
    top.appendChild(caption);
    top.appendChild(value);
    row.appendChild(top);
    row.appendChild(input);
    return row;
  }

  _resetParameters() {
    for (const item of this._sliders) {
      item.set(item.defaultValue);
      item.input.value = item.defaultValue;
      item.refresh(item.defaultValue);
    }
    this.renderer._controlLayerStamp = -1;
  }

  _bindKeys() {
    window.addEventListener("keydown", e => {
      const target = e.target;
      const tag = target && target.tagName;
      const isTextEntry = tag === "TEXTAREA" ||
        (tag === "INPUT" && ["text", "search", "password", "email", "number"].includes(target.type)) ||
        (target && target.isContentEditable);
      if (isTextEntry) return;
      if (e.code !== "KeyW" && e.code !== "KeyF") return;
      this._pressed.add(e.code);
      if (this._pressed.has("KeyW") && this._pressed.has("KeyF") && !this._chordFired) {
        this._chordFired = true;
        this.toggle();
      }
    });
    window.addEventListener("keyup", e => {
      this._pressed.delete(e.code);
      if (e.code === "KeyW" || e.code === "KeyF") this._chordFired = false;
    });
  }

  _bindMetrics() {
    this._metricsTimer = setInterval(() => {
      if (!this.isVisible) return;
      const fl = this.game.frontline;
      if (!fl) return;
      const contours = fl.contours || [];
      const points = contours.reduce((sum, line) => sum + line.length, 0);
      const war = this.game.isAtWar(this.game.playerId, this.game.aiId);
      const controlMs = this.renderer._controlLayerBuildMs || 0;
      this.metricsEl.textContent =
        "Фронт: " + fl.lastMs.toFixed(1) + " мс · источников " + fl.lastSources +
        " · линий " + contours.length + " · точек " + points +
        "\nСлой контроля: " + controlMs.toFixed(1) + " мс · растр " +
        this.renderer.controlLayer.width + "×" + this.renderer.controlLayer.height +
        "\nСостояние: " + (war ? "⚔️ война" : "🕊️ мир");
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
