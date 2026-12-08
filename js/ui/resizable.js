// ============================================================
// РЕСАЙЗ ПАНЕЛЕЙ — перетаскивание краёв (E/S/SE) мышью.
// mode 'box'   — меняет width/height (панели, терминал);
// mode 'scale' — меняет font-size (мелкие HUD-чипы).
// Размер запоминается в localStorage (UI-настройка, не сейв игры).
// ============================================================

export function makeResizable(el, opts = {}) {
  if (!el) return;

  const {
    minW = 220,
    minH = 140,
    mode = "box",
    vProp = "height", // для терминала — "maxHeight"
    edges = ["e", "s", "se"],
    storageKey = null,
  } = opts;

  if (mode === "scale") el.classList.add("rs-scale");
  el.classList.add("rs-resizable");

  // --- восстановление сохранённого размера ---
  if (storageKey) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey));
      if (saved) applySize(saved);
    } catch (_) { /* битая запись — игнорируем */ }
  }

  function applySize(s) {
    if (mode === "scale") {
      if (s.fontSize) el.style.fontSize = s.fontSize + "px";
    } else {
      if (s.w) { el.style.width = s.w + "px"; el.style.maxWidth = "none"; }
      if (s.h) {
        el.style[vProp] = s.h + "px";
        if (vProp === "height") el.style.maxHeight = "none";
      }
    }
  }

  function save() {
    if (!storageKey) return;
    const rect = el.getBoundingClientRect();
    const s = mode === "scale"
      ? { fontSize: Math.round(parseFloat(getComputedStyle(el).fontSize) * 10) / 10 }
      : { w: Math.round(rect.width), h: Math.round(rect.height) };
    try { localStorage.setItem(storageKey, JSON.stringify(s)); } catch (_) {}
  }

  // --- ручки ---
  for (const edge of edges) {
    const h = document.createElement("div");
    h.className = `rs-handle rs-${edge}`;
    el.appendChild(h);
    h.addEventListener("mousedown", (e) => startDrag(e, edge));
  }

  function startDrag(e, edge) {
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX, startY = e.clientY;
    const rect = el.getBoundingClientRect();
    const startW = rect.width, startH = rect.height;
    const startFont = parseFloat(getComputedStyle(el).fontSize);
    el.classList.add("rs-dragging");

    const onMove = (ev) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (mode === "scale") {
        const k = Math.max(0.6, Math.min(2.2, 1 + (dx + dy) / 300));
        el.style.fontSize = (startFont * k).toFixed(1) + "px";
      } else {
        if (edge.includes("e")) {
          el.style.width = Math.max(minW, startW + dx) + "px";
          el.style.maxWidth = "none";
        }
        if (edge.includes("s")) {
          el.style[vProp] = Math.max(minH, startH + dy) + "px";
          if (vProp === "height") el.style.maxHeight = "none";
        }
      }
    };

    const onUp = () => {
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
      el.classList.remove("rs-dragging");
      save();
    };

    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }
}
