/* 云同步：Supabase（Auth + PostgREST）直连
 * 配置与登录令牌单独存放，不进入云端数据；密码不落盘
 */
(function () {
  "use strict";

  const CFG_KEY = "daka_sync_cfg";
  const SES_KEY = "daka_sync_session";
  const TABLE = "daka_sync";

  const $ = s => document.querySelector(s);
  const pad2 = n => String(n).padStart(2, "0");
  const nowISO = () => new Date().toISOString();

  function readJSON(key, def) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : def;
    } catch (e) { return def; }
  }
  function writeJSON(key, val) {
    try { localStorage.setItem(key, JSON.stringify(val)); } catch (e) { /* ignore */ }
  }
  function timeText(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    return `${d.getMonth() + 1}-${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  }

  let cfg = Object.assign({
    url: "", anonKey: "", email: "", auto: true,
    lastSyncAt: "", lastLocalChange: ""
  }, readJSON(CFG_KEY, {}));
  let ses = readJSON(SES_KEY, null);
  let busy = false, pushTimer = null, applying = false, lastAutoAt = 0;

  const saveCfg = () => writeJSON(CFG_KEY, cfg);
  const apiBase = () => String(cfg.url || "").trim().replace(/\/+$/, "");
  const configured = () => !!(apiBase() && cfg.anonKey);
  const signedIn = () => !!(ses && ses.accessToken && ses.userId);
  const ts = x => { const t = new Date(x || 0).getTime(); return isNaN(t) ? 0 : t; };

  function setStatus(text, kind) {
    const el = $("#syncState");
    if (!el) return;
    el.textContent = text;
    el.style.color = kind === "err" ? "var(--danger)" : kind === "ok" ? "var(--primary)" : "";
  }
  function toast(msg) {
    if (window.DakaApp && window.DakaApp.toast) window.DakaApp.toast(msg);
  }

  async function req(path, opt) {
    opt = opt || {};
    if (!configured()) throw new Error("请先填写项目地址和 anon key");
    const headers = { apikey: cfg.anonKey, "Content-Type": "application/json" };
    if (opt.headers) Object.assign(headers, opt.headers);
    if (opt.auth !== false && ses && ses.accessToken) headers.Authorization = "Bearer " + ses.accessToken;
    let res;
    try {
      res = await fetch(apiBase() + path, {
        method: opt.method || "GET",
        headers,
        body: opt.body
      });
    } catch (e) {
      throw new Error("网络不可达，检查网络或项目地址");
    }
    const txt = await res.text();
    let data = null;
    try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = txt; }
    if (!res.ok) {
      const m = data && (data.msg || data.message || data.error_description || data.error || data.hint);
      throw new Error(typeof m === "string" ? m : "HTTP " + res.status);
    }
    return data;
  }

  function setSession(t) {
    ses = {
      accessToken: t.access_token,
      refreshToken: t.refresh_token,
      expiresAt: Date.now() + ((t.expires_in || 3600) * 1000),
      userId: t.user && t.user.id
    };
    writeJSON(SES_KEY, ses);
  }

  async function ensureAuth() {
    if (!signedIn()) throw new Error("请先登录");
    if (Date.now() > (ses.expiresAt || 0) - 60000) {
      const t = await req("/auth/v1/token?grant_type=refresh_token", {
        method: "POST", auth: false,
        body: JSON.stringify({ refresh_token: ses.refreshToken })
      });
      setSession(t);
    }
  }

  async function fetchRow() {
    const rows = await req("/rest/v1/" + TABLE + "?select=payload,version,updated_at&limit=1");
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  }

  function applyRemote(row) {
    applying = true;
    try {
      Store.applyRemote(row.payload);
      cfg.lastSyncAt = row.updated_at || nowISO();
      cfg.lastLocalChange = "";
      saveCfg();
      if (window.DakaApp) {
        window.DakaApp.initArticleIndex();
        window.DakaApp.renderAll();
      }
      toast("已同步云端数据");
    } finally {
      setTimeout(() => { applying = false; }, 0);
    }
  }

  async function push(force, silent) {
    if (busy) return { skipped: true };
    busy = true;
    try {
      await ensureAuth();
      const head = await fetchRow();
      if (!force && head) {
        if (!cfg.lastSyncAt) {
          setStatus("云端已有数据，请选择「从云恢复」或用「立即上传」覆盖", "err");
          return { needChoice: true };
        }
        if (ts(head.updated_at) > ts(cfg.lastSyncAt)) {
          setStatus("检测到其他设备的更新，自动上传已暂停，请选择同步方向", "err");
          return { conflict: true };
        }
      }
      const version = (head && head.version ? head.version : 0) + 1;
      const rows = await req("/rest/v1/" + TABLE + "?on_conflict=user_id", {
        method: "POST",
        headers: { Prefer: "resolution=merge-duplicates,return=representation" },
        body: JSON.stringify([{
          user_id: ses.userId,
          payload: Store.data,
          version,
          device: (navigator.userAgent || "").slice(0, 80),
          updated_at: nowISO()
        }])
      });
      const saved = Array.isArray(rows) ? rows[0] : null;
      cfg.lastSyncAt = (saved && saved.updated_at) || nowISO();
      cfg.lastLocalChange = "";
      saveCfg();
      if (!silent) {
        setStatus("已上传，同步时间 " + timeText(cfg.lastSyncAt), "ok");
        toast("已上传到云端");
      }
      return { ok: true };
    } catch (e) {
      setStatus("上传失败：" + e.message, "err");
      return { error: e };
    } finally {
      busy = false;
    }
  }

  async function pull(force, silent) {
    if (busy) return { skipped: true };
    busy = true;
    try {
      await ensureAuth();
      const row = await fetchRow();
      if (!row) {
        if (!silent) setStatus("云端还没有数据，可点「立即上传」", "");
        return { empty: true };
      }
      if (!force && cfg.lastSyncAt && ts(row.updated_at) <= ts(cfg.lastSyncAt)) {
        if (!silent) setStatus("云端没有新数据（" + timeText(cfg.lastSyncAt) + "）", "");
        return { fresh: false };
      }
      applyRemote(row);
      if (!silent) {
        setStatus("已从云端恢复，同步时间 " + timeText(row.updated_at), "ok");
      }
      return { ok: true };
    } catch (e) {
      setStatus("恢复失败：" + e.message, "err");
      return { error: e };
    } finally {
      busy = false;
    }
  }

  function renderIdle() {
    if (!configured()) setStatus("未配置：填写项目地址与 anon key 后登录", "");
    else if (!signedIn()) setStatus("未登录：填写邮箱和密码后点「登录」", "");
    else setStatus("自动同步已关闭，可用下方按钮手动上传/恢复", "");
  }

  async function autoSync() {
    if (!cfg.auto || !configured() || !signedIn()) { renderIdle(); return; }
    if (busy) return;
    busy = true;
    try {
      await ensureAuth();
      const row = await fetchRow();
      busy = false;
      if (!row) {
        await push(true, true);
        setStatus("已上传本机数据 " + timeText(cfg.lastSyncAt), "ok");
        return;
      }
      if (!cfg.lastSyncAt) {
        setStatus("云端已有数据，请选择「从云恢复」或用「立即上传」覆盖", "err");
        return;
      }
      const dirty = cfg.lastLocalChange && ts(cfg.lastLocalChange) > ts(cfg.lastSyncAt);
      if (dirty) { await push(false, true); return; }
      if (ts(row.updated_at) > ts(cfg.lastSyncAt)) {
        applyRemote(row);
        setStatus("已同步其他设备的更新 " + timeText(row.updated_at), "ok");
      } else {
        setStatus("已同步（" + timeText(cfg.lastSyncAt) + "）", "ok");
      }
    } catch (e) {
      setStatus("同步失败：" + e.message, "err");
    } finally {
      busy = false;
    }
  }

  /* 登录后：直接读取云端覆盖本机；云端为空则上传本机 */
  async function syncAfterLogin() {
    try {
      await ensureAuth();
      const row = await fetchRow();
      if (!row) {
        await push(true, true);
        setStatus("云端还没有数据，已上传本机数据", "ok");
        return;
      }
      applyRemote(row);
      setStatus("已读取云端数据 " + timeText(row.updated_at), "ok");
    } catch (e) {
      setStatus("登录后读取云端失败：" + e.message, "err");
    }
  }

  /* 登录后每 10 秒检查一次，有未上传的改动就上传 */
  let pushLoop = null;
  function startPushLoop() {
    if (pushLoop) return;
    pushLoop = setInterval(() => {
      if (document.hidden) return;
      if (!cfg.auto || !configured() || !signedIn()) return;
      if (!cfg.lastLocalChange || ts(cfg.lastLocalChange) <= ts(cfg.lastSyncAt)) return;
      push(false, true);
    }, 10000);
  }

  function schedulePush() {
    if (applying) return;
    if (!cfg.auto || !configured() || !signedIn()) return;
    cfg.lastLocalChange = nowISO();
    saveCfg();
    clearTimeout(pushTimer);
    pushTimer = setTimeout(() => { push(false, true); }, 4000);
  }

  /* ---------- 界面 ---------- */
  function readForm() {
    cfg.url = ($("#syncUrl").value || "").trim();
    cfg.anonKey = ($("#syncKey").value || "").trim();
    cfg.email = ($("#syncEmail").value || "").trim();
    saveCfg();
    return configured();
  }

  async function doAuth(signup) {
    if (!readForm()) { setStatus("请先填写项目地址和 anon key", "err"); return; }
    const email = cfg.email;
    const password = $("#syncPassword").value;
    if (!email || !password) { setStatus("请填写邮箱和密码", "err"); return; }
    setStatus(signup ? "注册中…" : "登录中…");
    try {
      const t = signup
        ? await req("/auth/v1/signup", {
            method: "POST", auth: false,
            body: JSON.stringify({ email, password })
          })
        : await req("/auth/v1/token?grant_type=password", {
            method: "POST", auth: false,
            body: JSON.stringify({ email, password })
          });
      if (!t || !t.access_token) {
        setStatus(signup ? "注册成功，请先到邮箱完成验证，再回来登录" : "登录失败：未返回会话", "err");
        return;
      }
      setSession(t);
      $("#syncPassword").value = "";
      setStatus("登录成功，正在读取云端…", "ok");
      await syncAfterLogin();
      startPushLoop();
    } catch (e) {
      setStatus((signup ? "注册失败：" : "登录失败：") + e.message, "err");
    }
  }

  function initUI() {
    if (!$("#syncState")) return;
    $("#syncUrl").value = cfg.url || "";
    $("#syncKey").value = cfg.anonKey || "";
    $("#syncEmail").value = cfg.email || "";
    $("#syncAuto").checked = cfg.auto !== false;

    ["#syncUrl", "#syncKey", "#syncEmail"].forEach(sel => {
      $(sel).addEventListener("change", readForm);
    });

    $("#syncAuto").addEventListener("change", e => {
      cfg.auto = e.target.checked;
      saveCfg();
      if (cfg.auto) autoSync();
      else setStatus("自动同步已关闭，可用下方按钮手动上传/恢复", "");
    });

    $("#btnSyncLogin").addEventListener("click", () => doAuth(false));
    $("#btnSyncSignup").addEventListener("click", () => doAuth(true));
    $("#btnSyncLogout").addEventListener("click", () => {
      ses = null;
      try { localStorage.removeItem(SES_KEY); } catch (e) { /* ignore */ }
      setStatus("已退出登录，云端数据仍保留", "");
    });

    $("#btnSyncPush").addEventListener("click", async () => {
      readForm();
      if (!configured()) { setStatus("请先填写项目地址和 anon key", "err"); return; }
      if (!signedIn()) { setStatus("请先登录", "err"); return; }
      if (!confirm("用本机数据覆盖云端？")) return;
      await push(true);
    });

    $("#btnSyncPull").addEventListener("click", async () => {
      readForm();
      if (!configured()) { setStatus("请先填写项目地址和 anon key", "err"); return; }
      if (!signedIn()) { setStatus("请先登录", "err"); return; }
      if (!confirm("用云端数据覆盖本机？本机未上传的内容会丢失。")) return;
      await pull(true);
    });

    if (signedIn()) {
      setStatus(cfg.lastSyncAt ? "已登录，上次同步 " + timeText(cfg.lastSyncAt) : "已登录，等待首次同步",
        cfg.lastSyncAt ? "ok" : "");
    } else {
      renderIdle();
    }

    if (cfg.auto && configured() && signedIn()) setTimeout(autoSync, 800);
    if (signedIn()) startPushLoop();
  }

  window.addEventListener("daka:save", schedulePush);
  window.addEventListener("online", () => {
    if (cfg.auto && signedIn()) autoSync();
  });
  document.addEventListener("visibilitychange", () => {
    if (document.hidden || !cfg.auto || !signedIn()) return;
    if (Date.now() - lastAutoAt < 30000) return;
    lastAutoAt = Date.now();
    autoSync();
  });

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", initUI);
  else initUI();
})();