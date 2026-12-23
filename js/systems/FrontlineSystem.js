// ============================================================
// ВОЕННЫЙ ФРОНТ (дизайн: design-docs/Военное влияние и линия фронта — дизайн.md)
//
// Чисто визуальная система: считает поле военного влияния армий
// (юниты + якоря-города) на сетке 120×120 и извлекает контур D=0
// (Marching Squares → полилинии → Chaikin). Владельцев провинций,
// городов и территориальный контроль НЕ меняет.
//
// Анти-"призрачный" принцип: линия инерционна (временно́е сглаживание
// поля), вес юнита зависит от живого личного состава, а контур
// рисуется только там, где присутствуют ОБЕ стороны — одиночный
// юнит, проскочивший в тыл, фронт за собой не тащит.
//
// Мир ↔ война: в мирное время поле армий подменяется размытым полем
// провинций — фронт совпадает с госграницей; при войне плавно
// (warSmooth) переключается на поле армий.
// ============================================================

const CFG = {
  // Сетка поля — та же, что territoryFieldRes у Renderer (единая
  // грид-инфраструктура, поправка ревизора №1).
  gridRes: 120,

  // Радиусы влияния (в долях карты). Юнитный сверен с fogUnitRadius
  // (0.15): дублирования нет — это разные системы (обзор ≠ давление).
  unitR: 0.07,   // дизайн: 0.05–0.08
  cityR: 0.14,   // якорь ~2× юнитного (дизайн: 0.12–0.15)

  // Вес якоря-города: держит линию напряжения там, где нет войск.
  cityW: 2.0,

  // Черновые веса типов (дизайн; уточняются тестами фазы 3).
  baseW: {
    militia: 0.5,
    infantry: 1.0,
    motorized: 1.5,
    armored: 1.5,
    artillery: 1.2,
    marines: 1.0,
  },

  // Отсечка влияния на d = cutoffK·R (exp(-4) ≈ 0.018 — хвост отрезаем).
  // Меньше нельзя: у exp жирный хвост, и обрезка на 3.5R роняет суммарное
  // поле между армиями ниже presenceThreshold — линия напряжения рвётся.
  cutoffK: 4,

  // Порог присутствия: линия не рисуется в пустоте между далёкими армиями.
  presenceThreshold: 0.15,
  // Нижний порог СЛАБЕЙШЕЙ стороны: без противника рядом линии нет
  // (одиночка в тылу не перетягивает фронт).
  contestFloor: 0.03,

  // Инерция: field = lerp(old, new, lerp) за один пересчёт.
  // При recalcInterval 0.3с линия сходится к новому положению ~1.5–2с —
  // фронт "плывёт", а не прыгает за юнитом.
  lerp: 0.35,
  recalcInterval: 0.3, // сек, реального времени (3–4 пересчёта/сек)

  chaikinIterations: 2,

  // Гистерезис выбора диагонали в седловых ячейках Marching Squares.
  saddleHysteresis: 0.02,

  // Радиус вокруг fighting-юнита, где контур рисуется ярче/толще.
  hotRadius: 0.04,
};

