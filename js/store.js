/* 本地数据层：所有数据存在浏览器 localStorage，key 固定，导出/导入即整包 JSON */
(function () {
  const KEY = "daka_v1";

  const defaults = () => ({
    words: {},      // 生词本 { word: {w, ph, tr, addedAt, stage, nextReview, right, wrong} }
    read: {},       // 已读短文 { articleId: timestamp }
    checkins: {},   // 打卡 { 'YYYY-MM-DD': true }
    durations: {},  // 学习时长 { 'YYYY-MM-DD': 秒 }
    settings: {
      rate: 0.95,
      voice: "",
      reminderEnabled: false,
      reminderTime: "20:00",
      lastReminder: ""
    }
  });

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      if (!raw) return defaults();
      const d = JSON.parse(raw);
      return Object.assign(defaults(), d, {
        settings: Object.assign(defaults().settings, d.settings || {})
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
    },

    /* ---------- 日期 ---------- */
    todayKey(d) {
      const t = d || new Date();
      const p = n => String(n).padStart(2, "0");
      return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`;
    },

    /* ---------- 打卡 ---------- */
    checkin() {
      const k = this.todayKey();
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

    /* ---------- 设置 ---------- */
    settings() { return data.settings; },
    setSetting(k, v) { data.settings[k] = v; this.save(); },

    /* ---------- 备份 ---------- */
    exportJSON() {
      return JSON.stringify({ app: "daka", version: 1, exportedAt: new Date().toISOString(), data }, null, 2);
    },
    importJSON(text) {
      const obj = JSON.parse(text);
      const d = obj && obj.data ? obj.data : obj;
      if (!d || typeof d !== "object" || !d.words) throw new Error("文件格式不正确");
      data = Object.assign(defaults(), d, {
        settings: Object.assign(defaults().settings, d.settings || {})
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