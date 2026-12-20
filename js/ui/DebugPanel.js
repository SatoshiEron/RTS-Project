import { groupedParams, readParam, writeParam, snapshot, applySnapshot, resetAll } from "./tuningSchema.js";

const STORAGE_KEY = "rts.tuning.v1";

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

    this._targets = { front: game.frontline, combat: game.combat };
    this._sliderRefs = [];
    this._loadSaved();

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
    this.panel.appendChild(this._check("Контроль территорий", () => r.showControl, (v) => (r.showControl = v)));
    this.panel.appendChild(this._check("Линия фронта", () => r.showMilitaryFront, (v) => (r.showMilitaryFront = v)));
    this.panel.appendChild(this._check("Политическая граница", () => r.showPoliticalFront, (v) => (r.showPoliticalFront = v)));
    this.panel.appendChild(this._check("Огни на дорогах", () => r.roadAnim.enabled, (v) => (r.roadAnim.enabled = v)));
    this.panel.appendChild(this._check("Огни от уровня города", () => r.roadAnim.levelScale, (v) => (r.roadAnim.levelScale = v)));

    // --- Параметры ---
    this.panel.appendChild(this._section("Параметры рендера"));
    this.panel.appendChild(this._slider("Толщина границ провинций", 0.5, 4, 0.1,
      () => r.provinceBorderWidth, (v) => (r.provinceBorderWidth = v)));
    this.panel.appendChild(this._slider("Толщина военного фронта", 1, 8, 0.25,
      () => r.militaryFrontWidth, (v) => (r.militaryFrontWidth = v)));
    this.panel.appendChild(this._slider("Плотность огней", 0, 2, 0.05,
      () => r.roadAnim.density, (v) => (r.roadAnim.density = v)));

    // Фронт и захват — из схемы (tuningSchema.js), значения живут в объектах систем.
    for (const [group, params] of groupedParams()) {
      this.panel.appendChild(this._section(group));
      for (const prm of params) {
        const row = this._slider(prm.label, prm.min, prm.max, prm.step,
          () => readParam(this._targets, prm),
          (v) => { writeParam(this._targets, prm, v); this._save(); });
        this._sliderRefs.push({ prm, row });
        this.panel.appendChild(row);
      }
    }

    // --- Настройки: файл, сброс, сохранение ---
    this.panel.appendChild(this._section("Настройки"));
    const bar = document.createElement("div");
    bar.className = "debug-panel-actions";
    bar.appendChild(this._button("📋 Копировать", () => this._copyJson()));
    bar.appendChild(this._button("⬇ Из поля", () => this._applyFromField()));
    bar.appendChild(this._button("↺ Сброс", () => this._reset()));
    this.panel.appendChild(bar);
    this.jsonEl = document.createElement("textarea");
    this.jsonEl.className = "debug-panel-json";
    this.jsonEl.placeholder = "JSON настроек: вставьте сюда и нажмите «Из поля»";
    this.panel.appendChild(this.jsonEl);
    this.noteEl = document.createElement("div");
    this.noteEl.className = "debug-panel-note";
    this.panel.appendChild(this.noteEl);

    // --- Действия и метрики ---
    this.panel.appendChild(this._section("Диагностика"));
    this.metricsEl = document.createElement("div");
    this.metricsEl.className = "debug-panel-metrics";
    this.panel.appendChild(this.metricsEl);

    document.body.appendChild(this.panel);
    this.hide();
  }

  _button(label, onClick) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = label;
    b.addEventListener("click", onClick);
    return b;
  }

  _note(text) {
    this.noteEl.textContent = text;
  }

  _copyJson() {
    const text = JSON.stringify(snapshot(this._targets), null, 2);
    this.jsonEl.value = text;
    if (navigator.clipboard) navigator.clipboard.writeText(text).catch(() => {});
    this._note("Скопировано в буфер и в поле");
  }

  _applyFromField() {
    let data;
    try {
      data = JSON.parse(this.jsonEl.value);
    } catch (e) {
      this._note("Ошибка JSON: " + e.message);
      return;
    }
    const res = applySnapshot(this._targets, data);
    this._refreshSliders();
    this._save();
    this._note(`Применено: ${res.applied}` +
      (res.ignored.length ? `, пропущено: ${res.ignored.join(", ")}` : ""));
  }

  _reset() {
    resetAll(this._targets);
    this._refreshSliders();
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* хранилище недоступно */ }
    this._note("Сброшено к значениям по умолчанию");
  }

  _refreshSliders() {
    for (const { prm, row } of this._sliderRefs) {
      const v = readParam(this._targets, prm);
      row.querySelector("input").value = v;
      row.querySelector(".debug-panel-slider-value").textContent =
        Number(v).toFixed(prm.integer ? 0 : (prm.step < 0.01 ? 3 : 2));
    }
  }

  _save() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(snapshot(this._targets)));
    } catch (e) { /* хранилище недоступно — настройки живут до перезагрузки */ }
  }

  _loadSaved() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) applySnapshot(this._targets, JSON.parse(raw));
    } catch (e) {
      console.warn("Инженерное меню: сохранённые настройки повреждены", e);
    }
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
    const dec = step < 0.01 ? 3 : 2;
    value.textContent = Number(get()).toFixed(dec);

    input.addEventListener("input", () => {
      const v = parseFloat(input.value);
      set(v);
      value.textContent = v.toFixed(dec);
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
      let active = 0, peak = 0;
      for (const prov of this.game.map.provinces || []) {
        const c = prov.captureProgress || 0;
        if (c > 0) { active++; if (c > peak) peak = c; }
      }
      this.metricsEl.textContent +=
        ` · захват: ${active} прov., макс. ${Math.round(peak * 100)}%`;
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