export default class FrontlineSystem {
  constructor(game) {
    this.game = game;

    // Конфиг — экземплярный: инженерное меню (W+F) крутит параметры живьём.
    this.cfg = Object.assign({}, CFG, { baseW: Object.assign({}, CFG.baseW) });

    this.N = this.cfg.gridRes;
    const size = this.N * this.N;

    // Сырые поля текущего пересчёта и сглаженные (инерция) поля.
    this._rawP = new Float32Array(size);
    this._rawA = new Float32Array(size);
    this._sP = new Float32Array(size);
    this._sA = new Float32Array(size);
    // Отдельное поле фактического контроля: только влияние армий,
    // без городских якорей и мирных государственных границ.
    this.controlP = new Float32Array(size);
    this.controlA = new Float32Array(size);
    this._unitRawP = new Float32Array(size);
    this._unitRawA = new Float32Array(size);
    this._primed = false;

    // Кэш поля городов-якорей: города статичны, пересчёт только при
    // смене владельца (сигнатура владельцев), а не каждый тик.
    this._cityP = new Float32Array(size);
    this._cityA = new Float32Array(size);
    this._citySig = null;

    // Мирный фронт = госграница: размытые поля провинций по владельцам
    // и сглаженная доля «военности» (0 — мир/граница, 1 — война/армии).
    this._borderP = new Float32Array(size);
    this._borderA = new Float32Array(size);
    this._borderSig = null;
    this._warSmooth = null;
    this._blurTmp = new Float32Array(size);

    // Рабочие буферы контура.
    this._D = new Float32Array(size);
    this._active = new Uint8Array(size);
    // Предыдущий выбор диагонали для каждой ячейки Marching Squares:
    // -1 = отрицательное среднее, 1 = положительное, 0 = ещё не выбрано.
    this._saddleChoices = new Int8Array(size);

    // Буферы склейки контура: точка пересечения живёт на ребре сетки,
    // id ребра — целое (горизонтальное: j*N+i, вертикальное: N*N+j*N+i).
    // Степень вершины контура ≤ 2 (ребро делят ровно 2 ячейки), поэтому
    // смежность — два слота на вершину. Без строковых ключей и Map:
    // профилировка показала, что они дают основную стоимость extract.
    const edgeCap = 2 * size;
    this._px = new Float32Array(edgeCap);
    this._py = new Float32Array(edgeCap);
    this._hasP = new Uint8Array(edgeCap);
    this._adj1 = new Int32Array(edgeCap);
    this._adj2 = new Int32Array(edgeCap);

    // Таблица exp(-cutoffK·√f), f = d²/cutoff² ∈ [0,1] — одинакова для
    // всех источников, т.к. отсечка задана в долях R. Заменяет exp()
    // в горячем цикле (бюджет: ≤ 2 мс на 30 юнитов).
    this._expTable = new Float32Array(256);
    for (let i = 0; i < 256; i++) {
      this._expTable[i] = Math.exp(-this.cfg.cutoffK * Math.sqrt(i / 255));
    }

    // Результат для Renderer: массив полилиний [{x, y, hot}, ...] в world-координатах.
    this.contours = [];
    this._prevContours = [];
    this._nextContours = [];
    this._contourFrom = 0;

    // Метрики (фаза 1 дизайна — в консоль).
    this.lastMs = 0;
    this.lastSources = 0;
    this.lastPoints = 0;
    this._lastRecalc = -Infinity;
    this._slowLogged = false;
  }

  // Вызывается из GameState.update каждый кадр; внутри — throttle.
  update() {
    const now = performance.now();
    if (now - this._lastRecalc < this.cfg.recalcInterval * 1000) return;
    this._lastRecalc = now;
    this._recalc();
  }

