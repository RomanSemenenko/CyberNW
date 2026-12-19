"use strict";

(() => {
  const DATA_URL = "./data/training/cybersec_goit_b1_b2.json";
  const TRAINING_DATA_URL = "./data/training.json";
  const STORAGE_KEY = "cybernw_training_progress_v1";

  const state = {
    container: null,
    bound: false,
    visible: false,
    loading: false,
    loaded: false,
    error: null,
    meta: null,
    cards: [],
    progress: createEmptyProgress(),
    tab: "flashcards",
    notice: "",
    noticeTimer: null,
    resetArmed: false,
    resetTimer: null,
    fc: {
      block: "ALL",
      module: "ALL",
      status: "ALL",
      shuffled: false,
      orderKey: "",
      order: [],
      index: 0,
      flipped: false
    },
    quiz: {
      phase: "setup",
      block: "ALL",
      module: "ALL",
      mode: "all",
      count: 10,
      questions: [],
      qIdx: 0,
      selected: null,
      results: []
    },
    lib: {
      query: "",
      block: "ALL",
      status: "ALL",
      expandedId: null,
      listOpen: false,
      matrixOpen: false
    },
    aiData: {
      daily_topics: [],
      flashcards: [],
      exams: []
    },
    daily: {
      offset: 0,
      revealed: false,
      topicIdx: 0,
      revealedFc: {}
    },
    exam: {
      active: null,
      qIdx: 0,
      selected: [],
      checked: false,
      results: [],
      done: false
    }
  };

  function createEmptyProgress() {
    return {
      version: 1,
      streak: { count: 0, lastDate: "" },
      cards: {}
    };
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, "0");
    const day = String(d.getDate()).padStart(2, "0");
    return `${y}-${m}-${day}`;
  }

  function addDays(dateStr, days) {
    const [y, m, d] = dateStr.split("-").map(Number);
    const dt = new Date(y, m - 1, d);
    dt.setDate(dt.getDate() + days);
    return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`;
  }

  function dayDiff(fromStr, toStr) {
    if (!fromStr || !toStr) return 9999;
    const [y1, m1, d1] = fromStr.split("-").map(Number);
    const [y2, m2, d2] = toStr.split("-").map(Number);
    const a = Date.UTC(y1, m1 - 1, d1);
    const b = Date.UTC(y2, m2 - 1, d2);
    return Math.round((b - a) / 86400000);
  }

  function escapeHtml(str) {
    return String(str == null ? "" : str)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function formatRichText(str) {
    let s = escapeHtml(str);
    s = s.replace(/`([^`]+)`/g, '<code class="tr-code">$1</code>');
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    s = s.replace(/\$([^$]{1,14})\$/g, (match, expr) => {
      if (!expr.includes("^")) return match;
      return expr
        .replace(/\^([A-Za-z0-9]+)/g, "<sup>$1</sup>")
        .replace(/\s*-\s*/g, " &minus; ");
    });
    return s;
  }

  function shuffleArray(list) {
    const copy = list.slice();
    for (let i = copy.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function loadProgress() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return createEmptyProgress();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return createEmptyProgress();
      return {
        version: 1,
        streak: parsed.streak && typeof parsed.streak === "object"
          ? { count: Number(parsed.streak.count) || 0, lastDate: String(parsed.streak.lastDate || "") }
          : { count: 0, lastDate: "" },
        cards: parsed.cards && typeof parsed.cards === "object" ? parsed.cards : {}
      };
    } catch {
      return createEmptyProgress();
    }
  }

  function saveProgress() {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
    } catch {
      // Ignore storage quota or private mode issues
    }
  }

  function getEntry(cardId) {
    const e = state.progress.cards[cardId];
    if (!e) {
      return {
        status: "new",
        correct: 0,
        wrong: 0,
        ease: 2.5,
        interval: 0,
        reps: 0,
        due: ""
      };
    }
    return {
      status: e.status || "new",
      correct: Number(e.correct) || 0,
      wrong: Number(e.wrong) || 0,
      ease: Number(e.ease) || 2.5,
      interval: Number(e.interval) || 0,
      reps: Number(e.reps) || 0,
      due: e.due || ""
    };
  }

  function bumpStreak() {
    const today = todayStr();
    const last = state.progress.streak.lastDate;
    if (last === today) return;
    if (last && dayDiff(last, today) === 1) {
      state.progress.streak.count += 1;
    } else {
      state.progress.streak.count = 1;
    }
    state.progress.streak.lastDate = today;
  }

  function recordSrs(cardId, quality) {
    const today = todayStr();
    const e = getEntry(cardId);
    if (quality === "again") {
      e.reps = 0;
      e.interval = 0;
      e.due = today;
      e.ease = Math.max(1.3, +(e.ease - 0.2).toFixed(2));
      e.status = "learning";
      e.wrong += 1;
    } else if (quality === "hard") {
      e.reps = Math.max(1, e.reps);
      e.interval = e.interval <= 0 ? 1 : Math.max(1, Math.round(e.interval * 1.2));
      e.due = addDays(today, e.interval);
      e.ease = Math.max(1.3, +(e.ease - 0.15).toFixed(2));
      e.status = "learning";
      e.correct += 1;
    } else if (quality === "good") {
      e.reps += 1;
      e.interval = e.reps === 1 ? 1 : (e.reps === 2 ? 3 : Math.max(3, Math.round(e.interval * e.ease)));
      e.due = addDays(today, e.interval);
      e.status = e.interval >= 6 ? "mastered" : "learning";
      e.correct += 1;
    } else if (quality === "easy") {
      e.reps += 1;
      e.interval = e.reps === 1 ? 4 : Math.max(4, Math.round(e.interval * e.ease * 1.3));
      e.due = addDays(today, e.interval);
      e.ease = Math.min(3.0, +(e.ease + 0.15).toFixed(2));
      e.status = "mastered";
      e.correct += 1;
    }
    state.progress.cards[cardId] = e;
    bumpStreak();
    saveProgress();
  }

  function recordQuizAttempt(cardId, isCorrect) {
    recordSrs(cardId, isCorrect ? "good" : "again");
  }

  function showNotice(msg) {
    state.notice = msg;
    if (state.noticeTimer) clearTimeout(state.noticeTimer);
    render();
    state.noticeTimer = setTimeout(() => {
      state.notice = "";
      render();
    }, 3800);
  }

  function moduleKey(card) {
    return `${card.blockCode}-${card.moduleNum}`;
  }

  function getModules(blockFilter) {
    const map = new Map();
    for (const c of state.cards) {
      if (blockFilter && blockFilter !== "ALL" && c.blockCode !== blockFilter) continue;
      const key = moduleKey(c);
      if (!map.has(key)) {
        map.set(key, {
          key,
          blockCode: c.blockCode,
          block: c.block,
          moduleNum: c.moduleNum,
          module: c.module,
          cards: []
        });
      }
      map.get(key).cards.push(c);
    }
    return Array.from(map.values()).sort((a, b) => {
      if (a.blockCode !== b.blockCode) return a.blockCode.localeCompare(b.blockCode);
      return a.moduleNum - b.moduleNum;
    });
  }

  function computeStats() {
    const today = todayStr();
    let mastered = 0;
    let due = 0;
    let correct = 0;
    let wrong = 0;
    let fresh = 0;
    for (const c of state.cards) {
      const e = getEntry(c.id);
      if (e.status === "mastered") mastered += 1;
      if (e.status === "new") fresh += 1;
      if (e.due && e.due <= today) due += 1;
      correct += e.correct;
      wrong += e.wrong;
    }
    const attempts = correct + wrong;
    const accuracy = attempts > 0 ? Math.round((correct / attempts) * 100) : 0;
    const last = state.progress.streak.lastDate;
    const activeStreak = last && dayDiff(last, today) <= 1 ? state.progress.streak.count : 0;
    return {
      total: state.cards.length,
      mastered,
      due,
      fresh,
      accuracy,
      attempts,
      streak: activeStreak
    };
  }

  function matchesStatus(card, filter) {
    const e = getEntry(card.id);
    const today = todayStr();
    if (filter === "ALL") return true;
    if (filter === "new") return e.status === "new";
    if (filter === "learning") return e.status === "learning";
    if (filter === "mastered") return e.status === "mastered";
    if (filter === "due") return Boolean(e.due && e.due <= today);
    if (filter === "wrong") return e.wrong > 0;
    return true;
  }

  function getFlashcardDeck() {
    const filtered = state.cards.filter((c) => {
      if (state.fc.block !== "ALL" && c.blockCode !== state.fc.block) return false;
      if (state.fc.module !== "ALL" && moduleKey(c) !== state.fc.module) return false;
      return matchesStatus(c, state.fc.status);
    });
    const orderKey = `${state.fc.block}|${state.fc.module}|${state.fc.status}|${state.fc.shuffled ? 1 : 0}|${filtered.map((c) => c.id).join(",")}`;
    if (state.fc.orderKey !== orderKey) {
      const ids = filtered.map((c) => c.id);
      state.fc.order = state.fc.shuffled ? shuffleArray(ids) : ids;
      state.fc.orderKey = orderKey;
      state.fc.index = 0;
      state.fc.flipped = false;
    }
    const byId = new Map(filtered.map((c) => [c.id, c]));
    return state.fc.order.map((id) => byId.get(id)).filter(Boolean);
  }

  function getLibraryMatches() {
    const q = state.lib.query.trim().toLowerCase();
    return state.cards.filter((c) => {
      if (state.lib.block !== "ALL" && c.blockCode !== state.lib.block) return false;
      if (!matchesStatus(c, state.lib.status)) return false;
      if (!q) return true;
      const hay = `${c.term} ${c.q} ${c.a} ${c.note || ""} ${c.topic} ${c.module}`.toLowerCase();
      return hay.includes(q);
    });
  }

  function parseTabFromHash(hash) {
    const h = String(hash || "").toLowerCase();
    if (h.startsWith("#training/quiz")) return "quiz";
    if (h.startsWith("#training/library") || h.startsWith("#training/cards")) return "library";
    if (h.startsWith("#training/daily")) return "daily";
    return "flashcards";
  }


  function syncDbStatsBodyClass() {
    if (!document || !document.body) return;
    const show = state.visible && state.tab === "library";
    document.body.classList.toggle("tr-show-db-stats", show);
  }

  function setTab(tab) {
    state.tab = tab;
    try {
      window.history.replaceState(null, "", `#training/${tab}`);
    } catch {
      // Ignore replaceState issues
    }
    syncDbStatsBodyClass();
    render();
  }

  function startQuiz(overrideIds) {
    let pool = [];
    if (Array.isArray(overrideIds) && overrideIds.length > 0) {
      const idSet = new Set(overrideIds);
      pool = state.cards.filter((c) => idSet.has(c.id));
    } else {
      pool = state.cards.filter((c) => {
        if (state.quiz.block !== "ALL" && c.blockCode !== state.quiz.block) return false;
        if (state.quiz.module !== "ALL" && moduleKey(c) !== state.quiz.module) return false;
        if (state.quiz.mode === "wrong") return getEntry(c.id).wrong > 0;
        if (state.quiz.mode === "new") return getEntry(c.id).status === "new";
        return true;
      });
    }
    pool = pool.filter((c) => Array.isArray(c.opts) && c.opts.length >= 2);
    if (pool.length === 0) {
      showNotice("За цими фільтрами немає карток для тесту. Зміни режим або модуль.");
      return;
    }
    const shuffled = shuffleArray(pool);
    const limit = state.quiz.count === 0 ? shuffled.length : Math.min(state.quiz.count, shuffled.length);
    const questions = shuffled.slice(0, limit).map((card) => {
      const idxs = shuffleArray(card.opts.map((_, i) => i));
      return {
        card,
        opts: idxs.map((i) => card.opts[i]),
        correctIdx: idxs.indexOf(card.ans)
      };
    });
    state.quiz.questions = questions;
    state.quiz.qIdx = 0;
    state.quiz.selected = null;
    state.quiz.results = [];
    state.quiz.phase = "running";
    render();
  }

  function exportProgress() {
    const payload = {
      meta: Object.assign({}, state.meta || {}, {
        exportedAt: new Date().toISOString(),
        streak: state.progress.streak
      }),
      cards: state.cards.map((c) => {
        const e = getEntry(c.id);
        return Object.assign({}, c, {
          status: e.status,
          correct: e.correct,
          wrong: e.wrong,
          srs: {
            ease: e.ease,
            interval: e.interval,
            reps: e.reps,
            due: e.due
          }
        });
      })
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `cybersec_goit_b1_b2_progress_${todayStr()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showNotice("Прогрес експортовано у JSON-файл ✓");
  }

  function importProgressFile(file) {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || "{}"));
        const validIds = new Set(state.cards.map((c) => c.id));
        let count = 0;
        if (parsed && Array.isArray(parsed.cards)) {
          for (const item of parsed.cards) {
            if (!item || !validIds.has(item.id)) continue;
            const prev = getEntry(item.id);
            const srs = item.srs && typeof item.srs === "object" ? item.srs : {};
            state.progress.cards[item.id] = {
              status: item.status || prev.status || "new",
              correct: Number(item.correct) || 0,
              wrong: Number(item.wrong) || 0,
              ease: Number(srs.ease) || prev.ease || 2.5,
              interval: Number(srs.interval) || prev.interval || 0,
              reps: Number(srs.reps) || prev.reps || 0,
              due: typeof srs.due === "string" ? srs.due : (prev.due || "")
            };
            count += 1;
          }
          if (parsed.meta && parsed.meta.streak && typeof parsed.meta.streak === "object") {
            state.progress.streak = {
              count: Number(parsed.meta.streak.count) || state.progress.streak.count,
              lastDate: String(parsed.meta.streak.lastDate || state.progress.streak.lastDate || "")
            };
          }
          saveProgress();
          showNotice(`Імпортовано стан для ${count} карток ✓`);
        } else {
          showNotice("Невірний формат JSON: очікується масив cards.");
        }
      } catch {
        showNotice("Не вдалося прочитати JSON-файл. Перевір цілісність файлу.");
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function statusBadgeHtml(status) {
    const label = status === "mastered" ? "Вивчено" : (status === "learning" ? "У процесі" : "Нова");
    return `<span class="tr-badge tr-badge-status-${escapeHtml(status)}">${label}</span>`;
  }

  function renderKpis(stats) {
    return `
      <div class="tr-kpi-grid">
        <div class="tr-glass tr-kpi">
          <div class="tr-kpi-label">Всього карток</div>
          <div class="tr-kpi-val">${stats.total}</div>
        </div>
        <div class="tr-glass tr-kpi">
          <div class="tr-kpi-label">Вивчено</div>
          <div class="tr-kpi-val is-green">${stats.mastered}</div>
        </div>
        <div class="tr-glass tr-kpi">
          <div class="tr-kpi-label">До повторення</div>
          <div class="tr-kpi-val is-orange">${stats.due}</div>
        </div>
        <div class="tr-glass tr-kpi">
          <div class="tr-kpi-label">Серія днів</div>
          <div class="tr-kpi-val is-accent">${stats.streak}</div>
        </div>
        <div class="tr-glass tr-kpi">
          <div class="tr-kpi-label">Точність</div>
          <div class="tr-kpi-val">${stats.attempts ? stats.accuracy + "%" : "—"}</div>
        </div>
      </div>
    `;
  }

  function renderModuleOptions(blockFilter, selectedValue) {
    const mods = getModules(blockFilter);
    const items = [`<option value="ALL"${selectedValue === "ALL" ? " selected" : ""}>Усі модулі (${mods.length})</option>`];
    for (const m of mods) {
      const shortName = `${m.blockCode} · ${m.module}`;
      items.push(
        `<option value="${escapeHtml(m.key)}"${selectedValue === m.key ? " selected" : ""}>${escapeHtml(shortName)}</option>`
      );
    }
    return items.join("");
  }

  function renderFlashcards() {
    const deck = getFlashcardDeck();
    const toolbar = `
      <div class="tr-glass tr-toolbar">
        <select class="tr-select" data-role="fc-block" aria-label="Блок">
          <option value="ALL"${state.fc.block === "ALL" ? " selected" : ""}>Усі блоки</option>
          <option value="B1"${state.fc.block === "B1" ? " selected" : ""}>Блок 1 — Оборонна</option>
          <option value="B2"${state.fc.block === "B2" ? " selected" : ""}>Блок 2 — Наступальна</option>
        </select>
        <select class="tr-select" data-role="fc-module" aria-label="Модуль">
          ${renderModuleOptions(state.fc.block, state.fc.module)}
        </select>
        <select class="tr-select" data-role="fc-status" aria-label="Статус">
          <option value="ALL"${state.fc.status === "ALL" ? " selected" : ""}>Усі статуси</option>
          <option value="due"${state.fc.status === "due" ? " selected" : ""}>До повторення (SRS)</option>
          <option value="new"${state.fc.status === "new" ? " selected" : ""}>Лише нові</option>
          <option value="learning"${state.fc.status === "learning" ? " selected" : ""}>У процесі</option>
          <option value="wrong"${state.fc.status === "wrong" ? " selected" : ""}>Із помилками</option>
          <option value="mastered"${state.fc.status === "mastered" ? " selected" : ""}>Вивчені</option>
        </select>
        <button type="button" class="tr-btn${state.fc.shuffled ? " tr-btn-active" : ""}" data-action="fc-shuffle">
          ${state.fc.shuffled ? "Перемішано ↻" : "Перемішати"}
        </button>
      </div>
    `;

    if (deck.length === 0) {
      return `
        ${toolbar}
        <div class="tr-glass tr-empty">
          <p>За цими фільтрами карток не знайдено.</p>
          <button type="button" class="tr-btn tr-btn-primary" style="margin-top:12px" data-action="fc-reset-filters">Скинути фільтри</button>
        </div>
      `;
    }

    if (state.fc.index >= deck.length) state.fc.index = deck.length - 1;
    if (state.fc.index < 0) state.fc.index = 0;

    const card = deck[state.fc.index];
    const e = getEntry(card.id);
    const pct = Math.round(((state.fc.index + 1) / deck.length) * 100);
    const blockClass = card.blockCode === "B1" ? "tr-badge-b1" : "tr-badge-b2";
    const blockLabel = card.blockCode === "B1" ? "B1 · Оборонна" : "B2 · Наступальна";

    return `
      ${toolbar}
      <div class="tr-deck-meta">
        <span>Картка <strong>${state.fc.index + 1}</strong> з ${deck.length}</span>
        <span>${e.correct} ✓ · ${e.wrong} ✗</span>
      </div>
      <div class="tr-progress-track"><div class="tr-progress-fill" style="width:${pct}%"></div></div>

      <div class="tr-flip-stage">
        <div class="tr-card-inner${state.fc.flipped ? " is-flipped" : ""}" data-action="fc-flip" role="button" tabindex="0" aria-label="Перевернути картку">
          <div class="tr-card-face tr-card-front">
            <div>
              <div class="tr-badges">
                <span class="tr-badge ${blockClass}">${blockLabel}</span>
                ${statusBadgeHtml(e.status)}
                <span class="tr-badge">${escapeHtml(card.id)}</span>
              </div>
              <div class="tr-card-topic">${escapeHtml(card.module)} · ${escapeHtml(card.topic)}</div>
            </div>
            <div>
              <div class="tr-card-term">${escapeHtml(card.term)}</div>
              <div class="tr-card-question">${formatRichText(card.q)}</div>
            </div>
            <div class="tr-card-hint">
              <span>Натисни на картку або Space, щоб побачити відповідь</span>
              <span>← / → навігація</span>
            </div>
          </div>

          <div class="tr-card-face tr-card-back">
            <div>
              <div class="tr-badges">
                <span class="tr-badge ${blockClass}">Відповідь</span>
                <span class="tr-badge">${escapeHtml(card.term)}</span>
              </div>
            </div>
            <div class="tr-card-answer">${formatRichText(card.a)}</div>
            ${card.note ? `<div class="tr-note-box"><strong>Нотатка / виправлення GoIT:</strong> ${formatRichText(card.note)}</div>` : ""}
            <div class="tr-card-hint">
              <span>Оціни, наскільки легко пригадав (клавіші 1–4)</span>
              <span>Натисни, щоб повернути</span>
            </div>
          </div>
        </div>
      </div>

      ${state.fc.flipped ? `
        <div class="tr-srs-row">
          <button type="button" class="tr-srs-btn tr-srs-again" data-action="fc-rate" data-quality="again">
            <strong>1 · Не знаю</strong><span>Повторити сьогодні</span>
          </button>
          <button type="button" class="tr-srs-btn tr-srs-hard" data-action="fc-rate" data-quality="hard">
            <strong>2 · Важко</strong><span>+1 день</span>
          </button>
          <button type="button" class="tr-srs-btn tr-srs-good" data-action="fc-rate" data-quality="good">
            <strong>3 · Добре</strong><span>Інтервал ×${e.ease}</span>
          </button>
          <button type="button" class="tr-srs-btn tr-srs-easy" data-action="fc-rate" data-quality="easy">
            <strong>4 · Легко</strong><span>+4+ дні</span>
          </button>
        </div>
      ` : ""}

      <div class="tr-controls-row">
        <button type="button" class="tr-btn" data-action="fc-prev"${state.fc.index === 0 ? " disabled" : ""}>← Назад</button>
        <button type="button" class="tr-btn tr-btn-primary" data-action="fc-flip">
          ${state.fc.flipped ? "Показати питання" : "Показати відповідь"}
        </button>
        <button type="button" class="tr-btn" data-action="fc-next"${state.fc.index >= deck.length - 1 ? " disabled" : ""}>Далі →</button>
      </div>
    `;
  }

  function renderQuiz() {
    if (state.exam && state.exam.active) return renderWeeklyExam();
    if (state.quiz.phase === "setup") {
      return `
        <div class="tr-glass tr-panel">
          <h3 class="tr-section-title">Налаштування тесту</h3>
          <p class="tr-subtitle">Варіанти відповідей перемішуються кожного разу, а результати автоматично оновлюють SRS-прогрес.</p>
          <div class="tr-quiz-grid">
            <div class="tr-field">
              <label for="tr-q-block">Блок</label>
              <select id="tr-q-block" class="tr-select" style="max-width:none" data-role="q-block">
                <option value="ALL"${state.quiz.block === "ALL" ? " selected" : ""}>Обидва блоки (B1 + B2)</option>
                <option value="B1"${state.quiz.block === "B1" ? " selected" : ""}>Блок 1 — Оборонна</option>
                <option value="B2"${state.quiz.block === "B2" ? " selected" : ""}>Блок 2 — Наступальна</option>
              </select>
            </div>
            <div class="tr-field">
              <label for="tr-q-module">Модуль</label>
              <select id="tr-q-module" class="tr-select" style="max-width:none" data-role="q-module">
                ${renderModuleOptions(state.quiz.block, state.quiz.module)}
              </select>
            </div>
            <div class="tr-field">
              <label for="tr-q-mode">Відбір питань</label>
              <select id="tr-q-mode" class="tr-select" style="max-width:none" data-role="q-mode">
                <option value="all"${state.quiz.mode === "all" ? " selected" : ""}>Усі картки</option>
                <option value="new"${state.quiz.mode === "new" ? " selected" : ""}>Лише нові</option>
                <option value="wrong"${state.quiz.mode === "wrong" ? " selected" : ""}>Робота над помилками</option>
              </select>
            </div>
            <div class="tr-field">
              <label for="tr-q-count">Кількість питань</label>
              <select id="tr-q-count" class="tr-select" style="max-width:none" data-role="q-count">
                <option value="5"${state.quiz.count === 5 ? " selected" : ""}>5 питань</option>
                <option value="10"${state.quiz.count === 10 ? " selected" : ""}>10 питань</option>
                <option value="20"${state.quiz.count === 20 ? " selected" : ""}>20 питань</option>
                <option value="0"${state.quiz.count === 0 ? " selected" : ""}>Усі доступні</option>
              </select>
            </div>
          </div>
          <button type="button" class="tr-btn tr-btn-primary" data-action="q-start">Почати тест →</button>
        </div>
        ${renderWeeklyExamsList()}
      `;
    }

    if (state.quiz.phase === "running") {
      const item = state.quiz.questions[state.quiz.qIdx];
      const total = state.quiz.questions.length;
      const pct = Math.round(((state.quiz.qIdx + 1) / total) * 100);
      const answered = state.quiz.selected !== null;
      const isRight = answered && state.quiz.selected === item.correctIdx;

      const optionsHtml = item.opts.map((opt, idx) => {
        let cls = "tr-option";
        if (answered) {
          if (idx === item.correctIdx) cls += " is-correct";
          else if (idx === state.quiz.selected) cls += " is-wrong";
        }
        return `
          <button type="button" class="${cls}" data-action="q-answer" data-idx="${idx}"${answered ? " disabled" : ""}>
            <span class="tr-option-key">${idx + 1}</span>
            <span>${formatRichText(opt)}</span>
          </button>
        `;
      }).join("");

      return `
        <div class="tr-deck-meta">
          <span>Питання <strong>${state.quiz.qIdx + 1}</strong> з ${total}</span>
          <button type="button" class="tr-btn" style="padding:5px 10px;font-size:0.8rem" data-action="q-abort">Завершити</button>
        </div>
        <div class="tr-progress-track"><div class="tr-progress-fill" style="width:${pct}%"></div></div>
        <div class="tr-glass tr-panel">
          <div class="tr-badges">
            <span class="tr-badge ${item.card.blockCode === "B1" ? "tr-badge-b1" : "tr-badge-b2"}">${escapeHtml(item.card.blockCode)} · ${escapeHtml(item.card.id)}</span>
            <span class="tr-badge">${escapeHtml(item.card.term)}</span>
          </div>
          <div class="tr-card-topic">${escapeHtml(item.card.module)}</div>
          <div class="tr-card-question" style="margin-top:14px">${formatRichText(item.card.q)}</div>
          <div class="tr-options">${optionsHtml}</div>
          ${answered ? `
            <div class="tr-explain">
              <strong>${isRight ? "Правильно ✓" : "Помилка ✗ — запам’ятай розбір:"}</strong>
              <div>${formatRichText(item.card.a)}</div>
              ${item.card.note ? `<div class="tr-note-box"><strong>Нотатка:</strong> ${formatRichText(item.card.note)}</div>` : ""}
              <div>
                <button type="button" class="tr-btn tr-btn-primary" data-action="q-next">
                  ${state.quiz.qIdx < total - 1 ? "Наступне питання →" : "Показати підсумок"}
                </button>
              </div>
            </div>
          ` : `<div class="tr-card-hint"><span>Обери варіант мишкою або натисни клавішу 1–${item.opts.length}</span></div>`}
        </div>
      `;
    }

    const total = state.quiz.results.length;
    const rightCount = state.quiz.results.filter((r) => r.ok).length;
    const pct = total ? Math.round((rightCount / total) * 100) : 0;
    const missedIds = state.quiz.results.filter((r) => !r.ok).map((r) => r.id);

    return `
      <div class="tr-glass tr-panel">
        <div class="tr-badge ${pct >= 80 ? "tr-badge-b1" : "tr-badge-b2"}">Тест завершено</div>
        <div class="tr-score-big">${rightCount} / ${total} (${pct}%)</div>
        <p class="tr-subtitle" style="margin-bottom:18px">
          ${missedIds.length === 0 ? "Бездоганно! Усі відповіді правильні." : `Є помилки у ${missedIds.length} картках — можна одразу перепройти їх.`}
        </p>
        <div class="tr-actions-group">
          ${missedIds.length > 0 ? `<button type="button" class="tr-btn tr-btn-primary" data-action="q-retry-wrong">Повторити помилки (${missedIds.length})</button>` : ""}
          <button type="button" class="tr-btn" data-action="q-setup">Новий тест</button>
        </div>
      </div>
    `;
  }

  function renderLibraryListHtml() {
    const matches = getLibraryMatches();
    if (matches.length === 0) {
      return `<div class="tr-glass tr-empty">Нічого не знайдено за цим запитом.</div>`;
    }
    return matches.map((c) => {
      const e = getEntry(c.id);
      const open = state.lib.expandedId === c.id;
      return `
        <div class="tr-lib-item">
          <button type="button" class="tr-lib-head" data-action="lib-toggle" data-id="${escapeHtml(c.id)}">
            <div>
              <div style="font-weight:650;font-size:0.95rem">${escapeHtml(c.term)}</div>
              <div style="color:var(--text-secondary,#a1a1a6);font-size:0.8rem;margin-top:2px">${escapeHtml(c.blockCode)} · ${escapeHtml(c.module)}</div>
            </div>
            <div class="tr-badges">
              ${statusBadgeHtml(e.status)}
              <span class="tr-badge">${e.correct}✓ / ${e.wrong}✗</span>
            </div>
          </button>
          ${open ? `
            <div class="tr-lib-body">
              <div><strong>Питання:</strong> ${formatRichText(c.q)}</div>
              <div><strong>Відповідь:</strong> ${formatRichText(c.a)}</div>
              ${c.note ? `<div class="tr-note-box"><strong>Нотатка:</strong> ${formatRichText(c.note)}</div>` : ""}
              <div>
                <button type="button" class="tr-btn" data-action="lib-open-card" data-id="${escapeHtml(c.id)}">Відкрити у флеш-картках →</button>
              </div>
            </div>
          ` : ""}
        </div>
      `;
    }).join("");
  }

  function renderLibrary() {
    const mods = getModules("ALL");
    const modulesHtml = mods.map((m) => {
      const done = m.cards.filter((c) => getEntry(c.id).status === "mastered").length;
      const pct = m.cards.length ? Math.round((done / m.cards.length) * 100) : 0;
      return `
        <button type="button" class="tr-module-card" data-action="lib-open-module" data-block="${escapeHtml(m.blockCode)}" data-mod="${escapeHtml(m.key)}">
          <div class="tr-badges">
            <span class="tr-badge ${m.blockCode === "B1" ? "tr-badge-b1" : "tr-badge-b2"}">${escapeHtml(m.blockCode)}</span>
            <span class="tr-badge">${m.cards.length} карт.</span>
          </div>
          <div class="tr-module-title">${escapeHtml(m.module)}</div>
          <div class="tr-progress-track"><div class="tr-progress-fill" style="width:${pct}%"></div></div>
          <div class="tr-module-stats"><span>Вивчено: ${done}/${m.cards.length}</span><span>${pct}%</span></div>
        </button>
      `;
    }).join("");

    return `
      <div class="tr-glass tr-toolbar">
        <input type="search" class="tr-input" data-role="lib-search" placeholder="Пошук по терміну, питанню, відповіді або темі..." value="${escapeHtml(state.lib.query)}" />
        <select class="tr-select" data-role="lib-block" aria-label="Блок">
          <option value="ALL"${state.lib.block === "ALL" ? " selected" : ""}>Усі блоки</option>
          <option value="B1"${state.lib.block === "B1" ? " selected" : ""}>Блок 1</option>
          <option value="B2"${state.lib.block === "B2" ? " selected" : ""}>Блок 2</option>
        </select>
        <select class="tr-select" data-role="lib-status" aria-label="Статус">
          <option value="ALL"${state.lib.status === "ALL" ? " selected" : ""}>Усі статуси</option>
          <option value="new"${state.lib.status === "new" ? " selected" : ""}>Нові</option>
          <option value="learning"${state.lib.status === "learning" ? " selected" : ""}>У процесі</option>
          <option value="wrong"${state.lib.status === "wrong" ? " selected" : ""}>Із помилками</option>
          <option value="mastered"${state.lib.status === "mastered" ? " selected" : ""}>Вивчені</option>
        </select>
      </div>

      <div class="tr-glass tr-panel">
        <button type="button" class="tr-lib-head" style="padding:0;background:transparent;display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%" data-action="lib-toggle-matrix" aria-expanded="${state.lib.matrixOpen ? "true" : "false"}">
          <h3 class="tr-section-title" style="margin:0;text-align:left">Матриця модулів (${mods.length})</h3>
          <span class="tr-badge" style="white-space:nowrap;flex-shrink:0">${state.lib.matrixOpen ? "Згорнути ▲" : "Розгорнути ▼"}</span>
        </button>
        ${state.lib.matrixOpen ? `<div class="tr-modules-grid" style="margin-top:14px">${modulesHtml}</div>` : ""}
      </div>

      <div class="tr-glass tr-panel">
        <button type="button" class="tr-lib-head" style="padding:0;background:transparent;display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%" data-action="lib-toggle-list" aria-expanded="${(state.lib.listOpen || state.lib.query.trim()) ? "true" : "false"}">
          <h3 class="tr-section-title" style="margin:0;text-align:left">Теми та картки (${getLibraryMatches().length})</h3>
          <span class="tr-badge" style="white-space:nowrap;flex-shrink:0">${(state.lib.listOpen || state.lib.query.trim()) ? "Згорнути ▲" : "Розгорнути ▼"}</span>
        </button>
        ${(state.lib.listOpen || state.lib.query.trim()) ? `<div class="tr-lib-list" style="margin-top:14px" data-role="lib-list">${renderLibraryListHtml()}</div>` : `<div class="tr-lib-list" data-role="lib-list"></div>`}
      </div>

      <div class="tr-glass tr-panel">
        <div class="tr-controls-row" style="margin-bottom:14px">
          <h3 class="tr-section-title" style="margin:0">Резервна копія та прогрес</h3>
          <div class="tr-actions-group">
            <button type="button" class="tr-btn tr-btn-primary" data-action="export-json">Експорт JSON</button>
            <button type="button" class="tr-btn" data-action="import-json-trigger">Імпорт JSON</button>
            <input type="file" accept=".json,application/json" class="tr-file-input" data-role="import-input" />
            <button type="button" class="tr-btn tr-btn-danger" data-action="reset-progress">
              ${state.resetArmed ? "Точно скинути? (клікни ще раз)" : "Скинути прогрес"}
            </button>
          </div>
        </div>
        <p class="tr-subtitle">Прогрес зберігається локально у браузері (<code>localStorage</code>). Щоб перенести його між MacBook та iPhone, використовуй Експорт / Імпорт JSON.</p>
      </div>
    `;
  }

  function renderWeeklyExamsList() {
    const exams = state.aiData.exams || [];
    if (exams.length === 0) {
      return `
        <div class="tr-glass tr-panel">
          <div class="tr-badges" style="margin-bottom:8px">
            <span class="tr-badge tr-badge-ai">AI · Тижневі тести</span>
          </div>
          <h3 class="tr-section-title" style="margin-bottom:6px">Тижневий тест (мульти-вибір)</h3>
          <p class="tr-subtitle">Перший тест з’явиться тут автоматично щонеділі після запуску GitHub Actions (або одразу при ручному запуску з галочкою <code>force_exam</code>).</p>
        </div>
      `;
    }
    const items = exams.map((ex) => `
      <div class="tr-exam-item">
        <div>
          <div style="font-weight:650;font-size:0.95rem">${escapeHtml(ex.title || ex.date)}</div>
          <div style="font-size:0.8rem;color:var(--text-secondary,#a1a1a6);margin-top:2px">${escapeHtml(ex.date || "")} · ${(ex.questions || []).length} питань</div>
        </div>
        <button type="button" class="tr-btn tr-btn-primary" data-action="exam-start" data-id="${escapeHtml(ex.id)}">Пройти →</button>
      </div>
    `).join("");
    return `
      <div class="tr-glass tr-panel">
        <div class="tr-badges" style="margin-bottom:8px">
          <span class="tr-badge tr-badge-ai">AI · Тижневі тести</span>
        </div>
        <h3 class="tr-section-title">Доступні тижневі тести (${exams.length})</h3>
        <div class="tr-exam-list">${items}</div>
      </div>
    `;
  }

  function renderWeeklyExam() {
    const exam = state.exam.active;
    const questions = exam.questions || [];
    if (state.exam.done) {
      const right = state.exam.results.filter((r) => r.ok).length;
      const pct = questions.length ? Math.round((right / questions.length) * 100) : 0;
      return `
        <div class="tr-glass tr-panel">
          <div class="tr-badge tr-badge-ai">Тижневий тест завершено</div>
          <div class="tr-score-big">${right} / ${questions.length} (${pct}%)</div>
          <p class="tr-subtitle" style="margin-bottom:18px">${escapeHtml(exam.title || "")}</p>
          <div class="tr-actions-group">
            <button type="button" class="tr-btn tr-btn-primary" data-action="exam-start" data-id="${escapeHtml(exam.id)}">Пройти ще раз</button>
            <button type="button" class="tr-btn" data-action="exam-close">← До списку тестів</button>
          </div>
        </div>
      `;
    }

    const qItem = questions[state.exam.qIdx];
    const correct = Array.isArray(qItem.correct_indices) ? qItem.correct_indices : [];
    const isMulti = correct.length > 1;
    const pct = Math.round(((state.exam.qIdx + 1) / questions.length) * 100);
    const checked = state.exam.checked;

    const optsHtml = (qItem.opts || []).map((opt, idx) => {
      let cls = "tr-option";
      const isPicked = state.exam.selected.includes(idx);
      const isRightOpt = correct.includes(idx);
      if (checked) {
        if (isRightOpt && isPicked) cls += " is-correct";
        else if (!isRightOpt && isPicked) cls += " is-wrong";
        else if (isRightOpt && !isPicked) cls += " is-missed";
      } else if (isPicked) {
        cls += " is-selected";
      }
      const marker = isPicked ? "✓" : String(idx + 1);
      return `
        <button type="button" class="${cls}" data-action="exam-toggle-opt" data-idx="${idx}"${checked ? " disabled" : ""}>
          <span class="tr-option-key">${marker}</span>
          <span>${formatRichText(opt)}</span>
        </button>
      `;
    }).join("");

    const lastRes = checked ? state.exam.results[state.exam.results.length - 1] : null;
    return `
      <div class="tr-deck-meta">
        <span>${escapeHtml(exam.title || "Тижневий тест")} · <strong>${state.exam.qIdx + 1}</strong> / ${questions.length}</span>
        <button type="button" class="tr-btn" style="padding:5px 10px;font-size:0.8rem" data-action="exam-close">Закрити</button>
      </div>
      <div class="tr-progress-track"><div class="tr-progress-fill" style="width:${pct}%"></div></div>
      <div class="tr-glass tr-panel">
        <div class="tr-badges">
          <span class="tr-badge tr-badge-ai">${isMulti ? "Кілька правильних відповідей" : "Одна правильна відповідь"}</span>
        </div>
        <div class="tr-card-question" style="margin-top:14px">${formatRichText(qItem.q)}</div>
        <div class="tr-options">${optsHtml}</div>
        ${checked ? `
          <div class="tr-explain">
            <strong>${lastRes && lastRes.ok ? "Точно! ✓" : "Є неточність ✗ — перевір зелені варіанти:"}</strong>
            <div>${formatRichText(qItem.explanation || "")}</div>
            <div>
              <button type="button" class="tr-btn tr-btn-primary" data-action="exam-next">
                ${state.exam.qIdx < questions.length - 1 ? "Наступне питання →" : "Показати підсумок"}
              </button>
            </div>
          </div>
        ` : `
          <div class="tr-actions-group">
            <button type="button" class="tr-btn tr-btn-primary" data-action="exam-check"${state.exam.selected.length === 0 ? " disabled" : ""}>Перевірити відповідь</button>
            <span class="tr-subtitle" style="font-size:0.84rem">${isMulti ? "Можна обрати кілька варіантів." : "Обери 1 варіант."}</span>
          </div>
        `}
      </div>
    `;
  }

  function renderDaily() {
    const topics = state.aiData.daily_topics || [];
    let aiSectionHtml = "";
    if (topics.length === 0) {
      aiSectionHtml = `
        <div class="tr-glass tr-panel">
          <div class="tr-badges" style="margin-bottom:10px">
            <span class="tr-badge tr-badge-ai">AI · Щоденні розбори</span>
          </div>
          <h3 class="tr-section-title">Очікує перший запуск GitHub Actions</h3>
          <p class="tr-subtitle">Файл <code>data/training.json</code> уже підключений. Після злиття гілки в <code>main</code>, додавання секретів і запуску <code>Update Training Data</code> тут щодня з’являтимуться нові розбори та 3 картки з твого конспекту.</p>
        </div>
      `;
    } else {
      if (state.daily.topicIdx >= topics.length) state.daily.topicIdx = topics.length - 1;
      if (state.daily.topicIdx < 0) state.daily.topicIdx = 0;
      const t = topics[state.daily.topicIdx];
      const relCards = (state.aiData.flashcards || []).filter((c) => c.date === t.date);
      const keyPts = (t.key_points || []).map((pt) => `<li>${formatRichText(pt)}</li>`).join("");

      const relCardsHtml = relCards.length > 0 ? `
        <div style="margin-top:16px">
          <div class="tr-kpi-label" style="margin-bottom:8px">Картки до цього розбору (${relCards.length})</div>
          <div class="tr-lib-list">
            ${relCards.map((c) => {
              const open = Boolean(state.daily.revealedFc[c.id]);
              return `
                <div class="tr-lib-item">
                  <button type="button" class="tr-lib-head" data-action="daily-fc-toggle" data-id="${escapeHtml(c.id)}">
                    <div>
                      <div style="font-weight:650;font-size:0.93rem">${escapeHtml(c.term)}</div>
                      <div style="color:var(--text-secondary,#a1a1a6);font-size:0.84rem;margin-top:2px">${formatRichText(c.q)}</div>
                    </div>
                    <span class="tr-badge tr-badge-ai">${open ? "Сховати" : "Відповідь"}</span>
                  </button>
                  ${open ? `
                    <div class="tr-lib-body">
                      <div>${formatRichText(c.a)}</div>
                      ${c.note ? `<div class="tr-note-box"><strong>Нотатка:</strong> ${formatRichText(c.note)}</div>` : ""}
                    </div>
                  ` : ""}
                </div>
              `;
            }).join("")}
          </div>
        </div>
      ` : "";

      aiSectionHtml = `
        <div class="tr-glass tr-panel">
          <div class="tr-controls-row" style="margin-bottom:12px">
            <div class="tr-badges">
              <span class="tr-badge tr-badge-ai">AI-розбір · ${escapeHtml(t.date || "")}</span>
              ${t.source_chunk ? `<span class="tr-badge">Фрагмент ${escapeHtml(t.source_chunk)}</span>` : ""}
            </div>
            ${topics.length > 1 ? `
              <div class="tr-actions-group">
                <button type="button" class="tr-btn" style="padding:6px 10px;font-size:0.82rem" data-action="daily-topic-prev"${state.daily.topicIdx >= topics.length - 1 ? " disabled" : ""}>← Старіша</button>
                <span class="tr-subtitle" style="font-size:0.82rem">${state.daily.topicIdx + 1}/${topics.length}</span>
                <button type="button" class="tr-btn" style="padding:6px 10px;font-size:0.82rem" data-action="daily-topic-next"${state.daily.topicIdx <= 0 ? " disabled" : ""}>Новіша →</button>
              </div>
            ` : ""}
          </div>
          <h3 class="tr-title" style="font-size:1.38rem;margin-bottom:8px">${escapeHtml(t.title)}</h3>
          <p style="margin:0 0 14px;line-height:1.62;color:rgba(255,255,255,0.93)">${formatRichText(t.summary)}</p>
          ${keyPts ? `<ul class="tr-daily-list">${keyPts}</ul>` : ""}
          ${t.analogy ? `<div class="tr-daily-box"><strong>Аналогія:</strong> ${formatRichText(t.analogy)}</div>` : ""}
          ${t.example ? `<div class="tr-daily-box"><strong>Приклад:</strong> ${formatRichText(t.example)}</div>` : ""}
          ${t.practice_tip ? `<div class="tr-note-box" style="margin-top:10px"><strong>Практика на 5 хв:</strong> ${formatRichText(t.practice_tip)}</div>` : ""}
          ${relCardsHtml}
        </div>
      `;
    }

    const seed = Number(todayStr().replace(/-/g, ""));
    const idx = ((seed + state.daily.offset) % state.cards.length + state.cards.length) % state.cards.length;
    const card = state.cards[idx];
    return `
      ${aiSectionHtml}
      <div class="tr-glass tr-panel">
        <div class="tr-badges" style="margin-bottom:10px">
          <span class="tr-badge tr-badge-b1">Картка дня GoIT · ${escapeHtml(todayStr())}</span>
          <span class="tr-badge">${escapeHtml(card.blockCode)} · ${escapeHtml(card.id)}</span>
        </div>
        <div class="tr-card-term">${escapeHtml(card.term)}</div>
        <div class="tr-card-question" style="margin-bottom:16px">${formatRichText(card.q)}</div>
        ${state.daily.revealed ? `
          <div class="tr-explain" style="margin-bottom:16px">
            <div>${formatRichText(card.a)}</div>
            ${card.note ? `<div class="tr-note-box"><strong>Нотатка:</strong> ${formatRichText(card.note)}</div>` : ""}
          </div>
        ` : ""}
        <div class="tr-actions-group">
          <button type="button" class="tr-btn tr-btn-primary" data-action="daily-toggle">
            ${state.daily.revealed ? "Сховати відповідь" : "Показати розбір"}
          </button>
          <button type="button" class="tr-btn" data-action="daily-next">Інша картка ↻</button>
          <button type="button" class="tr-btn" data-action="lib-open-card" data-id="${escapeHtml(card.id)}">Тренувати в колоді →</button>
        </div>
      </div>
    `;
  }

  function render() {
    if (!state.container) return;

    if (state.loading) {
      state.container.innerHTML = `<div class="tr-root"><div class="tr-glass tr-empty">Завантаження бази флеш-карток…</div></div>`;
      return;
    }

    if (state.error) {
      state.container.innerHTML = `
        <div class="tr-root">
          <div class="tr-glass tr-empty">
            <h3 style="color:#fff;margin-bottom:8px">Не вдалося завантажити базу карток</h3>
            <p>${escapeHtml(state.error)}</p>
            <p style="margin-top:10px;font-size:0.86rem">Якщо сайт відкрито подвійним кліком (<code>file://</code>), запусти локальний сервер: <code>python3 -m http.server 8000</code> і відкрий <code>http://localhost:8000/#training</code>.</p>
          </div>
        </div>
      `;
      return;
    }

    syncDbStatsBodyClass();
    if (!state.loaded) return;

    const stats = computeStats();
    let bodyHtml = "";
    if (state.tab === "flashcards") bodyHtml = renderFlashcards();
    else if (state.tab === "quiz") bodyHtml = renderQuiz();
    else if (state.tab === "library") bodyHtml = renderLibrary();
    else bodyHtml = renderDaily();

    state.container.innerHTML = `
      <div class="tr-root">
        <div class="tr-header">
          <div>
            <h2 class="tr-title">Training · CyberSec GoIT</h2>
            <p class="tr-subtitle">${escapeHtml(state.meta && state.meta.title ? state.meta.title : "Блок 1 + Блок 2 · 95 карток")}</p>
          </div>
          <nav class="tr-subnav" aria-label="Режими тренування">
            <button type="button" class="tr-tab${state.tab === "flashcards" ? " active" : ""}" data-action="tab" data-tab="flashcards">Флеш-картки</button>
            <button type="button" class="tr-tab${state.tab === "quiz" ? " active" : ""}" data-action="tab" data-tab="quiz">Тести</button>
            <button type="button" class="tr-tab${state.tab === "library" ? " active" : ""}" data-action="tab" data-tab="library">База та прогрес</button>
            <button type="button" class="tr-tab${state.tab === "daily" ? " active" : ""}" data-action="tab" data-tab="daily">Тема дня</button>
          </nav>
        </div>
        ${state.notice ? `<div class="tr-banner">${escapeHtml(state.notice)}</div>` : ""}
        ${renderKpis(stats)}
        ${bodyHtml}
      </div>
    `;
  }

  function handleClick(e) {
    const target = e.target.closest("[data-action]");
    if (!target || !state.container.contains(target)) return;
    const action = target.dataset.action;

    if (action === "tab") {
      setTab(target.dataset.tab);
      return;
    }

    if (action === "fc-flip") {
      state.fc.flipped = !state.fc.flipped;
      render();
      return;
    }
    if (action === "fc-shuffle") {
      state.fc.shuffled = !state.fc.shuffled;
      state.fc.orderKey = "";
      render();
      return;
    }
    if (action === "fc-prev") {
      state.fc.index = Math.max(0, state.fc.index - 1);
      state.fc.flipped = false;
      render();
      return;
    }
    if (action === "fc-next") {
      const deck = getFlashcardDeck();
      state.fc.index = Math.min(deck.length - 1, state.fc.index + 1);
      state.fc.flipped = false;
      render();
      return;
    }
    if (action === "fc-rate") {
      const deck = getFlashcardDeck();
      const card = deck[state.fc.index];
      if (!card) return;
      recordSrs(card.id, target.dataset.quality);
      state.fc.flipped = false;
      if (state.fc.index < deck.length - 1) state.fc.index += 1;
      render();
      return;
    }
    if (action === "fc-reset-filters") {
      state.fc.block = "ALL";
      state.fc.module = "ALL";
      state.fc.status = "ALL";
      state.fc.orderKey = "";
      render();
      return;
    }

    if (action === "q-start") {
      startQuiz();
      return;
    }
    if (action === "q-answer") {
      if (state.quiz.selected !== null) return;
      const idx = Number(target.dataset.idx);
      const item = state.quiz.questions[state.quiz.qIdx];
      if (!item) return;
      const ok = idx === item.correctIdx;
      state.quiz.selected = idx;
      state.quiz.results.push({ id: item.card.id, ok });
      recordQuizAttempt(item.card.id, ok);
      render();
      return;
    }
    if (action === "q-next") {
      if (state.quiz.qIdx < state.quiz.questions.length - 1) {
        state.quiz.qIdx += 1;
        state.quiz.selected = null;
      } else {
        state.quiz.phase = "summary";
      }
      render();
      return;
    }
    if (action === "q-abort" || action === "q-setup") {
      state.quiz.phase = "setup";
      state.quiz.selected = null;
      render();
      return;
    }
    if (action === "q-retry-wrong") {
      const missed = state.quiz.results.filter((r) => !r.ok).map((r) => r.id);
      startQuiz(missed);
      return;
    }

    if (action === "lib-toggle-matrix") {
      state.lib.matrixOpen = !state.lib.matrixOpen;
      render();
      return;
    }
    if (action === "lib-toggle-list") {
      const showing = Boolean(state.lib.listOpen || state.lib.query.trim());
      if (showing) {
        state.lib.listOpen = false;
        state.lib.query = "";
      } else {
        state.lib.listOpen = true;
      }
      render();
      return;
    }
    if (action === "lib-toggle") {
      const id = target.dataset.id;
      state.lib.expandedId = state.lib.expandedId === id ? null : id;
      const listEl = state.container.querySelector('[data-role="lib-list"]');
      if (listEl) listEl.innerHTML = renderLibraryListHtml();
      return;
    }
    if (action === "lib-open-module") {
      state.fc.block = target.dataset.block || "ALL";
      state.fc.module = target.dataset.mod || "ALL";
      state.fc.status = "ALL";
      state.fc.orderKey = "";
      state.fc.index = 0;
      state.fc.flipped = false;
      setTab("flashcards");
      return;
    }
    if (action === "lib-open-card") {
      const id = target.dataset.id;
      state.fc.block = "ALL";
      state.fc.module = "ALL";
      state.fc.status = "ALL";
      state.fc.shuffled = false;
      state.fc.orderKey = "";
      const deck = getFlashcardDeck();
      const idx = deck.findIndex((c) => c.id === id);
      state.fc.index = idx >= 0 ? idx : 0;
      state.fc.flipped = false;
      setTab("flashcards");
      return;
    }
    if (action === "export-json") {
      exportProgress();
      return;
    }
    if (action === "import-json-trigger") {
      const input = state.container.querySelector('[data-role="import-input"]');
      if (input) input.click();
      return;
    }
    if (action === "reset-progress") {
      if (!state.resetArmed) {
        state.resetArmed = true;
        if (state.resetTimer) clearTimeout(state.resetTimer);
        state.resetTimer = setTimeout(() => {
          state.resetArmed = false;
          render();
        }, 5000);
        render();
        return;
      }
      state.resetArmed = false;
      if (state.resetTimer) clearTimeout(state.resetTimer);
      state.progress = createEmptyProgress();
      saveProgress();
      showNotice("Прогрес повністю скинуто.");
      return;
    }

    if (action === "daily-toggle") {
      state.daily.revealed = !state.daily.revealed;
      render();
      return;
    }
    if (action === "daily-next") {
      state.daily.offset += 1;
      state.daily.revealed = false;
      render();
      return;
    }
    if (action === "daily-topic-prev") {
      state.daily.topicIdx += 1;
      state.daily.revealedFc = {};
      render();
      return;
    }
    if (action === "daily-topic-next") {
      state.daily.topicIdx = Math.max(0, state.daily.topicIdx - 1);
      state.daily.revealedFc = {};
      render();
      return;
    }
    if (action === "daily-fc-toggle") {
      const id = target.dataset.id;
      state.daily.revealedFc[id] = !state.daily.revealedFc[id];
      render();
      return;
    }
    if (action === "exam-start") {
      const id = target.dataset.id;
      const found = (state.aiData.exams || []).find((ex) => ex.id === id);
      if (!found || !Array.isArray(found.questions) || found.questions.length === 0) return;
      state.exam = {
        active: found,
        qIdx: 0,
        selected: [],
        checked: false,
        results: [],
        done: false
      };
      render();
      return;
    }
    if (action === "exam-toggle-opt") {
      if (!state.exam.active || state.exam.checked) return;
      const idx = Number(target.dataset.idx);
      const qItem = state.exam.active.questions[state.exam.qIdx];
      const isMulti = Array.isArray(qItem.correct_indices) && qItem.correct_indices.length > 1;
      if (isMulti) {
        if (state.exam.selected.includes(idx)) {
          state.exam.selected = state.exam.selected.filter((x) => x !== idx);
        } else {
          state.exam.selected = state.exam.selected.concat([idx]);
        }
      } else {
        state.exam.selected = [idx];
      }
      render();
      return;
    }
    if (action === "exam-check") {
      if (!state.exam.active || state.exam.checked || state.exam.selected.length === 0) return;
      const qItem = state.exam.active.questions[state.exam.qIdx];
      const correct = (qItem.correct_indices || []).slice().sort((a, b) => a - b);
      const picked = state.exam.selected.slice().sort((a, b) => a - b);
      const ok = correct.length === picked.length && correct.every((v, i) => v === picked[i]);
      state.exam.checked = true;
      state.exam.results.push({ ok });
      render();
      return;
    }
    if (action === "exam-next") {
      if (!state.exam.active) return;
      if (state.exam.qIdx < state.exam.active.questions.length - 1) {
        state.exam.qIdx += 1;
        state.exam.selected = [];
        state.exam.checked = false;
      } else {
        state.exam.done = true;
      }
      render();
      return;
    }
    if (action === "exam-close") {
      state.exam.active = null;
      render();
    }
  }

  function handleChange(e) {
    const role = e.target.dataset.role;
    if (!role) return;

    if (role === "fc-block") {
      state.fc.block = e.target.value;
      state.fc.module = "ALL";
      state.fc.orderKey = "";
      render();
    } else if (role === "fc-module") {
      state.fc.module = e.target.value;
      state.fc.orderKey = "";
      render();
    } else if (role === "fc-status") {
      state.fc.status = e.target.value;
      state.fc.orderKey = "";
      render();
    } else if (role === "q-block") {
      state.quiz.block = e.target.value;
      state.quiz.module = "ALL";
      render();
    } else if (role === "q-module") {
      state.quiz.module = e.target.value;
    } else if (role === "q-mode") {
      state.quiz.mode = e.target.value;
    } else if (role === "q-count") {
      state.quiz.count = Number(e.target.value);
    } else if (role === "lib-block") {
      state.lib.block = e.target.value;
      if (e.target.value !== "ALL") state.lib.listOpen = true;
      render();
    } else if (role === "lib-status") {
      state.lib.status = e.target.value;
      if (e.target.value !== "ALL") state.lib.listOpen = true;
      render();
    } else if (role === "import-input") {
      const file = e.target.files && e.target.files[0];
      importProgressFile(file);
      e.target.value = "";
    }
  }

  function handleInput(e) {
    if (e.target.dataset.role !== "lib-search") return;
    state.lib.query = e.target.value;
    const matches = getLibraryMatches();
    const shouldShow = Boolean(state.lib.listOpen || state.lib.query.trim());
    const toggleBtn = state.container.querySelector('[data-action="lib-toggle-list"]');
    if (toggleBtn) {
      toggleBtn.setAttribute("aria-expanded", shouldShow ? "true" : "false");
      const title = toggleBtn.querySelector("h3");
      if (title) title.textContent = `Теми та картки (${matches.length})`;
      const badge = toggleBtn.querySelector(".tr-badge");
      if (badge) badge.textContent = shouldShow ? "Згорнути ▲" : "Розгорнути ▼";
    }
    const listEl = state.container.querySelector('[data-role="lib-list"]');
    if (listEl) {
      if (shouldShow) {
        listEl.style.marginTop = "14px";
        listEl.innerHTML = renderLibraryListHtml();
      } else {
        listEl.style.marginTop = "";
        listEl.innerHTML = "";
      }
    }
  }

  function handleKeydown(e) {
    if (!state.visible || !state.loaded) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const tag = e.target && e.target.tagName;
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;

    if (state.tab === "flashcards") {
      const deck = getFlashcardDeck();
      if (deck.length === 0) return;
      if (e.code === "Space") {
        e.preventDefault();
        state.fc.flipped = !state.fc.flipped;
        render();
      } else if (e.key === "ArrowRight") {
        if (state.fc.index < deck.length - 1) {
          state.fc.index += 1;
          state.fc.flipped = false;
          render();
        }
      } else if (e.key === "ArrowLeft") {
        if (state.fc.index > 0) {
          state.fc.index -= 1;
          state.fc.flipped = false;
          render();
        }
      } else if (state.fc.flipped && ["1", "2", "3", "4"].includes(e.key)) {
        const map = { 1: "again", 2: "hard", 3: "good", 4: "easy" };
        const card = deck[state.fc.index];
        if (!card) return;
        recordSrs(card.id, map[e.key]);
        state.fc.flipped = false;
        if (state.fc.index < deck.length - 1) state.fc.index += 1;
        render();
      }
    } else if (state.tab === "quiz" && state.quiz.phase === "running") {
      const item = state.quiz.questions[state.quiz.qIdx];
      if (!item) return;
      if (state.quiz.selected === null && ["1", "2", "3", "4"].includes(e.key)) {
        const idx = Number(e.key) - 1;
        if (idx < item.opts.length) {
          const ok = idx === item.correctIdx;
          state.quiz.selected = idx;
          state.quiz.results.push({ id: item.card.id, ok });
          recordQuizAttempt(item.card.id, ok);
          render();
        }
      } else if (state.quiz.selected !== null && (e.key === "Enter" || e.code === "Space")) {
        e.preventDefault();
        if (state.quiz.qIdx < state.quiz.questions.length - 1) {
          state.quiz.qIdx += 1;
          state.quiz.selected = null;
        } else {
          state.quiz.phase = "summary";
        }
        render();
      }
    }
  }

  function bindEvents() {
    if (state.bound || !state.container) return;
    state.bound = true;
    state.container.addEventListener("click", handleClick);
    state.container.addEventListener("change", handleChange);
    state.container.addEventListener("input", handleInput);
    document.addEventListener("keydown", handleKeydown);
  }

  async function ensureLoaded() {
    if (state.loaded || state.loading) return;
    state.loading = true;
    state.error = null;
    render();
    try {
      const res = await fetch(DATA_URL, { cache: "no-cache" });
      if (!res.ok) throw new Error(`HTTP ${res.status} (${DATA_URL})`);
      const json = await res.json();
      if (!json || !Array.isArray(json.cards)) {
        throw new Error("Невірна структура JSON: відсутній масив cards");
      }
      state.meta = json.meta || {};
      state.cards = json.cards;
      try {
        const aiRes = await fetch(TRAINING_DATA_URL, { cache: "no-cache" });
        if (aiRes.ok) {
          const aiJson = await aiRes.json();
          if (aiJson && typeof aiJson === "object") {
            state.aiData = {
              daily_topics: Array.isArray(aiJson.daily_topics) ? aiJson.daily_topics.slice().reverse() : [],
              flashcards: Array.isArray(aiJson.flashcards) ? aiJson.flashcards : [],
              exams: Array.isArray(aiJson.exams) ? aiJson.exams.slice().reverse() : []
            };
          }
        }
      } catch {
        // Optional AI data file; ignore if missing or invalid
      }
      state.loaded = true;
    } catch (err) {
      state.error = err && err.message ? err.message : String(err);
    } finally {
      state.loading = false;
      render();
    }
  }

  window.TrainingApp = {
    init(container, hash) {
      state.container = container;
      state.progress = loadProgress();
      state.visible = true;
      state.tab = parseTabFromHash(hash);
      bindEvents();
      ensureLoaded();
    },
    onShow(hash) {
      state.visible = true;
      state.tab = parseTabFromHash(hash);
      if (!state.loaded && !state.loading) {
        ensureLoaded();
      } else {
        render();
      }
    },
    onHide() {
      state.visible = false;
      syncDbStatsBodyClass();
    }
  };
})();
