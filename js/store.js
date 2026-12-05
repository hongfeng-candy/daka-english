/* 本地数据层：所有数据存在浏览器 localStorage，key 固定，导出/导入即整包 JSON */
(function () {
  const KEY = "daka_v1";

  const defaults = () => ({
    words: {},      // 生词本 { word: {w, ph, tr, addedAt, stage, nextReview, right, wrong} }
    read: {},       // 已读短文 { articleId: timestamp }
    checkins: {},   // 打卡 { 'YYYY-MM-DD': true }
    durations: {},  // 学习时长 { 'YYYY-MM-DD': 秒 }
    tasks: {},      // 每日任务 { 'YYYY-MM-DD': { high:{done,seconds,extraMin}, low:{...}, test:{done,points} } }
    timers: {       // 计时器（整理 / 健身 / 祈禳）
      high:    { running: false, startedAt: 0, accumulated: 0, dateKey: "" },
      low:     { running: false, startedAt: 0, accumulated: 0, dateKey: "" },
      fitness: { running: false, startedAt: 0, accumulated: 0, dateKey: "" },
      prayer:  { running: false, startedAt: 0, accumulated: 0, dateKey: "" }
    },
    sessions: [],   // 整理成果 [{id,date,type,seconds,summary,fileKey,fileName,createdAt}]
    memos: [],      // 备忘录 [{id,text,remindAt,done,createdAt}]
    ledger: [],     // 记账 [{id,amount,use,type,date,createdAt}]
    settings: {
      rate: 0.95,
      voice: "",
      reminderEnabled: false,
      reminderTime: "20:00",
      lastReminder: "",
      standards: { high: 20, low: 20, fitness: 20, prayer: 10 }
    }
  });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      const d = JSON.parse(raw);
      const base = defaults();
      return Object.assign(base, d, {
        settings: Object.assign(base.settings, d.settings || {}),
        timers: {
          high: Object.assign(base.timers.high, (d.timers || {}).high || {}),
          low: Object.assign(base.timers.low, (d.timers || {}).low || {}),
          fitness: Object.assign(base.timers.fitness, (d.timers || {}).fitness || {}),
          prayer: Object.assign(base.timers.prayer, (d.timers || {}).prayer || {})
        }
      });
    } catch (e) {
      return defaults();
    }
  }

  let data = load();

  const Store = {
    get data() { return data; },

    save() {
      try { localStorage.setItem(KEY, JSON.stringify(data)); }
      catch (e) { console.warn("保存失败", e); }
      try { window.dispatchEvent(new CustomEvent("daka:save")); } catch (e) { /* ignore */ }
    },

    /* ---------- 日期 ---------- */
    todayKey(d) {
      const t = d || new Date();
      const p = n => String(n).padStart(2, "0");
      return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    },

    /* ---------- 打卡 ---------- */
    checkin() { return this.checkinOn(this.todayKey()); },
    checkinOn(key) {
      const k = key || this.todayKey();
      if (data.checkins[k]) return false;
      data.checkins[k] = true;
      this.save();
      return true;
    },
    isCheckedToday() { return !!data.checkins[this.todayKey()]; },
    totalCheckins() { return Object.keys(data.checkins).length; },
    streak() {
      let n = 0;
      const d = new Date();
      // 如果今天没打卡，从昨天开始数
      if (!data.checkins[this.todayKey(d)]) d.setDate(d.getDate() - 1);
      while (data.checkins[this.todayKey(d)]) {
        n++;
        d.setDate(d.getDate() - 1);
      }
      return n;
    },

    /* ---------- 阅读 ---------- */
    markRead(id) {
      if (data.read[id]) return false;
      data.read[id] = Date.now();
      this.save();
      return true;
    },
    isRead(id) { return !!data.read[id]; },
    readCount() { return Object.keys(data.read).length; },

    /* ---------- 生词本 ---------- */
    hasWord(w) { return !!data.words[w]; },
    addWord(w, ph, tr) {
      if (data.words[w]) return false;
      data.words[w] = {
        w, ph, tr,
        addedAt: Date.now(),
        stage: 0,
        nextReview: Date.now(),
        right: 0,
        wrong: 0
      };
      this.save();
      return true;
    },
    removeWord(w) { delete data.words[w]; this.save(); },
    wordsCount() { return Object.keys(data.words).length; },
    wordList() {
      return Object.values(data.words).sort((a, b) => b.addedAt - a.addedAt);
    },
    dueWords(limit) {
      const now = Date.now();
      const due = Object.values(data.words)
        .filter(x => (x.nextReview || 0) <= now)
        .sort((a, b) => (a.nextReview || 0) - (b.nextReview || 0));
      return due.slice(0, limit || 10);
    },
    reviewResult(w, known) {
      const item = data.words[w];
      if (!item) return;
      const spans = [1, 2, 4, 7, 15, 30, 60]; // 天
      if (known) {
        item.stage = Math.min((item.stage || 0) + 1, spans.length - 1);
        item.right = (item.right || 0) + 1;
      } else {
        item.stage = 0;
        item.wrong = (item.wrong || 0) + 1;
      }
      const days = spans[item.stage] || 1;
      item.nextReview = Date.now() + days * 86400000;
      this.save();
    },

    /* ---------- 学习时长 ---------- */
    addDuration(sec) {
      if (!sec || sec < 0) return;
      const k = this.todayKey();
      data.durations[k] = (data.durations[k] || 0) + sec;
      this.save();
    },
    durationOf(key) { return data.durations[key] || 0; },
    todayDuration() { return this.durationOf(this.todayKey()); },
    totalDuration() {
      return Object.values(data.durations).reduce((a, b) => a + b, 0);
    },

    /* ---------- 每日任务 ---------- */
    taskDay(key) {
      const k = key || this.todayKey();
      if (!data.tasks[k]) data.tasks[k] = {};
      return data.tasks[k];
    },
    taskOf(type, key) {
      const d = data.tasks[key || this.todayKey()];
      return (d && d[type]) || null;
    },
    setTask(type, obj, key) {
      const d = this.taskDay(key);
      d[type] = Object.assign({}, d[type] || {}, obj);
      this.save();
    },
    /* 英语：当天读了几篇，超出 1 篇即超额 */
    englishInfo(key) {
      const k = key || this.todayKey();
      let count = 0;
      Object.keys(data.read).forEach(id => {
        const ts = data.read[id];
        if (ts && this.todayKey(new Date(ts)) === k) count++;
      });
      return { count, done: count > 0, extra: Math.max(0, count - 1) };
    },
    /* 四个任务统一状态：done / 超额数值 */
    taskSummary(type, key) {
      const k = key || this.todayKey();
      if (type === "english") return this.englishInfo(k);
      if (type === "test") {
        const t = this.taskOf("test", k) || {};
        const points = t.points || 0;
        return { done: points > 0, points, extra: Math.max(0, points - 1) };
      }
      const t = this.taskOf(type, k) || {};
      const minutes = Math.round((t.seconds || 0) / 60);
      const standard = this.standardOf(type);
      return { done: !!t.done, minutes, standard, extraMin: Math.max(0, minutes - standard) };
    },

    /* ---------- 整理计时器 ---------- */
    timerOf(type) {
      if (!data.timers[type]) {
        data.timers[type] = { running: false, startedAt: 0, accumulated: 0, dateKey: "" };
      }
      return data.timers[type];
    },
    timerSeconds(type) {
      const t = this.timerOf(type);
      return Math.max(0, Math.round((t.accumulated || 0) +
        (t.running ? (Date.now() - (t.startedAt || Date.now())) / 1000 : 0)));
    },
    startTimer(type) {
      const t = this.timerOf(type);
      if (t.running) return;
      t.running = true;
      t.startedAt = Date.now();
      t.dateKey = this.todayKey();
      this.save();
    },
    pauseTimer(type) {
      const t = this.timerOf(type);
      if (!t.running) return;
      t.accumulated = (t.accumulated || 0) + (Date.now() - t.startedAt) / 1000;
      t.running = false;
      t.startedAt = 0;
      this.save();
    },
    resetTimer(type) {
      data.timers[type] = { running: false, startedAt: 0, accumulated: 0, dateKey: "" };
      this.save();
    },
    resetTimersIfNewDay() {
      ["high", "low", "fitness", "prayer"].forEach(type => {
        const t = this.timerOf(type);
        if (t.dateKey && t.dateKey !== this.todayKey()) this.resetTimer(type);
      });
    },

    /* ---------- 整理成果 ---------- */
    addSession(s) {
      s.id = "s" + Date.now() + Math.random().toString(36).slice(2, 6);
      s.createdAt = Date.now();
      data.sessions.unshift(s);
      this.save();
      return s;
    },
    sessionsOf(key) {
      return data.sessions.filter(x => x.date === (key || this.todayKey()));
    },
    removeSession(id) {
      data.sessions = data.sessions.filter(x => x.id !== id);
      this.save();
    },

    /* ---------- 备忘录 ---------- */
    addMemo(text, remindAt) {
      const m = {
        id: "m" + Date.now() + Math.random().toString(36).slice(2, 6),
        text, remindAt: remindAt || "", done: false, createdAt: Date.now()
      };
      data.memos.unshift(m);
      this.save();
      return m;
    },
    updateMemo(id, patch) {
      const m = data.memos.find(x => x.id === id);
      if (m) { Object.assign(m, patch); this.save(); }
    },
    removeMemo(id) {
      data.memos = data.memos.filter(x => x.id !== id);
      this.save();
    },
    pendingMemos() {
      const now = Date.now();
      return data.memos.filter(m => !m.done && m.remindAt && new Date(m.remindAt).getTime() <= now);
    },

    /* ---------- 记账 ---------- */
    addLedger(item) {
      item.id = "l" + Date.now() + Math.random().toString(36).slice(2, 6);
      item.createdAt = Date.now();
      data.ledger.unshift(item);
      this.save();
      return item;
    },
    removeLedger(id) {
      data.ledger = data.ledger.filter(x => x.id !== id);
      this.save();
    },
    ledgerOfMonth(month) {
      return data.ledger.filter(x => String(x.date || "").slice(0, 7) === month);
    },

    /* ---------- 设置 ---------- */
    settings() { return data.settings; },
    setSetting(k, v) { data.settings[k] = v; this.save(); },

    /* ---------- 任务目标时间（分钟） ---------- */
    standardOf(type) {
      const base = defaults().settings.standards;
      const cur = data.settings.standards || {};
      const n = Number(cur[type]);
      return n > 0 ? n : (base[type] || 20);
    },
    setStandard(type, min) {
      data.settings.standards = Object.assign(
        {}, defaults().settings.standards, data.settings.standards || {});
      data.settings.standards[type] = min;
      this.save();
    },

    /* ---------- 备份 ---------- */
    exportJSON() {
      return JSON.stringify({ app: "daka", version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
    },
    importJSON(text) {
      const obj = JSON.parse(text);
      const d = obj && obj.data ? obj.data : obj;
      if (!d || typeof d !== "object" || !d.words) throw new Error("文件格式不正确");
      const base = defaults();
      data = Object.assign(base, d, {
        settings: Object.assign(base.settings, d.settings || {}),
        timers: {
          high: Object.assign(base.timers.high, (d.timers || {}).high || {}),
          low: Object.assign(base.timers.low, (d.timers || {}).low || {}),
          fitness: Object.assign(base.timers.fitness, (d.timers || {}).fitness || {}),
          prayer: Object.assign(base.timers.prayer, (d.timers || {}).prayer || {})
        }
      });
      this.save();
    },
    /* 用云端数据整包替换本机数据（不校验 app 包装层） */
    applyRemote(d) {
      if (!d || typeof d !== "object" || !d.words) throw new Error("云端数据格式不正确");
      const base = defaults();
      data = Object.assign(base, d, {
        settings: Object.assign(base.settings, d.settings || {}),
        timers: {
          high: Object.assign(base.timers.high, (d.timers || {}).high || {}),
          low: Object.assign(base.timers.low, (d.timers || {}).low || {}),
          fitness: Object.assign(base.timers.fitness, (d.timers || {}).fitness || {}),
          prayer: Object.assign(base.timers.prayer, (d.timers || {}).prayer || {})
        }
      });
      this.save();
    },
    reset() {
      data = defaults();
      localStorage.removeItem(KEY);
    }
  };

  window.Store = Store;
})();