  _recalc() {
    const t0 = performance.now();
    const g = this.game;
    const provinces = g.map.provinces || [];
    this._ensureProvinceMask(provinces);

    let sources = 0;

    // --- Якоря-города: кэш, пересчёт только при смене владельцев ---
    let sig = '';
    for (const c of g.cities) sig += c.owner + ',';
    if (sig !== this._citySig) {
      this._citySig = sig;
      this._cityP.fill(0);
      this._cityA.fill(0);
      for (const c of g.cities) {
        const isP = c.owner === g.playerId;
        const isA = c.owner === g.aiId;
        if (!isP && !isA) continue;
        this._addSource(isP ? this._cityP : this._cityA, c.x, c.y, this.cfg.cityW, this.cfg.cityR);
      }
    }
    this._rawP.set(this._cityP);
    this._rawA.set(this._cityA);
    // Базовый контроль задаётся политическим владельцем провинции.
    // Армии не создают контроль с нуля на всю площадь: они добавляют
    // локальное давление поверх этой основы.
    const ownerMask = g.computeOwnerMask(this.N);
    this._unitRawP.fill(0);
    this._unitRawA.fill(0);
    for (let i = 0; i < ownerMask.length; i++) {
      if (ownerMask[i] === 1) this._unitRawP[i] = 0.55;
      else if (ownerMask[i] === 2) this._unitRawA[i] = 0.55;
    }
    sources += g.cities.length;

    // --- Мир ↔ война: в мирное время фронт совпадает с госграницей ---
    // Доля «военности» сглаживается — при объявлении войны линия
    // отползает от границы к армиям постепенно, а не скачком.
    const warTarget = g.isAtWar(g.playerId, g.aiId) ? 1 : 0;
    if (this._warSmooth === null) this._warSmooth = warTarget;
    else this._warSmooth += (warTarget - this._warSmooth) * 0.12;

    // Поля провинций — кэш по сигнатуре владельцев (меняются при захвате).
    let bsig = '';
    for (const p of g.map.provinces || []) bsig += (p.owner || 0) + ',';
    if (bsig !== this._borderSig) {
      this._borderSig = bsig;
      this._rebuildBorderFields();
    }

    // --- Источники: живые юниты обеих фракций ---
    for (const u of g.units) {
      if (u.isAir || !u.isAlive()) continue;
      const isP = u.owner === g.playerId;
      const isA = u.owner === g.aiId;
      if (!isP && !isA) continue;

      // Вес = f(живой личный состав): отбитая бригада давит слабее.
      // maxMen === 0 — страховка на случай юнита вне spawnUnit.
      const strength = u.maxMen > 0 ? Math.max(0.15, u.men / u.maxMen) : 1;
      const W = (this.cfg.baseW[u.type] ?? 1.0) * strength;

      // Контроль строго локален: армия влияет только на провинцию,
      // в которой физически находится. Радиус масштабируется от размера провинции.
      const province = g.getProvinceAt(u.x, u.y);
      if (!province) continue;
      const provinceIndex = provinces.indexOf(province);
      if (provinceIndex < 0) continue;
      // Локальное давление ограничено собственной провинцией.
      // Радиус зависит от её размера, а сила — от типа и живой численности.
      // Один юнит способен создать небольшой выступ, но не перекрасить
      // всю провинцию: для этого потребуется накопленное давление нескольких частей.
      const radius = this._provinceRadii[provinceIndex] || this.cfg.unitR;
      const pressure = 0.82 * W * (u.state === 'fighting' ? 1.15 : 1);
      this._addSource(
        isP ? this._unitRawP : this._unitRawA,
        u.x, u.y, pressure, radius, provinceIndex
      );
      sources++;
    }

    // --- Инерция: сглаживание поля во времени ---
    if (!this._primed) {
      this._sP.set(this._rawP);
      this._sA.set(this._rawA);
      this.controlP.set(this._unitRawP);
      this.controlA.set(this._unitRawA);
      this._primed = true;
    } else {
      const L = this.cfg.lerp;
      const sP = this._sP, sA = this._sA, rP = this._rawP, rA = this._rawA;
      const cp = this.controlP, ca = this.controlA;
      const urp = this._unitRawP, ura = this._unitRawA;
      for (let i = 0; i < sP.length; i++) {
        sP[i] += (rP[i] - sP[i]) * L;
        sA[i] += (rA[i] - sA[i]) * L;
        cp[i] += (urp[i] - cp[i]) * L;
        ca[i] += (ura[i] - ca[i]) * L;
      }
    }

    this._prevContours = this.contours;
    this._nextContours = this._extractContours();
    this._contourFrom = performance.now();
    this.contours = this._nextContours;

    // --- Метрики ---
    this.lastMs = performance.now() - t0;
    this.lastSources = sources;
    this.lastPoints = this.contours.reduce((n, l) => n + l.length, 0);

    if (this.lastMs > 4 && !this._slowLogged) {
      this._slowLogged = true;
      console.warn(`⚠️ Фронт: пересчёт ${this.lastMs.toFixed(1)}мс (бюджет 2мс), источников ${sources}`);
    }
  }

