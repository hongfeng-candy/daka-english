(function () {
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const ARTICLES = window.ARTICLES || [];

  /* 词典体积较大，按需加载，避免阻塞首屏 */
  function dict() { return window.__DICT || {}; }
  let dictLoading = false, dictCallbacks = [];
  function loadDict(cb) {
    if (window.__DICT && Object.keys(window.__DICT).length) { if (cb) cb(); return; }
    if (cb) dictCallbacks.push(cb);
    if (dictLoading) return;
    dictLoading = true;
    const s = document.createElement("script");
    s.src = "data/dict.js";
    s.async = true;
    s.onload = () => {
      dictLoading = false;
      const cbs = dictCallbacks.slice();
      dictCallbacks = [];
      cbs.forEach(fn => { try { fn(); } catch (e) { /* ignore */ } });
    };
    s.onerror = () => { dictLoading = false; dictCallbacks = []; };
    document.head.appendChild(s);
  }

  /* ========== 通用 ========== */
  let toastTimer = null;
  function toast(msg) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add("hidden"), 1800);
  }

  /* ========== 词典查询 ========== */
  function candidates(w) {
    const out = [w];
    if (w.endsWith("'s")) out.push(w.slice(0, -2));
    if (w.endsWith("ies")) out.push(w.slice(0, -3) + "y");
    if (w.endsWith("ied")) out.push(w.slice(0, -3) + "y");
    if (w.endsWith("es")) out.push(w.slice(0, -2));
    if (w.endsWith("s")) out.push(w.slice(0, -1));
    if (w.endsWith("ed")) {
      out.push(w.slice(0, -2));
      out.push(w.slice(0, -1));
      const s = w.slice(0, -2);
      if (s.length > 2 && s[s.length - 1] === s[s.length - 2]) out.push(s.slice(0, -1));
    }
    if (w.endsWith("ing")) {
      out.push(w.slice(0, -3));
      out.push(w.slice(0, -3) + "e");
      const s = w.slice(0, -3);
      if (s.length > 2 && s[s.length - 1] === s[s.length - 2]) out.push(s.slice(0, -1));
    }
    if (w.endsWith("er")) { out.push(w.slice(0, -2)); out.push(w.slice(0, -1)); }
    if (w.endsWith("est")) { out.push(w.slice(0, -3)); out.push(w.slice(0, -2)); }
    if (w.endsWith("ly")) out.push(w.slice(0, -2));
    return out;
  }

  function lookup(raw) {
    const DICT = dict();
    const w = String(raw).toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, "");
    if (!w) return null;
    let key = w, entry = DICT[w];
    if (typeof entry === "string") { key = entry; entry = DICT[entry]; }
    if (!entry) {
      for (const c of candidates(w)) {
        const e = DICT[c];
        if (Array.isArray(e)) { key = c; entry = e; break; }
        if (typeof e === "string") {
          const e2 = DICT[e];
          if (Array.isArray(e2)) { key = e; entry = e2; break; }
        }
      }
    }
    if (!entry) return { word: w, ph: "", tr: "", found: false };
    return { word: key, ph: entry[0] || "", tr: entry[1] || "", found: true };
  }

  /* ========== 朗读 ========== */
  let voices = [];
  function loadVoices() {
    voices = speechSynthesis.getVoices().filter(v => v.lang && v.lang.toLowerCase().startsWith("en"));
    fillVoiceSelect();
  }
  function fillVoiceSelect() {
    const sel = $("#voiceSelect");
    if (!sel) return;
    const cur = Store.settings().voice;
    sel.innerHTML = "";
    voices.forEach(v => {
      const o = document.createElement("option");
      o.value = v.voiceURI;
      o.textContent = `${v.name} (${v.lang})`;
      if (v.voiceURI === cur) o.selected = true;
      sel.appendChild(o);
    });
  }
  function pickVoice() {
    const uri = Store.settings().voice;
    if (uri) {
      const v = voices.find(x => x.voiceURI === uri);
      if (v) return v;
    }
    return voices.find(v => /en-US/i.test(v.lang)) || voices[0] || null;
  }
  function speak(text, rate) {
    if (!("speechSynthesis" in window)) { toast("当前浏览器不支持朗读"); return; }
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.rate = rate || Store.settings().rate || 0.95;
    const v = pickVoice();
    if (v) u.voice = v;
    speechSynthesis.speak(u);
  }

  /* ========== 学习时长 ========== */
  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec + " 秒";
    const m = Math.round(sec / 60);
    if (m < 60) return m + " 分钟";
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h} 小时 ${mm} 分` : `${h} 小时`;
  }

  function tickDuration() {
    if (document.hidden) return;                       // 页面不可见时不计时
    if ($("#view-read").classList.contains("hidden")) return; // 只有阅读页计时
    Store.addDuration(10);
    updateTodayDuration();
  }

  function updateTodayDuration() {
    const el = $("#todayDuration");
    if (el) el.textContent = `今日已学 ${fmtDuration(Store.todayDuration())}`;
  }

  /* ========== 阅读 ========== */
  let currentIndex = 0;

  function initArticleIndex() {
    const firstUnread = ARTICLES.findIndex(a => !Store.isRead(a.id));
    currentIndex = firstUnread >= 0 ? firstUnread : Math.max(0, ARTICLES.length - 1);
  }

  function renderArticle() {
    const a = ARTICLES[currentIndex];
    if (!a) return;
    $("#artTitle").textContent = a.title;
    $("#artLevel").textContent = a.level;
    const plain = a.paragraphs.join(" ");
    const words = plain.match(/[A-Za-z][A-Za-z'-]*/g) || [];
    const uniq = new Set(words.map(w => w.toLowerCase()));
    $("#artWords").textContent = `${uniq.size} 词`;
    $("#artNewWord").textContent = `${a.newWords.length} 个重点词`;
    $("#artIndexText").textContent = `${currentIndex + 1} / ${ARTICLES.length}`;

    const body = $("#artBody");
    body.innerHTML = "";
    const newSet = new Set(a.newWords.map(w => w.toLowerCase()));

    a.paragraphs.forEach(p => {
      const el = document.createElement("p");
      const parts = p.split(/([A-Za-z][A-Za-z'-]*)/g);
      parts.forEach(part => {
        if (/^[A-Za-z]/.test(part)) {
          const span = document.createElement("span");
          span.className = "w";
          span.textContent = part;
          const lw = part.toLowerCase();
          if (newSet.has(lw)) span.classList.add("new");
          const info = lookup(lw);
          if (info && info.found && Store.hasWord(info.word)) span.classList.add("saved");
          span.dataset.w = part;
          el.appendChild(span);
        } else if (part) {
          el.appendChild(document.createTextNode(part));
        }
      });
      body.appendChild(el);
    });

    // 进度
    const readCount = Store.readCount();
    const pct = Math.round((readCount / ARTICLES.length) * 100);
    $("#readProgress").style.width = pct + "%";
    $("#readProgressText").textContent = `已读 ${readCount}/${ARTICLES.length} 篇`;

    const done = Store.isRead(a.id);
    const btn = $("#btnDone");
    btn.textContent = done ? "本篇已读完 ✓" : "读完了，打卡";
    btn.disabled = done;

    $("#btnPrev").disabled = currentIndex === 0;
    $("#btnNext").disabled = currentIndex === ARTICLES.length - 1;
    $("#btnPrev").style.opacity = currentIndex === 0 ? ".4" : "1";
    $("#btnNext").style.opacity = currentIndex === ARTICLES.length - 1 ? ".4" : "1";

    updateTodayDuration();
  }

  /* ========== 查词抽屉 ========== */
  let sheetWord = null;
  function openSheet(raw) {
    if (!(window.__DICT && Object.keys(window.__DICT).length)) {
      $("#shWord").textContent = raw;
      $("#shPhonetic").textContent = "";
      $("#shMeaning").textContent = "词库加载中，请稍候…";
      $("#shAdd").disabled = true;
      $("#wordSheet").classList.remove("hidden");
      loadDict(() => {
        $("#wordSheet").classList.add("hidden");
        renderArticle();
        openSheet(raw);
      });
      return;
    }
    const info = lookup(raw);
    if (!info) return;
    sheetWord = info;
    $("#shWord").textContent = info.word;
    $("#shPhonetic").textContent = info.ph ? `/${info.ph.replace(/^\/|\/$/g, "")}/` : "";
    $("#shMeaning").textContent = info.found ? info.tr : "词库暂未收录这个词";
    const btn = $("#shAdd");
    if (Store.hasWord(info.word)) {
      btn.textContent = "已在生词本 ✓";
      btn.disabled = true;
    } else {
      btn.textContent = "加入生词本";
      btn.disabled = false;
    }
    $("#wordSheet").classList.remove("hidden");
    speak(info.word);
  }
  function closeSheet() {
    $("#wordSheet").classList.add("hidden");
    speechSynthesis.cancel();
  }

  /* ========== 生词本 ========== */
  function renderWords() {
    const list = Store.wordList();
    const ul = $("#wordsList");
    ul.innerHTML = "";
    $("#wordsEmpty").classList.toggle("hidden", list.length > 0);

    const due = Store.dueWords(999).length;
    $("#wordsStats").innerHTML =
      `<span>共 <b>${list.length}</b> 个</span><span>待复习 <b>${due}</b> 个</span>`;

    list.forEach(item => {
      const li = document.createElement("li");
      li.className = "word-item";
      li.innerHTML = `
        <div class="wi-main" data-w="${item.w}">
          <span class="wi-word">${item.w}</span>
          <span class="wi-ph">${item.ph ? "/" + item.ph + "/" : ""}</span>
          <div class="wi-meaning">${item.tr || "—"}</div>
        </div>
        <div class="wi-tools">
          <button class="btn-icon" data-speak="${item.w}" title="发音">🔊</button>
          <button class="btn-icon" data-del="${item.w}" title="删除">🗑</button>
        </div>`;
      ul.appendChild(li);
    });
  }

  /* ========== 复习 ========== */
  let reviewQueue = [], reviewIdx = 0;
  function startReview() {
    reviewQueue = Store.dueWords(10);
    if (!reviewQueue.length) {
      if (Store.wordsCount() === 0) toast("生词本还是空的，先去阅读吧");
      else toast("今天的复习都完成啦");
      return;
    }
    reviewIdx = 0;
    $("#reviewMask").classList.remove("hidden");
    showReviewCard();
  }
  function showReviewCard() {
    const item = reviewQueue[reviewIdx];
    if (!item) { endReview(); return; }
    $("#rvIndex").textContent = `第 ${reviewIdx + 1} / ${reviewQueue.length} 个`;
    $("#rvWord").textContent = item.w;
    $("#rvPhonetic").textContent = item.ph ? `/${item.ph}/` : "";
    $("#rvMeaning").textContent = item.tr || "—";
    $("#rvMeaning").classList.add("hidden");
    $("#rvReveal").classList.remove("hidden");
    $("#rvActions").classList.add("hidden");
    speak(item.w);
  }
  function endReview() {
    $("#reviewMask").classList.add("hidden");
    toast("本轮复习完成");
    renderWords();
  }

  /* ========== 打卡 ========== */
  function refreshCheckinUI() {
    const done = Store.isCheckedToday();
    const btn = $("#btnCheckin");
    btn.textContent = done ? "今日已打卡 ✓" : "今日打卡";
    btn.classList.toggle("done", done);
    $("#streakBadge").textContent = `🔥 ${Store.streak()} 天`;
  }

  function doCheckin(fromRead) {
    const ok = Store.checkin();
    refreshCheckinUI();
    renderStats();
    renderCalendar();
    if (ok) toast(fromRead ? "读完啦，打卡成功！" : "打卡成功！");
    else if (fromRead) toast("本篇读完，今天已经打过卡了");
    else toast("今天已经打过卡了");
  }

  /* ========== 统计 ========== */
  function vocabSize() {
    const set = new Set();
    Object.keys(Store.data.read).forEach(id => {
      const a = ARTICLES.find(x => String(x.id) === String(id));
      if (!a) return;
      (a.paragraphs.join(" ").toLowerCase().match(/[a-z][a-z'-]*/g) || []).forEach(w => set.add(w));
    });
    return set.size;
  }
  function renderStats() {
    $("#stStreak").textContent = Store.streak();
    $("#stTotal").textContent = Store.totalCheckins();
    $("#stRead").textContent = Store.readCount();
    $("#stWords").textContent = Store.wordsCount();
    $("#stTodayMin").textContent = Math.round(Store.todayDuration() / 60);
    $("#stTotalMin").textContent = (Store.totalDuration() / 3600).toFixed(1);
  }

  /* ========== 时长图表 ========== */
  function renderDurationChart() {
    const box = $("#durationChart");
    if (!box) return;
    box.innerHTML = "";
    const now = new Date();
    const todayKey = Store.todayKey();
    const week = ["日", "一", "二", "三", "四", "五", "六"];
    const days = [];
    let max = 0;
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = Store.todayKey(d);
      const sec = Store.durationOf(key);
      max = Math.max(max, sec);
      days.push({ d, key, sec });
    }

    days.forEach(({ d, key, sec }) => {
      const pct = max > 0 ? Math.max(sec > 0 ? 6 : 0, (sec / max) * 100) : 0;
      const col = document.createElement("div");
      col.className = "dur-col" + (key === todayKey ? " today" : "");
      col.innerHTML = `
        <span class="dur-val">${sec >= 60 ? Math.round(sec / 60) + "′" : (sec > 0 ? "<1′" : "")}</span>
        <div class="dur-bar-wrap"><div class="dur-bar" style="height:${pct}%"></div></div>
        <span class="dur-day">${key === todayKey ? "今天" : "周" + week[d.getDay()]}</span>`;
      box.appendChild(col);
    });

    $("#durTotal").textContent =
      `累计 ${fmtDuration(Store.totalDuration())} · 今日 ${fmtDuration(Store.todayDuration())}`;
  }

  /* ========== 日历 ========== */
  let calCursor = new Date();
  function renderCalendar() {
    const y = calCursor.getFullYear(), m = calCursor.getMonth();
    $("#calTitle").textContent = `${y} 年 ${m + 1} 月`;
    const box = $("#calendar");
    box.innerHTML = "";
    ["日", "一", "二", "三", "四", "五", "六"].forEach(d => {
      const e = document.createElement("div");
      e.className = "cal-dow";
      e.textContent = d;
      box.appendChild(e);
    });
    const firstDay = new Date(y, m, 1).getDay();
    const days = new Date(y, m + 1, 0).getDate();
    const todayKey = Store.todayKey();
    for (let i = 0; i < firstDay; i++) {
      const e = document.createElement("div");
      e.className = "cal-day blank";
      box.appendChild(e);
    }
    for (let d = 1; d <= days; d++) {
      const e = document.createElement("div");
      e.className = "cal-day";
      e.textContent = d;
      const key = Store.todayKey(new Date(y, m, d));
      if (Store.data.checkins[key]) e.classList.add("on");
      if (key === todayKey) e.classList.add("today");
      if (new Date(y, m, d) > new Date()) e.classList.add("future");
      box.appendChild(e);
    }
  }

  /* ========== 视图切换 ========== */
  function switchView(name) {
    $$(".view").forEach(v => v.classList.add("hidden"));
    const el = $("#view-" + name);
    if (el) el.classList.remove("hidden");
    $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
    if (name === "words") renderWords();
    if (name === "checkin") { renderStats(); renderDurationChart(); renderCalendar(); }
    if (name === "read") updateTodayDuration();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ========== 每日提醒 ========== */
  function updateNotifyState() {
    const el = $("#notifyState");
    const btn = $("#btnNotifyPerm");
    if (!el || !btn) return;
    if (!("Notification" in window)) {
      el.textContent = "当前浏览器不支持系统通知，到点只会在页面内提醒。";
      btn.style.display = "none";
      return;
    }
    const p = Notification.permission;
    btn.style.display = p === "granted" ? "none" : "";
    el.textContent = p === "granted"
      ? "系统通知已开启，切到后台也能收到提醒。"
      : p === "denied"
        ? "系统通知已被拒绝，只能在页面内提醒。可在浏览器设置里重新允许。"
        : "系统通知未开启，目前只能页面内提醒。可点上方按钮开启。";
  }

  function requestNotify() {
    if (!("Notification" in window)) { toast("当前浏览器不支持系统通知"); return; }
    Notification.requestPermission().then(updateNotifyState);
  }

  function initReminderUI() {
    const s = Store.settings();
    const toggle = $("#reminderToggle");
    const time = $("#reminderTime");
    if (toggle) toggle.checked = !!s.reminderEnabled;
    if (time) time.value = s.reminderTime || "20:00";
    updateNotifyState();
  }

  function checkReminder() {
    const s = Store.settings();
    if (!s.reminderEnabled) return;
    const today = Store.todayKey();
    if (s.lastReminder === today) return;   // 今天已提醒过
    if (Store.isCheckedToday()) return;     // 今天已打卡，不再打扰
    const [hh, mm] = String(s.reminderTime || "20:00").split(":").map(Number);
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0, 0, 0);
    if (now < target) return;

    Store.setSetting("lastReminder", today);
    toast("⏰ 到打卡时间啦，读一篇短文吧");
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("每日打卡提醒", {
          body: "今天的英语阅读还没打卡，花几分钟读一篇吧～",
          icon: "icon.svg",
          tag: "daka-reminder"
        });
      }
    } catch (e) { /* 部分环境不支持构造通知，忽略 */ }
  }

  /* ========== 备份 ========== */
  function exportBackup() {
    const blob = new Blob([Store.exportJSON()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    const p = n => String(n).padStart(2, "0");
    a.href = url;
    a.download = `打卡备份_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast("已导出备份文件");
  }

  function importBackup(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        Store.importJSON(reader.result);
        initArticleIndex();
        renderAll();
        toast("导入成功");
      } catch (e) {
        toast("导入失败：" + e.message);
      }
    };
    reader.readAsText(file);
  }

  /* ========== 初始化 ========== */
  function renderAll() {
    renderArticle();
    refreshCheckinUI();
    renderStats();
    renderDurationChart();
    renderCalendar();
    if (!$("#view-words").classList.contains("hidden")) renderWords();
  }

  function bind() {
    // 底栏
    $$(".tab").forEach(t => t.addEventListener("click", () => switchView(t.dataset.view)));

    // 打卡
    $("#btnCheckin").addEventListener("click", () => doCheckin(false));
    $("#btnDone").addEventListener("click", () => {
      const a = ARTICLES[currentIndex];
      const first = Store.markRead(a.id);
      doCheckin(true);
      renderArticle();
      if (first) {
        // 自动跳到下一篇（如果还有）
        if (currentIndex < ARTICLES.length - 1) {
          setTimeout(() => { currentIndex++; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }, 700);
        }
      }
    });

    // 翻页
    $("#btnPrev").addEventListener("click", () => {
      if (currentIndex > 0) { currentIndex--; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });
    $("#btnNext").addEventListener("click", () => {
      if (currentIndex < ARTICLES.length - 1) { currentIndex++; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });

    // 点词
    $("#artBody").addEventListener("click", e => {
      const w = e.target.closest(".w");
      if (w) openSheet(w.dataset.w);
    });

    // 朗读全文
    $("#btnSpeakAll").addEventListener("click", () => {
      const a = ARTICLES[currentIndex];
      speak(a.paragraphs.join(" "));
    });

    // 查词抽屉
    $("#shClose").addEventListener("click", closeSheet);
    $("#shSpeak").addEventListener("click", () => sheetWord && speak(sheetWord.word));
    $("#wordSheet").addEventListener("click", e => {
      if (e.target.id === "wordSheet") closeSheet();
    });
    $("#shAdd").addEventListener("click", () => {
      if (!sheetWord) return;
      const ok = Store.addWord(sheetWord.word, sheetWord.ph, sheetWord.tr);
      if (ok) {
        toast("已加入生词本");
        $("#shAdd").textContent = "已在生词本 ✓";
        $("#shAdd").disabled = true;
        renderArticle();
        renderStats();
      } else {
        toast("这个词已经在生词本里了");
      }
    });

    // 生词本
    $("#wordsList").addEventListener("click", e => {
      const sp = e.target.closest("[data-speak]");
      if (sp) { speak(sp.dataset.speak); return; }
      const del = e.target.closest("[data-del]");
      if (del) {
        if (confirm(`从生词本删除 "${del.dataset.del}"？`)) {
          Store.removeWord(del.dataset.del);
          renderWords();
          renderStats();
          renderArticle();
        }
        return;
      }
      const main = e.target.closest(".wi-main");
      if (main) openSheet(main.dataset.w);
    });
    $("#btnSpeakWords").addEventListener("click", () => {
      const ws = Store.wordList().map(x => x.w);
      if (!ws.length) { toast("生词本是空的"); return; }
      speak(ws.join(", "));
    });
    $("#btnReview").addEventListener("click", startReview);

    // 复习
    $("#rvReveal").addEventListener("click", () => {
      $("#rvMeaning").classList.remove("hidden");
      $("#rvReveal").classList.add("hidden");
      $("#rvActions").classList.remove("hidden");
    });
    $("#rvActions").addEventListener("click", e => {
      const b = e.target.closest("[data-act]");
      if (!b) return;
      const item = reviewQueue[reviewIdx];
      Store.reviewResult(item.w, b.dataset.act === "know");
      reviewIdx++;
      if (reviewIdx >= reviewQueue.length) endReview();
      else showReviewCard();
    });
    $("#rvClose").addEventListener("click", () => {
      $("#reviewMask").classList.add("hidden");
      speechSynthesis.cancel();
      renderWords();
    });

    // 日历
    $("#calPrev").addEventListener("click", () => { calCursor.setMonth(calCursor.getMonth() - 1); renderCalendar(); });
    $("#calNext").addEventListener("click", () => { calCursor.setMonth(calCursor.getMonth() + 1); renderCalendar(); });

    // 设置
    $("#rateRange").addEventListener("input", e => {
      const v = parseFloat(e.target.value);
      $("#rateText").textContent = v.toFixed(2) + "x";
      Store.setSetting("rate", v);
    });
    $("#voiceSelect").addEventListener("change", e => {
      Store.setSetting("voice", e.target.value);
    });

    // 每日提醒
    $("#reminderToggle").addEventListener("change", e => {
      Store.setSetting("reminderEnabled", e.target.checked);
      toast(e.target.checked ? "已开启每日提醒" : "已关闭每日提醒");
      checkReminder();
    });
    $("#reminderTime").addEventListener("change", e => {
      Store.setSetting("reminderTime", e.target.value || "20:00");
      Store.setSetting("lastReminder", "");
      toast(`提醒时间已设为 ${Store.settings().reminderTime}`);
    });
    $("#btnNotifyPerm").addEventListener("click", requestNotify);

    // 备份
    $("#btnExport").addEventListener("click", exportBackup);
    $("#btnImport").addEventListener("click", () => $("#fileImport").click());
    $("#fileImport").addEventListener("change", e => {
      const f = e.target.files[0];
      if (f) importBackup(f);
      e.target.value = "";
    });
    $("#btnReset").addEventListener("click", () => {
      if (confirm("确定清空全部数据？此操作不可恢复。")) {
        Store.reset();
        initArticleIndex();
        renderAll();
        toast("已清空");
      }
    });
  }

  function init() {
    if (!ARTICLES.length) {
      document.body.innerHTML = "<p style='padding:40px;text-align:center'>短文数据加载失败</p>";
      return;
    }
    initArticleIndex();
    bind();
    renderAll();
    $("#rateRange").value = Store.settings().rate;
    $("#rateText").textContent = Number(Store.settings().rate).toFixed(2) + "x";
    loadVoices();
    speechSynthesis.onvoiceschanged = loadVoices;
    initReminderUI();

    // 词典后台加载，加载完成后刷新已收藏词的高亮
    setTimeout(() => {
      loadDict(() => { renderArticle(); });
    }, 1200);

    // 注册 Service Worker（仅 http/https，用于离线与添加到主屏幕）
    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }

    // 学习时长：每 10 秒累计一次，仅阅读页可见时计时
    setInterval(tickDuration, 10000);
    // 每日提醒：每 20 秒检查一次，切回页面时也检查
    setInterval(checkReminder, 20000);
    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { checkReminder(); updateTodayDuration(); }
    });
    checkReminder();
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();