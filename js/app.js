(function () {
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const ARTICLES = window.ARTICLES || [];

  /* 六项每日任务：前五项点亮五个星角，祈禳点亮星外光圈 */
  const TASKS = [
    { key: "english", name: "英语学习", color: "#2f6f5e", icon: "📖", view: "english" },
    { key: "high", name: "高压整理", color: "#c9772f", icon: "🔥", view: "high" },
    { key: "low", name: "低压整理", color: "#3a7bd5", icon: "🌿", view: "low" },
    { key: "test", name: "程序测试", color: "#9b51e0", icon: "🧪", view: "test" },
    { key: "fitness", name: "健身", color: "#d94f70", icon: "💪", view: "fitness" },
    { key: "prayer", name: "祈禳", color: "#b8860b", icon: "🕯️", view: "prayer" }
  ];

  const TIMER_META = {
    high: { name: "高压整理", icon: "🔥", color: "#c9772f", desc: "目标时间可自行修改，超出部分计入超额。计时可以暂停、继续。" },
    low: { name: "低压整理", icon: "🌿", color: "#3a7bd5", desc: "目标时间可自行修改，超出部分计入超额。计时可以暂停、继续。" },
    fitness: { name: "健身", icon: "💪", color: "#d94f70", desc: "目标时间可自行修改，超出部分计入超额。完成后第五个星角点亮。" },
    prayer: { name: "祈禳", icon: "🕯️", color: "#b8860b", desc: "目标时间可自行修改，超出部分计入超额。完成后星外会出现一道光圈。" }
  };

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
    toastTimer = setTimeout(() => t.classList.add("hidden"), 2000);
  }

  const pad = n => String(n).padStart(2, "0");
  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    if (sec < 60) return sec + " 秒";
    const m = Math.round(sec / 60);
    if (m < 60) return m + " 分钟";
    const h = Math.floor(m / 60), mm = m % 60;
    return mm ? `${h} 小时 ${mm} 分` : `${h} 小时`;
  }
  function fmtClock(sec) {
    sec = Math.max(0, Math.round(sec || 0));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return (h > 0 ? pad(h) + ":" : "") + pad(m) + ":" + pad(s);
  }
  function fmtDateTime(str) {
    if (!str) return "未设提醒";
    const d = new Date(str);
    if (isNaN(d.getTime())) return str;
    return `${d.getMonth() + 1}月${d.getDate()}日 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  /* ========== 本地文件（IndexedDB） ========== */
  let dbPromise = null;
  function openDB() {
    if (dbPromise) return dbPromise;
    dbPromise = new Promise((resolve, reject) => {
      if (!("indexedDB" in window)) { reject(new Error("no-idb")); return; }
      const r = indexedDB.open("daka_files", 1);
      r.onupgradeneeded = () => {
        const db = r.result;
        if (!db.objectStoreNames.contains("files")) db.createObjectStore("files");
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return dbPromise;
  }
  async function filePut(key, blob) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readwrite");
      tx.objectStore("files").put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }
  async function fileGet(key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction("files", "readonly");
      const req = tx.objectStore("files").get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  async function downloadFile(key, name) {
    try {
      const blob = await fileGet(key);
      if (!blob) { toast("文件不存在"); return; }
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name || "成果文件";
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
    } catch (e) {
      toast("读取文件失败");
    }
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
  let lastActivity = Date.now();
  ["click", "scroll", "keydown", "touchstart"].forEach(ev => {
    document.addEventListener(ev, () => { lastActivity = Date.now(); }, { passive: true });
  });
  function tickDuration() {
    if (document.hidden) return;
    if (Date.now() - lastActivity > 60000) return; // 1 分钟无操作不计入学习时长
    const v = $("#view-english");
    if (!v || v.classList.contains("hidden")) return;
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
    renderEnglishBanner();
  }

  function renderEnglishBanner() {
    const el = $("#englishToday");
    if (!el) return;
    const info = Store.englishInfo();
    el.innerHTML = `<div class="tb-icon">📖</div>
      <div class="tb-text"><b>今日已读 ${info.count} 篇</b>
      <span>${info.done ? (info.extra > 0 ? `超额 +${info.extra} 篇，四角星这一角会更大` : "已完成今日标准") : "标准 1 篇，读完点下方打卡"}</span></div>`;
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
    speechSynthesis.cancel();
    renderWords();
    toast("复习完成");
  }

  /* ========== 四角星 ========== */
  function petalScale(info) {
    if (!info.done) return 1;
    let extra = 0;
    if (typeof info.extra === "number") extra = info.extra;
    if (typeof info.extraMin === "number") extra = Math.max(extra, info.extraMin / 10);
    return Math.min(1.4, 1 + extra * 0.12);
  }

  function statusesOf(key) {
    return TASKS.map(t => {
      const info = Store.taskSummary(t.key, key);
      return { done: !!info.done, scale: petalScale(info), color: t.color, info };
    });
  }

  function starSVG(size, statuses, halo) {
    const arms = [0, 72, 144, 216, 288].map((deg, i) => {
      const st = statuses[i] || { done: false, color: "#2f6f5e", scale: 1 };
      const color = st.done ? st.color : "#e8e6de";
      const tipY = 100 - 94 * (st.done ? st.scale : 1);
      return `<g transform="rotate(${deg} 100 100)">` +
        `<path d="M100,100 L123.5,67.6 L100,${tipY.toFixed(1)} L76.5,67.6 Z" fill="${color}"/></g>`;
    }).join("");
    let ring = "";
    if (halo && halo.done) {
      const op = halo.scale > 1.001 ? 1 : 0.82;
      ring = `<circle cx="100" cy="100" r="112" fill="none" stroke="#d9a441" stroke-width="12" opacity="${(op * 0.22).toFixed(2)}"/>` +
        `<circle cx="100" cy="100" r="112" fill="none" stroke="#d9a441" stroke-width="2.5" opacity="${op}"/>`;
    }
    return `<svg viewBox="-36 -36 272 272" width="${size}" height="${size}" aria-hidden="true">${ring}${arms}</svg>`;
  }

  function dayDoneCount(key) {
    return TASKS.filter(t => Store.taskSummary(t.key, key).done).length;
  }

  /* ========== 首页 ========== */
  function renderHome() {
    const now = new Date();
    const week = ["日", "一", "二", "三", "四", "五", "六"];
    $("#homeDate").textContent = `${now.getFullYear()} 年 ${now.getMonth() + 1} 月 ${now.getDate()} 日`;
    $("#homeWeek").textContent = `星期${week[now.getDay()]}`;

    const sts = statusesOf();
    $("#homeStar").innerHTML = starSVG(230, sts.slice(0, 5), sts[5]);
    const doneCount = sts.filter(s => s.done).length;
    const extraCount = sts.filter(s => s.done && s.scale > 1.001).length;
    $("#homeStarCaption").textContent =
      `今日 ${doneCount} / 6 完成` + (extraCount ? ` · ${extraCount} 项超额` : "");

    renderReminders();

    const completed = [], pending = [], extras = [];
    TASKS.forEach(t => {
      const info = Store.taskSummary(t.key);
      (info.done ? completed : pending).push({ t, info });
      if (!info.done) return;
      if (t.key === "english" && info.extra > 0) extras.push(`${t.name} +${info.extra} 篇`);
      else if (t.key === "test" && info.extra > 0) extras.push(`${t.name} +${info.extra} 点`);
      else if (info.extraMin > 0) extras.push(`${t.name} +${info.extraMin} 分`);
    });

    let html = `<div class="ht-head"><h3>今日任务</h3><span class="muted">已完成 ${completed.length} / 6</span></div>`;
    html += `<div class="ht-sub muted">已完成：${completed.length ? completed.map(x => x.t.name).join("、") : "暂无"}</div>`;
    html += `<div class="ht-sub muted">未完成：${pending.length ? pending.map(x => x.t.name).join("、") : "全部完成 🎉"}</div>`;
    html += `<div class="ht-sub muted">超额完成：${extras.length ? extras.join("、") : "暂无"}</div>`;
    html += `<ul class="task-list">`;
    TASKS.forEach(t => {
      const info = Store.taskSummary(t.key);
      let detail = "";
      if (t.key === "english") {
        detail = info.done
          ? `${info.count} 篇${info.extra > 0 ? " · 超额 +" + info.extra + " 篇" : ""}`
          : "标准 1 篇";
      } else if (t.key === "test") {
        detail = info.done
          ? `${info.points} 点${info.extra > 0 ? " · 超额 +" + info.extra + " 点" : ""}`
          : "标准 1 次";
      } else {
        const std = info.standard || 20;
        detail = info.done
          ? `${info.minutes} 分钟${info.extraMin > 0 ? " · 超额 +" + info.extraMin + " 分" : ""}`
          : `标准 ${std} 分钟${info.minutes ? " · 已记 " + info.minutes + " 分" : ""}`;
      }
      html += `<li class="task-row ${info.done ? "done" : ""}" data-go="${t.view}">
        <span class="dot" style="background:${t.color}"></span>
        <span class="tr-main"><b>${t.icon} ${t.name}</b><em>${detail}</em></span>
        <span class="tr-state">${info.done ? "已完成" : "未完成"}</span>
        <span class="chev">›</span>
      </li>`;
    });
    html += `</ul>`;
    $("#homeTasks").innerHTML = html;

    renderCalendar();
  }

  function renderReminders() {
    const box = $("#homeReminders");
    if (!box) return;
    const list = Store.pendingMemos();
    if (!list.length) { box.innerHTML = ""; return; }
    box.innerHTML = list.map(m => `
      <div class="reminder-card">
        <div class="rc-head">⏰ 备忘提醒</div>
        <div class="rc-text">${escapeHtml(m.text)}</div>
        <div class="rc-foot">
          <span class="muted">${fmtDateTime(m.remindAt)}</span>
          <button class="btn-ghost small" data-memo-done="${m.id}">知道了</button>
        </div>
      </div>`).join("");
  }

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }

  /* ========== 日历 ========== */
  let calCursor = new Date();
  function renderCalendar() {
    const box = $("#calendar");
    if (!box) return;
    const y = calCursor.getFullYear(), m = calCursor.getMonth();
    $("#calTitle").textContent = `${y} 年 ${m + 1} 月`;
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
      const key = Store.todayKey(new Date(y, m, d));
      const cnt = dayDoneCount(key);
      if (cnt > 0) e.classList.add("on");
      if (key === todayKey) e.classList.add("today");
      if (new Date(y, m, d) > new Date()) e.classList.add("future");
      const sts = statusesOf(key);
      e.innerHTML = `<span class="cal-num">${d}</span>` +
        (cnt > 0 ? `<span class="cal-star">${starSVG(30, sts.slice(0, 5), sts[5])}</span>` : "");
      box.appendChild(e);
    }
  }

  /* ========== 整理计时页 ========== */
  function renderTimerPage(type) {
    const box = $("#timer-" + type);
    if (!box) return;
    const meta = TIMER_META[type];
    const t = Store.timerOf(type);
    const sec = Store.timerSeconds(type);
    const info = Store.taskSummary(type);
    const sessions = Store.sessionsOf().filter(s => s.type === type);

    const sessHtml = sessions.length
      ? `<ul class="session-list">${sessions.map(s => {
          const d = new Date(s.createdAt || Date.now());
          const mins = Math.round((s.seconds || 0) / 60);
          return `<li class="session-item">
            <div class="si-main">
              <div class="si-title"><b>${mins} 分钟</b><span class="muted">${pad(d.getHours())}:${pad(d.getMinutes())}</span></div>
              <p>${s.summary ? escapeHtml(s.summary) : "—"}</p>
            </div>
            <div class="si-tools">
              ${s.fileKey ? `<button class="btn-icon" data-dl="${s.fileKey}" data-name="${escapeHtml(s.fileName || "成果文件")}" title="下载成果">⬇</button>` : ""}
              <button class="btn-icon" data-delsession="${s.id}" title="删除">🗑</button>
            </div>
          </li>`;
        }).join("")}</ul>`
      : `<p class="muted">还没有记录。</p>`;

    box.innerHTML = `
      <div class="section-head"><h1>${meta.icon} ${meta.name}</h1></div>
      <div class="card timer-card">
        <p class="muted">${meta.desc}</p>
        <div class="timer-clock" id="clock-${type}">${fmtClock(sec)}</div>
        <div class="timer-meta">
          <span class="timer-tag" style="background:${meta.color}1a;color:${meta.color}">${info.done ? "今日已完成" : "今日未完成"}</span>
          <span class="muted">目标 <input class="std-input" type="number" inputmode="numeric" min="1" max="600" value="${Store.standardOf(type)}" data-std="${type}"> 分钟</span>
          ${info.done ? `<span class="muted">今日 ${info.minutes} 分钟${info.extraMin > 0 ? " · 超额 +" + info.extraMin + " 分" : ""}</span>` : ""}
        </div>
        <div class="timer-btns">
          <button class="btn-primary" data-timer="${t.running ? "pause" : "start"}" data-type="${type}">${t.running ? "暂停" : (sec > 0 ? "继续计时" : "开始计时")}</button>
          <button class="btn-ghost" data-timer="finish" data-type="${type}">结束打卡</button>
        </div>
        <form class="result-form hidden" id="result-${type}">
          <h3>记录成果</h3>
          <p class="muted" id="resultTime-${type}"></p>
          <textarea id="resultText-${type}" class="textarea" rows="3" placeholder="今天做了什么？写一句话即可"></textarea>
          <label class="file-field">上传成果文件（可选）
            <input type="file" id="resultFile-${type}">
          </label>
          <div class="row">
            <button type="submit" class="btn-primary">保存成果并打卡</button>
            <button type="button" class="btn-ghost" data-timer="cancel" data-type="${type}">取消</button>
          </div>
        </form>
      </div>
      <div class="card">
        <h3>今日成果</h3>
        ${sessHtml}
      </div>`;
  }

  function showResultForm(type) {
    const form = $("#result-" + type);
    if (!form) return;
    const sec = Store.timerSeconds(type);
    if (sec <= 0) { toast("还没有开始计时"); return; }
    Store.pauseTimer(type);
    const min = Math.round(sec / 60);
    const prevSec = (Store.taskOf(type) || {}).seconds || 0;
    const totalMin = Math.round((prevSec + sec) / 60);
    const std = Store.standardOf(type);
    $("#resultTime-" + type).textContent =
      `本次计时 ${min} 分钟，今日累计 ${totalMin} 分钟` +
      (totalMin >= std ? "，满足标准，可计入完成" : `，累计满 ${std} 分钟计完成`);
    form.classList.remove("hidden");
    const clock = $("#clock-" + type);
    if (clock) clock.textContent = fmtClock(sec);
    const btn = form.parentElement.querySelector("[data-timer='finish']");
    if (btn) btn.textContent = "结束打卡";
  }

  async function saveSession(type) {
    const sec = Store.timerSeconds(type);
    if (sec <= 0) { toast("还没有开始计时"); return; }
    const min = Math.round(sec / 60);
    const textEl = $("#resultText-" + type);
    const fileEl = $("#resultFile-" + type);
    const summary = textEl ? textEl.value.trim() : "";
    const file = fileEl && fileEl.files ? fileEl.files[0] : null;
    let fileKey = "", fileName = "";
    if (file) {
      fileKey = "f" + Date.now() + Math.random().toString(36).slice(2, 6);
      try {
        await filePut(fileKey, file);
        fileName = file.name;
      } catch (e) {
        fileKey = "";
        toast("文件保存失败，可能空间不足");
      }
    }
    Store.addSession({ date: Store.todayKey(), type, seconds: sec, summary, fileKey, fileName });

    // 当日多次计时累计，避免拆成两段后永远达不到 20 分钟
    const prevSec = (Store.taskOf(type) || {}).seconds || 0;
    const totalSec = prevSec + sec;
    const totalMin = Math.round(totalSec / 60);
    const std = Store.standardOf(type);
    const need = std * 60;
    Store.setTask(type, { done: totalSec >= need, seconds: totalSec });
    Store.resetTimer(type);

    if (totalSec >= need) {
      Store.checkinOn();
      toast(totalMin > std
        ? `完成打卡，累计 ${totalMin} 分钟，超额 ${totalMin - std} 分钟`
        : `完成打卡，累计 ${totalMin} 分钟`);
    } else {
      toast(`已保存成果，本次 ${min} 分钟，今日累计 ${totalMin} 分钟，未满 ${std} 分钟暂不计完成`);
    }
    renderAll();
  }

  /* ========== 程序测试 ========== */
  function addTestPoint() {
    const info = Store.taskSummary("test");
    const points = (info.points || 0) + 1;
    Store.setTask("test", { done: true, points });
    Store.checkinOn();
    toast(points === 1 ? "记下 1 点，今日任务完成！" : `再记 1 点，超额 +${points - 1}`);
    renderAll();
  }

  function renderTest() {
    const info = Store.taskSummary("test");
    const points = info.points || 0;
    const el = $("#testPoints");
    if (!el) return;
    el.textContent = points;
    $("#testStatus").textContent = points === 0
      ? "还没记录。跑完一张图，点上面的按钮。"
      : `今日 ${points} 点` + (points > 1 ? `，超额 +${points - 1} 点` : "，已达标");

    const box = $("#testHistory");
    box.innerHTML = "";
    const week = ["日", "一", "二", "三", "四", "五", "六"];
    const now = new Date();
    let max = 1;
    const days = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
      const key = Store.todayKey(d);
      const p = Store.taskSummary("test", key).points || 0;
      max = Math.max(max, p);
      days.push({ d, key, p });
    }
    days.forEach(({ d, key, p }) => {
      const col = document.createElement("div");
      col.className = "mini-col" + (key === Store.todayKey() ? " today" : "");
      col.innerHTML = `<span class="mini-val">${p || ""}</span>
        <div class="mini-bar-wrap"><div class="mini-bar" style="height:${Math.max(p ? 8 : 0, (p / max) * 100)}%"></div></div>
        <span class="mini-day">${key === Store.todayKey() ? "今天" : "周" + week[d.getDay()]}</span>`;
      box.appendChild(col);
    });
  }

  /* ========== 备忘录 ========== */
  function renderMemo() {
    const ul = $("#memoList");
    if (!ul) return;
    const now = Date.now();
    const list = Store.data.memos.slice().sort((a, b) => {
      if (!!a.done !== !!b.done) return a.done ? 1 : -1;
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    $("#memoEmpty").classList.toggle("hidden", list.length > 0);
    ul.innerHTML = list.map(m => {
      const due = !m.done && m.remindAt && new Date(m.remindAt).getTime() <= now;
      return `<li class="memo-item ${m.done ? "done" : ""} ${due ? "due" : ""}">
        <div class="mi-main">
          <div class="mi-text">${escapeHtml(m.text)}</div>
          <div class="mi-time">${m.remindAt ? "⏰ " + fmtDateTime(m.remindAt) : "未设提醒"}</div>
        </div>
        <div class="mi-tools">
          <button class="btn-ghost small" data-memo-edit="${m.id}">编辑</button>
          <button class="btn-ghost small" data-memo-toggle="${m.id}">${m.done ? "恢复" : "完成"}</button>
          <button class="btn-icon" data-memo-del="${m.id}" title="删除">🗑</button>
        </div>
      </li>`;
    }).join("");
  }

  function addMemo() {
    const text = $("#memoText").value.trim();
    if (!text) { toast("先写点内容"); return; }
    const remindAt = $("#memoTime").value || "";
    Store.addMemo(text, remindAt);
    $("#memoText").value = "";
    $("#memoTime").value = "";
    toast(remindAt ? "已添加，到点会在首页提醒" : "已添加备忘");
    renderMemo();
    renderReminders();
  }

  /* ========== 记账本 ========== */
  let lgCursor = new Date();
  function renderLedger() {
    const title = $("#lgMonthTitle");
    if (!title) return;
    const y = lgCursor.getFullYear(), m = lgCursor.getMonth();
    title.textContent = `${y} 年 ${m + 1} 月`;
    const mk = `${y}-${pad(m + 1)}`;
    const list = Store.ledgerOfMonth(mk).slice().sort((a, b) => {
      if (a.date !== b.date) return String(b.date).localeCompare(String(a.date));
      return (b.createdAt || 0) - (a.createdAt || 0);
    });
    const types = ["必备", "公共", "个人"];
    const sums = { 必备: 0, 公共: 0, 个人: 0 };
    let total = 0;
    list.forEach(x => {
      const v = Number(x.amount) || 0;
      total += v;
      if (sums[x.type] === undefined) sums[x.type] = 0;
      sums[x.type] += v;
    });
    $("#lgSummary").innerHTML = `
      <div class="lg-total"><span class="muted">本月合计</span><b>¥ ${total.toFixed(2)}</b></div>
      <div class="lg-types">${types.map(t =>
        `<span class="lg-type"><i class="t-${t}"></i>${t} <b>¥${(sums[t] || 0).toFixed(2)}</b></span>`).join("")}</div>`;

    $("#lgEmpty").classList.toggle("hidden", list.length > 0);
    $("#ledgerList").innerHTML = list.map(x => `
      <li class="ledger-item">
        <div class="li-main">
          <div class="li-top"><b>¥ ${(Number(x.amount) || 0).toFixed(2)}</b>
            <span class="lg-badge t-${x.type}">${x.type}</span></div>
          <div class="li-sub muted">${x.date} · ${escapeHtml(x.use || "—")}</div>
        </div>
        <button class="btn-icon" data-ledger-del="${x.id}" title="删除">🗑</button>
      </li>`).join("");
  }

  function addLedger() {
    const amount = parseFloat($("#lgAmount").value);
    if (!(amount > 0)) { toast("请输入金额"); return; }
    const use = $("#lgUse").value.trim() || "其他";
    const type = $("#lgType").value;
    const date = $("#lgDate").value || Store.todayKey();
    Store.addLedger({ amount, use, type, date });
    $("#lgAmount").value = "";
    $("#lgUse").value = "";
    const d = new Date(date + "T00:00:00");
    if (!isNaN(d.getTime())) lgCursor = d;
    toast("已记一笔");
    renderLedger();
  }

  /* ========== 设置 ========== */
  function openSettings() {
    $("#settingsSheet").classList.remove("hidden");
    initReminderUI();
  }
  function closeSettings() {
    $("#settingsSheet").classList.add("hidden");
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

  function isDayComplete() {
    return TASKS.every(t => Store.taskSummary(t.key).done);
  }

  function checkReminder() {
    const s = Store.settings();
    if (!s.reminderEnabled) return;
    const today = Store.todayKey();
    if (s.lastReminder === today) return;
    if (isDayComplete()) return;
    const [hh, mm] = String(s.reminderTime || "20:00").split(":").map(Number);
    const now = new Date();
    const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), hh || 0, mm || 0, 0, 0);
    if (now < target) return;

    Store.setSetting("lastReminder", today);
    toast("⏰ 到打卡时间啦，今天的任务还没完成");
    try {
      if ("Notification" in window && Notification.permission === "granted") {
        new Notification("每日打卡提醒", {
          body: "今天还有任务没完成，去点亮四角星吧～",
          icon: "icon.svg",
          tag: "daka-reminder"
        });
      }
    } catch (e) { /* ignore */ }
  }

  /* ========== 备份 ========== */
  function exportBackup() {
    const blob = new Blob([Store.exportJSON()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `打卡备份_${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}.json`;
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

  /* ========== 视图切换 ========== */
  function switchView(name) {
    $$(".view").forEach(v => v.classList.add("hidden"));
    const el = $("#view-" + name);
    if (el) el.classList.remove("hidden");
    $$(".tab").forEach(t => t.classList.toggle("active", t.dataset.view === name));
    if (name === "home") renderHome();
    if (name === "english") { renderArticle(); updateTodayDuration(); }
    if (name === "words") renderWords();
    if (name === "high") renderTimerPage("high");
    if (name === "low") renderTimerPage("low");
    if (name === "fitness") renderTimerPage("fitness");
    if (name === "prayer") renderTimerPage("prayer");
    if (name === "test") renderTest();
    if (name === "memo") renderMemo();
    if (name === "ledger") renderLedger();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  /* ========== 渲染全部 ========== */
  function renderAll() {
    renderArticle();
    renderHome();
    renderTest();
    renderMemo();
    renderLedger();
    renderTimerPage("high");
    renderTimerPage("low");
    renderTimerPage("fitness");
    renderTimerPage("prayer");
    $("#streakBadge").textContent = `🔥 ${Store.streak()} 天`;
  }

  /* ========== 绑定 ========== */
  function bind() {
    // 底栏
    $$(".tab").forEach(t => t.addEventListener("click", () => switchView(t.dataset.view)));

    // 首页
    $("#homeTasks").addEventListener("click", e => {
      const row = e.target.closest("[data-go]");
      if (row) switchView(row.dataset.go);
    });
    $("#homeReminders").addEventListener("click", e => {
      const b = e.target.closest("[data-memo-done]");
      if (b) {
        Store.updateMemo(b.dataset.memoDone, { done: true });
        renderMemo();
        renderReminders();
      }
    });
    $("#calPrev").addEventListener("click", () => { calCursor.setMonth(calCursor.getMonth() - 1); renderCalendar(); });
    $("#calNext").addEventListener("click", () => { calCursor.setMonth(calCursor.getMonth() + 1); renderCalendar(); });

    // 英语
    $("#btnDone").addEventListener("click", () => {
      const a = ARTICLES[currentIndex];
      const first = Store.markRead(a.id);
      Store.checkinOn();
      renderArticle();
      renderHome();
      $("#streakBadge").textContent = `🔥 ${Store.streak()} 天`;
      if (first) {
        toast(Store.englishInfo().extra > 0 ? "多读一篇，超额 +1" : "读完啦，打卡成功！");
        if (currentIndex < ARTICLES.length - 1) {
          setTimeout(() => { currentIndex++; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }, 700);
        }
      } else {
        toast("本篇已读过，今天已经打过卡了");
      }
    });
    $("#btnPrev").addEventListener("click", () => {
      if (currentIndex > 0) { currentIndex--; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });
    $("#btnNext").addEventListener("click", () => {
      if (currentIndex < ARTICLES.length - 1) { currentIndex++; renderArticle(); window.scrollTo({ top: 0, behavior: "smooth" }); }
    });
    $("#btnWords").addEventListener("click", () => switchView("words"));
    $("#btnWordsBack").addEventListener("click", () => switchView("english"));
    $("#artBody").addEventListener("click", e => {
      const w = e.target.closest(".w");
      if (w) openSheet(w.dataset.w);
    });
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

    // 整理计时（事件委托，页面会重绘）
    ["high", "low", "fitness", "prayer"].forEach(type => {
      const box = $("#timer-" + type);
      box.addEventListener("click", e => {
        const btn = e.target.closest("[data-timer]");
        if (btn) {
          const act = btn.dataset.timer;
          if (act === "start") { Store.startTimer(type); renderTimerPage(type); }
          else if (act === "pause") { Store.pauseTimer(type); renderTimerPage(type); }
          else if (act === "finish") { showResultForm(type); }
          else if (act === "cancel") { $("#result-" + type).classList.add("hidden"); }
          return;
        }
        const dl = e.target.closest("[data-dl]");
        if (dl) { downloadFile(dl.dataset.dl, dl.dataset.name); return; }
        const del = e.target.closest("[data-delsession]");
        if (del) {
          if (confirm("删除这条成果记录？")) {
            Store.removeSession(del.dataset.delsession);
            renderTimerPage(type);
          }
        }
      });
      box.addEventListener("change", e => {
        const inp = e.target.closest("[data-std]");
        if (!inp) return;
        let v = parseInt(inp.value, 10);
        if (!v || v < 1) v = 1;
        if (v > 600) v = 600;
        Store.setStandard(type, v);
        const t = Store.taskOf(type) || {};
        const sec = t.seconds || 0;
        if (sec > 0) {
          const done = sec >= v * 60;
          Store.setTask(type, { done, seconds: sec });
          if (done) Store.checkinOn();
        }
        toast(`目标已改为 ${v} 分钟`);
        renderTimerPage(type);
        renderHome();
      });
      box.addEventListener("submit", e => {
        e.preventDefault();
        saveSession(type);
      });
    });

    // 程序测试
    $("#btnTestAdd").addEventListener("click", addTestPoint);

    // 备忘录
    $("#btnMemoAdd").addEventListener("click", addMemo);
    $("#memoList").addEventListener("click", e => {
      const ed = e.target.closest("[data-memo-edit]");
      if (ed) {
        const m = Store.data.memos.find(x => x.id === ed.dataset.memoEdit);
        const li = ed.closest(".memo-item");
        if (!m || !li) return;
        li.classList.add("editing");
        li.innerHTML = `<div class="mi-edit">
          <textarea class="textarea" rows="3" data-edit-text placeholder="备忘内容"></textarea>
          <label class="field">提醒时间<input type="datetime-local" data-edit-time></label>
          <div class="row">
            <button class="btn-primary small" data-memo-save="${m.id}">保存</button>
            <button class="btn-ghost small" data-memo-cancel="${m.id}">取消</button>
          </div>
        </div>`;
        li.querySelector("[data-edit-text]").value = m.text;
        li.querySelector("[data-edit-time]").value = m.remindAt || "";
        li.querySelector("[data-edit-text]").focus();
        return;
      }
      const save = e.target.closest("[data-memo-save]");
      if (save) {
        const li = save.closest(".memo-item");
        const text = li.querySelector("[data-edit-text]").value.trim();
        const remindAt = li.querySelector("[data-edit-time]").value || "";
        if (!text) { toast("内容不能为空"); return; }
        Store.updateMemo(save.dataset.memoSave, { text, remindAt });
        toast("已保存修改");
        renderMemo();
        renderReminders();
        return;
      }
      const cancel = e.target.closest("[data-memo-cancel]");
      if (cancel) { renderMemo(); return; }
      const tg = e.target.closest("[data-memo-toggle]");
      if (tg) {
        const m = Store.data.memos.find(x => x.id === tg.dataset.memoToggle);
        if (m) { Store.updateMemo(m.id, { done: !m.done }); renderMemo(); renderReminders(); }
        return;
      }
      const del = e.target.closest("[data-memo-del]");
      if (del) {
        if (confirm("删除这条备忘？")) { Store.removeMemo(del.dataset.memoDel); renderMemo(); renderReminders(); }
      }
    });

    // 记账
    $("#btnLedgerAdd").addEventListener("click", addLedger);
    $("#ledgerList").addEventListener("click", e => {
      const del = e.target.closest("[data-ledger-del]");
      if (del) {
        if (confirm("删除这条记录？")) { Store.removeLedger(del.dataset.ledgerDel); renderLedger(); }
      }
    });
    $("#lgPrev").addEventListener("click", () => { lgCursor.setMonth(lgCursor.getMonth() - 1); renderLedger(); });
    $("#lgNext").addEventListener("click", () => { lgCursor.setMonth(lgCursor.getMonth() + 1); renderLedger(); });

    // 设置
    $("#btnSettings").addEventListener("click", openSettings);
    $("#btnSettingsClose").addEventListener("click", closeSettings);
    $("#settingsSheet").addEventListener("click", e => {
      if (e.target.id === "settingsSheet") closeSettings();
    });
    $("#rateRange").addEventListener("input", e => {
      const v = parseFloat(e.target.value);
      $("#rateText").textContent = v.toFixed(2) + "x";
      Store.setSetting("rate", v);
    });
    $("#voiceSelect").addEventListener("change", e => Store.setSetting("voice", e.target.value));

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

  /* ========== 初始化 ========== */
  function init() {
    if (!ARTICLES.length) {
      document.body.innerHTML = "<p style='padding:40px;text-align:center'>短文数据加载失败</p>";
      return;
    }
    Store.resetTimersIfNewDay();
    initArticleIndex();
    bind();
    renderAll();

    $("#rateRange").value = Store.settings().rate;
    $("#rateText").textContent = Number(Store.settings().rate).toFixed(2) + "x";
    $("#lgDate").value = Store.todayKey();
    loadVoices();
    speechSynthesis.onvoiceschanged = loadVoices;
    initReminderUI();

    setTimeout(() => { loadDict(() => { renderArticle(); }); }, 1200);

    if ("serviceWorker" in navigator && /^https?:$/.test(location.protocol)) {
      window.addEventListener("load", () => {
        navigator.serviceWorker.register("./sw.js").catch(() => {});
      });
    }

    setInterval(tickDuration, 10000);
    setInterval(checkReminder, 20000);
    // 计时器每秒刷新
    setInterval(() => {
      ["high", "low", "fitness", "prayer"].forEach(type => {
        const t = Store.timerOf(type);
        if (!t.running) return;
        const el = $("#clock-" + type);
        if (el) el.textContent = fmtClock(Store.timerSeconds(type));
      });
    }, 1000);
    // 备忘提醒：每分钟刷新首页
    setInterval(() => {
      if (!$("#view-home").classList.contains("hidden")) renderReminders();
    }, 60000);

    document.addEventListener("visibilitychange", () => {
      if (!document.hidden) { checkReminder(); updateTodayDuration(); }
    });
    checkReminder();
  }

  /* 供云同步模块调用 */
  window.DakaApp = { renderAll, initArticleIndex, toast };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init);
  else init();
})();