  // Возвращает плавно интерполированный контур между двумя последними пересчётами.
  // При изменении топологии безопасно переключается на следующий контур без интерполяции.
  getInterpolatedContours(now = performance.now()) {
    const prev = this._prevContours;
    const next = this._nextContours;
    if (!prev || !next || prev.length !== next.length) return next || this.contours;

    for (let i = 0; i < next.length; i++) {
      if (!prev[i] || prev[i].length !== next[i].length) return next;
    }

    const duration = Math.max(1, this.cfg.recalcInterval * 1000);
    const t = Math.max(0, Math.min(1, (now - this._contourFrom) / duration));
    if (t >= 1) return next;

    const result = new Array(next.length);
    for (let i = 0; i < next.length; i++) {
      const prevLine = prev[i];
      const nextLine = next[i];
      const line = new Array(nextLine.length);
      for (let j = 0; j < nextLine.length; j++) {
        const a = prevLine[j];
        const b = nextLine[j];
        line[j] = {
          x: a.x + (b.x - a.x) * t,
          y: a.y + (b.y - a.y) * t,
          hot: b.hot,
          ...(b.closed ? { closed: true } : {}),
        };
      }
      result[i] = line;
    }
    return result;
  }

  // Строит локальную маску провинций на той же сетке, что и поле контроля.
  // Маска кэшируется: геометрия карты статична во время партии.
  _ensureProvinceMask(provinces) {
    const key = provinces.map(p =>
      (p.vertices || []).map(v => v.x + ',' + v.y).join(';')
    ).join('|');
    if (this._provinceMask && this._provinceCacheKey === key) return;

    const N = this.N;
    const mask = new Uint16Array(N * N);
    const radii = new Float32Array(provinces.length);
    const boxes = [];

    for (let i = 0; i < provinces.length; i++) {
      const vertices = provinces[i].vertices;
      if (!vertices || vertices.length < 3) continue;
      let minX = 1, minY = 1, maxX = 0, maxY = 0;
      for (const v of vertices) {
        minX = Math.min(minX, v.x); minY = Math.min(minY, v.y);
        maxX = Math.max(maxX, v.x); maxY = Math.max(maxY, v.y);
      }
      const span = Math.max(maxX - minX, maxY - minY);
      // Радиус заметного влияния — небольшая доля размера провинции.
      // Это не позволяет одному юниту мгновенно перетянуть крупную область.
      radii[i] = Math.max(0.003, Math.min(0.025, span * 0.08));
      boxes.push({ index: i, vertices, minX, minY, maxX, maxY });
    }

    // Поздние полигоны имеют приоритет — как в GameState.getProvinceAt().
    boxes.reverse();
    for (let y = 0; y < N; y++) {
      const wy = (y + 0.5) / N;
      for (let x = 0; x < N; x++) {
        const wx = (x + 0.5) / N;
        for (const b of boxes) {
          if (wx < b.minX || wx > b.maxX || wy < b.minY || wy > b.maxY) continue;
          let inside = false;
          const v = b.vertices;
          for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
            if ((v[i].y > wy) !== (v[j].y > wy) &&
                wx < (v[j].x - v[i].x) * (wy - v[i].y) / (v[j].y - v[i].y) + v[i].x) {
              inside = !inside;
            }
          }
          if (inside) {
            mask[y * N + x] = b.index + 1;
            break;
          }
        }
      }
    }

    this._provinceMask = mask;
    this._provinceRadii = radii;
    this._provinceCacheKey = key;
  }

  // Вклад источника только внутри его провинции.
  _addSource(field, x, y, W, R, provinceIndex = -1) {
    const N = this.N;
    const cut = this.cfg.cutoffK * R;

    // Сетка вершинная: точка (i,j) в world = (i/(N-1), j/(N-1)).
    const gx = x * (N - 1);
    const gy = y * (N - 1);
    const gr = cut * (N - 1); // радиус отсечки в ячейках сетки
    const invGr2 = 1 / (gr * gr);

    const x0 = Math.max(0, Math.ceil(gx - gr));
    const x1 = Math.min(N - 1, Math.floor(gx + gr));
    const y0 = Math.max(0, Math.ceil(gy - gr));
    const y1 = Math.min(N - 1, Math.floor(gy + gr));

    const gr2 = gr * gr;
    const tbl = this._expTable;

    // Круглое окно: для каждой строки — своя ширина по окружности,
    // углы квадратного bbox не трогаем (экономия ~27% ячеек).
    for (let j = y0; j <= y1; j++) {
      const dy = j - gy;
      const dy2 = dy * dy;
      if (dy2 >= gr2) continue;
      const dxMax = Math.sqrt(gr2 - dy2);
      const xi0 = Math.max(x0, Math.ceil(gx - dxMax));
      const xi1 = Math.min(x1, Math.floor(gx + dxMax));
      const row = j * N;
      for (let i = xi0; i <= xi1; i++) {
        if (provinceIndex >= 0 && this._provinceMask[row + i] !== provinceIndex + 1) continue;
        const dx = i - gx;
        const f = (dx * dx + dy2) * invGr2;
        field[row + i] += W * tbl[(f * 255) | 0];
      }
    }
  }

  // Поля провинций для мирного фронта: 1 в своих провинциях, 0 в чужих,
  // затем лёгкое размытие — контур получается плавным, а вдоль границы
  // обе стороны ненулевые (проходит маска присутствия).
  _rebuildBorderFields() {
    const mask = this.game.computeOwnerMask(this.N);
    const bp = this._borderP, ba = this._borderA;
    for (let i = 0; i < mask.length; i++) {
      bp[i] = mask[i] === 1 ? 1 : 0;
      ba[i] = mask[i] === 2 ? 1 : 0;
    }
    this._boxBlur(bp, 2);
    this._boxBlur(ba, 2);
  }

  // Разделимый box-blur радиуса r по сетке N×N (in-place, через _blurTmp).
  _boxBlur(f, r) {
    const N = this.N;
    const tmp = this._blurTmp;
    const w = r * 2 + 1;

    for (let y = 0; y < N; y++) {
      const row = y * N;
      let acc = 0;
      for (let x = -r; x <= r; x++) acc += f[row + Math.min(N - 1, Math.max(0, x))];
      for (let x = 0; x < N; x++) {
        tmp[row + x] = acc / w;
        const xa = Math.max(0, x - r);
        const xb = Math.min(N - 1, x + r + 1);
        acc += f[row + xb] - f[row + xa];
      }
    }

    for (let x = 0; x < N; x++) {
      let acc = 0;
      for (let y = -r; y <= r; y++) acc += tmp[Math.min(N - 1, Math.max(0, y)) * N + x];
      for (let y = 0; y < N; y++) {
        f[y * N + x] = acc / w;
        const ya = Math.max(0, y - r);
        const yb = Math.min(N - 1, y + r + 1);
        acc += tmp[yb * N + x] - tmp[ya * N + x];
      }
    }
  }

  // Выбор диагонали для седловой ячейки с гистерезисом.
  _getSaddleChoice(cellIndex, mean) {
    const choices = this._saddleChoices;
    const previous = choices[cellIndex];
    if (previous === 0) {
      choices[cellIndex] = mean > 0 ? 1 : -1;
    } else if (mean > this.cfg.saddleHysteresis) {
      choices[cellIndex] = 1;
    } else if (mean < -this.cfg.saddleHysteresis) {
      choices[cellIndex] = -1;
    }
    return choices[cellIndex];
  }

  // Контур D=0 по сглаженным полям: Marching Squares → склейка → Chaikin.
  _extractContours() {
    const N = this.N;
    // Военная линия строится по тому же полю армейского контроля,
    // которое использует Renderer для цветовой заливки. В мирное время
    // политическая граница рисуется отдельным слоем Renderer.
    const P = this.controlP, A = this.controlA;
    const D = this._D, active = this._active;

    const presence = this.cfg.presenceThreshold;
    const floor = this.cfg.contestFloor;

    for (let i = 0; i < N * N; i++) {
      const p = P[i];
      const a = A[i];
      D[i] = p - a;
      active[i] = Math.max(p, a) > presence && Math.min(p, a) > floor ? 1 : 0;
    }

    // --- Marching Squares ---
    // Вершины ячейки: a=(i,j) b=(i+1,j) c=(i+1,j+1) d=(i,j+1).
    // Точки пересечения на рёбрах сетки; id ребра — одновременно ключ
    // склейки сегментов в полилинии (без сравнения координат).
    const NN = N * N;
    const px = this._px, py = this._py, hasP = this._hasP;
    hasP.fill(0);
    const edges = []; // плоский список пар id вершин: [a0, b0, a1, b1, ...]
    const step = 1 / (N - 1);

    const reg = (id, x, y) => {
      if (!hasP[id]) { hasP[id] = 1; px[id] = x; py[id] = y; }
      return id;
    };

    for (let j = 0; j < N - 1; j++) {
      for (let i = 0; i < N - 1; i++) {
        const ia = j * N + i;
        const va = D[ia], vb = D[ia + 1], vc = D[ia + N + 1], vd = D[ia + N];

        const caseId =
          (va > 0 ? 1 : 0) | (vb > 0 ? 2 : 0) |
          (vc > 0 ? 4 : 0) | (vd > 0 ? 8 : 0);
        if (caseId === 0 || caseId === 15) continue;

        // Пустая ячейка (нет присутствия ни одной стороны) — пропуск.
        if (!(active[ia] | active[ia + 1] | active[ia + N] | active[ia + N + 1])) continue;

        // id рёбер ячейки и координаты пересечений на них.
        const idT = ia, idB = ia + N;
        const idL = NN + ia, idR = NN + ia + 1;
        const xT = (i + va / (va - vb)) * step, yT = j * step;
        const xR = (i + 1) * step, yR = (j + vb / (vb - vc)) * step;
        const xB = (i + vd / (vd - vc)) * step, yB = (j + 1) * step;
        const xL = i * step, yL = (j + va / (va - vd)) * step;

        switch (caseId) {
          case 1: edges.push(reg(idL, xL, yL), reg(idT, xT, yT)); break;
          case 2: edges.push(reg(idT, xT, yT), reg(idR, xR, yR)); break;
          case 3: edges.push(reg(idL, xL, yL), reg(idR, xR, yR)); break;
          case 4: edges.push(reg(idR, xR, yR), reg(idB, xB, yB)); break;
          case 5: { // седло: выбор диагонали с гистерезисом
            const mean = (va + vb + vc + vd) / 4;
            const choice = this._getSaddleChoice(ia, mean);
            if (choice > 0) {
              edges.push(reg(idT, xT, yT), reg(idR, xR, yR));
              edges.push(reg(idL, xL, yL), reg(idB, xB, yB));
            } else {
              edges.push(reg(idL, xL, yL), reg(idT, xT, yT));
              edges.push(reg(idR, xR, yR), reg(idB, xB, yB));
            }
            break;
          }
          case 6: edges.push(reg(idT, xT, yT), reg(idB, xB, yB)); break;
          case 7: edges.push(reg(idL, xL, yL), reg(idB, xB, yB)); break;
          case 8: edges.push(reg(idL, xL, yL), reg(idB, xB, yB)); break;
          case 9: edges.push(reg(idT, xT, yT), reg(idB, xB, yB)); break;
          case 10: { // седло: выбор диагонали с гистерезисом
            const mean = (va + vb + vc + vd) / 4;
            const choice = this._getSaddleChoice(ia, mean);
            if (choice > 0) {
              edges.push(reg(idL, xL, yL), reg(idT, xT, yT));
              edges.push(reg(idR, xR, yR), reg(idB, xB, yB));
            } else {
              edges.push(reg(idT, xT, yT), reg(idR, xR, yR));
              edges.push(reg(idL, xL, yL), reg(idB, xB, yB));
            }
            break;
          }
          case 11: edges.push(reg(idR, xR, yR), reg(idB, xB, yB)); break;
          case 12: edges.push(reg(idL, xL, yL), reg(idR, xR, yR)); break;
          case 13: edges.push(reg(idT, xT, yT), reg(idR, xR, yR)); break;
          case 14: edges.push(reg(idL, xL, yL), reg(idT, xT, yT)); break;
        }
      }
    }

    const nEdges = edges.length / 2;
    if (nEdges === 0) return [];

    // --- Склейка сегментов в полилинии ---
    const adj1 = this._adj1, adj2 = this._adj2;
    adj1.fill(-1); adj2.fill(-1);
    for (let e = 0; e < nEdges; e++) {
      const a = edges[2 * e], b = edges[2 * e + 1];
      if (adj1[a] === -1) adj1[a] = e; else adj2[a] = e;
      if (adj1[b] === -1) adj1[b] = e; else adj2[b] = e;
    }

    const used = new Uint8Array(nEdges);
    const polylines = [];

    // Обход от вершины startId по ребру startEdge:
    // точка старта → переход по ребру → следующее неиспользованное ребро…
    const walk = (startId, startEdge) => {
      const line = [{ x: px[startId], y: py[startId], hot: false }];
      let curId = startId;
      let e = startEdge;

      while (true) {
        used[e] = 1;

        // другой конец текущего ребра
        const a = edges[2 * e], b = edges[2 * e + 1];
        const nextId = a === curId ? b : a;
        line.push({ x: px[nextId], y: py[nextId], hot: false });

        if (nextId === startId) { // замкнули петлю
          line[line.length - 1].closed = true;
          break;
        }

        const e1 = adj1[nextId], e2 = adj2[nextId];
        let ne = -1;
        if (e1 !== -1 && e1 !== e && !used[e1]) ne = e1;
        else if (e2 !== -1 && e2 !== e && !used[e2]) ne = e2;
        if (ne === -1) break; // конец открытой цепочки

        curId = nextId;
        e = ne;
      }
      return line;
    };

    // Сначала открытые цепочки (концы — вершины степени 1)...
    for (let id = 0; id < 2 * NN; id++) {
      if (!hasP[id]) continue;
      const e1 = adj1[id];
      if (e1 !== -1 && adj2[id] === -1 && !used[e1]) {
        polylines.push(walk(id, e1));
      }
    }
    // ...потом оставшиеся замкнутые петли (окружения, котлы).
    for (let e = 0; e < nEdges; e++) {
      if (!used[e]) polylines.push(walk(edges[2 * e], e));
    }

    // --- Chaikin + метки горячих участков ---
    const fighters = [];
    for (const u of this.game.units) {
      if (u.isAlive() && u.state === 'fighting') fighters.push(u);
    }

    const out = [];
    for (let line of polylines) {
      if (line.length < 2) continue;
      const closed = !!line[line.length - 1].closed;
      if (closed) line = line.slice(0, -1);
      if (line.length < 2) continue;

      for (let it = 0; it < this.cfg.chaikinIterations; it++) {
        line = this._chaikin(line, closed);
      }

      // Участки активных боёв — помечаем точки рядом с fighting-юнитами.
      if (fighters.length) {
        const hr2 = this.cfg.hotRadius * this.cfg.hotRadius;
        for (const pt of line) {
          for (const f of fighters) {
            const dx = pt.x - f.x, dy = pt.y - f.y;
            if (dx * dx + dy * dy < hr2) { pt.hot = true; break; }
          }
        }
      }

      if (closed) line.push({ ...line[0] });
      out.push(line);
    }

    return out;
  }

  // Один проход Chaikin: углы срезаются точками 1/4 и 3/4.
  _chaikin(pts, closed) {
    const out = [];
    const n = pts.length;

    if (!closed) out.push(pts[0]);

    const last = closed ? n : n - 1;
    for (let i = 0; i < last; i++) {
      const p = pts[i];
      const q = pts[(i + 1) % n];
      out.push(
        { x: p.x * 0.75 + q.x * 0.25, y: p.y * 0.75 + q.y * 0.25, hot: p.hot },
        { x: p.x * 0.25 + q.x * 0.75, y: p.y * 0.25 + q.y * 0.75, hot: q.hot }
      );
    }

    if (!closed) out.push(pts[n - 1]);
    return out;
  }
}
